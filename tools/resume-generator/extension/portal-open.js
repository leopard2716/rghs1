(() => {
  if (globalThis.bigBenResumeBridge) return;
  globalThis.bigBenResumeBridge = true;
  function openBid(event) {
    if (!chrome.runtime?.id || !/^\/big-ben(?:\/|$)/.test(location.pathname)) return;
    if (event.defaultPrevented || event.altKey || !event.isTrusted) return;
    if (event.type === "click" ? event.button !== 0 : event.button !== 1) return;
    const link = event.target.closest?.("a[data-rghs-bid-id]");
    if (!link || !/^https?:\/\//i.test(link.href)) return;

    const background = (event.ctrlKey || event.metaKey || event.button === 1) && !event.shiftKey;
    event.preventDefault();
    function failed() {
      if (
        window.confirm(
          "Resume Generator could not load this record. Refresh Big Ben and retry, or select OK to open the job without its details."
        )
      )
        window.open(link.href, "_blank", "noopener,noreferrer");
    }
    chrome.runtime
      .sendMessage({
        type: "open-big-ben-bid",
        active: !background,
        bidId: link.dataset.rghsBidId,
        url: link.href
      })
      .then((response) => {
        if (!response?.ok) failed();
      })
      .catch(failed);
  }

  window.addEventListener("click", openBid, true);
  window.addEventListener("auxclick", openBid, true);

  window.addEventListener("message", async (event) => {
    if (
      !chrome.runtime?.id ||
      !/^\/big-ben(?:\/|$)/.test(location.pathname) ||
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
})();
