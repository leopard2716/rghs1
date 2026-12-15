const $ = (id) => document.getElementById(id),
  localBase = "http://127.0.0.1:8765";
let base = localBase;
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
  denied = false,
  canAttach = false,
  deletionTarget = null,
  epoch = 0;
async function api(path, options = {}, origin = base, key = token) {
  const r = await fetch(origin + path, {
    ...options,
    redirect: "error",
    credentials: "omit",
    headers: {
      Authorization: "Bearer " + key,
      ...(origin === localBase ? {} : { "ngrok-skip-browser-warning": "1" }),
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    if (r.status === 401 && path !== "/api/health") {
      connected = false;
      updateIndicator("connectionIcon", false, "Generator · Disconnected");
      $("connection").textContent = "Reconnect using the current pairing key.";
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
function display() {
  denied = false;
  canAttach = false;
  deletionTarget = null;
  $("confirmDelete").close();
  renderBidActions();
  $("bidIdField").hidden = !draft.bidId;
  $("bidId").value = draft.bidId || "";
  for (const k of fields)
    $(k).value = draft[k] ?? (k === "profile" && !locked ? defaultProfile : "");
  $("profile").disabled = !!draft.bidId || !!draft.job || !!draft.pending;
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
        denied = true;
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
async function connectGenerator(event, savedKey) {
  event?.preventDefault();
  const key = savedKey || $("key").value.trim();
  const address = $("backendUrl").value.trim();
  $("connect").disabled = true;
  try {
    const url = new URL(address || localBase);
    if (
      (url.origin !== localBase && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      throw Error("Enter an HTTPS origin without a path, or leave blank for local.");
    const permission = { origins: [url.protocol + "//" + url.hostname + "/*"] };
    if (
      url.origin !== localBase &&
      !(await (event
        ? chrome.permissions.request(permission)
        : chrome.permissions.contains(permission)))
    )
      throw Error("Allow access to the generator host to connect.");
    const h = await (await api("/api/health", {}, url.origin, key)).json();
    if (url.origin !== localBase && (h.ai !== "api" || h.mode !== "remote"))
      throw Error("Remote connections require the API launcher.");
    await chrome.storage.session.set({ pairing: key, generatorOrigin: url.origin });
    base = url.origin;
    token = key;
    connected = true;
    $("key").value = "";
    $("connection").textContent = "Connected · " + h.ai;
    updateIndicator("connectionIcon", true, "Generator · " + h.ai);
  } catch (e) {
    connected = false;
    updateIndicator("connectionIcon", false, "Generator · Disconnected");
    $("connection").textContent = e.message;
  }
  $("connect").disabled = false;
  await load();
}
$("connectionForm").onsubmit = connectGenerator;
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
      delete draft.idem;
      save();
    }
  });
$("form").onsubmit = async (e) => {
  e.preventDefault();
  if (
    locked ||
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
  await save();
  try {
    const j = await (await api("/api/jobs", { method: "POST", body: JSON.stringify(req) })).json();
    req.job = j.id;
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
      $("status").textContent = e.message;
      renderBidActions();
    }
  }
};
$("folderSettings").onclick = () =>
  chrome.tabs.create({ url: chrome.runtime.getURL("folder.html") });
async function showFolder() {
  try {
    const folder = await pdfFolder.read();
    $("folderStatus").textContent = folder
      ? "Selected folder: " + folder.name
      : "Using Chrome downloads";
  } catch {
    $("folderStatus").textContent = "Could not read folder settings.";
  }
}
showFolder();
window.addEventListener("focus", showFolder);
$("folderSettings").addEventListener("focus", showFolder);
$("download").onclick = async () => {
  if (locked) return;
  const job = draft.job;
  const profile = draft.profile;
  const sequence = epoch;
  try {
    const folder = await pdfFolder.read();
    const response = await api("/api/jobs/" + job + "/pdf");
    const b = await response.blob();
    const saved = folder
      ? await pdfFolder.save(folder, JSON.parse(response.headers.get("X-PDF-Parts")), b)
      : null;
    let receipt, exportError;
    try {
      receipt = await (await api("/api/jobs/" + job + "/export", { method: "POST" })).json();
    } catch (error) {
      exportError = error;
    }
    if (saved) {
      if (sequence === epoch && draft.job === job)
        $("status").textContent =
          "Saved on this computer: " +
          saved +
          (exportError ? " · Backend copy failed: " + exportError.message : "");
      return;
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
    await api("/api/jobs/" + draft.job + "/retry", { method: "POST" });
    $("retry").hidden = true;
    poll(epoch, draft.job);
  } catch (e) {
    $("status").textContent = e.message;
  }
};
$("reset").onclick = async () => {
  if (locked || bidUpdates.has(tabId)) return;
  if (!confirm("Start a new generation? Existing PDF remains on the generator.")) return;
  delete draft.attached;
  delete draft.appliedAt;
  if (!draft.bidId) delete draft.deletedBid;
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
  const s = await chrome.storage.session.get(["pairing", "generatorOrigin"]);
  if (s.pairing) {
    if (s.generatorOrigin && s.generatorOrigin !== localBase)
      $("backendUrl").value = s.generatorOrigin;
    await connectGenerator(null, s.pairing);
  } else await load();
})();

function canDeleteBid() {
  return !draft.deletedBid && !draft.appliedAt && (draft.bidId ? draft.canDeleteOpened : denied);
}

function renderBidActions() {
  const busy = bidUpdates.has(tabId);
  const canDelete = canDeleteBid();
  $("attachment").hidden = !(canAttach || canDelete || draft.deletedBid || denied);
  $("attach").hidden = !canAttach || !!draft.attached || !!draft.deletedBid;
  $("attach").disabled = busy;
  $("markApplied").hidden =
    !canAttach || !draft.attached || !!draft.appliedAt || !!draft.deletedBid;
  $("markApplied").disabled = busy;
  $("deleteDenied").hidden = !canDelete;
  $("deleteDenied").disabled = busy || !!draft.pending;
  $("reset").disabled = busy;
  $("generate").disabled =
    locked || !connected || !!draft.job || !!draft.pending || busy || !!draft.deletedBid;
  if (draft.deletedBid) {
    $("receipt").textContent = "Record deleted from Big Ben";
    return;
  }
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
    $("receipt").textContent = "Connect the resume generator first.";
    return;
  }
  const portalKey =
    "rghs1-apply." +
    btoa(JSON.stringify({ token: account.token, apiBaseUrl: portalApi }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  if (
    action === "attach" &&
    !confirm(
      "Attach the reviewed resume for " +
        draft.profile +
        " to the pending bid for " +
        draft.company +
        "?"
    )
  )
    return;

  bidUpdates.add(originalTab);
  renderBidActions();
  $("receipt").textContent = deleting
    ? "Deleting record…"
    : marking
      ? "Marking as applied…"
      : "Attaching resume…";
  let failure;
  try {
    const openedBid = deleting && bidId;
    const path = openedBid
      ? "/api/opened-bid/delete"
      : "/api/jobs/" + job + "/" + (deleting ? "delete-denied" : action);
    const result = await (
      await api(path, {
        method: "POST",
        body: JSON.stringify({
          package: portalKey,
          ...(openedBid ? { bidId, url } : { bidId: attached })
        })
      })
    ).json();
    const update = deleting
      ? { deletedBid: result.bidId }
      : marking
        ? { appliedAt: result.appliedAt }
        : { attached: result.bidId };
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
