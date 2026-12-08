chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

const portalOrigin = "https://rghs1-web-prod.pages.dev";
const profiles = ["Frank", "Leo", "Liam", "Noah"];

async function openBid(message, sender) {
  const source = new URL(sender.url);
  const { bidId, url, company, title, profile, canDeleteOpened } = message.bid;
  const destination = new URL(url);
  if (
    sender.frameId !== 0 ||
    !sender.tab?.id ||
    source.origin !== portalOrigin ||
    !source.pathname.startsWith("/big-ben/") ||
    !/^https?:$/.test(destination.protocol) ||
    destination.username ||
    destination.password ||
    url.length > 4000 ||
    typeof company !== "string" ||
    typeof title !== "string" ||
    !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(bidId)
  )
    return false;

  const tab = await chrome.tabs.create({ windowId: sender.tab.windowId, active: false });
  const key = "tab:" + tab.id;
  try {
    await chrome.storage.session.set({
      [key]: {
        bidId,
        url,
        company,
        title,
        originalCompany: company,
        originalTitle: title,
        profile:
          profiles.find((name) => name.toLowerCase() === profile?.trim().toLowerCase()) || "",
        canDeleteOpened: canDeleteOpened === true
      }
    });
    await chrome.tabs.update(tab.id, { url: destination.href, active: message.active === true });
    return true;
  } catch (error) {
    await chrome.tabs.remove(tab.id).catch(() => {});
    return false;
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "open-big-ben-bid") return;
  openBid(message, sender).then(
    (ok) => reply({ ok }),
    () => reply({ ok: false })
  );
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove("tab:" + tabId));
