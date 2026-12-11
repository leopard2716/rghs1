(async () => {
  const $ = (selector) => document.querySelector(selector);
  const status = $("#status");
  const summary = $("#summary");
  const position = $("#position");
  const state = $("#targetState");
  const account = $("#account");
  const connect = $("#connect");
  const saved = await chrome.storage.sync.get({ position: "bottom-right", targetState: "TX" });

  for (const [code, label] of Object.entries(JEG_STATES).sort((a, b) => a[1].localeCompare(b[1]))) {
    const option = new Option(`${label} (${code})`, code);
    state.append(option);
  }
  state.value = Object.hasOwn(JEG_STATES, saved.targetState) ? saved.targetState : "TX";
  state.addEventListener("change", async () => {
    await chrome.storage.sync.set({ targetState: state.value });
    await refresh();
  });
  position.value = saved.position;
  position.addEventListener("change", () => chrome.storage.sync.set({ position: position.value }));

  let authorized = false;
  function showAccount(active) {
    authorized = active;
    account.textContent = active ? "BigBen connected" : "BigBen sign-in required";
    connect.textContent = active ? "Disconnect BigBen" : "Sign in with BigBen";
  }

  const connection = await chrome.runtime.sendMessage({ type: "JEG_CONNECTION" }).catch(() => null);
  showAccount(connection?.authorized === true);
  connect.addEventListener("click", async () => {
    connect.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({
        type: authorized ? "JEG_DISCONNECT" : "JEG_CONNECT"
      });
      if (result?.error) throw new Error(result.error);
      if (authorized) {
        showAccount(false);
        await refresh();
      }
    } catch (error) {
      account.textContent = error.message;
    } finally {
      connect.disabled = false;
    }
  });

  const pairingStatus = $("#pairingStatus");
  const localKey = $("#localKey");
  const pairLocal = $("#pairLocal");
  pairingStatus.textContent = connection?.paired
    ? "Local generator paired."
    : "Local pairing required.";
  $("#localPairing").addEventListener("submit", async (event) => {
    event.preventDefault();
    pairLocal.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({
        type: "JEG_PAIR_LOCAL",
        key: localKey.value.trim()
      });
      if (!result?.paired) throw new Error(result?.error || "Could not pair the local generator.");
      localKey.value = "";
      pairingStatus.textContent = "Local generator paired.";
    } catch (error) {
      pairingStatus.textContent = error.message;
    } finally {
      pairLocal.disabled = false;
    }
  });

  async function refresh() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result =
      tab?.id === undefined
        ? null
        : await chrome.tabs
            .sendMessage(tab.id, { type: "JEG_GET_STATUS" }, { frameId: 0 })
            .catch(() => null);
    const states = {
      ready: [
        "Ready to check",
        "Use the floating button when the full posting is visible.",
        "grey"
      ],
      scanning: ["Checking job…", "Waiting for the eligibility model.", "grey"],
      clear: ["No blockers found", "Verify the complete posting before applying.", "green"],
      review: [
        "Needs review",
        "Verify the points shown in the floating badge before applying.",
        "amber"
      ],
      ineligible: [
        "Ineligible",
        "Open the floating badge to view the evidence in the posting.",
        "red"
      ],
      error: ["Check unavailable", "See the floating badge for details.", "amber"]
    };
    const fallback = authorized
      ? [
          "Open a job from BigBen",
          "The floating button appears on job tabs opened from the tracking table.",
          "grey"
        ]
      : ["Sign in to check jobs", "Connect your BigBen account for this Chrome session.", "grey"];
    const [title, detail, color] = authorized ? states[result?.status] || fallback : fallback;
    status.textContent = title;
    status.className = "state " + color;
    summary.textContent = detail;
  }

  await refresh();
  setInterval(refresh, 1600);
})();
