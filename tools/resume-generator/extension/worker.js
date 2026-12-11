chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

const portalOrigin = "https://rghs1-web-prod.pages.dev";
const apiOrigin = "https://rghs1-api-prod.rghs1.workers.dev";
const applyPath = "/v1/workspaces/big-ben/apply-assistant";
const bidIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const signInKey = "bigBenSignIn";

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

  const tab = await chrome.tabs.create({ windowId: sender.tab.windowId, active: false });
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
    url: portalOrigin + "/big-ben?resume-generator=" + request,
    active: true
  });
  return true;
}

async function finishSignIn(message, sender, source) {
  const pending = (await chrome.storage.session.get(signInKey))[signInKey];
  if (
    pending?.request !== message.request ||
    pending?.tabId !== sender.tab.id ||
    source.pathname !== "/big-ben/dashboard" ||
    source.searchParams.get("resume-generator") !== pending.request ||
    typeof message.code !== "string" ||
    !/^[\w-]{32,512}$/.test(message.code)
  )
    return false;

  try {
    const response = await fetch(apiOrigin + applyPath + "/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: message.code, expiresInHours: 24 })
    });
    if (!response.ok) return false;
    const { token, memberId, expiresAt, displayName } = await response.json();
    if (!token || !memberId || !Number.isFinite(Date.parse(expiresAt))) return false;
    const current = (await chrome.storage.session.get(signInKey))[signInKey];
    if (current?.request !== pending.request) return false;
    await chrome.storage.session.set({
      bigBenAccount: { token, memberId, expiresAt, displayName }
    });
    await chrome.storage.session.remove(signInKey);
    await chrome.tabs.remove(sender.tab.id).catch(() => {});
    return true;
  } catch {
    return false;
  }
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
    if (source.origin !== portalOrigin || !source.pathname.startsWith("/big-ben/")) return;
    if (message?.type === "open-big-ben-bid") operation = openBid(message, sender);
    if (message?.type === "finish-big-ben-sign-in")
      operation = finishSignIn(message, sender, source);
  }
  if (!operation) return;
  operation.then(
    (ok) => reply({ ok }),
    () => reply({ ok: false })
  );
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove("tab:" + tabId));
