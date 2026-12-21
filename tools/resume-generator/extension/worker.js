chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

const portalOrigin = "https://rghs1-web-prod.pages.dev";
const apiOrigin = "https://rghs1-api-prod.rghs1.workers.dev";
const applyPath = "/v1/workspaces/big-ben/apply-assistant";
const bidIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const signInKey = "bigBenSignIn";

// Chrome does not inject new content scripts into tabs open during install or reload.
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: portalOrigin + "/*" });
  for (const tab of tabs) {
    if (tab.id == null || tab.discarded) continue;
    await chrome.scripting
      .executeScript({
        target: { tabId: tab.id },
        files: ["portal-open.js"]
      })
      .catch(() => {}); // Tab may have closed or navigated.
  }
});

async function openBid(message, sender) {
  const { bidId, url } = message;
  const destination = new URL(url);
  if (
    !/^https?:$/.test(destination.protocol) ||
    destination.username ||
    destination.password ||
    url.length > 4000 ||
    !bidIdPattern.test(bidId)
  )
    return false;

  const tab = await chrome.tabs.create({
    windowId: sender.tab.windowId,
    openerTabId: sender.tab.id,
    active: false
  });
  const key = "tab:" + tab.id;
  try {
    await chrome.storage.session.set({
      [key]: { portalBidId: bidId, portalUrl: destination.href }
    });
    await chrome.tabs.update(tab.id, { url: destination.href, active: message.active === true });
    return true;
  } catch {
    await chrome.tabs.remove(tab.id).catch(() => {});
    return false;
  }
}

async function startSignIn() {
  const request = crypto.randomUUID();
  const tab = await chrome.tabs.create({ active: false });
  await chrome.storage.session.set({ [signInKey]: { request, tabId: tab.id } });
  await chrome.tabs.update(tab.id, {
    url: portalOrigin + "/big-ben/dashboard?resume-generator=" + request,
    active: true
  });
  return true;
}

async function finishSignIn(message, tabId) {
  const pending = (await chrome.storage.session.get(signInKey))[signInKey];
  if (!pending || pending.request !== message.request || pending.tabId !== tabId) {
    return {
      ok: false,
      error: "This sign-in tab is no longer active. Start sign-in from the extension again."
    };
  }

  // The portal redirects within the same document after sign-in. Use the tab's
  // current URL, since the content script may have been injected on the login route.
  const tab = await chrome.tabs.get(tabId);
  const currentUrl = new URL(tab.url);
  if (
    currentUrl.origin !== portalOrigin ||
    currentUrl.pathname !== "/big-ben/dashboard" ||
    currentUrl.searchParams.get("resume-generator") !== pending.request
  ) {
    return {
      ok: false,
      error: "The portal did not return to the expected sign-in page. Start sign-in again."
    };
  }

  if (typeof message.code !== "string" || !/^[\w-]{32,512}$/.test(message.code)) {
    return { ok: false, error: "Big Ben returned an invalid sign-in code. Try Continue again." };
  }

  let response;
  try {
    response = await fetch(apiOrigin + applyPath + "/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: message.code, expiresInHours: 24 })
    });
  } catch {
    return {
      ok: false,
      error:
        "The extension could not reach the Big Ben API. Check your connection and try Continue again."
    };
  }

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const error =
      result?.code === "extension_connect_code_used"
        ? "Big Ben already used this sign-in code. Try Continue again."
        : result?.code === "extension_connect_code_invalid"
          ? "The Big Ben sign-in code expired. Try Continue again."
          : `Big Ben could not complete sign-in (HTTP ${response.status}). Try Continue again.`;
    return { ok: false, error };
  }

  const { token, memberId, expiresAt, displayName } = result ?? {};
  if (!token || !memberId || !Number.isFinite(Date.parse(expiresAt))) {
    return {
      ok: false,
      error: "Big Ben returned an incomplete sign-in response. Try Continue again."
    };
  }

  const current = (await chrome.storage.session.get(signInKey))[signInKey];
  if (current?.request !== pending.request) {
    return {
      ok: false,
      error: "A newer sign-in attempt was started. Continue in the newest sign-in tab."
    };
  }

  await chrome.storage.session.set({
    bigBenAccount: { token, memberId, expiresAt, displayName }
  });
  await chrome.storage.session.remove(signInKey);
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  let operation;
  if (
    message?.type === "start-big-ben-sign-in" &&
    sender.url === chrome.runtime.getURL("panel.html")
  ) {
    operation = startSignIn();
  } else {
    if (sender.frameId !== 0 || !sender.tab?.id || !sender.url) return;
    const source = new URL(sender.url);
    if (source.origin !== portalOrigin) return;
    if (message?.type === "finish-big-ben-sign-in") {
      finishSignIn(message, sender.tab.id).then(
        (result) => {
          reply(result);
          if (result.ok) void chrome.tabs.remove(sender.tab.id).catch(() => {});
        },
        () =>
          reply({ ok: false, error: "The extension could not save sign-in. Start sign-in again." })
      );
      return true;
    }
    if (message?.type === "open-big-ben-bid" && /^\/big-ben(?:\/|$)/.test(source.pathname))
      operation = openBid(message, sender);
  }
  if (!operation) return;
  operation.then(
    (ok) => reply({ ok }),
    () => reply({ ok: false })
  );
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove("tab:" + tabId));
