(() => {
  "use strict";
  if (globalThis.__jegBooted) return;
  globalThis.__jegBooted = true;

  // Reloading/updating an unpacked extension invalidates the chrome APIs in
  // content scripts already injected in open pages. Promise.catch() alone does
  // not catch this: chrome.runtime.sendMessage can throw synchronously.
  let stopped = false;
  let heartbeat = null;
  function runtimeAlive() {
    if (stopped) return false;
    try {
      return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  }
  // Chrome can invalidate a content script in between two operations. Checking
  // runtime.id alone is insufficient: any extension API call can throw
  // synchronously when the previous extension version has been reloaded.
  function handleExtensionError(error) {
    const message = String(error?.message || error || "");
    if (
      /extension context invalidated|context invalidated|extension has been reloaded|extension context was invalidated/i.test(
        message
      ) ||
      !runtimeAlive()
    ) {
      stopStaleInstance();
      return true;
    }
    return false;
  }
  function safelyRun(callback) {
    if (!runtimeAlive()) {
      stopStaleInstance();
      return;
    }
    try {
      return callback();
    } catch (error) {
      if (!handleExtensionError(error))
        console.error("[Job Eligibility Guard] Scan failed:", error);
    }
  }
  function stopStaleInstance() {
    if (stopped) return;
    stopped = true;
    // A subsequent page refresh starts a new script; old instances must never
    // continue updating the DOM or repeatedly requesting invalid APIs.
    if (heartbeat !== null) clearInterval(heartbeat);
    setOverlay(false);
    // Old UI must not remain on screen claiming to show fresh results.
    try {
      clearEvidenceHighlights();
    } catch {
      /* The document may be unloading. */
    }
    try {
      destroyUI();
    } catch {
      /* The document may be unloading. */
    }
  }
  function safeMessage(message) {
    if (!runtimeAlive()) {
      stopStaleInstance();
      return Promise.resolve(null);
    }
    try {
      return Promise.resolve(chrome.runtime.sendMessage(message)).catch((error) => {
        handleExtensionError(error);
        return null;
      });
    } catch (error) {
      handleExtensionError(error);
      return Promise.resolve(null);
    }
  }
  const TOP = window === window.top;
  const MAX_TEXT = 20000;
  const emptyState = (status, detail) => ({ status, detail, violations: [], reviews: [] });
  const clean = (text) => (text || "").replace(/\s+/g, " ").trim();
  const CANDIDATE_SELECTORS = [
    '[data-testid="job-description"]',
    '[data-testid="jobDescription"]',
    '[data-testid="job-detail"]',
    '[data-test="job-description"]',
    '[data-automation-id="jobPostingDescription"]',
    '[data-qa="job-description"]',
    "#job-description",
    "#jobDescriptionText",
    ".job-description",
    ".jobDescription",
    ".job-description-container",
    ".description__text",
    ".posting-page .section-wrapper",
    ".posting-requirements",
    ".jobs-description",
    '[class*="jobDescription"]',
    '[id*="job-description"]',
    '[class*="job-description"]',
    '[data-test-id="job-description"]'
  ];
  const headerSelectors = [
    '[data-automation-id="locations"]',
    '[data-automation-id="jobPostingLocation"]',
    '[data-testid="job-location"]',
    '[data-testid="jobLocation"]',
    '[class*="job-location"]',
    '[class*="jobLocation"]',
    '[class*="location-list"]',
    '[class*="posting-categories"]',
    '[class*="job-meta"]',
    '[class*="jobMeta"]',
    "header"
  ];
  const excluded =
    'form, [role="form"], nav, footer, [contenteditable], [data-job-eligibility-guard]';
  let active = false;
  let authorized = false;
  let scanState = emptyState("idle");
  let targetState = "TX";
  let position = "bottom-right";
  let previousURL = location.href;
  let generation = 0;
  let inFlight = false;
  let panelOpen = false;
  let ui = null;

  function visible(element) {
    return (
      element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible"
    );
  }

  function postingText(element) {
    if (!element || !visible(element) || element.closest(excluded)) return "";
    // Read rendered text while leaving application inputs and editable regions out.
    const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (
          !node.data.trim() ||
          parent.closest(excluded + ',script,style,template,noscript,[hidden],[aria-hidden="true"]')
        ) {
          return NodeFilter.FILTER_REJECT;
        }
        return visible(parent) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    const parts = [];
    let length = 0;
    while (walk.nextNode()) {
      const part = clean(walk.currentNode.data);
      parts.push(part);
      length += part.length + 1;
      if (length > MAX_TEXT) return null;
    }
    return parts.join(" ");
  }

  function extract() {
    if (!document.body) return null;
    const heading = [
      ...document.querySelectorAll('h1, [data-automation-id="jobPostingHeader"]')
    ].find(visible);
    const title = clean(heading?.innerText || document.title).slice(0, 240);
    const candidates = Array.from(document.querySelectorAll(CANDIDATE_SELECTORS.join(","))).filter(
      (el) => visible(el) && !el.closest(excluded)
    );
    const roots = candidates.filter(
      (el) => !candidates.some((other) => other !== el && other.contains(el))
    );
    const sections = roots.length
      ? roots
      : [document.querySelector("main article, main, article") || document.body];
    const parts = sections.map(postingText);
    if (parts.includes(null)) return { tooLong: true };
    const description = [...new Set(parts)].filter(Boolean).join("\n");
    if (description.length < 150) return null;
    const metadata = Array.from(document.querySelectorAll(headerSelectors.join(",")))
      .slice(0, 30)
      .map(postingText)
      .filter((text) => text && text.length < 600);
    const intro = clean(postingText(heading?.parentElement)).slice(0, 650);
    const text = [...new Set([title, intro, ...metadata, description])].filter(Boolean).join("\n");
    return text.length > MAX_TEXT ? { tooLong: true } : { title, text, specific: roots.length > 0 };
  }

  async function activate() {
    const result = await safeMessage({ type: "JEG_ACTIVATE" });
    if (!result?.active) return;
    const opts = await chrome.storage.sync.get({ position: "bottom-right", targetState: "TX" });
    if (!runtimeAlive()) return;
    position = opts.position;
    targetState = Object.hasOwn(JEG_STATES, opts.targetState) ? opts.targetState : "TX";
    const changed = active && authorized !== result.authorized;
    authorized = result.authorized;
    if (!active) {
      active = true;
      reset();
      startTracking();
    } else if (changed) reset();
  }

  function reset() {
    generation++;
    panelOpen = false;
    scanState = emptyState(active ? (authorized ? "ready" : "locked") : "idle");
    clearEvidenceHighlights();
    setOverlay(false);
    safeMessage({ type: "JEG_OVERLAY_FRAMES", enabled: false });
    render();
  }

  async function check() {
    if (!active || !authorized || inFlight) return;
    const request = ++generation;
    const url = location.href;
    inFlight = true;
    panelOpen = false;
    scanState = emptyState("scanning");
    clearEvidenceHighlights();
    setOverlay(false);
    safeMessage({ type: "JEG_OVERLAY_FRAMES", enabled: false });
    render();
    const stillCurrent = () => runtimeAlive() && generation === request && url === location.href;
    try {
      const top = extract();
      let data = top;
      if (!top?.specific && !top?.tooLong) {
        const children = await safeMessage({ type: "JEG_FRAMES" });
        data =
          (Array.isArray(children) ? children : []).find((entry) => entry?.specific) ||
          top ||
          (Array.isArray(children) ? children : []).find(Boolean);
      }
      if (!stillCurrent()) return;
      if (data?.tooLong)
        throw new Error(
          "This posting exceeds the check size limit. Verify the full description manually."
        );
      if (!data?.text) throw new Error("Open the full job description, then try again.");
      const started = await safeMessage({ type: "JEG_CHECK", title: data.title, text: data.text });
      if (!stillCurrent()) return;
      if (!started?.id) throw new Error(started?.error || "Could not start the ChatGPT check.");
      const deadline = Date.now() + 240000;
      let result;
      while (stillCurrent() && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        if (!stillCurrent()) return;
        const reply = await safeMessage({ type: "JEG_CHECK_STATUS", id: started.id });
        if (!stillCurrent()) return;
        if (reply?.pending) continue;
        if (!reply?.result?.status)
          throw new Error(reply?.error || "Could not read the ChatGPT result.");
        result = reply.result;
        break;
      }
      if (!stillCurrent()) return;
      if (!result) throw new Error("The ChatGPT eligibility check timed out.");
      scanState = { ...result, title: data.title };
      updateEvidenceHighlights();
      if (result.status === "ineligible") {
        panelOpen = true;
        setOverlay(true);
        await safeMessage({ type: "JEG_OVERLAY_FRAMES", enabled: true });
      } else if (result.status === "review") panelOpen = true;
    } catch (error) {
      if (!stillCurrent()) return;
      scanState = emptyState("error", error.message);
      panelOpen = true;
    } finally {
      inFlight = false;
      if (stillCurrent()) render();
    }
  }

  const overlays = new Map();
  let overlayEnabled = false;
  let overlayTimer;
  function updateOverlays() {
    const forms = overlayEnabled
      ? [
          ...document.querySelectorAll('form, [role="form"], [data-automation-id="applyFlow"]')
        ].filter(
          (form) =>
            (visible(form) &&
              form.querySelector(
                'input[type="file"], textarea, input[autocomplete="given-name"], input[autocomplete="family-name"]'
              )) ||
            (visible(form) &&
              form.querySelector('input[type="email"]') &&
              form.querySelector('input:not([type]), input[type="text"], input[type="tel"]'))
        )
      : [];
    for (const [form, overlay] of overlays) {
      if (!forms.includes(form)) {
        overlay.remove();
        overlays.delete(form);
      }
    }
    for (const form of forms) {
      let overlay = overlays.get(form);
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.setAttribute("data-job-eligibility-guard", "");
        overlay.setAttribute("aria-hidden", "true");
        overlay.style.cssText =
          "all:initial!important;position:fixed!important;pointer-events:none!important;z-index:2147483646!important;background:rgba(213,40,61,.08)!important;box-shadow:inset 0 0 0 2px rgba(176,28,49,.55)!important;";
        document.documentElement.append(overlay);
        overlays.set(form, overlay);
      }
      const rect = form.getBoundingClientRect();
      for (const key of ["top", "left", "width", "height"]) {
        overlay.style.setProperty(key, rect[key] + "px", "important");
      }
    }
  }

  function setOverlay(enabled) {
    if (overlayEnabled === enabled) return;
    overlayEnabled = enabled;
    clearInterval(overlayTimer);
    if (enabled) {
      overlayTimer = setInterval(updateOverlays, 350);
      window.addEventListener("scroll", updateOverlays, true);
      window.addEventListener("resize", updateOverlays);
    } else {
      window.removeEventListener("scroll", updateOverlays, true);
      window.removeEventListener("resize", updateOverlays);
    }
    updateOverlays();
  }

  function startTracking() {
    window.addEventListener(
      "load",
      (event) => {
        if (event.target instanceof HTMLIFrameElement && scanState.status === "ineligible") {
          safeMessage({ type: "JEG_OVERLAY_FRAMES", enabled: true });
        }
      },
      true
    );
    heartbeat = setInterval(
      () =>
        safelyRun(() => {
          if (location.href !== previousURL) {
            previousURL = location.href;
            reset();
          } else ensureAttached();
          // Refresh authorization so a newly connected toolbar unlocks an open tab.
          activate().catch(handleExtensionError);
        }),
      2500
    );
  }

  // Source navigation uses CSS Highlights rather than wrapping text in spans.
  // This preserves selection, links, application controls and framework DOM ownership.
  const HIGHLIGHT_BLOCK = "jeg-evidence-blocker";
  const HIGHLIGHT_REVIEW = "jeg-evidence-review";
  const sourceMatches = new Map();
  let highlightStyleSheet = null;
  const normalizeEvidence = (value) => clean(value).normalize("NFKC").toLowerCase();
  function ensureHighlightStyle() {
    if (highlightStyleSheet || !("highlights" in CSS) || !("Highlight" in window)) return;
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`
        ::highlight(${HIGHLIGHT_BLOCK}) { background-color: rgba(250, 115, 132, .36); text-decoration: underline; text-decoration-color: #c92c48; }
        ::highlight(${HIGHLIGHT_REVIEW}) { background-color: rgba(255, 194, 70, .36); text-decoration: underline; text-decoration-color: #a56f00; }
      `);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      highlightStyleSheet = sheet;
    } catch {
      /* Unsupported or restrictive page: navigation still works. */
    }
  }

  function clearEvidenceHighlights() {
    sourceMatches.clear();
    if ("highlights" in CSS) {
      CSS.highlights.delete(HIGHLIGHT_BLOCK);
      CSS.highlights.delete(HIGHLIGHT_REVIEW);
    }
  }

  function findEvidenceElement(evidence) {
    const quote = normalizeEvidence(evidence);
    if (!quote) return null;
    const nodes = document.querySelectorAll("p,li,dt,dd,h1,h2,h3,h4,td,span,div,section");
    let best = null;
    let bestSize = Infinity;
    for (const element of nodes) {
      if (element.closest(excluded) || !visible(element)) continue;
      const text = normalizeEvidence(element.innerText);
      if (text.length < bestSize && text.includes(quote)) {
        best = element;
        bestSize = text.length;
      }
    }
    return best;
  }

  function highlightRuleElements(ruleGroups) {
    clearEvidenceHighlights();
    ensureHighlightStyle();
    const hard = [],
      review = [];
    for (const [kind, rules] of ruleGroups) {
      for (const rule of rules) {
        const element = findEvidenceElement(rule.evidence);
        if (!element) continue;
        sourceMatches.set(kind + ":" + rule.id, element);
        if ("highlights" in CSS && "Highlight" in window) {
          try {
            const range = document.createRange();
            range.selectNodeContents(element);
            (kind === "violation" ? hard : review).push(range);
          } catch {
            /* The document may be unloading. */
          }
        }
      }
    }
    if ("highlights" in CSS && "Highlight" in window) {
      if (hard.length) CSS.highlights.set(HIGHLIGHT_BLOCK, new Highlight(...hard));
      if (review.length) CSS.highlights.set(HIGHLIGHT_REVIEW, new Highlight(...review));
    }
  }

  function updateEvidenceHighlights() {
    if (!TOP) return;
    highlightRuleElements([
      ["violation", scanState.violations || []],
      ["review", scanState.reviews || []]
    ]);
  }

  function goToEvidence(kind, rule) {
    return safelyRun(() => goToEvidenceImpl(kind, rule));
  }
  function pulseEvidence(element) {
    // Web Animations visually identifies the exact badge without changing the
    // site's DOM, React component tree, original text, or selectable content.
    try {
      element.animate(
        [
          {
            outline: "3px solid rgba(225, 50, 72, .95)",
            outlineOffset: "3px",
            backgroundColor: "rgba(255, 115, 130, .35)"
          },
          {
            outline: "3px solid rgba(225, 50, 72, .95)",
            outlineOffset: "3px",
            backgroundColor: "rgba(255, 115, 130, .35)"
          },
          {
            outline: "0px solid rgba(225, 50, 72, 0)",
            outlineOffset: "6px",
            backgroundColor: "transparent"
          }
        ],
        { duration: 2100, easing: "ease-out" }
      );
    } catch {
      /* Unsupported animation should never stop navigation. */
    }
  }
  function goToEvidenceImpl(kind, rule) {
    let element = sourceMatches.get(kind + ":" + rule.id);
    if (!element?.isConnected) element = findEvidenceElement(rule.evidence);
    if (element) {
      // Closing details prevents the overlay from covering the targeted text.
      panelOpen = false;
      render();
      element.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        block: "center",
        inline: "nearest"
      });
      pulseEvidence(element);
      return;
    }
    // If source was extracted from a job iframe, navigate within that frame.
    safeMessage({ type: "JEG_NAVIGATE_FRAME", evidence: rule.evidence })
      .then((result) => {
        if (!result?.found) showNavigationMiss();
        else {
          panelOpen = false;
          render();
        }
      })
      .catch((error) => {
        if (!handleExtensionError(error)) showNavigationMiss();
      });
  }

  function showNavigationMiss() {
    if (!ui?.panel?.isConnected) return;
    const notice = ui.panel.querySelector(".jumpnote");
    if (notice)
      notice.textContent =
        "Source passage not found in visible page text. It may be embedded or have changed since the scan.";
  }

  const STYLE = `
:host{all:initial!important;position:fixed!important;inset:auto 20px 20px auto!important;z-index:2147483647!important;direction:ltr!important;pointer-events:none!important;color-scheme:light!important;}
:host([data-position="top-right"]){inset:20px 20px auto auto!important}
:host([data-position="bottom-left"]){inset:auto auto 20px 20px!important}
:host([data-position="top-left"]){inset:20px auto auto 20px!important}
*,*::before,*::after{box-sizing:border-box}
.shell{font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Arial,sans-serif;color:#16243a;pointer-events:none;max-width:min(380px,calc(100vw - 28px))}
button{font:inherit;cursor:pointer;outline-offset:3px}
.badge{display:inline-flex;gap:8px;align-items:center;float:right;border-radius:100px;border:1px solid #dce3ec;background:#fff;box-shadow:0 8px 24px #0b213c2b;padding:9px 14px 9px 12px;font-weight:750;color:#203348;pointer-events:auto;white-space:nowrap;max-width:100%}
.badge:hover,.badge:focus-visible{box-shadow:0 9px 30px #0b213c45;transform:translateY(-1px)}
.dot{width:9px;height:9px;flex:none;border-radius:50%;background:#7b8795}
.badge.red{color:#922a37;background:#fff6f7;border-color:#f3bbc2}.badge.red .dot{background:#df3e52}
.badge.amber{color:#835509;background:#fffaf0;border-color:#e9d199}.badge.amber .dot{background:#e1a12f}
.badge.green{color:#146e4d;background:#f2fff8;border-color:#b5e0c9}.badge.green .dot{background:#2d9967}
.badge.grey{color:#465469}.badge.grey .dot{background:#7d91ac}
.tooltip{position:absolute;bottom:calc(100% + 9px);right:0;width:310px;max-width:calc(100vw - 32px);padding:12px 14px;background:#1c2a40;color:#fff;border-radius:12px;box-shadow:0 11px 36px #07162940;opacity:0;visibility:hidden;transition:opacity .16s;pointer-events:none;font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;text-align:left}
:host([data-position^="top"]) .tooltip{top:calc(100% + 9px);bottom:auto}
:host([data-position$="left"]) .tooltip{left:0;right:auto}
.badge:hover + .tooltip,.badge:focus-visible + .tooltip{opacity:1;visibility:visible}
.tiphead{font-weight:800;margin-bottom:6px}.tipitem{margin-top:6px}.tipfooter{font-size:11px;opacity:.72;margin-top:9px}
.panel{clear:both;float:right;width:365px;max-width:calc(100vw - 28px);max-height:min(72vh,620px);overflow-y:auto;overscroll-behavior:contain;background:#fff;border:1px solid #dae3ee;box-shadow:0 16px 48px #0b213c3b;border-radius:15px;margin-bottom:10px;pointer-events:auto;color:#23314a;text-align:left}
:host([data-position^="top"]) .panel{margin:10px 0 0;float:right}
:host([data-position$="left"]) .badge,:host([data-position$="left"]) .panel{float:left}
.panelheader{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:15px 15px 12px;border-bottom:1px solid #eef0f5}
.paneltitle{font-weight:800;font-size:15px}.small{font-size:11px;color:#6b768a;margin-top:3px}
.iconbutton{background:none;border:0;color:#51617a;font-size:19px;padding:0 4px;line-height:1.1}
.panelbody{padding:7px 14px 15px}.rule{padding:12px 0;border-bottom:1px solid #eef1f6}.rule:last-child{border:0}.rulelabel{font-size:12px;font-weight:800}.ruledetail{font-size:12px;color:#5a667b;margin-top:4px}.quote{background:#f4f6fa;border-left:3px solid #e1a1a9;border-radius:3px;padding:8px;margin-top:8px;overflow-wrap:anywhere;font-size:11px;color:#40506b}
.rule.jump{cursor:pointer;border-radius:7px}.rule.jump:hover,.rule.jump:focus-visible{background:#eef4fb;outline:2px solid #b3cce9;outline-offset:1px}.jumpnote{font-size:11px;color:#a05e18;padding:6px 0}.jumphelp{font-size:10px;color:#326096;margin-top:5px}.notice{font-size:11px;color:#6a7689;padding-top:12px}.actions{display:flex;gap:8px;margin-top:13px}.action{border-radius:8px;background:#eef3f8;border:1px solid #dce5ee;padding:8px 11px;font-size:12px;font-weight:700;color:#294362;flex:1}.action:hover{background:#e1edf8}
@media(prefers-reduced-motion:reduce){.tooltip{transition:none}.badge:hover{transform:none}}
`;

  function tag(name, className, text, parent) {
    const el = document.createElement(name);
    if (className) el.className = className;
    if (text != null) el.textContent = String(text);
    if (parent) parent.appendChild(el);
    return el;
  }
  function ensureAttached() {
    if (ui?.host?.isConnected) return;
    if (!scanState || scanState.status === "idle" || !document.documentElement) return;
    createUI();
    render();
  }
  function destroyUI() {
    ui?.host.remove();
    ui = null;
  }
  function createUI() {
    if (ui?.host?.isConnected) return;
    const host = document.createElement("div");
    host.setAttribute("data-position", position);
    host.setAttribute("data-job-eligibility-guard", "");
    // The browser page's CSS cannot restyle this shadow-root widget.
    const shadow = host.attachShadow({ mode: "closed" });
    // Constructable stylesheets are isolated from page styles and tend to work
    // better than inline styles on sites with restrictive Content-Security-Policy.
    let style = null;
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(STYLE);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      style = tag("style", "", STYLE, shadow);
    }
    const shell = tag("div", "shell", null, shadow);
    const panel = tag("section", "panel", null, shell);
    panel.hidden = true;
    const button = tag("button", "badge grey", null, shell);
    button.type = "button";
    button.setAttribute("aria-expanded", "false");
    const dot = tag("span", "dot", "", button);
    dot.setAttribute("aria-hidden", "true");
    const badgeText = tag("span", "", "Checking…", button);
    const tooltip = tag("div", "tooltip", null, shell);
    tooltip.setAttribute("role", "tooltip");
    document.documentElement.appendChild(host);
    ui = { host, shell, panel, button, badgeText, tooltip, style };
    button.addEventListener("click", (event) => {
      if (!event.isTrusted || scanState.status === "scanning") return;
      if (scanState.status === "ready") check();
      else {
        panelOpen = !panelOpen;
        render();
      }
    });
  }

  function render() {
    if (!TOP || scanState.status === "idle") {
      destroyUI();
      return;
    }
    if (!ui?.host?.isConnected) createUI();
    if (!ui) return;
    const { host, panel, button, badgeText, tooltip } = ui;
    host.setAttribute("data-position", position);
    const s = scanState;
    const mapping = {
      ineligible: {
        text: "Ineligible" + (s.violations.length ? ` · ${s.violations.length}` : ""),
        cls: "red",
        label: "Ineligible job"
      },
      review: {
        text: "Needs review" + (s.reviews.length ? ` · ${s.reviews.length}` : ""),
        cls: "amber",
        label: "Job needs manual review"
      },
      clear: { text: "No blockers found", cls: "green", label: "No eligibility blockers detected" },
      ready: { text: "Check eligibility", cls: "grey", label: "Check this job description" },
      locked: { text: "Connect BigBen", cls: "grey", label: "BigBen sign-in required" },
      error: { text: "Check unavailable", cls: "amber", label: "Eligibility check unavailable" },
      scanning: { text: "Checking job…", cls: "grey", label: "Checking job description" }
    };
    const m = mapping[s.status] || mapping.scanning;
    button.className = "badge " + m.cls;
    badgeText.textContent = m.text + " · " + targetState;
    button.setAttribute("aria-label", m.label);
    button.disabled = s.status === "scanning";
    button.setAttribute("aria-expanded", String(panelOpen));
    tooltip.replaceChildren();
    tag(
      "div",
      "tipitem",
      "Profile work location: " + (JEG_STATES[targetState] || "Texas") + " (" + targetState + ")",
      tooltip
    );
    tag("div", "tiphead", m.label, tooltip);
    if (s.status === "ready")
      tag("div", "tipitem", "Click when the full job description is visible.", tooltip);
    if (s.status === "locked")
      tag("div", "tipitem", "Use the extension icon in the Chrome toolbar to sign in.", tooltip);
    for (const finding of [...s.violations, ...s.reviews])
      tag("div", "tipitem", finding.label, tooltip);

    panel.replaceChildren();
    panel.hidden = !panelOpen;
    if (!panelOpen) return;
    const head = tag("div", "panelheader", null, panel);
    const headContent = tag("div", "", null, head);
    tag("div", "paneltitle", m.label, headContent);
    tag("div", "small", s.title || "Job description check", headContent);
    if (s.model) tag("div", "small", `ChatGPT · ${s.model}`, headContent);
    tag(
      "div",
      "small",
      "Applicant state: " + (JEG_STATES[targetState] || "Texas") + " (" + targetState + ")",
      headContent
    );
    const close = tag("button", "iconbutton", "×", head);
    close.type = "button";
    close.title = "Close details";
    close.setAttribute("aria-label", "Close details");
    close.addEventListener("click", () => {
      panelOpen = false;
      render();
      button.focus();
    });
    const body = tag("div", "panelbody", null, panel);
    if (s.status === "ineligible") {
      s.violations.forEach((r) =>
        appendRule(body, "⛔ " + r.label, r.detail, r.evidence, "violation", r)
      );
      if (s.reviews.length)
        s.reviews.forEach((r) =>
          appendRule(body, "⚠ " + r.label, r.detail, r.evidence, "review", r)
        );
    } else if (s.status === "review") {
      s.reviews.forEach((r) => appendRule(body, "⚠ " + r.label, r.detail, r.evidence, "review", r));
    } else if (s.status === "clear") {
      tag(
        "div",
        "ruledetail",
        "No matching blockers were found. Confirm location, role, clearance, and authorization manually before applying.",
        body
      );
    } else if (s.status === "locked") {
      tag(
        "div",
        "ruledetail",
        "Open Job Eligibility Guard from the Chrome toolbar and select Sign in with BigBen.",
        body
      );
      return;
    } else if (s.status === "error") {
      tag("div", "ruledetail", s.detail, body);
    }
    tag("div", "jumpnote", "", body);
    if (s.status === "ineligible") {
      tag(
        "div",
        "notice",
        "Do not apply. The shaded application form remains usable for manual override.",
        body
      );
    }
    const actions = tag("div", "actions", null, body);
    const recheck = tag("button", "action", "Recheck eligibility", actions);
    recheck.type = "button";
    recheck.addEventListener("click", (event) => {
      if (event.isTrusted) check();
    });
    const copy = tag("button", "action", "Copy findings", actions);
    copy.type = "button";
    copy.addEventListener("click", () => {
      const items = [...s.violations, ...s.reviews];
      const details = items
        .map((x) => `- ${x.label}: ${x.detail}${x.evidence ? `\n  Evidence: ${x.evidence}` : ""}`)
        .join("\n");
      const resultText = `Job Eligibility Guard: ${m.label}\nApplicant state: ${targetState}\n${location.href}\n${s.title || ""}\n${details || "No blockers detected — manual review required."}`;
      // Clipboard write is user-initiated. No automatic uploads or tracking.
      if (!navigator.clipboard?.writeText) {
        copy.textContent = "Copy unavailable";
        return;
      }
      navigator.clipboard
        .writeText(resultText)
        .then(() => {
          copy.textContent = "Copied ✓";
        })
        .catch(() => {
          copy.textContent = "Copy unavailable";
        });
    });
  }
  function appendRule(body, label, detail, evidence, kind, rule) {
    const item = tag("div", "rule", null, body);
    tag("div", "rulelabel", label, item);
    tag("div", "ruledetail", detail, item);
    if (evidence) tag("div", "quote", "“" + evidence + "”", item);
    if (!evidence && kind === "review") {
      tag("div", "jumphelp", "No specific source passage — verify manually", item);
    }
    if (evidence && kind && rule) {
      item.classList.add("jump");
      item.tabIndex = 0;
      item.setAttribute("role", "button");
      item.setAttribute("aria-label", "Jump to source: " + rule.label);
      tag("div", "jumphelp", "↳ Click to jump to highlighted source", item);
      item.addEventListener("click", () => goToEvidence(kind, rule));
      item.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          goToEvidence(kind, rule);
        }
      });
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) =>
    safelyRun(() => {
      if (msg.type === "JEG_EXTRACT_FRAME" && !TOP) reply(extract());
      if (msg.type === "JEG_OVERLAY" && !TOP) {
        setOverlay(msg.enabled);
        reply({});
      }
      if (msg.type === "JEG_FIND_FRAME_EVIDENCE" && !TOP) {
        const element = findEvidenceElement(msg.evidence);
        if (element) {
          ensureHighlightStyle();
          if ("highlights" in CSS && "Highlight" in window) {
            const range = document.createRange();
            range.selectNodeContents(element);
            CSS.highlights.set(HIGHLIGHT_BLOCK, new Highlight(range));
          }
          element.scrollIntoView({ behavior: "smooth", block: "center" });
          pulseEvidence(element);
        }
        reply({ found: Boolean(element) });
      }
      if (!TOP) return;
      if (msg.type === "JEG_PORTAL_TAB") activate().catch(handleExtensionError);
      if (msg.type === "JEG_GET_STATUS") {
        reply({
          status: scanState.status,
          violations: scanState.violations.length,
          reviews: scanState.reviews.length
        });
      }
    })
  );

  if (TOP) {
    chrome.storage.onChanged.addListener((changes, namespace) =>
      safelyRun(() => {
        if (!active || namespace !== "sync") return;
        if (changes.targetState) {
          const state = changes.targetState.newValue;
          targetState = Object.hasOwn(JEG_STATES, state) ? state : "TX";
          reset();
        }
        if (changes.position) {
          position = changes.position.newValue || "bottom-right";
          render();
        }
      })
    );
    activate().catch(handleExtensionError);
  }
})();
