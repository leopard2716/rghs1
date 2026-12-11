window.addEventListener("message", async (event) => {
  if (
    event.source !== window ||
    event.origin !== location.origin ||
    event.data?.type !== "rghs-job-eligibility-code"
  )
    return;
  const result = await chrome.runtime
    .sendMessage({
      type: "JEG_FINISH_SIGN_IN",
      request: event.data.request,
      code: event.data.code
    })
    .catch(() => null);
  if (!result?.authorized) {
    window.alert(result?.error || "Start a new BigBen sign-in from Job Eligibility Guard.");
  }
});

function noteJobLink(event) {
  if (
    !event.isTrusted ||
    event.altKey ||
    (event.type === "click" ? event.button !== 0 : event.button !== 1)
  )
    return;
  const link = event.target.closest?.("a[data-rghs-bid-id], a[data-job-eligibility-link]");
  if (!link || !/^https?:\/\//.test(link.href)) return;
  chrome.runtime
    .sendMessage({
      type: "JEG_PORTAL_CLICK",
      url: link.href,
      clickedAt: Date.now()
    })
    .catch(() => {});
}

// Observe the click before Resume Generator's document handler opens its tab.
window.addEventListener("click", noteJobLink, true);
window.addEventListener("auxclick", noteJobLink, true);
