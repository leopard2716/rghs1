const applicationTabs = new Map();
const questionLimit = 50;
const maxFileBytes = 5 * 1024 * 1024;
const maxChatBytes = 10 * 1024 * 1024;
let activeScreen = "resume";
let previousScreen = "resume";
let visibleChat = null;
let attachmentUrls = [];
const chatExtensions = /\.(?:png|jpe?g|webp|gif|pdf|txt|md|docx?|rtf)$/i;
const imageExtensions = /\.(?:png|jpe?g|webp|gif)$/i;
const clipboardImageTypes = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"]
]);
let promptMember;

function showScreen(screen) {
  if (screen === "settings" && activeScreen !== "settings") previousScreen = activeScreen;
  activeScreen = screen;
  for (const page of ["resume", "application", "settings"]) {
    $(page + "Page").hidden = page !== screen;
  }
  for (const page of ["resume", "application"]) {
    const nav = $(page + "Nav");
    if (page === screen) nav.setAttribute("aria-current", "page");
    else nav.removeAttribute("aria-current");
  }
  if (screen === "application") renderApplication();
}

$("resumeNav").onclick = () => showScreen("resume");
$("applicationNav").onclick = () => showScreen("application");
$("settingsBack").onclick = () => showScreen(previousScreen);
for (const id of ["settingsButton", "accountIcon", "connectionIcon"]) {
  $(id).onclick = () => showScreen("settings");
}

function contextKey() {
  return !locked && account && tabId !== null ? account.memberId + ":" + tabId : null;
}

async function getPrompt() {
  if (!account) return "";
  const key = "applicationPrompt:" + account.memberId;
  return (await chrome.storage.local.get(key))[key] || "";
}

async function loadPrompt() {
  const member = account?.memberId;
  if (member === promptMember) return;
  promptMember = member;
  $("applicationPrompt").disabled = true;
  $("savePrompt").disabled = true;
  const prompt = await getPrompt();
  if (member !== account?.memberId) return;
  $("applicationPrompt").value = prompt;
  $("applicationPrompt").disabled = !member;
  $("savePrompt").disabled = !member;
  $("promptStatus").textContent = member ? "" : "Sign in to save your prompt.";
}

$("savePrompt").onclick = async () => {
  if (!account) return;
  try {
    await chrome.storage.local.set({
      ["applicationPrompt:" + account.memberId]: $("applicationPrompt").value.trim()
    });
    $("promptStatus").textContent = "Prompt saved.";
  } catch (error) {
    $("promptStatus").textContent = error.message;
  }
};

function tabState() {
  const key = contextKey();
  if (!key) return null;
  if (!applicationTabs.has(key)) {
    applicationTabs.set(key, {
      fields: [],
      navigation: 0,
      fieldStatus: "Open a job application to get started.",
      busy: false,
      chat: { messages: [], pending: false, text: "", files: [], status: "" }
    });
  }
  return applicationTabs.get(key);
}

