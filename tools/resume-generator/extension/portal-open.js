function openBid(event) {
  if (event.defaultPrevented || event.altKey || !event.isTrusted) return;
  if (event.type === "click" ? event.button !== 0 : event.button !== 1) return;
  const link = event.target.closest?.("a[data-rghs-bid-id]");
  if (!link || !/^https?:\/\//i.test(link.href)) return;

  const background = (event.ctrlKey || event.metaKey || event.button === 1) && !event.shiftKey;
  event.preventDefault();
  chrome.runtime
    .sendMessage({
      type: "open-big-ben-bid",
      active: !background,
      bidId: link.dataset.rghsBidId,
      url: link.href
    })
    .then((response) => {
      if (!response?.ok) window.open(link.href, "_blank", "noopener,noreferrer");
    })
    .catch(() => window.open(link.href, "_blank", "noopener,noreferrer"));
}

document.addEventListener("click", openBid, true);
document.addEventListener("auxclick", openBid, true);

window.addEventListener("message", async (event) => {
  if (
    event.source !== window ||
    event.origin !== location.origin ||
    event.data?.type !== "rghs-resume-generator-code"
  )
    return;
  const result = await chrome.runtime
    .sendMessage({
      type: "finish-big-ben-sign-in",
      request: event.data.request,
      code: event.data.code
    })
    .catch(() => null);
  if (!result?.ok) {
    window.alert(
      result?.error ||
        "Could not sign in to Resume Generator. Reopen sign-in from the extension and try again."
    );
  }
});
