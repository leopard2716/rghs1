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
    "select:not([multiple])"
  ].join(",");

  function normalized(value, limit = 1500) {
    return value?.replace(/\s+/g, " ").trim().slice(0, limit) || "";
  }

  function visible(element) {
    if (
      element.matches(":disabled, [readonly]") ||
      element.closest("[inert], [aria-hidden=true], [aria-disabled=true]")
    )
      return false;
    const style = getComputedStyle(element);
    return element.getClientRects().length > 0 && style.visibility === "visible";
  }

  function markedRequired(question) {
    return /\*\s*$/.test(question) || /\brequired\s*\)?$/i.test(question);
  }

  function required(element) {
    return (
      element.required ||
      element.getAttribute("aria-required") === "true" ||
      element.getAttribute("data-required") === "true" ||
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

  function groupLabel(element) {
    const group = element.closest("fieldset, [role=radiogroup]");
    const labelIds = group?.getAttribute("aria-labelledby")?.split(/\s+/) ?? [];
    return (
      normalized(labelIds.map((id) => document.getElementById(id)?.textContent).join(" ")) ||
      normalized(group?.getAttribute("aria-label")) ||
      normalized(group?.querySelector(":scope > legend")?.textContent)
    );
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
        if (
          sibling.matches(fieldSelector + ", button, [role=radio]") ||
          sibling.querySelector(fieldSelector + ", button, [role=radio]")
        )
          break;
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
    const choices = Array.from(container.children)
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
    const group = container.closest("[role=radiogroup], fieldset");
    const nearby = nearbyPrompt(group || container);
    const question = groupLabel(container) || nearby.question;
    if (
      !question ||
      !(required(container) || (group && required(group)) || markedRequired(question))
    )
      return null;
    return {
      question,
      details: detailsFor(group || container, nearby.details),
      choices,
      type: "button"
    };
  }

  function describe(element, candidates) {
    if (!visible(element)) return null;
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
      const wrapper = element.closest("fieldset, [role=radiogroup]");
      const nearby = nearbyPrompt(wrapper || element);
      const question = groupLabel(element) || nearby.question;
      if (
        !question ||
        !(group.some(required) || (wrapper && required(wrapper)) || markedRequired(question))
      )
        return null;
      const choices = group
        .filter(visible)
        .map((radio) => ({ element: radio, label: label(radio).slice(0, 300) }));
      if (!question || !choices.length || choices.some((choice) => !choice.label)) return null;
      return {
        question,
        details: detailsFor(wrapper || element, nearby.details),
        choices,
        type: "radio"
      };
    }
    const nearby = nearbyPrompt(element);
    const direct = label(element);
    const question = direct || nearby.question;
    if (
      !question ||
      !(
        required(element) ||
        markedRequired(question) ||
        (nearby.question &&
          markedRequired(nearby.question) &&
          nearby.question.replace(/\s*\*$/, "") === question)
      )
    )
      return null;
    const details = detailsFor(element, nearby.details);
    if (element.type === "checkbox") {
      return element.checked
        ? null
        : { question, choices: [{ label: "Yes" }], type: "checkbox", details };
    }
    if (element.value.trim()) return null;
    if (element instanceof HTMLSelectElement) {
      const choices = Array.from(element.options)
        .filter(
          (option) =>
            option.value &&
            !option.disabled &&
            !option.hidden &&
            !option.closest("optgroup[disabled]")
        )
        .map((option) => ({ element: option, label: normalized(option.label, 300) }))
        .filter((choice) => choice.label);
      if (!choices.length || choices.length > 100) return null;
      return { question, details, choices, type: "select" };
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
        (button) => button.parentElement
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
      if (new Set(options).size !== options.length) continue;
      registry.set(id, { element, question: field.question, type: field.type, options });
      fields.push({
        id,
        question: field.question,
        details: field.details,
        ...(options.length ? { options } : {})
      });
      if (fields.length === 50) break;
    }
    return fields;
  }

  function fill(entry) {
    const stored = globalThis[registryKey]?.get(entry.id);
    if (!stored?.element.isConnected || typeof entry.answer !== "string") return false;
    const { element, question, type, options } = stored;
    const field = describe(element, candidates);
    if (
      field?.question !== question ||
      field.type !== type ||
      JSON.stringify(field.choices.map((choice) => choice.label)) !== JSON.stringify(options)
    )
      return false;
    const answer = entry.answer.trim();
    if (!answer) return false;
    let target = element;
    let property = "value";
    let value = answer;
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
    return true;
  }

  return answers.map((answer) => ({ id: answer.id, filled: fill(answer) }));
}
