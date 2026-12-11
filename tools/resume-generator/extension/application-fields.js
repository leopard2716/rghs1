// This function runs in Chrome's isolated world on the active application page.
function applicationFields(operation, answers = []) {
  const registryKey = "__bigBenApplicationFields";
  const fieldSelector = [
    "input:not([type])",
    "input[type=text]",
    "input[type=email]",
    "input[type=tel]",
    "input[type=url]",
    "input[type=number]",
    "input[type=date]",
    "input[type=radio]",
    "input[type=checkbox]",
    "textarea",
    "input[type=file]",
    "select",
    "[role=combobox]",
    "[role=checkbox]:not(input)",
    "[role=textbox][contenteditable=true]",
    "button[type=button][aria-haspopup=listbox]",
    "button[type=button][data-automation-id=selectWidget]"
  ].join(",");

  const wrapperSelector =
    "fieldset, [role=group], [role=radiogroup], .form-group, .field, .question, .required, .mandatory, [data-required=true], [data-automation-id^=formField-]";
  const comboSelector =
    "[role=combobox], button[aria-haspopup=listbox], button[data-automation-id=selectWidget]";
  const controlBoundary = fieldSelector + ", button, [role=radio]";

  function normalized(value, limit = 1500) {
    return value?.replace(/\s+/g, " ").trim().slice(0, limit) || "";
  }

  function visible(element) {
    if (
      element.matches(":disabled, [readonly]") ||
      element.closest("[hidden], [inert], [aria-hidden=true], [aria-disabled=true]")
    )
      return false;
    const style = getComputedStyle(element);
    return element.getClientRects().length > 0 && style.visibility === "visible";
  }

  function markedRequired(question) {
    return (
      /\*+\s*$/.test(question) || /(?:^required\s*[:*]|[(:]\s*required\s*\)?$)/i.test(question)
    );
  }

  function cleanQuestion(question) {
    return question
      .replace(/\s*\*+\s*$/, "")
      .replace(/\s*\(required\)\s*$/i, "")
      .trim();
  }

  function required(element, wrapper = null) {
    return (
      element.required ||
      element.getAttribute("aria-required") === "true" ||
      element.getAttribute("data-required") === "true" ||
      (wrapper &&
        (wrapper.matches(".required, .mandatory, [aria-required=true], [data-required=true]") ||
          !!wrapper.querySelector(
            ":scope > [aria-label=Required i], :scope > label [aria-label=Required i], :scope > label .required"
          ))) ||
      Array.from(element.labels || []).some((item) => markedRequired(normalized(item.textContent)))
    );
  }

  function label(element) {
    const labelledBy = element.getAttribute("aria-labelledby")?.split(/\s+/) ?? [];
    return (
      normalized(labelledBy.map((id) => document.getElementById(id)?.textContent).join(" ")) ||
      normalized(element.getAttribute("aria-label")) ||
      normalized(Array.from(element.labels || [], (item) => item.textContent).join(" "))
    );
  }

  function wrapperLabel(wrapper, control) {
    if (!wrapper) return "";
    const explicit =
      label(wrapper) || normalized(wrapper.querySelector(":scope > legend")?.textContent);
    if (explicit) return explicit;
    for (const child of wrapper.children) {
      if (child === control || child.contains(control)) continue;
      if (child.matches(controlBoundary) && !child.matches("label")) continue;
      if (child.querySelector(controlBoundary)) continue;
      const candidate = child.matches(
        "label, [class*=label i], [class*=question i], [data-automation-id=fieldLabel]"
      )
        ? child
        : child.querySelector(
            "label, [class*=label i], [class*=question i], [data-automation-id=fieldLabel]"
          );
      if (
        candidate?.htmlFor &&
        candidate.htmlFor !== control.id &&
        !control.contains(document.getElementById(candidate.htmlFor))
      )
        continue;
      const question = normalized(candidate?.textContent);
      if (question) return question;
    }
    return "";
  }

  function selectedValue(value) {
    const text = normalized(value);
    return text &&
      !/^(?:(?:please )?(?:select|choose|pick)(?: an? | one| here| a | your | a value|\.\.\.|…|$)|--+$)/i.test(
        text
      )
      ? text
      : "";
  }

  function comboOptions(element) {
    const input = element.querySelector("input");
    const ids = [element, input]
      .filter(Boolean)
      .flatMap((node) => [node.getAttribute("aria-controls"), node.getAttribute("aria-owns")])
      .filter(Boolean)
      .flatMap((value) => value.split(/\s+/));
    const roots = ids.map((id) => document.getElementById(id)).filter(Boolean);
    roots.push(element);
    if (!ids.length) {
      const wrapper = element.closest(wrapperSelector);
      const localLists = wrapper?.querySelectorAll("[role=listbox]");
      if (localLists?.length === 1) roots.push(localLists[0]);
    }
    return [
      ...new Set(roots.flatMap((root) => Array.from(root.querySelectorAll("[role=option]"))))
    ];
  }

  function describeCombo(element, question, details) {
    const input = element instanceof HTMLInputElement ? element : element.querySelector("input");
    const options = comboOptions(element);
    if (
      [
        input?.value,
        element.getAttribute("aria-valuetext"),
        element.getAttribute("data-value"),
        element instanceof HTMLButtonElement ? element.textContent : ""
      ].some(selectedValue) ||
      options.some(
        (option) =>
          option.getAttribute("aria-selected") === "true" && selectedValue(option.textContent)
      )
    )
      return null;
    const choices = options
      .filter((option) => !option.matches("[aria-disabled=true], [disabled]"))
      .map((option) => ({
        element: option,
        label: selectedValue(label(option) || option.textContent).slice(0, 300)
      }))
      .filter((option) => option.label);
    return {
      question,
      details,
      choices,
      type: "combo",
      manual: !choices.length || choices.length > 100
    };
  }

  function nearbyPrompt(anchor) {
    let current = anchor;
    const preceding = [];
    for (let level = 0; current && level < 4 && !current.matches("form, body"); level += 1) {
      for (
        let sibling = current.previousElementSibling;
        sibling;
        sibling = sibling.previousElementSibling
      ) {
        if (sibling.matches(controlBoundary) || sibling.querySelector(controlBoundary)) break;
        const text = normalized(sibling.textContent);
        if (!text) continue;
        if (sibling.matches("label, legend") || /\?\s*\*?$/.test(text) || markedRequired(text)) {
          return { question: text, details: preceding.reverse().join(" ").slice(0, 500) };
        }
        if (preceding.length < 2) preceding.push(text);
      }
      current = current.parentElement;
    }
    return {};
  }

  function detailsFor(element, fallback) {
    const ids = element.getAttribute("aria-describedby")?.split(/\s+/) || [];
    return (
      normalized(ids.map((id) => document.getElementById(id)?.textContent).join(" "), 500) ||
      fallback ||
      ""
    );
  }

  function buttonChoice(element) {
    return (
      element.matches("button[type=button], [role=radio]") &&
      !(element instanceof HTMLButtonElement && element.type !== "button")
    );
  }

  function isChosen(element) {
    return (
      element.getAttribute("aria-checked") === "true" ||
      element.getAttribute("aria-pressed") === "true" ||
      element.getAttribute("data-state") === "checked" ||
      element.getAttribute("data-state") === "on"
    );
  }

  function describeButtons(container) {
    const buttons = container.matches("[role=radiogroup]")
      ? Array.from(container.querySelectorAll("[role=radio], button[type=button]")).filter(
          (button) => button.closest("[role=radiogroup]") === container
        )
      : Array.from(container.children);
    const choices = buttons
      .filter(buttonChoice)
      .filter(visible)
      .map((element) => ({
        element,
        label: label(element).slice(0, 300) || normalized(element.textContent, 300)
      }));
    if (
      choices.length < 2 ||
      choices.length > 100 ||
      choices.some(({ element }) => isChosen(element))
    )
      return null;
    const binary =
      choices.length === 2 &&
      choices
        .map(({ label }) => label.toLowerCase())
        .sort()
        .join("/") === "no/yes";
    const semantic = choices.every(({ element }) =>
      element.matches("[role=radio], [aria-pressed]")
    );
    if (!binary && !semantic) return null;
    const group = container.closest(wrapperSelector);
    const nearby = nearbyPrompt(group || container);
    const question = wrapperLabel(group, container) || nearby.question;
    if (!question || !(required(container, group) || markedRequired(question))) return null;
    return {
      question,
      details: detailsFor(group || container, nearby.details),
      choices,
      type: "button"
    };
  }

  function describe(element, candidates) {
    const visibleRadioLabel =
      element.type === "radio" &&
      !element.matches(":disabled") &&
      !element.closest("[hidden], [inert], [aria-hidden=true]") &&
      Array.from(element.labels || []).some(visible);
    if (!visible(element) && !visibleRadioLabel) return null;
    if (!element.matches(fieldSelector)) return describeButtons(element);
    if (element.type === "radio") {
      const group = element.name
        ? candidates.filter(
            (candidate) =>
              candidate.type === "radio" &&
              candidate.name === element.name &&
              candidate.form === element.form &&
              candidate.getRootNode() === element.getRootNode()
          )
        : [element];
      if (group[0] !== element || group.some((radio) => radio.checked) || group.length > 100)
        return null;
      const wrapper = element.closest(wrapperSelector);
      const nearby = nearbyPrompt(wrapper || element);
      const question = wrapperLabel(wrapper, element) || nearby.question;
      if (
        !question ||
        !(
          group.some((radio) => required(radio)) ||
          required(element, wrapper) ||
          markedRequired(question)
        )
      )
        return null;
      const choices = group
        .filter(
          (radio) =>
            !radio.matches(":disabled") &&
            (visible(radio) || Array.from(radio.labels || []).some(visible))
        )
        .map((radio) => ({ element: radio, label: label(radio).slice(0, 300) }));
      if (!question || !choices.length || choices.some((choice) => !choice.label)) return null;
      return {
        question,
        details: detailsFor(wrapper || element, nearby.details),
        choices,
        type: "radio"
      };
    }
    const parentCombo = element.parentElement?.closest(comboSelector);
    if (parentCombo) return null;
    const wrapper = element.closest(wrapperSelector);
    const nearby = nearbyPrompt(element);
    const grouped = wrapperLabel(wrapper, element);
    const direct = label(element);
    const question =
      direct ||
      grouped ||
      nearby.question ||
      normalized(element.placeholder) ||
      (required(element, wrapper)
        ? normalized(
            (element.name || element.id || "")
              .replace(/[_-]+/g, " ")
              .replace(/([a-z])([A-Z])/g, "$1 $2")
          )
        : "");
    if (
      !question ||
      !(
        required(element, wrapper) ||
        markedRequired(question) ||
        (grouped &&
          markedRequired(grouped) &&
          cleanQuestion(grouped) === cleanQuestion(question)) ||
        (nearby.question &&
          markedRequired(nearby.question) &&
          nearby.question.replace(/\s*\*$/, "") === question)
      )
    )
      return null;
    const details = detailsFor(element, nearby.details);
    if (element.matches(comboSelector)) return describeCombo(element, question, details);
    if (element.type === "file" || element.matches("select[multiple], [contenteditable=true]")) {
      if (
        element.files?.length ||
        element.selectedOptions?.length ||
        (element.isContentEditable && normalized(element.textContent))
      )
        return null;
      return { question, details, choices: [], type: "manual", manual: true };
    }
    if (element.matches("[role=checkbox]:not(input)")) {
      return isChosen(element)
        ? null
        : { question, details, choices: [{ label: "Yes" }], type: "aria-checkbox" };
    }
    if (element.type === "checkbox") {
      return element.checked
        ? null
        : { question, choices: [{ label: "Yes" }], type: "checkbox", details };
    }
    if (element instanceof HTMLSelectElement) {
      const selected = element.selectedOptions[0];
      if (selected?.value && !selected.disabled && selectedValue(selected.label)) return null;
    } else if (element.value.trim()) return null;
    if (element instanceof HTMLSelectElement) {
      const choices = Array.from(element.options)
        .filter(
          (option) =>
            option.value &&
            !option.disabled &&
            !option.hidden &&
            !option.closest("optgroup[disabled]") &&
            selectedValue(option.label)
        )
        .map((option) => ({ element: option, label: normalized(option.label, 300) }))
        .filter((choice) => choice.label);
      return {
        question,
        details,
        choices,
        type: "select",
        manual: !choices.length || choices.length > 100
      };
    }
    return { question, details, choices: [], type: "text" };
  }

  const candidates = Array.from(document.querySelectorAll(fieldSelector));
  if (operation === "scan") {
    const registry = new Map();
    globalThis[registryKey] = registry;
    const fields = [];
    const buttonGroups = new Set(
      Array.from(
        document.querySelectorAll("button[type=button], [role=radio]"),
        (button) => button.closest("[role=radiogroup]") || button.parentElement
      )
    );
    const controls = [...candidates, ...buttonGroups].sort((left, right) =>
      left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    );
    for (const element of controls) {
      const field = describe(element, candidates);
      if (!field) continue;
      const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
      const options = field.choices.map((choice) => choice.label);
      const manual = field.manual || new Set(options).size !== options.length;
      const question = cleanQuestion(field.question);
      if (!question) continue;
      registry.set(id, { element, question, type: field.type, options, manual });
      fields.push({
        id,
        question,
        details: field.details,
        ...(manual ? { manual: true } : options.length ? { options } : {})
      });
      if (fields.length === 50) break;
    }
    return fields;
  }

  if (operation === "reveal") {
    const element = globalThis[registryKey]?.get(answers[0]?.id)?.element;
    if (!element?.isConnected) return false;
    element.scrollIntoView({ block: "center" });
    element.focus({ preventScroll: true });
    return true;
  }

  async function fill(entry) {
    const stored = globalThis[registryKey]?.get(entry.id);
    if (!stored?.element.isConnected || stored.manual || typeof entry.answer !== "string")
      return false;
    const { element, question, type, options } = stored;
    const field = describe(element, candidates);
    if (
      !field ||
      cleanQuestion(field.question) !== question ||
      field.type !== type ||
      JSON.stringify(field.choices.map((choice) => choice.label)) !== JSON.stringify(options)
    )
      return false;
    const answer = entry.answer.trim();
    if (!answer) return false;
    let target = element;
    let property = "value";
    let value = answer;
    if (type === "aria-checkbox") {
      if (answer !== "Yes" || (element instanceof HTMLButtonElement && element.type !== "button"))
        return false;
      element.click();
      await new Promise((resolve) => setTimeout(resolve, 50));
      return isChosen(element);
    }
    if (type === "combo") {
      const choice = field.choices.find((item) => item.label === answer);
      if (!choice) return false;
      if (!visible(choice.element)) {
        if (element.getAttribute("aria-expanded") === "true" || element.matches("input"))
          return false;
        element.click();
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (!element.isConnected) return false;
      const live = comboOptions(element).filter(
        (option) => visible(option) && selectedValue(label(option) || option.textContent) === answer
      );
      if (live.length !== 1 || !describeCombo(element, question, field.details)) return false;
      live[0].click();
      await new Promise((resolve) => setTimeout(resolve, 50));
      return (
        live[0].getAttribute("aria-selected") === "true" ||
        (element.isConnected && !describeCombo(element, question, field.details))
      );
    }
    if (type === "select" || type === "radio" || type === "button") {
      const choice = field.choices.find((item) => item.label === answer);
      if (!choice) return false;
      if (type === "button") {
        choice.element.click();
        return true;
      }
      if (type === "select") value = choice.element.value;
      else {
        target = choice.element;
        property = "checked";
        value = true;
      }
    } else if (type === "checkbox") {
      if (answer !== "Yes") return false;
      property = "checked";
      value = true;
    } else {
      if (element.maxLength >= 0 && answer.length > element.maxLength) return false;
      if (!(element instanceof HTMLTextAreaElement) && /[\r\n]/.test(answer)) return false;
    }
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), property)?.set;
    if (!setter) return false;
    const previous = target[property];
    setter.call(target, value);
    if (target[property] !== value || !target.validity.valid) {
      setter.call(target, previous);
      return false;
    }
    if (property === "checked") {
      setter.call(target, previous);
      target.click();
      return target.checked;
    }
    target.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return target.isConnected && target[property] === value;
  }

  return (async () => {
    const results = [];
    for (const answer of answers) results.push({ id: answer.id, filled: await fill(answer) });
    return results;
  })();
}
