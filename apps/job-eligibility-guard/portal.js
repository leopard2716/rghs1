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
