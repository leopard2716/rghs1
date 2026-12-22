const $ = (id) => document.getElementById(id);
function localOrigin(key) {
  const match = /^(?:rghs\.([1-9]\d{0,4})\.)?[A-Za-z0-9_-]{43}$/.exec(key);
  if (!match || Number(match[1]) > 65535)
    throw Error("Paste the complete pairing key from the local Resume Generator.");
  return "http://127.0.0.1:" + (match[1] || "8765");
}
const fields = ["profile", "company", "title", "url", "jd"];
const bidUpdates = new Set();
const portalApi = "https://rghs1-api-prod.rghs1.workers.dev";
const profiles = Array.from($("profile").options, (option) => option.value).filter(Boolean);
for (const profile of profiles) $("defaultProfile").add(new Option(profile));
let account = null;
let defaultProfile = "";
let locked = true;
let tabId = null,
  draft = {},
  token = "",
  connected = false,
  canAttach = false,
  deletionTarget = null,
  epoch = 0;
async function api(path, options = {}, key = token) {
  const r = await fetch(localOrigin(key) + path, {
    ...options,
    redirect: "error",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    if (key === token && r.status === 401 && path !== "/api/health") {
      connected = false;
      updateIndicator("connectionIcon", false, "Local generator · Disconnected");
      $("connection").textContent = "Reconnect using the current local pairing key.";
      renderBidActions();
    }
    throw Error(e.error || `HTTP ${r.status}`);
  }
  return r;
}
async function save() {
  if (locked || tabId === null) return;
  await chrome.storage.session.set({ ["tab:" + tabId]: { ...draft } });
}
function formState() {
  for (const k of fields) draft[k] = $(k).value;
}
function portalPackage() {
  if (!account?.token) throw Error("Sign in to Big Ben again.");
  return (
    "rghs1-apply." +
    btoa(JSON.stringify({ token: account.token, apiBaseUrl: portalApi }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "")
  );
}

let checkSequence = 0,
  checking = false,
  applicable = false,
  expiryTimer;
function invalidate() {
  ++checkSequence;
  checking = false;
  applicable = false;
  $("eligibility").replaceChildren();
  $("eligibility").removeAttribute("data-state");
}
function canFillApplication() {
  return (
    !locked &&
    !draft.deletedBid &&
    !draft.appliedAt &&
    (!!draft.bidId || (canAttach && draft.deadline * 1000 > Date.now()))
  );
}
function renderGate() {
  document.dispatchEvent(new Event("rghs-gate"));
  const frozen = locked || !!draft.job || !!draft.pending;
  const manual = !draft.bidId;
  $("checkEligibility").hidden = !manual || !!draft.job;
  $("checkEligibility").disabled =
    frozen ||
    !connected ||
    checking ||
    !["profile", "company", "title", "url"].every((k) => $(k).value.trim());
  for (const k of ["company", "title"]) $(k).disabled = frozen;
  $("profile").disabled = frozen || !manual;
  $("jd").disabled = frozen || (manual && !applicable);
  $("generate").disabled =
    $("jd").disabled ||
    !$("jd").value.trim() ||
    !connected ||
    bidUpdates.has(tabId) ||
    !!draft.deletedBid;
  $("attach").textContent = manual ? "Confirm application and save bid" : "Attach reviewed resume";
  clearTimeout(expiryTimer);
  if (manual && draft.job && draft.deadline && !draft.appliedAt) {
    const remaining = draft.deadline * 1000 - Date.now();
    $("eligibility").textContent =
      remaining > 0
        ? "Reserved until " + new Date(draft.deadline * 1000).toLocaleTimeString()
        : "Reservation expired. Recheck before applying.";
    if (remaining > 0) expiryTimer = setTimeout(renderGate, remaining + 50);
    else if (canAttach) {
      $("checkEligibility").hidden = false;
      $("checkEligibility").disabled = checking || !connected;
      $("download").disabled = true;
      $("attach").disabled = true;
    }
  }
}
$("checkEligibility").onclick = async () => {
  if ($("checkEligibility").disabled) return;
  invalidate();
  const seq = checkSequence,
    message = $("eligibility");
  checking = true;
  formState();
  draft.idem ??= crypto.randomUUID();
  const path = draft.job ? "/api/jobs/" + draft.job + "/renew" : "/api/eligibility";
  const { profile, company, title, url, idem } = draft;
  renderGate();
  $("status").textContent = "";
  message.textContent = "Checking RGHS…";
  try {
    const result = await (
      await api(path, {
        method: "POST",
        body: JSON.stringify({ profile, company, title, url, idem, package: portalPackage() })
      })
    ).json();
    if (seq !== checkSequence) return;
    if (draft.job) {
      draft.deadline = result.deadline;
      $("download").disabled = false;
      await save();
      return;
    }
    applicable = result.status === "applicable";
    message.dataset.state = applicable ? "allowed" : "blocked";
    message.textContent =
      {
        applicable: "Applicable. Enter the job description.",
        duplicated: "Duplicate bid. Check the earlier record.",
        possible_repeat: "Possible repeat. Review the earlier application.",
        blacklisted: "Blacklisted by RGHS.",
        reserved: "Another application is reserved for this profile.",
        invalid_company: "Enter the actual company name.",
        invalid_url: "Open a specific job posting."
      }[result.status] || "Eligibility could not be verified.";
    if (result.match?.id) {
      const link = document.createElement("a");
      link.href =
        "https://rghs1-web-prod.pages.dev/big-ben/bids?bidId=" +
        encodeURIComponent(result.match.id);
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent =
        result.match.jobTitle +
        (result.match.appliedAt
          ? " · " + new Date(result.match.appliedAt).toLocaleDateString()
          : " · Pending");
      message.append(" ", link);
    }
  } catch (e) {
    if (seq === checkSequence) {
      message.textContent = "";
      $("status").textContent = e.message;
    }
  } finally {
    if (seq === checkSequence) {
      checking = false;
      renderBidActions();
      if (applicable) $("jd").focus();
    }
  }
};
function display() {
  invalidate();
  $("download").disabled = false;
  canAttach = false;
  deletionTarget = null;
  $("confirmDelete").close();
  $("bidIdField").hidden = !draft.bidId;
  $("bidId").value = draft.bidId || "";
  for (const k of fields)
    $(k).value = draft[k] ?? (k === "profile" && !locked ? defaultProfile : "");
  renderBidActions();
  $("download").hidden = true;
  $("retry").hidden = true;
  $("reset").hidden = !draft.job;
  $("status").textContent = draft.job ? "Checking generation…" : "";
}
function updateIndicator(id, active, label) {
  const button = $(id);
  button.dataset.connected = String(active);
  button.title = label;
  button.setAttribute("aria-label", label);
}

function lock(message = "") {
  locked = true;
  draft = {};
  $("workspace").hidden = true;
  $("locked").textContent = message;
  $("applicationLocked").textContent = message;
  $("applicationWorkspace").hidden = true;
  display();
}

async function load() {
  const seq = ++epoch;
  lock();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || seq !== epoch) return;
  const key = "tab:" + tab.id;
  const stored = await chrome.storage.session.get([key, "bigBenAccount"]);
  if (seq !== epoch) return;
  tabId = tab.id;
  const candidate = stored.bigBenAccount;
  account = candidate && Date.parse(candidate.expiresAt) > Date.now() ? candidate : null;
  updateIndicator(
    "accountIcon",
    !!account,
    account ? "Big Ben · " + (account.displayName || "Signed in") : "Big Ben · Sign in"
  );
  $("defaultProfile").disabled = !account;
  document.dispatchEvent(new Event("bigben-account-ready"));
  $("signIn").hidden = !!account;
  $("signOut").hidden = !account;
  $("account").textContent = account
    ? "Signed in to Big Ben" + (account.displayName ? " as " + account.displayName : "")
    : "";
  if (!account) {
    lock("Sign in with your tracking portal account to use the extension.");
    return;
  }
  const preference = "defaultProfile:" + account.memberId;
  const saved = (await chrome.storage.local.get(preference))[preference];
  if (seq !== epoch) return;
  defaultProfile = profiles.includes(saved) ? saved : "";
  $("defaultProfile").value = defaultProfile;

  const previous = stored[key] || {};
  let next = previous.memberId === account.memberId ? previous : {};
  if (previous.portalBidId) {
    try {
      const response = await fetch(
        portalApi + "/v1/workspaces/big-ben/apply-assistant/opened-bid/" + previous.portalBidId,
        { headers: { Authorization: "Bearer " + account.token }, cache: "no-store" }
      );
      if (seq !== epoch) return;
      if (response.status === 401) {
        await chrome.storage.session.remove("bigBenAccount");
        return;
      }
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw Error(error.error || "Big Ben could not verify this record.");
      }
      const bid = await response.json();
      if (seq !== epoch) return;
      const profile = profiles.find(
        (name) => name.toLowerCase() === bid.profile.trim().toLowerCase()
      );
      if (!profile) throw Error("The assigned profile is unavailable in Resume Generator.");
      if (new URL(bid.url).href !== previous.portalUrl)
        throw Error("The posting URL changed. Reopen the record in Big Ben.");
      if (next.bidId !== bid.bidId || next.profile !== profile) {
        next = {
          portalBidId: previous.portalBidId,
          portalUrl: previous.portalUrl,
          bidId: bid.bidId,
          url: bid.url,
          company: bid.company,
          title: bid.title,
          originalCompany: bid.company,
          originalTitle: bid.title,
          profile,
          jd: bid.jd
        };
      }
      next.canDeleteOpened = bid.canDeleteOpened;
    } catch (error) {
      if (seq === epoch) lock(error.message);
      return;
    }
  }
  if (!next.bidId && !next.job && next.url !== tab.url) next = {};
  draft = { ...next, memberId: account.memberId };
  if (draft.pending && !draft.job) draft.pending = false;
  if (!draft.bidId && !draft.job && !draft.pending && /^https?:/.test(tab.url || ""))
    draft.url = tab.url;
  locked = false;
  $("workspace").hidden = false;
  $("locked").textContent = "";
  $("applicationLocked").textContent = "";
  $("applicationWorkspace").hidden = false;
  display();
  document.dispatchEvent(new Event("bigben-tab-ready"));
  if (draft.job && connected) poll(seq, draft.job);
}
async function poll(seq, id) {
  while (seq === epoch && draft.job === id && connected) {
    try {
      const j = await (await api("/api/jobs/" + id)).json();
      if (seq !== epoch) return;
      $("status").textContent = j.status + (j.error ? " — " + j.error : "");
      if (j.status === "denied") {
        $("status").textContent = "Ineligible — denied by this profile’s eligibility rules.";
        $("download").hidden = true;
        if (!draft.bidId) $("status").textContent += " Nothing was saved to Big Ben.";
        renderBidActions();
        $("retry").hidden = true;
        return;
      }
      if (j.status === "completed") {
        $("download").hidden = false;
        canAttach = j.canAttach;
        renderBidActions();
        return;
      }
      if (j.status === "failed") {
        $("retry").hidden = false;
        return;
      }
    } catch (e) {
      if (seq === epoch) $("status").textContent = e.message;
      return;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}
let pairingAttempt = 0;
async function connectLocal(event) {
  event?.preventDefault();
  const attempt = ++pairingAttempt;
  const key = $("key").value.trim();
  try {
    const h = await (await api("/api/health", { signal: AbortSignal.timeout(8000) }, key)).json();
    if (attempt !== pairingAttempt) return;
    if (h.mode !== "local") throw Error("Unexpected local generator response.");
    token = key;
    connected = true;
    await chrome.storage.session.set({ pairing: key });
    if (attempt !== pairingAttempt) return;
    $("key").value = "";
    $("connection").textContent =
      "Connected · " + h.ai + " · Port " + new URL(localOrigin(key)).port;
    updateIndicator("connectionIcon", true, "Local generator · " + h.ai);
  } catch (e) {
    if (attempt !== pairingAttempt) return;
    connected = false;
    updateIndicator("connectionIcon", false, "Local generator · Disconnected");
    $("connection").textContent = e.message;
  }
  await load();
}
$("connectionForm").onsubmit = connectLocal;
$("signIn").onclick = async () => {
  $("account").textContent = "Complete sign-in in the Big Ben tab.";
  $("signIn").disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: "start-big-ben-sign-in" });
    if (!result?.ok) throw Error("Could not open Big Ben sign-in.");
  } catch (error) {
    $("account").textContent = error.message;
  } finally {
    $("signIn").disabled = false;
  }
};
$("signOut").onclick = () => chrome.storage.session.remove(["bigBenAccount", "bigBenSignIn"]);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.bigBenAccount) load();
});