function activeState(state) {
  const key = contextKey();
  return key && applicationTabs.get(key) === state;
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function reviewField(field, state) {
  const card = element("div");
  card.className = "field-answer";
  if (field.manual) {
    card.append(element("strong", field.question));
    if (field.details) card.append(element("p", field.details));
    const reveal = element("button", "Find on page");
    reveal.type = "button";
    reveal.className = "secondary";
    reveal.disabled = state.busy;
    reveal.onclick = () =>
      fieldRequest(async (current, id) => {
        const result = await chrome.scripting.executeScript({
          target: { tabId: id, documentIds: [field.documentId] },
          func: applicationFields,
          args: ["reveal", [{ id: field.id }]]
        });
        if (!result.some(({ result: found }) => found))
          current.fieldStatus = "The field moved or changed. Scan the application again.";
      });
    const status = element("p", "Complete this field on the application page.");
    status.className = "hint question-details";
    card.append(status, reveal);
    return card;
  }
  const check = element("input");
  check.type = "checkbox";
  check.checked = field.selected;
  check.disabled = state.busy || field.filled;
  const selection = element("label");
  selection.className = "field-selection";
  selection.append(check, field.filled ? "Filled on page" : "Include");
  check.setAttribute("aria-label", "Include " + field.question);
  const label = element("label", field.question);
  label.htmlFor = "answer-" + field.id;
  const control = element(field.options ? "select" : "textarea");
  control.id = label.htmlFor;
  if (field.options) {
    control.add(new Option("Choose an answer", ""));
    for (const choice of field.options) control.add(new Option(choice));
  } else {
    control.rows = 2;
    control.maxLength = 10000;
    control.placeholder = "Enter an answer";
  }
  control.value = field.answer || "";
  control.disabled = state.busy || field.filled;
  control.oninput = () => {
    field.answer = control.value;
    updateFieldButtons(state);
  };
  check.onchange = () => {
    field.selected = check.checked;
    updateFieldButtons(state);
  };
  card.append(selection, label);
  if (field.details) {
    const details = element("p", field.details);
    details.className = "hint question-details";
    details.id = control.id + "-details";
    control.setAttribute("aria-describedby", details.id);
    card.append(details);
  }
  card.append(control);
  return card;
}

function updateFieldButtons(state) {
  const selected = state.fields.filter((field) => !field.manual && !field.filled && field.selected);
  const hasAnswers = selected.some((field) => field.answer?.trim());
  $("answerFields").hidden = !state.fields.some((field) => !field.manual && !field.filled);
  $("answerFields").disabled = state.busy || !selected.length;
  $("fillFields").hidden = !state.fields.some((field) => field.answer?.trim());
  $("fillFields").disabled = state.busy || !hasAnswers || !canFillApplication();
  $("fillGate").hidden = !hasAnswers || canFillApplication();
}

function renderApplication() {
  const state = tabState();
  if (!state) return;
  $("fieldStatus").textContent = state.fieldStatus;
  $("scan").disabled = state.busy;
  $("allowScanSite").hidden = !state.siteAccess;
  $("allowScanSite").disabled = state.busy;
  $("fieldAnswers").replaceChildren(...state.fields.map((field) => reviewField(field, state)));
  updateFieldButtons(state);
  renderChat(state.chat);
}

document.addEventListener("bigben-tab-ready", renderApplication);
document.addEventListener("rghs-gate", () => {
  const state = tabState();
  if (state) updateFieldButtons(state);
});
document.addEventListener("bigben-account-ready", loadPrompt);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.bigBenAccount) applicationTabs.clear();
});

chrome.tabs.onRemoved.addListener((id) => {
  for (const key of applicationTabs.keys()) {
    if (key.endsWith(":" + id)) applicationTabs.delete(key);
  }
});

chrome.tabs.onUpdated.addListener((id, change) => {
  if (!change.url && change.status !== "loading") return;
  for (const [key, state] of applicationTabs) {
    if (!key.endsWith(":" + id)) continue;
    state.navigation += 1;
    state.fields = [];
    state.siteAccess = null;
    state.fieldStatus = "Scan the current application page.";
    if (activeState(state) && activeScreen === "application") renderApplication();
  }
});

async function fieldRequest(run) {
  const state = tabState();
  if (!state || state.busy) return;
  state.busy = true;
  const navigation = state.navigation;
  try {
    await run(state, tabId);
  } catch (error) {
    if (state.navigation === navigation) state.fieldStatus = error.message;
  } finally {
    state.busy = false;
    if (activeState(state)) renderApplication();
  }
}

