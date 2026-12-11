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
    if (element.matches(":disabled, [readonly]") || element.closest("[inert], [aria-hidden=true]"))
      return false;
    const style = getComputedStyle(element);
    return element.getClientRects().length > 0 && style.visibility === "visible";
  }

  function required(element) {
    return (
      element.required ||
      element.getAttribute("aria-required") === "true" ||
      element.getAttribute("data-required") === "true" ||
      Array.from(element.labels || []).some((item) => /\*\s*$/.test(item.textContent))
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

  function describe(element, candidates) {
    if (!visible(element) || !element.matches(fieldSelector)) return null;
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
      if (
        group[0] !== element ||
        !group.some(required) ||
        group.some((radio) => radio.checked) ||
        group.length > 100
      )
        return null;
      const question = groupLabel(element);
      const choices = group
        .filter(visible)
        .map((radio) => ({ element: radio, label: label(radio).slice(0, 300) }));
      if (!question || !choices.length || choices.some((choice) => !choice.label)) return null;
      return { question, choices, type: "radio" };
    }
    if (!required(element)) return null;
    const question = label(element) || normalized(element.getAttribute("placeholder"));
    if (!question) return null;
    if (element.type === "checkbox") {
      return element.checked ? null : { question, choices: [{ label: "Yes" }], type: "checkbox" };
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
      return { question, choices, type: "select" };
    }
    return { question, choices: [], type: "text" };
  }

  const candidates = Array.from(document.querySelectorAll(fieldSelector));
  if (operation === "scan") {
    const registry = new Map();
    globalThis[registryKey] = registry;
    const fields = [];
    for (const element of candidates) {
      const field = describe(element, candidates);
      if (!field) continue;
      const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
      const options = field.choices.map((choice) => choice.label);
      if (new Set(options).size !== options.length) continue;
      registry.set(id, { element, question: field.question, type: field.type, options });
      fields.push({ id, question: field.question, ...(options.length ? { options } : {}) });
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
    if (type === "select" || type === "radio") {
      const choice = field.choices.find((item) => item.label === answer);
      if (!choice) return false;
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
