const PORTALS = new Set(["https://rghs1-web-prod.pages.dev", "https://rghs1-web-dev.pages.dev"]);
const API_ORIGINS = new Set([
  "https://rghs1-api-prod.rghs1.workers.dev",
  "https://rghs1-api-dev.rghs1.workers.dev"
]);
function localOrigin(key) {
  const match = /^(?:rghs\.([1-9]\d{0,4})\.)?[A-Za-z0-9_-]{43}$/.exec(key);
  if (!match || Number(match[1]) > 65535)
    throw Error("Paste the complete pairing key from the local Resume Generator.");
  return "http://127.0.0.1:" + (match[1] || "8765");
}
const pendingLaunches = new Map();
const tabKey = (tabId) => `jeg-tab-${tabId}`;

const HANDOFF_MS = 8000;
const portalClicks = new Map();
const newTabs = new Map();

function isBidsPage(raw) {
  const url = new URL(raw);
  return PORTALS.has(url.origin) && /^\/big-ben\/bids\/?$/.test(url.pathname);
}

function recordLaunch(tabId, sourceTabId) {
  if (pendingLaunches.has(tabId)) return;
  const launch = (async () => {
    if (sourceTabId !== undefined) {
      const source = await chrome.webNavigation.getFrame({ tabId: sourceTabId, frameId: 0 });
      if (!source || !isBidsPage(source.url)) return;
    }
    const key = tabKey(tabId);
    if (!(await chrome.storage.session.get(key))[key]) {
      await chrome.storage.session.set({ [key]: {} });
    }
    // Do not wait here: activation in the destination waits for this launch.
    chrome.tabs.sendMessage(tabId, { type: "JEG_PORTAL_TAB" }, { frameId: 0 }).catch(() => {});
  })()
    .catch(() => {})
    .finally(() => pendingLaunches.delete(tabId));
  pendingLaunches.set(tabId, launch);
}

function matchPortalClick(tabId, tab) {
  if (!tab.url) return;
  const key = JSON.stringify([tab.windowId, tab.url]);
  const clickedAt = portalClicks.get(key);
  if (
    clickedAt === undefined ||
    tab.createdAt < clickedAt ||
    tab.createdAt > clickedAt + HANDOFF_MS ||
    Date.now() - clickedAt > HANDOFF_MS
  )
    return;
  portalClicks.delete(key);
  newTabs.delete(tabId);
  recordLaunch(tabId);
}

function notePortalClick(message, sender) {
  if (
    sender.frameId !== 0 ||
    !sender.tab ||
    !isBidsPage(sender.url) ||
    typeof message.url !== "string" ||
    !/^https?:\/\//.test(message.url) ||
    message.url.length > 4000 ||
    !Number.isFinite(message.clickedAt) ||
    Math.abs(Date.now() - message.clickedAt) > HANDOFF_MS
  )
    return;
  const url = new URL(message.url).href;
  const key = JSON.stringify([sender.tab.windowId, url]);
  portalClicks.set(key, message.clickedAt);
  setTimeout(() => {
    if (portalClicks.get(key) === message.clickedAt) portalClicks.delete(key);
  }, HANDOFF_MS);
  for (const [tabId, tab] of newTabs) matchPortalClick(tabId, tab);
}

