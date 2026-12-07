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
      bid: {
        bidId: link.dataset.rghsBidId,
        url: link.getAttribute("href"),
        company: link.dataset.rghsCompany,
        title: link.dataset.rghsTitle,
        profile: link.dataset.rghsProfile,
        canDeleteOpened: link.dataset.rghsCanDelete === "true"
      }
    })
    .then((response) => {
      if (!response?.ok) window.open(link.href, "_blank", "noopener,noreferrer");
    })
    .catch(() => window.open(link.href, "_blank", "noopener,noreferrer"));
}

document.addEventListener("click", openBid, true);
document.addEventListener("auxclick", openBid, true);