async function scanFields(state, id) {
  const navigation = state.navigation;
  const tab = await chrome.tabs.get(id);
  let url;
  try {
    url = new URL(tab.url);
  } catch {
    throw Error("Open a job application website to scan its fields.");
  }
  if (!/^https?:$/.test(url.protocol))
    throw Error("Open a job application website to scan its fields.");
  if (state.navigation !== navigation) return;
  state.fields = [];
  state.siteAccess = null;
  state.fieldStatus = "Scanning this page…";
  if (activeState(state)) renderApplication();
  const script = { func: applicationFields, args: ["scan"] };
  let results;
  try {
    results = await chrome.scripting.executeScript({
      ...script,
      target: { tabId: id, allFrames: true }
    });
  } catch {
    try {
      results = await chrome.scripting.executeScript({ ...script, target: { tabId: id } });
    } catch {
      if (state.navigation !== navigation) return;
      const origin = url.protocol + "//" + url.hostname + "/*";
      const permitted = await chrome.permissions.contains({ origins: [origin] });
      if (state.navigation !== navigation) return;
      if (permitted) {
        throw Error(
          "Chrome blocked access to this application page. Try reloading the page and scanning again."
        );
      }
      state.siteAccess = origin;
      state.fieldStatus = "Allow Big Ben to read and fill fields on " + url.hostname + ".";
      return;
    }
  }
  if (state.navigation !== navigation) return;
  state.fields = results
    .flatMap(({ documentId, result }) =>
      (result || []).map((field) => ({ ...field, documentId, selected: !field.manual }))
    )
    .slice(0, questionLimit);
  state.fieldStatus = state.fields.length
    ? state.fields.length + " required fields found. Uncheck any you don’t want to send to GPT."
    : "No supported empty required fields found. Open the application form or paste the question into Chat.";
}

$("scan").onclick = () => fieldRequest(scanFields);
$("allowScanSite").onclick = () => {
  const state = tabState();
  if (!state?.siteAccess || state.busy) return;
  const request = chrome.permissions.request({ origins: [state.siteAccess] });
  return fieldRequest(async (current, id) => {
    const navigation = current.navigation;
    const granted = await request;
    if (!activeState(current) || current.navigation !== navigation) return;
    if (granted) await scanFields(current, id);
    else current.fieldStatus = "Site access was declined. Allow access to scan this page.";
  });
};

$("answerFields").onclick = () =>
  fieldRequest(async (state) => {
    if (!connected) throw Error("Connect the local generator in Settings.");
    const key = contextKey();
    const prompt = await getPrompt();
    if (applicationTabs.get(key) !== state) return;
    if (!prompt) throw Error("Save your application prompt in Settings first.");
    const fields = state.fields.filter((field) => field.selected && !field.manual && !field.filled);
    if (!fields.length) return;
    state.fieldStatus = "Drafting answers…";
    if (activeState(state)) renderApplication();
    const response = await appRequest("/answers", {
      prompt,
      questions: fields.map(({ id, question, details, options }) => ({
        id,
        question: details ? (question + "\n" + details).slice(0, 1500) : question,
        options
      }))
    });
    const answers = new Map(response.answers.map(({ id, answer }) => [id, answer]));
    for (const field of state.fields) {
      if (!fields.includes(field)) continue;
      const answer = answers.get(field.id);
      const choice = field.options?.find(
        (option) => option.toLowerCase() === answer?.toLowerCase()
      );
      if (choice || (!field.options && answer)) field.answer = choice || answer;
    }
    if (state.fields.some((field) => fields.includes(field))) {
      state.fieldStatus = "GPT answers are in the form below. Edit them before filling the page.";
    }
  });

$("fillFields").onclick = () =>
  fieldRequest(async (state, id) => {
    const navigation = state.navigation;
    if (!canFillApplication()) return;
    const groups = new Map();
    for (const field of state.fields) {
      if (field.manual || !field.selected || field.filled || !field.answer?.trim()) continue;
      if (!groups.has(field.documentId)) groups.set(field.documentId, []);
      groups.get(field.documentId).push({ id: field.id, answer: field.answer });
    }
    const results = await Promise.allSettled(
      Array.from(groups, ([documentId, answers]) =>
        chrome.scripting.executeScript({
          target: { tabId: id, documentIds: [documentId] },
          func: applicationFields,
          args: ["fill", answers]
        })
      )
    );
    if (state.navigation !== navigation) return;
    const filled = new Set(
      results.flatMap((result) =>
        result.status === "fulfilled"
          ? result.value.flatMap(({ result: fields }) =>
              fields.filter((field) => field.filled).map((field) => field.id)
            )
          : []
      )
    );
    for (const field of state.fields) {
      if (filled.has(field.id)) field.filled = true;
    }
    const requested = Array.from(groups.values()).reduce(
      (count, fields) => count + fields.length,
      0
    );
    state.fieldStatus =
      filled.size +
      " fields filled." +
      (requested > filled.size
        ? " Some fields changed or did not accept the answer. Check the page or scan again."
        : "");
  });