chrome.webNavigation.onCreatedNavigationTarget.addListener((event) => {
  if (event.sourceFrameId === 0 && /^https?:\/\//.test(event.url)) {
    recordLaunch(event.tabId, event.sourceTabId);
  }
});
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.openerTabId !== undefined) recordLaunch(tab.id, tab.openerTabId);
  newTabs.set(tab.id, { windowId: tab.windowId, createdAt: Date.now() });
  setTimeout(() => newTabs.delete(tab.id), HANDOFF_MS);
});
chrome.webNavigation.onBeforeNavigate.addListener(({ tabId, frameId, url }) => {
  const tab = newTabs.get(tabId);
  if (!tab || tab.url || frameId !== 0 || !/^https?:\/\//.test(url)) return;
  // Older Resume Generator builds create a blank tab and then navigate it.
  // Match only its first web URL against a recent trusted portal click.
  tab.url = new URL(url).href;
  matchPortalClick(tabId, tab);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  newTabs.delete(tabId);
  chrome.storage.session.remove(tabKey(tabId)).catch(() => {});
});

async function getLaunch(sender) {
  const tabId = sender.tab.id;
  await pendingLaunches.get(tabId);
  const key = tabKey(tabId);
  const launch = (await chrome.storage.session.get(key))[key];
  if (!launch) return null;

  // Bind after redirects, when the first content script reports its document.
  if (!launch.documentId || launch.documentId !== sender.documentId) {
    if (launch.documentId && launch.url !== sender.url) return null;
    const updated = { documentId: sender.documentId, url: sender.url };
    await chrome.storage.session.set({ [key]: updated });
    return updated;
  }
  return launch;
}

async function startSignIn() {
  const request = crypto.randomUUID();
  const origin = [...PORTALS][0];
  const tab = await chrome.tabs.create({ active: false });
  await chrome.storage.session.set({ pendingSignIn: { request, tabId: tab.id, origin } });
  await chrome.tabs.update(tab.id, {
    url: `${origin}/big-ben/dashboard?job-eligibility=${request}`,
    active: true
  });
  return { started: true };
}

async function finishSignIn(message, sender) {
  const { pendingSignIn } = await chrome.storage.session.get("pendingSignIn");
  if (
    sender.frameId !== 0 ||
    !pendingSignIn ||
    sender.tab?.id !== pendingSignIn.tabId ||
    pendingSignIn.request !== message.request ||
    !/^[\w-]{32,512}$/.test(message.code || "")
  ) {
    throw new Error("Start a new sign-in from the Job Eligibility Guard toolbar.");
  }
  const frame = await chrome.webNavigation.getFrame({ tabId: sender.tab.id, frameId: 0 });
  const url = new URL(frame.url);
  if (
    url.origin !== pendingSignIn.origin ||
    url.pathname !== "/big-ben/dashboard" ||
    url.searchParams.get("job-eligibility") !== pendingSignIn.request
  ) {
    throw new Error("BigBen did not return to the expected sign-in page.");
  }
  const origin =
    url.hostname === "rghs1-web-dev.pages.dev" ? [...API_ORIGINS][1] : [...API_ORIGINS][0];
  const response = await fetch(origin + "/v1/workspaces/big-ben/apply-assistant/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: message.code, expiresInHours: 24 }),
    redirect: "error",
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json();
  if (
    !response.ok ||
    typeof data.token !== "string" ||
    !Number.isFinite(Date.parse(data.expiresAt))
  ) {
    throw new Error("BigBen could not complete sign-in. Try Continue again.");
  }
  const current = (await chrome.storage.session.get("pendingSignIn")).pendingSignIn;
  if (current?.request !== pendingSignIn.request)
    throw new Error("Continue in the newest sign-in tab.");
  await chrome.storage.session.set({
    connection: { origin, token: data.token, expiresAt: Date.parse(data.expiresAt) }
  });
  await chrome.storage.session.remove("pendingSignIn");
  await chrome.tabs.update(sender.tab.id, { url: url.origin + "/big-ben/bids" });
  return { authorized: true };
}

async function localRequest(pairing, path, input) {
  if (!pairing)
    throw new Error("Pair Eligibility Guard with the local Resume Generator from the toolbar.");
  const origin = localOrigin(pairing);
  let response;
  try {
    response = await fetch(origin + path, {
      method: input ? "POST" : "GET",
      headers: { authorization: `Bearer ${pairing}`, "content-type": "application/json" },
      body: input ? JSON.stringify(input) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    throw new Error("Could not reach the local Resume Generator. Start it and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      const current = (await chrome.storage.session.get("localPairing")).localPairing;
      if (current === pairing) await chrome.storage.session.remove("localPairing");
      throw new Error(
        "The local pairing key changed. Pair again from the Eligibility Guard toolbar."
      );
    }
    throw new Error(data.error || "The local eligibility check failed.");
  }
  return data;
}

async function framesFor(tabId) {
  const frames = await chrome.webNavigation.getAllFrames({ tabId });
  return (frames || []).filter((frame) => frame.frameId !== 0);
}

async function handle(message, sender) {
  if (message.type === "JEG_FINISH_SIGN_IN") return finishSignIn(message, sender);
  if (message.type === "JEG_PORTAL_CLICK") return notePortalClick(message, sender);
  const { connection: saved, localPairing } = await chrome.storage.session.get([
    "connection",
    "localPairing"
  ]);
  const connection = saved?.expiresAt > Date.now() ? saved : null;
  if (sender.url === chrome.runtime.getURL("popup.html")) {
    if (message.type === "JEG_CONNECTION") {
      return { authorized: Boolean(connection), paired: Boolean(localPairing) };
    }
    if (message.type === "JEG_PAIR_LOCAL") {
      if (typeof message.key !== "string") {
        throw new Error("Paste the local pairing key shown by the Resume Generator.");
      }
      const health = await localRequest(message.key, "/api/health");
      if (health.jobEligibility !== true)
        throw new Error("Update and restart the local Resume Generator.");
      if (health.ai !== "chatgpt")
        throw new Error("Start the local Resume Generator in ChatGPT mode.");
      await chrome.storage.session.set({ localPairing: message.key });
      return { paired: true };
    }
    if (message.type === "JEG_DISCONNECT") {
      await chrome.storage.session.remove("connection");
      return { authorized: false };
    }
    if (message.type === "JEG_CONNECT") return startSignIn();
  }
  if (!sender.tab || sender.frameId !== 0 || !/^https?:\/\//.test(sender.url)) return;
  const tabId = sender.tab.id;
  if (!(await getLaunch(sender))) return { active: false };
  if (message.type === "JEG_ACTIVATE") return { active: true, authorized: Boolean(connection) };
  if (message.type === "JEG_FRAMES") {
    if (!connection) return [];
    const frames = await framesFor(tabId);
    return Promise.all(
      frames
        .slice(0, 24)
        .map(({ frameId }) =>
          chrome.tabs
            .sendMessage(tabId, { type: "JEG_EXTRACT_FRAME" }, { frameId })
            .catch(() => null)
        )
    );
  }
  if (message.type === "JEG_CHECK" || message.type === "JEG_CHECK_STATUS") {
    if (!connection) throw new Error("Authorize with BigBen from the toolbar first.");
    if (message.type === "JEG_CHECK_STATUS") {
      if (typeof message.id !== "string" || !/^[a-f0-9-]{36}$/.test(message.id)) {
        throw new Error("Invalid eligibility check ID.");
      }
      return await localRequest(localPairing, "/api/job-eligibility/" + message.id);
    }
    const { targetState } = await chrome.storage.sync.get({ targetState: "TX" });
    return await localRequest(localPairing, "/api/job-eligibility", {
      state: targetState,
      title: message.title,
      text: message.text
    });
  }
  if (message.type === "JEG_OVERLAY_FRAMES") {
    const frames = await framesFor(tabId);
    await Promise.all(
      frames.map(({ frameId }) =>
        chrome.tabs
          .sendMessage(
            tabId,
            { type: "JEG_OVERLAY", enabled: message.enabled === true },
            { frameId }
          )
          .catch(() => {})
      )
    );
    return {};
  }
  if (message.type === "JEG_NAVIGATE_FRAME") {
    for (const { frameId } of await framesFor(tabId)) {
      const result = await chrome.tabs
        .sendMessage(
          tabId,
          {
            type: "JEG_FIND_FRAME_EVIDENCE",
            evidence: String(message.evidence || "").slice(0, 220)
          },
          { frameId }
        )
        .catch(() => null);
      if (result?.found) return result;
    }
    return { found: false };
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message?.type?.startsWith("JEG_")) return;
  handle(message, sender).then(reply, (error) =>
    reply({ error: error.message || "The eligibility request failed." })
  );
  return true;
});
