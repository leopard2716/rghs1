const $ = (id) => document.getElementById(id),
  base = "http://127.0.0.1:8765";
const fields = ["profile", "company", "title", "url", "jd"];
const bidUpdates = new Set();
let tabId = null,
  draft = {},
  token = "",
  connected = false,
  epoch = 0;
async function api(path, options = {}) {
  const r = await fetch(base + path, {
    ...options,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw Error(e.error || `HTTP ${r.status}`);
  }
  return r;
}
async function save() {
  if (tabId === null) return;
  await chrome.storage.session.set({ ["tab:" + tabId]: { ...draft } });
}
function formState() {
  for (const k of fields) draft[k] = $(k).value;
}
function display() {
  $("attachment").hidden = true;
  renderBidActions();
  for (const k of fields) $(k).value = draft[k] || (k === "profile" ? "Frank" : "");
  $("generate").disabled = !connected || !!draft.job || !!draft.pending;
  $("download").hidden = true;
  $("retry").hidden = true;
  $("reset").hidden = !draft.job;
  $("status").textContent = draft.job ? "Checking generation…" : "";
}
async function load() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  const seq = ++epoch;
  const old = await chrome.storage.session.get("tab:" + tab.id);
  if (seq !== epoch) return;
  tabId = tab.id;
  draft = old["tab:" + tab.id] || {};
  if (draft.pending && !draft.job) draft.pending = false;
  if (!draft.job && !draft.pending && /^https?:/.test(tab.url || "")) draft.url = tab.url;
  display();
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
        $("attachment").hidden = true;
        $("retry").hidden = true;
        return;
      }
      if (j.status === "completed") {
        $("download").hidden = false;
        $("attachment").hidden = !j.canAttach;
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
$("connect").onclick = async () => {
  token = $("key").value.trim();
  try {
    const h = await (await api("/api/health")).json();
    connected = true;
    await chrome.storage.session.set({ pairing: token });
    $("connection").textContent = "Connected · " + h.ai;
    await load();
  } catch (e) {
    connected = false;
    $("connection").textContent = e.message;
    $("generate").disabled = true;
  }
};
for (const k of fields)
  $(k).addEventListener("input", () => {
    if (!draft.job && !draft.pending) {
      formState();
      delete draft.idem;
      save();
    }
  });
$("form").onsubmit = async (e) => {
  e.preventDefault();
  if (!connected || draft.job || draft.pending) return;
  formState();
  draft.idem = draft.idem || crypto.randomUUID();
  draft.pending = true;
  const seq = epoch,
    id = tabId,
    req = { ...draft };
  await save();
  $("generate").disabled = true;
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
      $("generate").disabled = false;
    }
  }
};
$("download").onclick = async () => {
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
  try {
    await api("/api/jobs/" + draft.job + "/retry", { method: "POST" });
    $("retry").hidden = true;
    poll(epoch, draft.job);
  } catch (e) {
    $("status").textContent = e.message;
  }
};
$("reset").onclick = async () => {
  if (bidUpdates.has(draft.job)) return;
  if (!confirm("Start a new generation? Existing PDF remains saved locally.")) return;
  delete draft.attached;
  delete draft.appliedAt;
  delete draft.job;
  delete draft.idem;
  delete draft.pending;
  await save();
  ++epoch;
  display();
};
chrome.tabs.onActivated.addListener(load);
chrome.tabs.onUpdated.addListener((id, change) => {
  if (id === tabId && change.url && !draft.job && !draft.pending) load();
});
(async () => {
  const s = await chrome.storage.session.get("pairing");
  if (s.pairing) {
    $("key").value = s.pairing;
    await $("connect").onclick();
  } else await load();
})();

function renderBidActions() {
  const busy = bidUpdates.has(draft.job);
  $("attach").hidden = !!draft.attached;
  $("attach").disabled = busy;
  $("markApplied").hidden = !draft.attached || !!draft.appliedAt;
  $("markApplied").disabled = busy;
  $("reset").disabled = busy;
  $("receipt").textContent = draft.appliedAt
    ? "Marked as applied in Big Ben"
    : draft.attached
      ? "Attached to Big Ben"
      : "";
}

async function updateBid(action) {
  const { job, attached, appliedAt } = draft;
  const originalTab = tabId;
  const marking = action === "mark-applied";
  if (!connected || !job || appliedAt || bidUpdates.has(job) || marking !== !!attached) return;
  const portalKey = $("portalKey").value.trim();
  if (!portalKey) {
    $("receipt").textContent = "Paste the token package from Big Ben.";
    return;
  }
  if (
    !marking &&
    !confirm(
      "Attach the reviewed resume for " +
        draft.profile +
        " to the pending bid for " +
        draft.company +
        "?"
    )
  )
    return;

  bidUpdates.add(job);
  renderBidActions();
  $("receipt").textContent = marking ? "Marking as applied…" : "Attaching resume…";
  let failure;
  try {
    const result = await (
      await api("/api/jobs/" + job + "/" + action, {
        method: "POST",
        body: JSON.stringify({ package: portalKey, bidId: attached })
      })
    ).json();
    const update = marking ? { appliedAt: result.appliedAt } : { attached: result.bidId };
    const key = "tab:" + originalTab;
    const state = (await chrome.storage.session.get(key))[key];
    if (state?.job === job) await chrome.storage.session.set({ [key]: { ...state, ...update } });
    if (tabId === originalTab && draft.job === job) Object.assign(draft, update);
  } catch (error) {
    failure = error.message;
  } finally {
    bidUpdates.delete(job);
    if (tabId === originalTab && draft.job === job) {
      renderBidActions();
      if (failure) $("receipt").textContent = failure;
    }
  }
}

$("attach").onclick = () => updateBid("attach");
$("markApplied").onclick = () => updateBid("mark-applied");