async function saveDefaultProfile(profile) {
  defaultProfile = profile;
  $("defaultProfile").value = profile;
  await chrome.storage.local.set({ ["defaultProfile:" + account.memberId]: profile });
}

$("defaultProfile").onchange = async () => {
  if (!account) return;
  const profile = $("defaultProfile").value;
  const savingPreference = saveDefaultProfile(profile);
  if (!locked && !draft.bidId && !draft.job && !draft.pending) {
    $("profile").value = profile;
    formState();
    delete draft.idem;
    invalidate();
    renderGate();
    await save();
  }
  await savingPreference;
};

for (const k of fields)
  $(k).addEventListener("input", () => {
    if (!locked && !draft.job && !draft.pending) {
      if (k === "profile" && draft.bidId) return;
      formState();
      if (k === "profile") void saveDefaultProfile(draft.profile);
      if (k !== "jd") {
        delete draft.idem;
        invalidate();
      }
      renderGate();
      save();
    }
  });
$("form").onsubmit = async (e) => {
  e.preventDefault();
  if (
    locked ||
    $("generate").disabled ||
    (!draft.bidId && !applicable) ||
    !$("profile").value ||
    !connected ||
    draft.job ||
    draft.pending ||
    draft.deletedBid ||
    bidUpdates.has(tabId)
  )
    return;
  formState();
  draft.idem = draft.idem || crypto.randomUUID();
  draft.pending = true;
  const seq = epoch,
    id = tabId,
    req = { ...draft };
  renderBidActions();
  const packed = portalPackage();
  await save();
  try {
    const j = await (
      await api("/api/jobs", { method: "POST", body: JSON.stringify({ ...req, package: packed }) })
    ).json();
    req.job = j.id;
    req.deadline = j.deadline;
    req.pending = false;
    await chrome.storage.session.set({ ["tab:" + id]: req });
    if (seq === epoch) {
      draft = req;
      display();
      poll(seq, j.id);
    }
  } catch (e) {
    req.pending = false;
    await chrome.storage.session.set({ ["tab:" + id]: req });
    if (seq === epoch) {
      draft = req;
      invalidate();
      $("status").textContent = e.message;
      renderBidActions();
    }
  }
};
$("download").onclick = async () => {
  if (locked) return;
  const job = draft.job;
  const profile = draft.profile;
  const sequence = epoch;
  try {
    const b = await (await api("/api/jobs/" + job + "/pdf")).blob();
    let receipt, exportError;
    try {
      receipt = await (await api("/api/jobs/" + job + "/export", { method: "POST" })).json();
    } catch (error) {
      exportError = error;
    }
    const u = URL.createObjectURL(b);
    const a = document.createElement("a");
    a.href = u;
    a.download = receipt?.filename || profile + " Resume.pdf";
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 10000);
    if (sequence === epoch && draft.job === job)
      $("status").textContent = exportError ? exportError.message : "Saved to " + receipt.path;
  } catch (e) {
    if (sequence === epoch && draft.job === job) $("status").textContent = e.message;
  }
};
$("retry").onclick = async () => {
  if (locked) return;
  try {
    const seq = epoch;
    const result = await (
      await api("/api/jobs/" + draft.job + "/retry", {
        method: "POST",
        body: JSON.stringify({ package: portalPackage() })
      })
    ).json();
    if (seq !== epoch) return;
    draft.deadline = result.deadline;
    void save();
    renderGate();
    $("retry").hidden = true;
    poll(epoch, draft.job);
  } catch (e) {
    $("status").textContent = e.message;
  }
};
$("reset").onclick = async () => {
  if (locked || bidUpdates.has(tabId)) return;
  if (!confirm("Start a new generation? Existing PDF remains saved locally.")) return;
  delete draft.attached;
  delete draft.appliedAt;
  if (!draft.bidId) draft = { profile: draft.profile, url: draft.url, memberId: draft.memberId };
  delete draft.job;
  delete draft.idem;
  delete draft.pending;
  await save();
  ++epoch;
  display();
};
chrome.tabs.onActivated.addListener(load);
chrome.tabs.onUpdated.addListener((id, change) => {
  if (!locked && id === tabId && change.url && !draft.bidId && !draft.job && !draft.pending) load();
});
(async () => {
  const s = await chrome.storage.session.get("pairing");
  if (s.pairing) {
    $("key").value = s.pairing;
    await connectLocal();
  } else await load();
})();