async function appRequest(path, body) {
  return (
    await api("/api/application" + path, {
      method: "POST",
      body: JSON.stringify(body)
    })
  ).json();
}

const chatMarkdown = globalThis.markdownit({ html: false });
const validateMarkdownLink = chatMarkdown.validateLink.bind(chatMarkdown);
chatMarkdown.validateLink = (url) =>
  /^(https?:\/\/|mailto:)/i.test(url) && validateMarkdownLink(url);
chatMarkdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  tokens[index].attrSet("target", "_blank");
  tokens[index].attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, index, options);
};
chatMarkdown.renderer.rules.image = (tokens, index) =>
  chatMarkdown.utils.escapeHtml(tokens[index].content);
chatMarkdown.renderer.rules.table_open = () => '<div class="chat-table"><table>';
chatMarkdown.renderer.rules.table_close = () => "</table></div>";

function renderChatMessage(message) {
  const card = element("article");
  card.className = message.role === "assistant" ? "chat-assistant" : "chat-user";
  const author = element("strong", message.role === "assistant" ? "GPT" : "You");
  author.className = "chat-author";
  card.append(author);
  if (message.text && message.role === "assistant") {
    const body = element("div");
    body.className = "chat-markdown";
    // The bundled renderer escapes raw HTML and only creates allowed links.
    body.innerHTML = chatMarkdown.render(message.text);
    card.append(body);
  } else if (message.text) {
    const body = element("p", message.text);
    body.className = "chat-plain";
    card.append(body);
  }
  for (const file of message.files || []) {
    const attachment = element("p", "📎 " + file.name);
    attachment.className = "chat-plain";
    card.append(attachment);
  }
  return card;
}

function renderChat(chat) {
  if (visibleChat !== chat) {
    visibleChat = chat;
    $("chatFiles").value = "";
  }
  $("chatText").value = chat.text;
  const items = [...chat.messages, ...(chat.sending ? [chat.sending] : [])];
  $("chatMessages").replaceChildren(...items.map(renderChatMessage));
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
  renderAttachments(chat);
  updateSendButton(chat);
  $("clearChat").disabled = chat.pending;
  $("chatText").disabled = chat.pending;
  $("chatFiles").disabled = chat.pending;
  $("attachChatFiles").disabled = chat.pending;
  $("chatStatus").textContent = chat.status;
}

function updateSendButton(chat) {
  $("sendChat").disabled = chat.pending || (!chat.text.trim() && !chat.files.length);
}

function renderAttachments(chat) {
  for (const url of attachmentUrls) URL.revokeObjectURL(url);
  attachmentUrls = [];
  const container = $("chatAttachments");
  container.hidden = !chat.files.length;
  container.replaceChildren(
    ...chat.files.map((file, index) => {
      const item = element("div");
      item.className = "chat-attachment";
      item.title = file.name;
      if (imageExtensions.test(file.name)) {
        const preview = element("img");
        const url = URL.createObjectURL(file);
        attachmentUrls.push(url);
        preview.src = url;
        preview.alt = file.name;
        item.append(preview);
      } else {
        item.append(element("span", file.name));
      }
      const remove = element("button", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove " + file.name);
      remove.disabled = chat.pending;
      remove.onclick = () => {
        chat.files.splice(index, 1);
        chat.status = "";
        renderChat(chat);
      };
      item.append(remove);
      return item;
    })
  );
}

function addChatFiles(incoming) {
  const chat = tabState()?.chat;
  if (!chat || chat.pending || !incoming.length) return;
  const errors = new Set();
  for (const file of incoming) {
    if (!chatExtensions.test(file.name)) {
      errors.add("Choose an image, PDF, text, or Word document.");
    } else if (!file.size || file.size > maxFileBytes) {
      errors.add("Each attachment must be non-empty and at most 5 MB.");
    } else if (chat.files.length === 3) {
      errors.add("You can attach up to three files per message.");
    } else {
      chat.files.push(file);
    }
  }
  chat.status = [...errors].join(" ");
  renderChat(chat);
}

$("chatText").oninput = () => {
  const chat = tabState()?.chat;
  if (!chat) return;
  chat.text = $("chatText").value;
  updateSendButton(chat);
};
$("chatText").onkeydown = (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!$("sendChat").disabled) $("chatForm").requestSubmit();
};
$("attachChatFiles").onclick = () => $("chatFiles").click();
$("chatFiles").onchange = () => {
  addChatFiles(Array.from($("chatFiles").files));
  $("chatFiles").value = "";
};
$("chatForm").addEventListener("paste", (event) => {
  const clipboard = event.clipboardData;
  const files = Array.from(clipboard?.files || []);
  if (!files.length) {
    for (const item of clipboard?.items || []) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  if (!files.length) return;
  event.preventDefault();
  const images = files.map((file, index) => {
    const extension = clipboardImageTypes.get(file.type);
    return extension && !imageExtensions.test(file.name)
      ? new File([file], `screenshot-${index + 1}.${extension}`, { type: file.type })
      : file;
  });
  addChatFiles(images);
});
const composer = $("chatForm");
composer.addEventListener("dragover", (event) => {
  if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
  event.preventDefault();
  const chat = tabState()?.chat;
  event.dataTransfer.dropEffect = chat && !chat.pending ? "copy" : "none";
  if (chat && !chat.pending) composer.dataset.dragging = "true";
});
composer.addEventListener("dragleave", (event) => {
  if (!(event.relatedTarget instanceof Node) || !composer.contains(event.relatedTarget)) {
    delete composer.dataset.dragging;
  }
});
composer.addEventListener("drop", (event) => {
  delete composer.dataset.dragging;
  const files = Array.from(event.dataTransfer?.files || []);
  if (!files.length) return;
  event.preventDefault();
  addChatFiles(files);
});
$("clearChat").onclick = () => {
  const state = tabState();
  if (!state || state.chat.pending) return;
  state.chat = { messages: [], pending: false, text: "", files: [], status: "" };
  renderChat(state.chat);
};

function encodeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error("Could not read " + file.name + "."));
    reader.onload = () =>
      resolve({
        name: file.name,
        data: reader.result.split(",", 2)[1],
        size: file.size
      });
    reader.readAsDataURL(file);
  });
}

$("chatForm").onsubmit = async (event) => {
  event.preventDefault();
  const state = tabState();
  const chat = state?.chat;
  if (!chat || chat.pending || (!chat.text.trim() && !chat.files.length)) return;
  if (!connected) {
    chat.status = "Connect the local generator in Settings.";
    renderChat(chat);
    return;
  }
  const files = chat.files;
  if (files.length > 3 || files.some((file) => !file.size || file.size > maxFileBytes)) {
    chat.status = "Choose up to three non-empty attachments, each at most 5 MB.";
    renderChat(chat);
    return;
  }
  const history = chat.messages.slice(-18);
  const total = [...history.flatMap((message) => message.files || []), ...files].reduce(
    (size, file) => size + file.size,
    0
  );
  if (total > maxChatBytes) {
    chat.status = "Attachments exceed 10 MB for this chat. Start a new chat to send more.";
    renderChat(chat);
    return;
  }
  const key = contextKey();
  chat.pending = true;
  chat.status = "Waiting for GPT…";
  const text = chat.text.trim();
  renderChat(chat);
  try {
    const prompt = await getPrompt();
    if (applicationTabs.get(key) !== state) return;
    const attachments = await Promise.all(files.map(encodeFile));
    if (applicationTabs.get(key) !== state) return;
    chat.sending = { role: "user", text, files: attachments };
    if (activeState(state)) renderChat(chat);
    const result = await appRequest("/chat", { prompt, messages: [...history, chat.sending] });
    chat.messages = [...history, chat.sending, { role: "assistant", text: result.answer }];
    chat.text = "";
    chat.files = [];
    chat.status = "";
    if (activeState(state)) $("chatFiles").value = "";
  } catch (error) {
    chat.status = error.message;
  } finally {
    chat.pending = false;
    delete chat.sending;
    if (activeState(state)) renderChat(chat);
  }
};