function canDeleteBid() {
  return !draft.deletedBid && !draft.appliedAt && draft.bidId && draft.canDeleteOpened;
}

function renderBidActions() {
  const busy = bidUpdates.has(tabId);
  const canDelete = canDeleteBid();
  $("attachment").hidden = !(canAttach || canDelete || draft.deletedBid);
  $("attach").hidden = !canAttach || !!draft.attached || !!draft.deletedBid;
  $("attach").disabled = busy;
  $("markApplied").hidden =
    !canAttach || !draft.attached || !!draft.appliedAt || !!draft.deletedBid;
  $("markApplied").disabled = busy;
  $("deleteDenied").hidden = !canDelete;
  $("deleteDenied").disabled = busy || !!draft.pending;
  $("reset").disabled = busy;
  renderGate();
  if (draft.deletedBid) {
    $("receipt").textContent = "Record deleted from Big Ben";
    return;
  }
  if (draft.appliedAt) $("eligibility").textContent = "";
  $("receipt").textContent = draft.appliedAt
    ? "Marked as applied in Big Ben"
    : draft.attached
      ? "Attached to Big Ben"
      : "";
}

async function updateBid(action) {
  const { job, attached, appliedAt, bidId, url } = draft;
  const originalTab = tabId;
  const marking = action === "mark-applied";
  const deleting = action === "delete";
  if (locked || !account || bidUpdates.has(originalTab) || draft.pending) return;
  if (
    deleting
      ? !canDeleteBid()
      : !canAttach || !job || appliedAt || draft.deletedBid || marking !== !!attached
  )
    return;
  if (!connected) {
    $("receipt").textContent = "Connect the local resume generator first.";
    return;
  }
  const portalKey = portalPackage();
  if (action === "attach") {
    const message = bidId
      ? `Attach the reviewed resume for ${draft.profile} to the pending bid for ${draft.company}?`
      : `Have you submitted ${draft.profile}’s application for ${draft.title} at ${draft.company}? This saves the reviewed resume and marks the bid applied.`;
    if (!confirm(message)) return;
  }

  bidUpdates.add(originalTab);
  renderBidActions();
  $("receipt").textContent = deleting
    ? "Deleting record…"
    : marking
      ? "Marking as applied…"
      : "Attaching resume…";
  let failure;
  try {
    const path = deleting ? "/api/opened-bid/delete" : "/api/jobs/" + job + "/" + action;
    const result = await (
      await api(path, {
        method: "POST",
        body: JSON.stringify({
          package: portalKey,
          ...(deleting ? { bidId, url } : { bidId: attached })
        })
      })
    ).json();
    const update = deleting
      ? { deletedBid: result.bidId }
      : marking
        ? { appliedAt: result.appliedAt }
        : { attached: result.bidId, appliedAt: result.appliedAt };
    const key = "tab:" + originalTab;
    const state = (await chrome.storage.session.get(key))[key];
    if (state && state.job === job && state.bidId === bidId)
      await chrome.storage.session.set({ [key]: { ...state, ...update } });
    if (tabId === originalTab && draft.job === job) Object.assign(draft, update);
  } catch (error) {
    failure = error.message;
  } finally {
    bidUpdates.delete(originalTab);
    if (tabId === originalTab && draft.job === job) {
      renderBidActions();
      if (failure) $("receipt").textContent = failure;
    }
  }
}

$("attach").onclick = () => updateBid("attach");
$("markApplied").onclick = () => updateBid("mark-applied");

$("deleteDenied").onclick = () => {
  if (locked) return;
  $("deleteDetails").textContent =
    `${draft.title} at ${draft.company}` +
    (draft.bidId ? ` · Big Ben job ID ${draft.bidId}` : ` · ${draft.profile}`);
  deletionTarget = { job: draft.job, tab: tabId };
  const dialog = $("confirmDelete");
  dialog.returnValue = "";
  dialog.showModal();
};
$("confirmDelete").addEventListener("close", (event) => {
  const target = deletionTarget;
  deletionTarget = null;
  if (event.target.returnValue === "delete" && target?.job === draft.job && target?.tab === tabId)
    updateBid("delete");
});
