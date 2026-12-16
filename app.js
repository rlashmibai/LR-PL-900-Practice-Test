// PL-900 Practice Test — local prototype (localStorage-based)
// Data layer is isolated in the DB object so it can be swapped for Firebase later
// without touching the UI/quiz-engine code below.

const SECTION_TEST_MINUTES = 15;
const PASS_PERCENT = 70;
const TEST_SET_COUNT = 12;
const TEST_SET_MINUTES = 60; // Timed Tests duration; Practice mode uses a count-up timer with no enforced limit

// Anonymous usage beacons (no login required, no personal data sent). Both
// logTestStart and logHomePageVisit fire a single fire-and-forget beacon to a Google
// Apps Script Web App that appends one row to a private Sheet only the site owner can
// view. Never blocks or delays the page/test if the request fails or is offline.
const TEST_START_LOG_URL = "https://script.google.com/macros/s/AKfycbw9mgiX8xqx6j_1HCg4YuWZGMMkG3cNkkVG9Jlz0D4TZeQzyowrP2XyjayYm50Dxrod/exec";

// Lets the site owner tell their own testing and dev-server testing apart
// from real visitors in the log sheet — never sends an IP or any identifying data for
// anyone. Real visitors get no "source" field at all (this returns undefined, and
// JSON.stringify drops undefined-valued keys entirely).
function beaconSource() {
  const isDevHost = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (isDevHost) return "dev";
  if (localStorage.getItem("lr_owner_mode") === "1") return "owner";
  return undefined;
}

// Rough region only (e.g. "Asia/Kolkata") from the browser's own timezone setting — no IP
// lookup, no permission prompt, and nothing that identifies an individual visitor.
function beaconTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch (err) {
    return undefined;
  }
}

function logTestStart(mode, param) {
  if (!TEST_START_LOG_URL || TEST_START_LOG_URL.startsWith("PASTE_")) return;
  try {
    const payload = JSON.stringify({ site: "PL900", event: "test_start", mode, param: String(param), source: beaconSource(), tz: beaconTimezone() });
    navigator.sendBeacon(TEST_START_LOG_URL, new Blob([payload], { type: "text/plain;charset=UTF-8" }));
  } catch (err) {
    // Logging is best-effort only — never let it block a test from starting.
  }
}

// Fires once per fresh page load when a guest lands on the home view — not on every
// in-app navigation back to it (e.g. clicking the header logo).
function logHomePageVisit() {
  if (!TEST_START_LOG_URL || TEST_START_LOG_URL.startsWith("PASTE_")) return;
  try {
    const payload = JSON.stringify({ site: "PL900", event: "home_visit", source: beaconSource(), tz: beaconTimezone() });
    navigator.sendBeacon(TEST_START_LOG_URL, new Blob([payload], { type: "text/plain;charset=UTF-8" }));
  } catch (err) {
    // Logging is best-effort only — never let it block the page from loading.
  }
}

// Official PL-900 exam skill weights, shown next to each topic on the practice page
const EXAM_WEIGHTS = {
  "Describe the business value of Microsoft Power Platform": "5–10%",
  "Manage the Microsoft Power Platform environment": "20–25%",
  "Demonstrate the capabilities of Power Apps": "20–25%",
  "Demonstrate the capabilities of Power Automate": "20–25%",
  "Describe features and capabilities of agents in Microsoft Copilot Studio": "20–25%",
};

// ---------- Data layer: score history, kept only in this browser ----------
const HISTORY_KEY = "pl900_history";
const DB = {
  getHistory() {
    try {
      const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch (err) {
      return [];
    }
  },
  saveAttempt(attempt) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify([attempt, ...this.getHistory()]));
    } catch (err) {
      // Storage full or blocked -- the score still shows, it just isn't kept.
    }
  },
  clearHistory() {
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch (err) {}
  },
  // The site used to ask for a name and email and keep one history per email.
  // Merge those into the single list, then delete the old entries (the stored
  // name and email included). Old entries go only after the merged list is saved.
  migrateSignInData() {
    try {
      const oldKeys = Object.keys(localStorage).filter((k) => k.startsWith("pl900_history_"));
      if (oldKeys.length) {
        const merged = this.getHistory();
        oldKeys.forEach((k) => {
          try {
            const list = JSON.parse(localStorage.getItem(k));
            if (Array.isArray(list)) merged.push(...list);
          } catch (err) {}
        });
        merged.sort((a, b) => b.date - a.date);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(merged));
        oldKeys.forEach((k) => localStorage.removeItem(k));
      }
      localStorage.removeItem("pl900_user");
    } catch (err) {}
  },
};

// ---------- Header ☰ menu (phones and upright tablets) ----------
function closeHeaderMenu() {
  const menu = document.getElementById("headerMenu");
  const btn = document.getElementById("headerMenuBtn");
  menu.classList.remove("open");
  btn.setAttribute("aria-expanded", "false");
  btn.textContent = "☰";
}

// ---------- Install App button (desktop shortcut / Home Screen icon) ----------
let installPrompt = null; // set when the browser says this site can be installed
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const IS_IOS_OTHER_BROWSER = IS_IOS && /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);

function isInstalledApp() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

// Chrome and Edge announce that the site can be installed. iPhone and iPad never do,
// so they always get the button, which shows the Add to Home Screen steps. Nothing
// is shown in other browsers or inside the installed app.
function updateInstallButtons() {
  const show = !isInstalledApp() && (!!installPrompt || IS_IOS);
  document.querySelectorAll(".install-app-btn").forEach((b) => { b.hidden = !show; });
  // The small "Install Shortcut App?" bar, until the visitor answers it.
  const bar = document.getElementById("installBar");
  bar.hidden = !show || installBarAnswered;
  document.body.classList.toggle("install-bar-open", !bar.hidden);
}

// Answered bars stay away until the tab is closed; nothing is kept after that.
let installBarAnswered = false;
try { installBarAnswered = sessionStorage.getItem("pl900_install_bar") === "answered"; } catch (e) { /* storage blocked */ }

function answerInstallBar() {
  installBarAnswered = true;
  try { sessionStorage.setItem("pl900_install_bar", "answered"); } catch (e) { /* storage blocked */ }
  updateInstallButtons();
}

function showInstallToast(message) {
  const toast = document.getElementById("installToast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showInstallToast.timer);
  showInstallToast.timer = setTimeout(() => { toast.hidden = true; }, 6000);
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); // keep the browser's own prompt back until the visitor clicks Install App
  installPrompt = e;
  updateInstallButtons();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  updateInstallButtons();
  showInstallToast("Installed. Open LR PL900 from your desktop or Home Screen.");
});

async function onInstallClick() {
  if (installPrompt) {
    const promptEvent = installPrompt;
    installPrompt = null; // a browser prompt can only be used once
    promptEvent.prompt(); // must run straight from the click
    await promptEvent.userChoice;
    updateInstallButtons();
  } else if (IS_IOS) {
    // Apple lets no website install itself, so show the steps. (A share sheet opened
    // from the page does not offer "Add to Home Screen" in every browser.)
    openInstallHelp();
  }
}

function openInstallHelp() {
  const overlay = document.getElementById("installHelpOverlay");
  const close = () => {
    overlay.classList.add("hidden");
    overlay.onclick = null;
    document.getElementById("installHelpCloseBtn").onclick = null;
    document.removeEventListener("keydown", onKeydown);
  };
  const onKeydown = (e) => { if (e.key === "Escape") close(); };
  document.getElementById("installStep1").innerHTML = IS_IOS_OTHER_BROWSER
    ? "Tap the <strong>Share</strong> button (the square with an arrow) in the address bar at the top."
    : "Tap the <strong>Share</strong> button (the square with an arrow).";
  overlay.classList.remove("hidden");
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  document.getElementById("installHelpCloseBtn").onclick = close;
  document.addEventListener("keydown", onKeydown);
  document.getElementById("installHelpCloseBtn").focus();
}

// ---------- App state ----------
let ALL_QUESTIONS = [];
let session = null; // active test session

// ---------- Option order ----------
// Single and multiple choice options are shown in a mixed order, so the correct one is not
// usually in the same place. The order depends only on the question and option ids, so it
// stays the same on every visit, on resume and in the review screens. Questions whose
// options or explanations depend on position are left exactly as written.
function mixOptions(q) {
  if ((q.type !== "single" && q.type !== "multi") || !q.options || q.options.length < 3) return q;
  const fixedOption = /^\s*(?:[a-f][.)]\s|(?:true|false|yes|no|all|both|none|neither)\b|\d+(?:\s*(?:,|&|and)\s*\d+)*(?:\s+only)?\s*$)|\b(?:above|below)\b/i;
  const namesPosition = /\b[Oo]ptions? [A-F1-6]\b|(?:^|\n|\s)[A-F]\)\s|(?:^|\n)\s*[A-F]\.\s|\b(?:[Ff]irst|[Ss]econd|[Tt]hird|[Ff]ourth|[Ll]ast) (?:option|choice|answer)\b/;
  const texts = [q.explanation || "", ...q.options.map((o) => o.explanation || "")];
  if (q.options.some((o) => fixedOption.test(o.text)) || texts.some((t) => namesPosition.test(t))) return q;
  const rank = (s) => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return h;
  };
  return { ...q, options: [...q.options].sort((a, b) => rank(q.id + ":" + a.id) - rank(q.id + ":" + b.id)) };
}

// ---------- View switching ----------
// The site is a single page and each "page" is a view shown or hidden here.
// Every switch is also written to the browser history, so the browser's Back
// and Forward buttons move between views instead of leaving the site.
let historyStarted = false;
let resultsReady = false; // the results view has a finished test in it
let leavingTestByBack = false;

function currentView() {
  const v = document.querySelector(".view.active");
  return v ? v.id : null;
}

function show(viewId, fromHistory) {
  const leaving = currentView();
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.getElementById(viewId).classList.add("active");
  document.querySelector(".container").classList.toggle("wide", viewId === "view-test");
  // No Start or Install button in the header while a test is running or paused,
  // so a stray click can't walk away from it (see body.test-active in style.css).
  document.body.classList.toggle("test-active", viewId === "view-test" || viewId === "view-paused-test");
  closeHeaderMenu();
  // Switching views doesn't reset scroll position on its own — without this,
  // starting a test (or any other view switch) from partway down a long page
  // (e.g. the Choose Test grid) leaves the new view rendering mid-page instead
  // of at the top.
  window.scrollTo(0, 0);
  if (fromHistory) return;
  const entry = { view: viewId };
  // A running test and the paused-test screen are replaced rather than kept
  // in the history, so Back from the results (or after Pause) goes to the
  // page before the test, never to a test that has already ended.
  if (!historyStarted || leaving === viewId || leaving === "view-test" || leaving === "view-paused-test") {
    window.history.replaceState(entry, "");
  } else {
    window.history.pushState(entry, "");
  }
  historyStarted = true;
}

function closeOpenPopups() {
  document.getElementById("installHelpOverlay").classList.add("hidden");
  if (!document.getElementById("modeModalOverlay").classList.contains("hidden")) {
    document.getElementById("modeModalCancelBtn").click();
  }
  if (!document.getElementById("reportModalOverlay").classList.contains("hidden")) closeReportModal();
  document.querySelectorAll(".img-zoom").forEach((o) => o.click());
}

// Shows a view the browser's Back/Forward landed on. Views that only make
// sense right after doing something (a running test, results, the paused
// screen) fall back to the home page.
function showViewFromHistory(viewId) {
  let v = viewId && document.getElementById(viewId) ? viewId : null;
  if (v === "view-test") v = null;
  else if (v === "view-results" && !resultsReady) v = null;
  else if (v === "view-paused-test" && !loadPausedSession()) v = null;
  if (!v) v = "view-home";
  if (v === "view-choose-test") renderPracticePage();
  if (v === "view-paused-test") {
    const saved = loadPausedSession();
    document.getElementById("pausedTestName").textContent = saved.testName || saved.mode;
  }
  show(v, true);
  if (v !== viewId) window.history.replaceState({ view: v }, "");
}

window.addEventListener("popstate", async (e) => {
  const target = e.state && e.state.view;
  if (currentView() === "view-test" && !leavingTestByBack) {
    // Back pressed during a test: keep the test on screen and ask first,
    // the same question the header Home link asks.
    window.history.pushState({ view: "view-test" }, "");
    if (!document.getElementById("confirmModalOverlay").classList.contains("hidden")) return;
    closeOpenPopups();
    if (!(await showConfirm("Leave this test? Your progress on this attempt will be lost."))) return;
    clearInterval(session && session.timerHandle);
    clearPausedSession();
    leavingTestByBack = true;
    window.history.back();
    return;
  }
  leavingTestByBack = false;
  closeOpenPopups();
  showViewFromHistory(target);
});

// In-app replacement for the native window.confirm() dialog, which renders
// as an unstyled, browser-chrome popup that feels jarring and inconsistent
// with the rest of the app (especially on mobile, where it can be slow to
// register taps). Returns a Promise<boolean> — resolves true on OK, false on
// Cancel, clicking the overlay, or pressing Escape.
function showConfirm(message) {
  return new Promise((resolve) => {
    const overlay = document.getElementById("confirmModalOverlay");
    document.getElementById("confirmModalMessage").textContent = message;
    overlay.classList.remove("hidden");

    const okBtn = document.getElementById("confirmModalOkBtn");
    const cancelBtn = document.getElementById("confirmModalCancelBtn");

    const cleanup = (result) => {
      overlay.classList.add("hidden");
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      overlay.removeEventListener("click", onOverlayClick);
      document.removeEventListener("keydown", onKeydown);
      resolve(result);
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onOverlayClick = (e) => { if (e.target === overlay) cleanup(false); };
    const onKeydown = (e) => { if (e.key === "Escape") cleanup(false); };

    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    overlay.addEventListener("click", onOverlayClick);
    document.addEventListener("keydown", onKeydown);
  });
}

function stripHtml(html) {
  return html.replace(/<[^>]+>/g, "");
}

// ---------- Explanation formatting (best-effort reconstruction of structure) ----------
// Source explanations vary: some are already written with real \n\n paragraph breaks
// (anything we authored ourselves), others got flattened into one run-on string during
// doc import (no newlines at all). This does its best to rebuild headings, numbered
// lists, and bullet lists from whatever structure survived, and auto-links bare URLs.
// IMPORTANT: never list both a word and its own prefix here (e.g. "Reference" AND
// "References") — the shorter one will re-match *inside* text the longer one already
// produced, orphaning the remainder (this caused the "R" / "eferences ..." bug).
// Colon-suffixed singular forms are safe to keep alongside colon-less plurals since
// the colon makes them distinct substrings that can't collide.
const EXPL_HEADERS = [
  "Overall explanation", "References:", "Reference:",
  "Explanation:",
  "Exam Tips:", "Exam Tip:", "Key points:", "Key point:",
  "Keep in Mind:", "Keep in Mind", "Study Links:", "Study links:", "Study Links", "Study links",
  "Remember,", "Remember:", "FAQ:", "Key Takeaways.", "Key Takeaway:",
  "Other Roles (Incorrect Options):", "Important Limitations to Consider:",
  "Reference Links:", "Recommended Videos:", "What Environment Maker Can Do:",
  "Environments Overview:", "Roles and Security:",
  "Features of Gallery Control.", "Use Cases of Gallery Control.",
  "PL900 Tips:", "Common Pitfalls to Avoid",
];

// Recurring section-header phrases that have variable trailing content (so they
// can't just be exact strings in EXPL_HEADERS), confirmed by scanning the whole
// question bank for genuinely repeated patterns — not a generic "any Title Case
// phrase" rule, which mostly false-positives on product names like "Power
// Automate" mid-sentence. Each captures its own variable suffix (e.g. "Advantages
// of Using TLS") so the real heading text is preserved, just isolated onto its
// own line and bolded like the fixed EXPL_HEADERS.
const EXPL_HEADER_PATTERNS = [
  // Bare "Exam Tip" / "Exam Tips" (no colon) as one atomic pattern — listing
  // both forms separately in EXPL_HEADERS would have the shorter one
  // ("Exam Tip") re-match *inside* text the longer one ("Exam Tips") already
  // isolated, orphaning the trailing "s" (the exact bug that hit
  // References/Reference earlier this project). The colon-suffixed forms
  // above stay in EXPL_HEADERS since the colon makes them distinct strings.
  // "Exam Tip for PL-900" is one heading, not "Exam Tip" + a stray "for PL-900".
  /\bExam Tips?(?: for (?:the )?PL-?900(?: exam\b)?)?\b/g,
  // Same "singular vs plural" collision as Exam Tip(s) above — "Recommended
  // Youtube Video" (no colon, bare) used to sit in EXPL_HEADERS right next to
  // the plural "Recommended Youtube Videos:", and since EXPL_HEADERS applies
  // every entry in sequence to the same text, the bare singular form would
  // re-match *inside* the plural heading after it was isolated, orphaning the
  // trailing "s" (e.g. "Recommended Youtube Videos:" -> heading "Recommended
  // Youtube Video" + a stray "s" paragraph). One atomic pattern covering
  // both cases (colon optional, singular/plural, Youtube/YouTube) avoids it.
  /Recommended [Yy]ou[Tt]ube (?:[Vv]ideos?|[Ll]inks?)\b/g,
  // Bare "References" (no colon) — but ONLY right after a sentence/clause
  // boundary (". "/": "/string start), never mid-phrase. Without this
  // restriction it also matches inside compound terms like "Connection
  // References", tearing that phrase in half every time it appears.
  // The "\n\n" alternative catches "References" landing right after a
  // heading EXPL_HEADERS already isolated above (e.g. "Exam Tips:" leaves
  // "\n\nExam Tips\n\n   References ..." — the colon itself is gone by now).
  /(?:^|(?<=[.:]\s+)|(?<=\n\n\s*))References\b/g,
  // Not after "check": "Let's check why the other options..." is a sentence.
  /(?<!\bcheck )Why (?:the )?Other[s]?(?: Answers?| Options?)?\s*(?:Are|Is)\s*(?:Correct|Incorrect|Wrong|Right)\b(?: about saving\b)?/gi,
  // Same idea, but naming specific option letters instead of saying "other"
  // ("Why D and E are incorrect", "Why C is correct") — common when this
  // aside sits mid-list, between one lettered item's body and the next.
  /Why [A-H](?:\s*(?:and|,)\s*[A-H])*\s+(?:is|are)\s+(?:correct|incorrect|wrong|right)\b/gi,
  /Advantages of (?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or|with|using)(?:\s(?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or|with|using)){0,6}(?=\s[A-Z][a-z]|:|\.)/g,
  /Benefits of (?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or|with|using)(?:\s(?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or|with|using)){0,6}(?=\s[A-Z][a-z]|:|\.)/g,
  /Challenges (?:in|of|with) (?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or)(?:\s(?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or)){0,4}(?=\s[A-Z][a-z]|:|\.)/g,
  /Potential Downsides(?: to (?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or|all)(?:\s(?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or|all)){0,12})?(?=\s[A-Z][a-z]|:|\.)/g,
  /Key Focus Area\b/g,
  /Common Confusion(?: to Avoid)?\b/g,
  /Why (?:It|This) Matters\b/g,
  /Simple Example(?: in Power Automate\b)?/g,
];

function linkify(text) {
  // Some explanations already contain real <a href="..."> links (recovered
  // straight from the source docs), and some of THOSE have the raw URL itself
  // as the visible label rather than a nice title. A lookbehind on href="
  // alone only protects the attribute value — it does nothing for a bare URL
  // sitting as an anchor's own inner text, which this regex would happily
  // wrap in a second, nested <a>. So pull out every existing <a>...</a> tag
  // first (protecting both its href AND its label) and only linkify what's
  // left, regardless of what shape the pre-existing links take.
  const anchors = [];
  const withoutLinks = text.replace(/<a\s[^>]*>.*?<\/a>/g, (m) => {
    anchors.push(m);
    return `\x00LINK${anchors.length - 1}\x00`;
  });
  const linked = withoutLinks.replace(/(https?:\/\/[^\s<"]+)/g, (url) => {
    const clean = url.replace(/[.,;:)]+$/, "");
    const trailing = url.slice(clean.length);
    let label = clean.replace(/^https?:\/\//, "");
    if (label.length > 55) label = label.slice(0, 52) + "...";
    return `<a href="${clean}" target="_blank" rel="noopener noreferrer">${label}</a>${trailing}`;
  });
  return linked.replace(/\x00LINK(\d+)\x00/g, (_, i) => anchors[Number(i)]);
}

// Detects " * item * item * item" style bullets within a block of text.
function formatBullets(text) {
  // Allow the very first "*" marker to sit at the start of the string (no
  // leading intro text) too — not just after a preceding space — since a
  // heading that gets isolated onto its own paragraph upstream (EXPL_HEADERS/
  // EXPL_HEADER_PATTERNS) can leave the bullet text starting right at "* Item"
  // with nothing before it to anchor the original \s requirement to.
  const parts = text.split(/(?:^|\s)\*\s(?=\S)/);
  if (parts.length < 3) return null; // need at least 2 real bullet items
  const before = parts.shift().trim();
  return (before ? `<p>${linkify(before)}</p>` : "") + `<ul>${parts.map((p) => `<li>${linkify(p.trim())}</li>`).join("")}</ul>`;
}

// Detects "1. foo 2. bar 3. baz" style numbered lists within a block of text.
// The source data sometimes loses the leading "1." (it got consumed elsewhere
// during import), leaving a list that reads "2. ... 3. ... 4. ..." — still a
// real list, just missing its first marker — so this only requires 3+ RUNS of
// consecutive integers, not that the run starts at 1.
function formatNumbered(text) {
  const matches = [...text.matchAll(/(?:^|\s)(\d{1,2})[.)]\s/g)];
  const nums = matches.map((m) => parseInt(m[1], 10));
  const sequential = nums.length >= 3 && nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
  if (!sequential) return null;

  const before = text.slice(0, matches[0].index).trim();
  const itemTexts = matches.map((m, i) => {
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    return text.slice(start, end).trim();
  });

  // Each numbered item's own text can start with a title glued onto its
  // description (see splitEmbeddedTitle/splitGluedTitle) — an already-grouped
  // list like this is a much stronger signal than free prose, so even two
  // items sharing the shape is enough to trust it.
  const itemSplits = itemTexts.map((t) => splitEmbeddedTitle(t) || splitGluedTitle(t));
  const useSplits = itemSplits.filter(Boolean).length >= 2;

  const items = itemTexts.map((itemText, i) => {
    const split = useSplits ? itemSplits[i] : null;
    if (split) {
      const prefixPart = split.prefix ? `${linkify(split.prefix)}<br>` : "";
      return `<li>${prefixPart}<strong>${linkify(split.title)}</strong><br>${linkify(split.rest.trim())}</li>`;
    }
    return formatBullets(itemText) || `<li>${linkify(itemText)}</li>`;
  });
  // formatBullets() already returns full <ul> markup for items that contain sub-bullets;
  // wrap plain items in <li>, leave sub-list items as-is inside their own <li>.
  const html = items
    .map((it) => (it.startsWith("<ul>") || it.startsWith("<p>") ? `<li>${it}</li>` : it))
    .join("");
  // Recursively format the lead-in text too (it's often itself a run of short
  // "Term - definition." clauses that read much better one per line) instead
  // of dumping it into one dense paragraph.
  return (before ? formatSentences(before) : "") + `<ol>${html}</ol>`;
}

// Detects "A. foo B. bar D. baz" style lettered lists within a block of text
// (common where an explanation discusses several answer options by letter).
// Letters don't need to be perfectly consecutive — a discussion might skip a
// letter whose option didn't need explaining — just increasing, and each
// marker must be followed by a capitalized word so a stray "A." mid-sentence
// can't false-trigger this.
function formatLettered(text) {
  const matches = [...text.matchAll(/(?:^|\s)([A-H])[.)]\s(?=[A-Z])/g)];
  if (matches.length < 2) return null;
  const codes = matches.map((m) => m[1].charCodeAt(0));
  const increasing = codes.every((c, i) => i === 0 || c > codes[i - 1]);
  if (!increasing) return null;

  const before = text.slice(0, matches[0].index).trim();
  const itemTexts = matches.map((m, i) => {
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    return text.slice(start, end).trim();
  });

  // Same glued-title check as formatNumbered — a lettered list is just as
  // tightly grouped, so the same "2+ items share the shape" threshold applies.
  const itemSplits = itemTexts.map((t) => splitEmbeddedTitle(t) || splitGluedTitle(t));
  const useSplits = itemSplits.filter(Boolean).length >= 2;

  const items = matches.map((m, i) => {
    const split = useSplits ? itemSplits[i] : null;
    if (split) {
      const prefixPart = split.prefix ? `${linkify(split.prefix)}<br>` : "";
      return `<li><strong>${m[1]}.</strong> ${prefixPart}<strong>${linkify(split.title)}</strong><br>${linkify(split.rest.trim())}</li>`;
    }
    return `<li><strong>${m[1]}.</strong> ${linkify(itemTexts[i])}</li>`;
  });
  return (before ? formatSentences(before) : "") + `<ul class="lettered-list">${items.join("")}</ul>`;
}

// Detects a short (1-4 word) Title Case phrase glued directly onto the
// sentence that follows it by \xa0 (non-breaking space) instead of a real
// line break — a real, if easy to miss, structural signal preserved from the
// source docs. \xa0 also shows up throughout this content for perfectly
// ordinary spacing though, so this alone isn't trusted as proof of a heading;
// see the 3+ occurrence check in formatSentences below.
function splitEmbeddedTitle(sentence) {
  // Anchored at start-of-string OR right after ": "/". " so a leading intro
  // clause (e.g. "10 Use Cases for X: Troubleshooting Assistance The chatbot...")
  // doesn't hide the first item's title from matching — only what comes after
  // that point needs to look like a title, not the whole sentence.
  const m = sentence.match(/(?:^|[:.]\s)((?:[A-Z][a-zA-Z]*)(?:\s(?:[A-Z][a-zA-Z]*|and|of|for|the|in|to|on|or)|\s\([A-Z]{2,6}\)){0,4})\xa0(?=[A-Z][a-z])([\s\S]*)$/);
  if (!m) return null;
  const title = m[1].trim();
  const words = title.split(/\s+/);
  if (words.length === 1 && ["A", "An", "The", "I", "It", "This", "That"].includes(words[0])) return null;
  const titleStart = sentence.indexOf(title, m.index);
  return { prefix: sentence.slice(0, titleStart).trim(), title, rest: m[2] };
}

// Known camelCase brand/product/property names that must never be treated as
// a lost line break (e.g. "SharePoint", "PowerShell", "TabIndex") — without
// this list, a generic "lowercase immediately followed by uppercase" search
// mostly just matches these instead of real glued-together text, since a
// letter case change inside a single stylized word is far more common in
// this content than an actual missing space.
const GLUED_TITLE_SAFE_WORDS = [
  "SharePoint", "OneDrive", "ServiceNow", "PowerApps", "PowerAutomate", "PowerBI", "PowerPoint",
  "YouTube", "LinkedIn", "GitHub", "WordPress", "DevOps", "OneNote", "PayPal", "WebAPI", "iPhone",
  "iPad", "eBay", "MacBook", "LogicApps", "WebApp", "GraphQL", "OAuth", "JavaScript",
  "TypeScript", "NodeJS", "FedEx", "DocuSign", "QuickBooks",
  "AppSource", "TabIndex", "PowerFx", "DataSource", "OnSelect", "OnStart", "OnChange", "OnVisible",
  "PowerShell", "MySql", "MySQL", "iFrames", "iFrame", "OpenWeather", "AccessibleLabel", "ContextAware",
  "CrossPlatform", "OnClick", "OnHover",
];

// Same idea as splitEmbeddedTitle, but for the more common case where the
// title and body are glued with NO separator at all (not even \xa0) —
// e.g. "Business RulesBusiness Rules allow you to enforce...". Only trusted
// alongside the same 3+ occurrence check, and skips any match that falls
// inside a known safe word rather than a real word boundary.
function splitGluedTitle(sentence) {
  // The body normally starts with an ordinary Title-Case word ([A-Z][a-z]),
  // but sometimes it's an acronym instead ("...Policies" glued directly onto
  // "DLP policies control...") — [A-Z]{2,} catches that case too, but only
  // when a lowercase letter comes right before it (a genuine word boundary):
  // without that guard, the lazy word-match below stops after a single
  // letter anywhere INSIDE an existing acronym like "SQL" (matching "S" as a
  // "title" and misreading "QL" as the start of a new acronym).
  // Lazy (*?) on each word so it stops at the first valid boundary — a real
  // space between title words, or the lookahead below — instead of greedily
  // swallowing straight through a glued word into the acronym that follows
  // it (turning "Policies" + "DLP" into the single garbled word "PoliciesD").
  const m = sentence.match(/(?:^|[:.]\s)((?:[A-Z][a-zA-Z]*?)(?:\s(?:[A-Z][a-zA-Z]*?|and|of|for|the|in|to|on|or)|\s\([A-Z]{2,6}\)){0,4})(?=[A-Z][a-z]|(?<=[a-z])[A-Z]{2,})/);
  if (!m) return null;
  const title = m[1].trim();
  const words = title.split(/\s+/);
  if (words.length === 1 && ["A", "An", "The", "I", "It", "This", "That"].includes(words[0])) return null;

  const bodyStart = m.index + m[0].length;
  const window = sentence.slice(Math.max(0, bodyStart - 15), bodyStart + 15);
  if (GLUED_TITLE_SAFE_WORDS.some((w) => window.includes(w))) return null;

  const titleStart = sentence.indexOf(title, m.index);
  return { prefix: sentence.slice(0, titleStart).trim(), title, rest: sentence.slice(bodyStart) };
}

// Splits a run of prose into one <p> per sentence, so a long explanation reads
// as short, scannable lines instead of one dense paragraph. Existing <a> tags
// are pulled out first so a period inside a link's own visible text (rare,
// but possible) can never split the tag itself in half.
// Detects "Lead-in clause: Item one. Item two. Item three." — a short
// bulleted list flattened into plain sentences on import, with the items
// only separated from their intro by a colon (no period, so the normal
// sentence splitter leaves the intro and first item glued together). Only
// trusted when the colon clause is followed by 3+ more short sentences
// running to the end of the block — a single short "Note: one thing." aside
// isn't a list and is left as plain prose.
function extractColonList(sentences) {
  for (let i = 0; i < sentences.length; i++) {
    const m = sentences[i].match(/^(.*?:)\s+(\S.*)$/);
    if (!m) continue;
    const items = [m[2], ...sentences.slice(i + 1)];
    const isShort = (s) => s.split(/\s+/).length <= 18;
    if (items.length >= 3 && items.every(isShort)) {
      return { before: sentences.slice(0, i), intro: m[1], items };
    }
  }
  return null;
}

function formatSentences(text) {
  const anchors = [];
  const safe = text.replace(/<a [^>]*>.*?<\/a>/g, (m) => {
    anchors.push(m);
    return `\x00A${anchors.length - 1}\x00`;
  });
  // Uppercase is included alongside lowercase/digit here so a sentence
  // ending in an acronym ("...Knowledge Sources = Q&A.") still splits before
  // the next one — by this point formatLettered has already claimed any
  // genuine "A. ... B. ..." list (2+ increasing letters), so a lone
  // "X." here is essentially never a real list marker. Two abbreviation
  // shapes are excluded outright: "vs." (never a sentence end — "Standard
  // vs. Custom Tables" must stay one phrase), and a single capital letter
  // followed by a period used as an inline answer reference ("...B.
  // Microsoft 365 admin centre" must stay one phrase, not split after "B.").
  const sentences = safe
    .split(/(?<!\bvs\.)(?<!\b[A-Z]\.)(?<=[a-zA-Z0-9\)"']\.)\s+(?=[A-Z])/g)
    .map((s) => s.trim())
    .filter(Boolean)
    // A bare list number ("1.") belongs to the sentence after it, never on a
    // line of its own.
    .reduce((out, s) => {
      if (out.length && /^\d{1,2}\.$/.test(out[out.length - 1])) out[out.length - 1] += ` ${s}`;
      else out.push(s);
      return out;
    }, []);
  if (sentences.length < 2) return `<p>${linkify(text)}</p>`;

  const restore = (s) => linkify(s.replace(/\x00A(\d+)\x00/g, (_, i2) => anchors[Number(i2)]));

  const colonList = extractColonList(sentences);
  if (colonList) {
    const beforeHtml = colonList.before.map((s) => `<p>${restore(s)}</p>`).join("");
    const introHtml = `<p><strong>${restore(colonList.intro)}</strong></p>`;
    const itemsHtml = `<ul>${colonList.items.map((it) => `<li>${restore(it)}</li>`).join("")}</ul>`;
    return beforeHtml + introHtml + itemsHtml;
  }

  // Named-list detection: if the same "Title glued to Sentence" shape (with
  // or without \xa0 between them) shows up 3+ times in this one explanation,
  // it's a deliberate list of named items (e.g. "10 Use Cases..." or
  // "Business Rules...") whose structure got flattened on import — put each
  // title on its own bold line, with the description starting fresh on the
  // next line. A single match elsewhere is left untouched, since on its own
  // it's far more likely an incidental product name than a real heading.
  const splits = sentences.map((s) => splitEmbeddedTitle(s) || splitGluedTitle(s));
  const titleCount = splits.filter(Boolean).length;

  return sentences
    .map((s, i) => {
      const split = titleCount >= 3 ? splits[i] : null;
      if (!split) return `<p>${restore(s)}</p>`;
      const prefixPart = split.prefix ? `<p>${restore(split.prefix)}</p>` : "";
      return `${prefixPart}<p><strong>${restore(split.title)}</strong></p><p>${restore(split.rest.trim())}</p>`;
    })
    .join("");
}

// Detects a run of 3+ "Term: Description" items marked by a colon right after
// a short (1-4 word) Title Case term — either a plain colon or one preceded
// by \xa0 (e.g. "Polling Trigger\xa0: ...", "Customizable Layout: ...") — and
// renders them as a real bulleted list, one <li> per term. Common for
// definition-style content that got flattened into one dense paragraph on
// import, especially where several items in a row have no period separating
// them at all. Only trusted at 3+ matches so an incidental single "Note: ..."
// aside is left as plain prose.
function formatTermList(text) {
  // Protect any existing <a> tags first — the term regex below scans for
  // "Word: " boundaries anywhere in the text, and without this a link's own
  // visible label (e.g. "...Power Platform DLP Policy: Everything...") could
  // get sliced in half right through the tag.
  const anchors = [];
  const safe = text.replace(/<a [^>]*>.*?<\/a>/g, (m) => {
    anchors.push(m);
    return `\x00A${anchors.length - 1}\x00`;
  });
  // Reinsert the real anchor tags (no re-linkifying — formatSentences/linkify
  // downstream already handle that on their own inputs).
  const reinsertAnchors = (s) => s.replace(/\x00A(\d+)\x00/g, (_, i2) => anchors[Number(i2)]);
  const restore = (s) => linkify(reinsertAnchors(s));

  // The first word must be capitalized; later words may be Title-Case too
  // ("Polling Trigger:") or plain lowercase ("Task management:") — both
  // conventions show up in the source. The 3+ match requirement below is what
  // keeps this safe: a single lowercase-tailed clause before a colon is far
  // too common in ordinary prose to trust on its own.
  // "Example:" is excluded from matching as its own term — it always reads
  // better folded into the item it illustrates than broken out as its own
  // bullet.
  const termRe =
    /(?:^|(?<=[.\s]))(?!Example\b)([A-Z][a-zA-Z]*(?:-[a-zA-Z]+)*(?:[\s\xa0][a-zA-Z][a-zA-Z]*(?:-[a-zA-Z]+)*){0,3}(?:\s\([A-Za-z][A-Za-z ]*\))?)\xa0?:\s(?=[A-Z0-9])/g;
  const matches = [...safe.matchAll(termRe)];
  if (matches.length < 3) return null;

  const before = safe.slice(0, matches[0].index).trim();
  const items = matches.map((m, i) => {
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : safe.length;
    const term = m[1].replace(/\xa0/g, " ").trim();
    const body = safe.slice(start, end).trim();
    return { term, body };
  });

  const beforeHtml = before ? formatSentences(reinsertAnchors(before)) : "";

  // An item whose body comes up empty (its colon was immediately followed by
  // the NEXT item's term, with nothing of its own in between — e.g. "Key
  // Points: Power Automate for Desktop: ...") is actually a plain lead-in
  // label for the items that follow, not a real bullet. Render it as its own
  // paragraph instead of an empty <li>, splitting the list at that point —
  // this can happen more than once, and not only at the very start.
  const segments = [];
  let group = [];
  for (const it of items) {
    if (!it.body) {
      if (group.length) {
        segments.push({ type: "ul", items: group });
        group = [];
      }
      segments.push({ type: "p", text: it.term });
    } else {
      group.push(it);
    }
  }
  if (group.length) segments.push({ type: "ul", items: group });

  // A lead-in label kept its colon (not forced into a period) and is bolded —
  // it's introducing the group that follows, not ending a sentence, so "Owner:"
  // stays "Owner:" rather than becoming the confusing "Owner."
  const segmentsHtml = segments
    .map((seg) =>
      seg.type === "p"
        ? `<p><strong>${restore(seg.text)}:</strong></p>`
        : `<ul>${seg.items.map((it) => `<li><strong>${restore(it.term)}</strong>: ${restore(it.body)}</li>`).join("")}</ul>`
    )
    .join("");

  return beforeHtml + segmentsHtml;
}

function formatBlock(p) {
  return formatNumbered(p) || formatLettered(p) || formatBullets(p) || formatTermList(p) || formatSentences(p);
}

// Splits one side of a matching question ("A. Item, B. Item" or "item; item; item")
// into individual {marker, text} entries, preferring explicit letter/number
// markers when present and falling back to semicolon- or comma-separated items.
function splitMatchItems(raw) {
  const letterMatches = [...raw.matchAll(/(?:^|\s)([A-Z])[.)]\s(?=[A-Za-z])/g)];
  if (letterMatches.length >= 2) {
    return letterMatches.map((m, i) => {
      const start = m.index + m[0].length;
      const end = i + 1 < letterMatches.length ? letterMatches[i + 1].index : raw.length;
      return { marker: m[1], text: raw.slice(start, end).replace(/[,.;]\s*$/, "").trim() };
    });
  }
  const numMatches = [...raw.matchAll(/(?:^|\s)(\d{1,2})[.)]\s(?=[A-Za-z])/g)];
  if (numMatches.length >= 2) {
    return numMatches.map((m, i) => {
      const start = m.index + m[0].length;
      const end = i + 1 < numMatches.length ? numMatches[i + 1].index : raw.length;
      return { marker: m[1], text: raw.slice(start, end).replace(/[,.;]\s*$/, "").trim() };
    });
  }
  const parts = raw.includes(";") ? raw.split(";") : raw.split(",");
  return parts
    .map((s) => s.replace(/\.\s*$/, "").trim())
    .filter(Boolean)
    .map((t) => ({ marker: null, text: t }));
}

// "Match each X to Y" stems name exactly two lists ("Types: A. ... B. ..." /
// "Descriptions: ... ; ...") — this pulls those two lists apart and lays them
// out as a real two-column table, one row per item, IN THE ORDER GIVEN (never
// cross-matched to the correct answer — that would hand out the answer before
// you've attempted the question). Only fires when there are exactly two
// "Label:" sections with at least two items on each side. The sides may differ
// in length (six connectors, two categories): the shorter one gets blank cells.
// Anything messier falls back to the simple line-per-item layout below, which
// is always safe.
function formatMatchingTable(text) {
  const labelMatches = [...text.matchAll(/\b([A-Z][a-zA-Z]*(?:\s[a-zA-Z]+){0,2}):\s/g)];
  if (labelMatches.length !== 2) return null;

  const introText = text.slice(0, labelMatches[0].index).trim();
  const leftLabel = labelMatches[0][1];
  const leftRaw = text.slice(labelMatches[0].index + labelMatches[0][0].length, labelMatches[1].index).trim();
  const rightLabel = labelMatches[1][1];
  const rightRaw = text.slice(labelMatches[1].index + labelMatches[1][0].length).trim();

  const leftItems = splitMatchItems(leftRaw);
  const rightItems = splitMatchItems(rightRaw);
  if (leftItems.length < 2 || rightItems.length < 2) return null;

  const cell = (item, mark) => (item ? `<td><strong>${item.marker || mark}.</strong> ${item.text}</td>` : "<td></td>");
  const rows = Array.from({ length: Math.max(leftItems.length, rightItems.length) }, (_, i) =>
    `<tr>${cell(leftItems[i], String.fromCharCode(65 + i))}${cell(rightItems[i], String(i + 1))}</tr>`
  ).join("");

  return `
    ${introText ? `<p class="match-intro">${introText}</p>` : ""}
    <table class="match-table">
      <thead><tr><th>Left: ${leftLabel}</th><th>Right: ${rightLabel}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

// "Match each X to Y" question stems arrive as one dense run-on paragraph
// ("Apps: Power Apps, Power Automate. Scenarios: A. ... B. ... C. ...").
// Tries the real two-column table first; if the text doesn't cleanly split
// into two equal-length lists, falls back to one line per label/item instead
// — still far more readable than the original run-on, just not a table.
// Only ever called for question text starting with "Match each"/"Match the
// following", and always falls back to the untouched original if neither
// approach finds real list structure, so it can never make an ordinary
// question worse.
function formatMatchingQuestionText(text) {
  if (!/^match (each|the following)/i.test(text.trim())) return text;

  const table = formatMatchingTable(text);
  if (table) return table;

  let working = text;
  working = working.replace(/\s*\b([A-Z][a-zA-Z]*(?:\s[a-zA-Z]+){0,2}):\s/g, "\n$1: ");
  working = working.replace(/\s([A-H])\.\s(?=[A-Z])/g, "\n$1. ");
  working = working.replace(/\s(\d{1,2})\.\s(?=[A-Z])/g, "\n$1. ");
  working = working.replace(/;\s*/g, "\n");
  const lines = working
    .split("\n")
    .map((s) => s.trim().replace(/,$/, ""))
    .filter(Boolean);
  if (lines.length < 3) return text;
  // Bold just the label — a bare "Tasks:"/"Places:" line in full, or the
  // "1."/"A." marker at the start of an item line — not the whole line
  // (the surrounding .question-text is already bold by default; without
  // this every line would render fully bold, including the descriptions).
  return lines
    .map((l) => {
      const bareLabel = l.match(/^([A-Za-z][A-Za-z ]*:)$/);
      // Extra top margin (via match-section) so the left-column list and the
      // right-column list read as two visually distinct groups, not one
      // continuous run of lines — matters most on longer 5-6 item matches.
      if (bareLabel) return `<div class="match-line match-section"><strong>${bareLabel[1]}</strong></div>`;
      const marker = l.match(/^((?:[A-H]|\d{1,2})\.)\s(.*)$/);
      if (marker) return `<div class="match-line"><strong>${marker[1]}</strong> ${marker[2]}</div>`;
      return `<div class="match-line">${l}</div>`;
    })
    .join("");
}

// "For each statement, decide Yes or No: A; B; C." question stems run every
// statement together in one dense sentence, which is hard to scan against a
// "Yes / No / Yes" style answer option. Numbers each statement onto its own
// line so it's obvious which answer slot maps to which claim.
function formatYesNoQuestionText(text) {
  const m = text.match(/^([\s\S]*?for each statement\b[^:]*?decide\s+yes\s+or\s+no\s*:\s*)([\s\S]+)$/i);
  if (!m) return null;
  const intro = m[1].trim();
  const items = m[2]
    .split(/(?:\d+\)\s*|;\s*)/)
    .map((s) => s.replace(/^[;\s]+|[;\s]+$/g, "").replace(/\.\s*$/, "").trim())
    .filter(Boolean);
  if (items.length < 2) return null;
  const itemsHtml = items.map((it, i) => `<div class="match-line"><strong>${i + 1}.</strong> ${it}.</div>`).join("");
  return `<p class="match-intro">${intro}</p>${itemsHtml}`;
}

function formatQuestionText(text) {
  text = text.replace(/→|➔|➡/g, "-");
  text = text.replace(/_{3,}-\w+/g, '<span class="nowrap">$&</span>');
  // A handful of true/false stems bury "true or false" mid-sentence after a
  // narrative setup ("...the facilitator asks: true or false, after creating
  // ...") instead of leading with it — hard to scan since the actual claim
  // being judged blends into the setup. Only fires when something real comes
  // before it (never at the very start, where "True or false:" already reads
  // fine as the first thing in the stem) and always renders the same way:
  // capitalized, on its own line, with the claim starting fresh on the next.
  text = text.replace(/(\S)\s+true or false\s*[:,]\s*/i, "$1<br><br>True or False:<br><br>");
  // A matching stem may open with a short situation before "Match each ...".
  // Keep that situation as it is and format only the matching part.
  const lead = text.match(/^([\s\S]*?<br\s*\/?>\s*<br\s*\/?>)\s*(match (?:each|the following)[\s\S]*)$/i);
  if (lead) return lead[1] + formatMatchingQuestionText(lead[2]);
  if (/^match (each|the following)/i.test(text.trim())) return formatMatchingQuestionText(text);
  return formatYesNoQuestionText(text) || text;
}

function formatExplanation(raw) {
  if (!raw) return "";

  // Arrow characters (from source docx bullets like "Manager -> Approves") render
  // inconsistently across fonts/platforms; a plain ASCII arrow is more reliable.
  raw = raw.replace(/→|➔|➡/g, "-");

  // A handful of explanations start with a stray literal "Explanation" word
  // before the actual content (e.g. "Explanation Everyone must approve: ...")
  // — pure noise, since this text already renders under its own "EXPLANATION"
  // heading in the UI.
  raw = raw.replace(/^Explanation\s+(?=[A-Z])/, "");

  // Reference tables, and pictures with a credit line, are set aside whole, so the
  // heading and sentence rules below never rewrite what is inside them. Each one
  // gets a paragraph of its own.
  const tables = [];
  raw = raw.replace(/<(table|figure)\b[\s\S]*?<\/\1>/g, (m) => {
    tables.push(m);
    return `\n\n\x00TBL${tables.length - 1}\x00\n\n`;
  });

  // Pull out any embedded <img> tags so they don't get mangled, restore them after.
  // The placeholder uses \x00 (a character .trim()/whitespace regexes never touch)
  // rather than plain spaces — an image sitting at the very end of a paragraph would
  // otherwise have its trailing space stripped by the .trim() below, leaving the
  // restore regex with nothing to match and a literal " IMG0" leaking into the output.
  const imgTags = [];
  let text = raw.replace(/<img[^>]*>/g, (m) => {
    imgTags.push(m);
    return `\x00IMG${imgTags.length - 1}\x00`;
  });

  // Break known section headers onto their OWN isolated paragraph (blank line on both
  // sides) so they render as sub-headings rather than getting merged into body text.
  const headerNames = new Set(EXPL_HEADERS.map((h) => h.replace(/:$/, "")));
  EXPL_HEADERS.forEach((h) => {
    text = text.split(h).join(`\n\n${h.replace(/:$/, "")}\n\n`);
  });

  // Same idea for headers with variable trailing content ("Advantages of Using
  // TLS", "Why Other Options Are Incorrect") — isolate onto their own paragraph,
  // wrapped in a \x02...\x02 sentinel since the captured text varies per match
  // and can't be looked up in the fixed headerNames set below.
  EXPL_HEADER_PATTERNS.forEach((re) => {
    text = text.replace(re, (m) => `\n\n\x02${m.trim()}\x02\n\n`);
  });

  // A source header like "Why the other options are incorrect:" has its
  // trailing colon (or, for the variable-content patterns, a trailing period
  // or — when the source phrased the heading as a question, "Why others are
  // wrong?" — a question mark) fall just outside the pattern match above
  // (only the heading phrase itself is captured) — strip that dangling
  // punctuation so it doesn't become its own orphaned ":", ".", or "?"
  // paragraph (a lone "?" starting the very next sentence, exactly this
  // spot, is always this leftover — never a real mid-sentence "?").
  text = text.replace(/(\x02\n\n)\s*[:.?]\s*/g, "$1");

  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

  // A paragraph becomes a heading if its entire (trimmed) content is exactly one
  // of the known header names, or the whole thing is a \x02-wrapped dynamic
  // header — never just "the first character of any paragraph" (that was the
  // earlier bug: every paragraph got its first letter sliced off).
  let html = paragraphs
    .map((p) => {
      const table = p.match(/^\x00TBL(\d+)\x00$/);
      if (table) return tables[Number(table[1])];
      if (headerNames.has(p)) return `<h4 class="expl-heading">${p}</h4>`;
      const dynamicHeading = p.match(/^\x02(.+)\x02$/);
      if (dynamicHeading) return `<h4 class="expl-heading">${dynamicHeading[1]}</h4>`;
      return formatBlock(p);
    })
    .join("");

  html = html.replace(/\x00IMG(\d+)\x00/g, (_, i) => imgTags[Number(i)]);

  // Consecutive reference links separated by only a space (common in
  // "References"/"Recommended Video" sections with several links in a row)
  // have touching underlines with no visible gap, reading as one merged link.
  // Break each back-to-back link onto its own line.
  html = html.replace(/<\/a>\s+(?=<a )/g, "</a><br>");

  return html;
}

// Builds "why each option is right/wrong" + the Overall Explanation card,
// shared by Practice mode's post-check reveal and the Results review list.
// Per-option explanations only exist for single/multi/truefalse questions
// re-matched back to their source doc; anything else (or a question with no
// recovered per-option text) just falls back to the Overall Explanation alone.
function renderExplanationBreakdown(q, given) {
  // Per-option breakdown is supported for these 3 types regardless of whether
  // any option actually has recovered per-option text — a question where NONE
  // of its options have one still gets the breakdown UI, just with a generic
  // "This is not the right option" fallback on each wrong answer instead of a
  // blank card, so every question looks consistent rather than some silently
  // having no breakdown at all.
  const supportsOptionExpl = (q.type === "single" || q.type === "multi" || q.type === "truefalse") && Array.isArray(q.options);

  let optionsHtml = "";
  if (supportsOptionExpl) {
    optionsHtml =
      `<div class="option-breakdown">` +
      q.options
        .map((opt) => {
          const isCorrect = q.correct.includes(opt.id);
          const wasGiven = given.includes(opt.id);
          let cls = "option-expl-item";
          if (isCorrect) cls += " correct";
          else if (wasGiven) cls += " incorrect";
          const tag = isCorrect ? "Correct answer" : wasGiven ? "Your answer" : "";
          const mark = isCorrect ? "✓" : wasGiven ? "✗" : "";
          const explBody = opt.explanation
            ? formatExplanation(opt.explanation)
            : isCorrect
            ? ""
            : "<p>This is not the right option.</p>";
          return `
            <div class="${cls}">
              <div class="option-expl-label">${mark ? `<span class="option-expl-mark">${mark}</span> ` : ""}${opt.text}${
                tag ? `<span class="option-expl-tag">${tag}</span>` : ""
              }</div>
              ${explBody ? `<div class="option-expl-text">${explBody}</div>` : ""}
            </div>`;
        })
        .join("") +
      `</div>`;
  }

  return `
    ${optionsHtml}
    <div class="explanation-card">
      <div class="explanation-title">${supportsOptionExpl ? "Overall Explanation" : "Explanation"}</div>
      <div class="explanation-body">${formatExplanation(q.explanation)}</div>
    </div>
  `;
}

// ---------- Image viewer ----------
// Table and diagram images shrink to unreadable text on a phone, so a tap opens
// the picture at a readable width that can be panned and pinch-zoomed.
const ZOOMABLE = ".question-text img, .explanation-body img, .option-expl-text img, .review-item img";

function openImageZoom(img) {
  const overlay = document.createElement("div");
  overlay.className = "img-zoom";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", "Enlarged image");
  const big = document.createElement("img");
  big.src = img.src;
  big.alt = img.alt;
  // Never wider than the picture itself; at least screen width, at most 800px.
  const wanted = Math.min(img.naturalWidth || 800, 800);
  big.style.width = `${Math.max(wanted, Math.min(window.innerWidth - 24, img.naturalWidth || wanted))}px`;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "img-zoom-close";
  close.setAttribute("aria-label", "Close image");
  close.textContent = "×";
  const shut = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e) => { if (e.key === "Escape") shut(); };
  overlay.addEventListener("click", shut);
  document.addEventListener("keydown", onKey);
  overlay.append(close, big);
  document.body.appendChild(overlay);
  close.focus();
}

document.addEventListener("click", (e) => {
  const hint = e.target.closest && e.target.closest(".tap-hint");
  if (hint && hint.previousElementSibling && hint.previousElementSibling.matches("img")) {
    openImageZoom(hint.previousElementSibling);
    return;
  }
  const img = e.target.closest && e.target.closest(ZOOMABLE);
  if (img) openImageZoom(img);
});

// On a phone the pictures shrink to fit the screen, so each one gets a
// "Tap to enlarge" line under it (shown on phones only, see style.css).
function addTapHints(root) {
  root.querySelectorAll(ZOOMABLE).forEach((img) => {
    const next = img.nextElementSibling;
    if (next && next.classList.contains("tap-hint")) return;
    const hint = document.createElement("span");
    hint.className = "tap-hint";
    hint.textContent = "🔍 Tap the picture to enlarge";
    img.after(hint);
  });
}
new MutationObserver((records) => {
  for (const r of records) {
    for (const n of r.addedNodes) {
      if (n.nodeType === 1 && (n.matches("img") || n.querySelector("img"))) addTapHints(document.body);
    }
  }
}).observe(document.body, { childList: true, subtree: true });

// ---------- Laptop test screen: Flag / Report share the Previous / Skip line ----------
// On laptop and desktop widths the Flag for review and Report Question controls
// sit on the same line as the Previous / Skip buttons so the whole question fits
// on screen without scrolling. On narrower screens they stay inside the question
// card as before.
const TEST_WIDE = window.matchMedia("(min-width: 1100px)");
function placeTestControls() {
  const flag = document.getElementById("flagToggle");
  const prev = document.getElementById("prevQBtn");
  const pad = document.querySelector("#view-test .q-body-pad");
  if (!flag || !prev || !pad) return;
  const flagRow = flag.closest(".btn-row");
  const bottomRow = prev.parentElement;
  if (!flagRow || !bottomRow) return;
  if (TEST_WIDE.matches) {
    if (flagRow.parentElement !== bottomRow) bottomRow.insertBefore(flagRow, bottomRow.firstChild);
  } else if (flagRow.parentElement !== pad) {
    pad.appendChild(flagRow);
  }
}
if (TEST_WIDE.addEventListener) TEST_WIDE.addEventListener("change", placeTestControls);
else if (TEST_WIDE.addListener) TEST_WIDE.addListener(placeTestControls);

// ---------- Boot ----------
// Deter casual copying of question content: block the context menu, text
// selection, and copy/cut/paste. Not a real security boundary (view-source
// still works), just friction against right-click-and-copy.
document.addEventListener("contextmenu", (e) => e.preventDefault());
const inField = (e) => e.target.closest && e.target.closest("input, textarea");
document.addEventListener("selectstart", (e) => { if (!inField(e)) e.preventDefault(); });
document.addEventListener("copy", (e) => { if (!inField(e)) e.preventDefault(); });
document.addEventListener("cut", (e) => { if (!inField(e)) e.preventDefault(); });
document.addEventListener("paste", (e) => { if (!inField(e)) e.preventDefault(); });

async function boot() {
  placeTestControls();
  // One-time opt-in so the site owner's own manual testing on the live site can be told
  // apart from real visitors in the test-start log, without collecting anything (no IP,
  // no login) from anyone else. ?lrtest=owner sets it; ?lrtest=clear removes it.
  const lrtestParam = new URLSearchParams(location.search).get("lrtest");
  if (lrtestParam === "owner") localStorage.setItem("lr_owner_mode", "1");
  else if (lrtestParam === "clear") localStorage.removeItem("lr_owner_mode");

  // Load the question bank defensively: if this fetch fails or the response is
  // malformed (flaky connection, offline, etc.), fall back to an empty array
  // instead of throwing — an uncaught rejection here would abort boot() before
  // ANY event listener below got wired up, silently breaking every button on
  // the site (not just test-taking), including nav that doesn't even need
  // question data. A visible banner tells the visitor to refresh instead.
  try {
    const res = await fetch("questions.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    ALL_QUESTIONS = (await res.json()).map(mixOptions);
  } catch (err) {
    console.error("Failed to load questions.json:", err);
    ALL_QUESTIONS = [];
  }

  DB.migrateSignInData();
  const pausedSession = loadPausedSession();
  if (pausedSession) {
    // A test was left paused (or an accidental refresh caught it mid-test) --
    // that decision (resume or discard) takes priority over the normal
    // home page.
    showPausedTestScreen(pausedSession);
  } else {
    show("view-home");
    logHomePageVisit();
  }
  document.querySelectorAll(".paused-resume-btn").forEach((btn) => btn.addEventListener("click", resumePausedTest));
  document.querySelectorAll(".paused-start-over-btn").forEach((btn) => btn.addEventListener("click", startOverPausedTest));

  // Header brand name doubles as a home link from anywhere in the app
  const goHome = () => {
    if (session && document.getElementById("view-test").classList.contains("active")) {
      goHomeFromTest();
    } else {
      show("view-home");
    }
  };
  document.getElementById("appHomeLink").addEventListener("click", goHome);

  // Header About / Contact links, available from anywhere in the app
  document.getElementById("headerAboutBtn").addEventListener("click", () => show("view-about"));
  document.getElementById("headerContactBtn").addEventListener("click", () => show("view-contact"));

  // ☰ menu button, and closing the menu by choosing an item, clicking elsewhere or Escape
  const menuBtn = document.getElementById("headerMenuBtn");
  menuBtn.addEventListener("click", () => {
    const menu = document.getElementById("headerMenu");
    const open = !menu.classList.contains("open");
    menu.classList.toggle("open", open);
    menuBtn.setAttribute("aria-expanded", String(open));
    menuBtn.textContent = open ? "✕" : "☰";
  });
  document.getElementById("headerMenu").addEventListener("click", (e) => {
    if (e.target.closest("button")) closeHeaderMenu();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".app-header")) closeHeaderMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.getElementById("headerMenu").classList.contains("open")) {
      closeHeaderMenu();
      menuBtn.focus();
    }
  });

  // Install App buttons (header menu, top and bottom of the home page)
  document.querySelectorAll(".install-app-btn").forEach((b) => b.addEventListener("click", onInstallClick));
  document.getElementById("installBarYesBtn").addEventListener("click", () => {
    onInstallClick(); // first, so the browser's install box opens straight from this click
    answerInstallBar();
  });
  document.getElementById("installBarNoBtn").addEventListener("click", answerInstallBar);
  updateInstallButtons();
  document.getElementById("aboutGoHomeBtn").addEventListener("click", goHome);
  document.getElementById("contactGoHomeBtn").addEventListener("click", goHome);
  document.getElementById("contactForm").addEventListener("submit", onContactSubmit);
  document.getElementById("reportModalCancelBtn").addEventListener("click", closeReportModal);
  document.getElementById("reportModalSubmitBtn").addEventListener("click", onReportSubmit);

  // Footer legal pages, available from anywhere in the app
  document.getElementById("footerDisclaimerBtn").addEventListener("click", () => show("view-disclaimer"));
  document.getElementById("footerPrivacyBtn").addEventListener("click", () => show("view-privacy"));
  document.getElementById("footerCookieBtn").addEventListener("click", () => show("view-cookies"));
  document.getElementById("disclaimerGoHomeBtn").addEventListener("click", goHome);
  document.getElementById("privacyGoHomeBtn").addEventListener("click", goHome);
  document.getElementById("cookiesGoHomeBtn").addEventListener("click", goHome);

  // Home page -> practice page
  const goToChooseTest = () => showPracticePage();
  document.getElementById("homeReadyBtn").addEventListener("click", goToChooseTest);
  // Same button repeated at the bottom of the home page (after the
  // screenshots, above the copyright note) so a visitor who scrolls all the
  // way down doesn't have to scroll back up to start.
  document.getElementById("homeReadyBtnBottom").addEventListener("click", goToChooseTest);
  document.getElementById("headerStartBtn").addEventListener("click", goToChooseTest);
  document.getElementById("chooseTestGoHomeBtn").addEventListener("click", () => show("view-home"));
  document.getElementById("clearHistoryBtn").addEventListener("click", async () => {
    if (!(await showConfirm("Delete all your past attempts from this browser? This cannot be undone."))) return;
    DB.clearHistory();
    renderPracticePage();
  });

  document.getElementById("submitTestBtn").addEventListener("click", onSubmitTest);
  document.getElementById("prevQBtn").addEventListener("click", () => gotoQuestion(session.index - 1));
  // On the last question this button's label switches to "Submit Test →" (see
  // renderQuestion), but it was still wired to gotoQuestion(index + 1) — an
  // out-of-bounds index gotoQuestion silently ignores, so the click did
  // nothing at all. Route to onSubmitTest() whenever there's no next question.
  document.getElementById("nextQBtn").addEventListener("click", () => {
    if (session.index >= session.questions.length - 1) {
      onSubmitTest();
    } else {
      gotoQuestion(session.index + 1);
    }
  });

  // Up/Down arrows move between questions during a test, so you don't have
  // to reach for the mouse every single question — but only once the learner
  // has actively clicked into the question's answer options. Without this
  // "armed" gate, Up/Down would hijack the arrow keys' normal job (scrolling
  // the page) everywhere on the test view, all the time. Clicking anywhere
  // outside the answer options disarms it again, so plain page scrolling
  // with the arrow keys works normally there.
  let arrowNavArmed = false;
  document.addEventListener("click", (e) => {
    arrowNavArmed = !!e.target.closest("#questionBody");
  });
  // Ignored while typing in a fill-in-the-blank field (or any other input) so
  // arrow keys still work normally there, and only active while the test
  // view is actually showing.
  document.addEventListener("keydown", (e) => {
    if (!session || !document.getElementById("view-test").classList.contains("active")) return;
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    if (!arrowNavArmed) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    e.preventDefault();
    if (e.key === "ArrowDown") gotoQuestion(session.index + 1);
    else gotoQuestion(session.index - 1);
  });
  document.getElementById("testPauseBtn").addEventListener("click", () => pauseTest());
  document.getElementById("testCancelBtn").addEventListener("click", () => cancelTest());
  document.getElementById("backToDashBtn").addEventListener("click", () => {
    showPracticePage();
    // The results page can be scrolled well down (full question review);
    // switching views doesn't reset scroll position on its own, so without
    // this the destination view renders starting mid-page instead of at top.
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  if (ALL_QUESTIONS.length === 0) {
    const banner = document.createElement("div");
    banner.className = "card load-error-banner";
    banner.innerHTML = `⚠️ The question bank didn't load (connection hiccup). <button id="reloadQuestionsBtn" class="btn small">Refresh</button>`;
    document.querySelector(".container").prepend(banner);
    document.getElementById("reloadQuestionsBtn").addEventListener("click", () => location.reload());
  }

  // Floating back-to-top button — shows once you've scrolled, works on every page
  const backToTopBtn = document.getElementById("backToTopBtn");
  window.addEventListener("scroll", () => {
    backToTopBtn.classList.toggle("visible", window.scrollY > 400);
  });
  backToTopBtn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
}

async function goHomeFromTest() {
  if (!(await showConfirm("Leave this test? Your progress on this attempt will be lost."))) return;
  clearInterval(session && session.timerHandle);
  clearPausedSession();
  show("view-home");
}

async function cancelTest() {
  if (!(await showConfirm("Cancel this test? Your progress on this attempt will be lost."))) return;
  clearInterval(session && session.timerHandle);
  clearPausedSession();
  showPracticePage();
}

// ---------- Contact form (delivered via FormSubmit.co — free, no backend needed) ----------
async function onContactSubmit(e) {
  e.preventDefault();
  const name = document.getElementById("contactName").value.trim();
  const email = document.getElementById("contactEmail").value.trim();
  const message = document.getElementById("contactMessage").value.trim();
  const status = document.getElementById("contactStatus");
  const btn = document.getElementById("contactSubmitBtn");

  if (!name || !/^\S+@\S+\.\S+$/.test(email) || !message) {
    status.textContent = "Please fill in your name, a valid email, and a message.";
    status.className = "contact-status error";
    return;
  }

  btn.disabled = true;
  status.textContent = "Sending...";
  status.className = "contact-status sending";

  try {
    const res = await fetch("https://formsubmit.co/ajax/rlashmibai@gmail.com", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        name,
        email,
        message,
        _subject: `LR PL900 Practice Test: feedback from ${name}`,
      }),
    });
    if (!res.ok) throw new Error("Request failed");
    status.textContent = "Thanks! Your message has been sent.";
    status.className = "contact-status ok";
    document.getElementById("contactForm").reset();
  } catch (err) {
    status.textContent = "Something went wrong sending that. Please try again in a moment.";
    status.className = "contact-status error";
  } finally {
    btn.disabled = false;
  }
}

// ---------- Report a question issue (same FormSubmit.co delivery as the contact form) ----------
let reportTargetQuestion = null; // set when the modal opens; the question currently being reported

function openReportModal(q) {
  reportTargetQuestion = q;
  document.getElementById("reportDetails").value = "";
  document.querySelectorAll("#reportModalOverlay input[type=checkbox]").forEach((cb) => (cb.checked = false));
  document.getElementById("reportStatus").textContent = "";
  document.getElementById("reportStatus").className = "report-status";
  document.getElementById("reportModalOverlay").classList.remove("hidden");
}

function closeReportModal() {
  document.getElementById("reportModalOverlay").classList.add("hidden");
  reportTargetQuestion = null;
}

async function onReportSubmit() {
  const reasons = [...document.querySelectorAll("#reportModalOverlay input[type=checkbox]:checked")].map((cb) => cb.value);
  const details = document.getElementById("reportDetails").value.trim();
  const status = document.getElementById("reportStatus");

  if (!reasons.length) {
    status.textContent = "Please select at least one reason.";
    status.className = "report-status error";
    return;
  }
  if (!reportTargetQuestion) return; // shouldn't happen, but never send a report with no question attached

  const q = reportTargetQuestion;
  status.textContent = "Sending...";
  status.className = "report-status sending";

  try {
    const res = await fetch("https://formsubmit.co/ajax/rlashmibai@gmail.com", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        _subject: `LR PL900 Practice Test: question report (${q.id})`,
        site: "PL900",
        questionId: q.id,
        testSet: q.testSet,
        section: q.section,
        questionText: stripHtml(q.text).slice(0, 300),
        reasons: reasons.join(", "),
        details: details || "(none)",
      }),
    });
    if (!res.ok) throw new Error("Request failed");
    status.textContent = "Thanks! Your report has been sent.";
    status.className = "report-status ok";
    setTimeout(closeReportModal, 1200);
  } catch (err) {
    status.textContent = "Something went wrong sending that. Please try again.";
    status.className = "report-status error";
  }
}

// ---------- Practice page ----------
function getSections() {
  return [...new Set(ALL_QUESTIONS.map((q) => q.section))];
}

// Renders the 12 test-set buttons into the given container element id.
function renderTestGrid(containerId) {
  const grid = document.getElementById(containerId);
  if (!grid) return;
  grid.innerHTML = "";
  for (let n = 1; n <= TEST_SET_COUNT; n++) {
    const count = ALL_QUESTIONS.filter((q) => q.testSet === n).length;
    const btn = document.createElement("button");
    btn.className = "test-tile";
    btn.innerHTML = `<div class="test-tile-num">PL900 Practice Test ${n}</div><div class="test-tile-sub">${count} questions</div>`;
    btn.addEventListener("click", () => openModeModal(n));
    grid.appendChild(btn);
  }
}

function testSetLabel(n) {
  return `PL900 Practice Test ${n}`;
}

// Mode chooser pop-up: a test tile opens it; Practice Mode starts the test with the
// answer after each question ("immediate"), Timed Mode with the timer and answers at
// the end ("deferred"). Cancel, clicking outside, or Escape closes it.
function openModeModal(n) {
  const overlay = document.getElementById("modeModalOverlay");
  document.getElementById("modeModalTest").textContent = testSetLabel(n);
  overlay.classList.remove("hidden");
  const choices = [...overlay.querySelectorAll(".mode-choice")];
  const cleanup = () => {
    overlay.classList.add("hidden");
    choices.forEach((b) => (b.onclick = null));
    overlay.onclick = null;
    document.getElementById("modeModalCancelBtn").onclick = null;
    document.removeEventListener("keydown", onKeydown);
  };
  const onKeydown = (e) => { if (e.key === "Escape") cleanup(); };
  choices.forEach((b) => {
    b.onclick = () => { cleanup(); startTest("testset", n, b.dataset.mode); };
  });
  overlay.onclick = (e) => { if (e.target === overlay) cleanup(); };
  document.getElementById("modeModalCancelBtn").onclick = cleanup;
  document.addEventListener("keydown", onKeydown);
  choices[0].focus();
}

function showPracticePage() {
  renderPracticePage();
  show("view-choose-test");
}

function renderPracticePage() {
  renderTestGrid("chooseTestGrid");

  // Section buttons — topic practice always uses immediate (practice-test) feedback
  const sections = getSections();
  const list = document.getElementById("sectionList");
  list.innerHTML = "";
  sections.forEach((sec) => {
    const count = ALL_QUESTIONS.filter((q) => q.section === sec).length;
    const row = document.createElement("div");
    row.className = "section-item";
    const weight = EXAM_WEIGHTS[sec] ? ` (${EXAM_WEIGHTS[sec]})` : "";
    row.innerHTML = `
      <div>
        <div>${sec}${weight}</div>
        <div class="count">${count} question${count === 1 ? "" : "s"}</div>
      </div>
      <button class="btn secondary" data-section="${sec}">Practice this topic</button>
    `;
    row.querySelector("button").addEventListener("click", () => startTest("section", sec, "immediate"));
    list.appendChild(row);
  });

  // History table
  const history = DB.getHistory();
  document.getElementById("clearHistoryBtn").style.display = history.length ? "" : "none";
  const tbody = document.getElementById("historyBody");
  tbody.innerHTML = "";
  if (history.length === 0) {
    document.getElementById("historyEmpty").style.display = "block";
    document.getElementById("historyTable").style.display = "none";
  } else {
    document.getElementById("historyEmpty").style.display = "none";
    document.getElementById("historyTable").style.display = "table";
    history.forEach((a) => {
      const tr = document.createElement("tr");
      const pct = Math.round((a.score / a.total) * 100);
      tr.innerHTML = `
        <td>${new Date(a.date).toLocaleDateString()} ${new Date(a.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
        <td>${a.mode}</td>
        <td>${a.score}/${a.total}</td>
        <td><span class="badge ${pct >= PASS_PERCENT ? "pass" : "fail"}">${pct}%</span></td>
        <td>${formatDuration(a.timeTakenSec)}</td>
      `;
      tbody.appendChild(tr);
    });
  }
}

function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

// ---------- Scoring helper ----------
// "ordering" questions are order-sensitive; every other type is a set comparison
// (so answer order for multi-select doesn't matter, but sequence does for ordering).
function isAnswerCorrect(q, given) {
  if (!given || given.length === 0) return false;
  if (q.type === "ordering") {
    return given.length === q.correct.length && given.every((v, i) => v === q.correct[i]);
  }
  if (q.type === "fillblank") {
    // Case, spaces and hyphens are ignored ("no-code" = "no code"). q.correct may list other accepted answers.
    const norm = (s) => s.toLowerCase().replace(/[\s\-‐-―]+/g, "");
    return q.correct.some((c) => norm(c) === norm(given[0]));
  }
  const a = [...given].sort();
  const b = [...q.correct].sort();
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

// ---------- Test engine ----------
// feedbackMode: "deferred" (Timed Test — answers/explanations shown only at the end)
//            or "immediate" (Practice Test — check each answer as you go)
function startTest(mode, param, feedbackMode) {
  logTestStart(mode, param);
  let questions;
  let minutes;
  let modeLabel;
  let testName;

  if (mode === "testset") {
    // Fixed order (sorted by id, same numeric sort the admin panel uses) rather
    // than shuffled, so "Question #N" always refers to the same question every
    // attempt and matches the same question's position in the admin panel.
    questions = sortById(ALL_QUESTIONS.filter((q) => q.testSet === param));
    minutes = TEST_SET_MINUTES;
    testName = `PL900 Practice Test ${param}`;
    modeLabel = `${testName} (${feedbackMode === "immediate" ? "Practice" : "Timed"})`;
  } else {
    questions = shuffle(ALL_QUESTIONS.filter((q) => q.section === param));
    minutes = SECTION_TEST_MINUTES;
    testName = param;
    modeLabel = param;
  }

  session = {
    mode: modeLabel,
    testName, // plain test/section name, no "(Practice)"/"(Timed)" suffix -- shown as testNameLabel
    feedbackMode, // "deferred" | "immediate"
    questions,
    index: 0,
    answers: {}, // qid -> array of selected option ids (order matters for "ordering" type)
    checked: {}, // qid -> true once "Check Answer" has been clicked (immediate mode only)
    flagged: new Set(),
    visited: new Set(), // qid -> seen at least once; visited-but-unanswered = "skipped", never-visited = blank
    startedAt: Date.now(),
    timerMode: feedbackMode === "immediate" ? "countup" : "countdown",
    durationSec: minutes * 60,
    remainingSec: minutes * 60,
    elapsedSec: 0,
    timerHandle: null,
  };

  document.getElementById("modeBadge").textContent = feedbackMode === "immediate" ? "Practice mode" : "Timed exam mode";
  document.getElementById("modeBadge").className = "mode-badge " + (feedbackMode === "immediate" ? "practice" : "timed");
  document.getElementById("testNameLabel").textContent = testName;

  renderQuestionSidebar();
  renderNavGrid();
  renderQuestion();
  startTimer();
  savePausedSession();
  show("view-test");
}

// Numeric-aware sort by id (q2 before q10, not after) — this is the fixed
// order each of the 12 numbered tests uses, so "Question #N" stays stable
// across attempts.
function sortById(arr) {
  return [...arr].sort((a, b) => {
    const aNum = parseInt((a.id.match(/\d+/) || [0])[0], 10);
    const bNum = parseInt((b.id.match(/\d+/) || [0])[0], 10);
    return aNum - bNum || a.id.localeCompare(b.id);
  });
}

function shuffle(arr) {
  arr = [...arr];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Starting order for an "ordering" question: shuffled, and never already correct.
function startingOrder(q) {
  const ids = q.options.map((o) => o.id);
  let order = shuffle(ids);
  while (ids.length > 1 && order.every((id, i) => id === q.correct[i])) order = shuffle(ids);
  return order;
}

// An ordering answer as text, keeping the sequence of the ids passed in.
function orderingText(q, ids) {
  return ids.map((id, i) => `${i + 1}. ${q.options.find((o) => o.id === id).text}`).join(" → ");
}

function startTimer() {
  updateTimerDisplay();
  session.timerHandle = setInterval(() => {
    if (session.timerMode === "countdown") {
      session.remainingSec--;
      updateTimerDisplay();
      if (session.remainingSec <= 0) {
        clearInterval(session.timerHandle);
        finishTest();
        return;
      }
    } else {
      session.elapsedSec++;
      updateTimerDisplay();
    }
    // Autosave every tick (once a second) -- catches an accidental refresh or
    // closed tab without needing to hook every individual answer/flag/nav
    // click separately. Cheap: just a JSON.stringify of plain data into
    // localStorage, no network involved.
    savePausedSession();
  }, 1000);
}

// ---------- Pause / resume a test ----------
// Nothing persists a test in progress today -- closing the tab or refreshing
// mid-test silently loses everything, and Cancel/leaving intentionally
// discards. This saves enough to fully reconstruct `session` later: the
// literal list of question ids (not just a testSet/section param) so it
// works whether the question order was deterministic (testSet mode,
// sortById) or shuffled per-attempt (section mode) -- either way, resuming
// just re-maps the saved ids back through ALL_QUESTIONS in the same order.
// Sets don't survive JSON.stringify as sets, so flagged/visited are spread
// into plain arrays here and rebuilt with `new Set(...)` on resume.
const PAUSED_SESSION_KEY = "pl900_paused_session";

function savePausedSession() {
  if (!session) return;
  const saved = {
    version: 1,
    savedAt: Date.now(),
    testName: session.testName,
    mode: session.mode,
    feedbackMode: session.feedbackMode,
    questionIds: session.questions.map((q) => q.id),
    index: session.index,
    answers: session.answers,
    checked: session.checked,
    flagged: [...session.flagged],
    visited: [...session.visited],
    timerMode: session.timerMode,
    durationSec: session.durationSec,
    remainingSec: session.remainingSec,
    elapsedSec: session.elapsedSec,
  };
  try {
    localStorage.setItem(PAUSED_SESSION_KEY, JSON.stringify(saved));
  } catch (err) {
    // Storage full/unavailable (private browsing, quota) -- pausing/autosave
    // just silently doesn't work rather than breaking the test itself.
  }
}

function clearPausedSession() {
  localStorage.removeItem(PAUSED_SESSION_KEY);
}

function loadPausedSession() {
  try {
    const raw = localStorage.getItem(PAUSED_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

// Shown instead of the home page whenever a saved session exists
// (at boot, and right after Pause is clicked) -- a dedicated screen rather
// than a banner mixed into a busy home page, so resuming/discarding is the
// one decision on screen instead of competing with everything else there.
function showPausedTestScreen(saved) {
  document.getElementById("pausedTestName").textContent = saved.testName || saved.mode;
  show("view-paused-test");
}

// Stops the timer, saves a final snapshot, and leaves the test without
// discarding anything -- unlike Cancel/"leave this test" (which explicitly
// warn progress will be lost), Pause is non-destructive so it needs no
// confirm dialog, just an immediate save-and-show-the-paused-screen.
function pauseTest() {
  if (!session) return;
  clearInterval(session.timerHandle);
  savePausedSession();
  showPausedTestScreen(loadPausedSession());
}

function resumePausedTest() {
  const saved = loadPausedSession();
  if (!saved) return;
  const questions = saved.questionIds.map((id) => ALL_QUESTIONS.find((q) => q.id === id)).filter(Boolean);
  if (questions.length !== saved.questionIds.length) {
    // Question content changed since this was paused (or failed to load) --
    // can't safely reconstruct the exact same test, so bail out cleanly
    // instead of resuming with holes in the question list.
    clearPausedSession();
    showPracticePage();
    alert("Sorry, this paused test can no longer be resumed. Please start a new test.");
    return;
  }
  session = {
    mode: saved.mode,
    testName: saved.testName,
    feedbackMode: saved.feedbackMode,
    questions,
    index: saved.index,
    answers: saved.answers,
    checked: saved.checked,
    flagged: new Set(saved.flagged),
    visited: new Set(saved.visited),
    startedAt: Date.now(),
    timerMode: saved.timerMode,
    durationSec: saved.durationSec,
    remainingSec: saved.remainingSec,
    elapsedSec: saved.elapsedSec,
    timerHandle: null,
  };
  document.getElementById("modeBadge").textContent = saved.feedbackMode === "immediate" ? "Practice mode" : "Timed exam mode";
  document.getElementById("modeBadge").className = "mode-badge " + (saved.feedbackMode === "immediate" ? "practice" : "timed");
  document.getElementById("testNameLabel").textContent = saved.testName;
  renderQuestionSidebar();
  renderNavGrid();
  renderQuestion();
  startTimer();
  show("view-test");
}

function startOverPausedTest() {
  clearPausedSession();
  showPracticePage();
}

function updateTimerDisplay() {
  const el = document.getElementById("timerDisplay");
  const sec = session.timerMode === "countdown" ? session.remainingSec : session.elapsedSec;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  el.textContent = `${m}:${String(s).padStart(2, "0")}`;
  el.classList.toggle("low", session.timerMode === "countdown" && session.remainingSec <= 60);
}

// ---------- Question sidebar (replaces the old numbered grid) ----------
function renderQuestionSidebar() {
  const list = document.getElementById("questionSidebarList");
  list.innerHTML = "";
  session.questions.forEach((q, i) => {
    const row = document.createElement("div");
    row.className = "sidebar-q-row";
    const preview = stripHtml(q.text);
    row.innerHTML = `
      <span class="sidebar-q-flag">🔖</span>
      <div class="sidebar-q-text">
        <div class="sidebar-q-num">Question ${i + 1}</div>
        <div class="sidebar-q-preview">${preview.length > 70 ? preview.slice(0, 70) + "…" : preview}</div>
      </div>
    `;
    row.addEventListener("click", () => gotoQuestion(i));
    list.appendChild(row);
  });
  updateQuestionSidebar();
}

function updateQuestionSidebar() {
  const list = document.getElementById("questionSidebarList");
  [...list.children].forEach((row, i) => {
    const q = session.questions[i];
    const given = session.answers[q.id];
    const answered = given && given.length > 0;
    row.className = "sidebar-q-row";
    if (i === session.index) row.classList.add("current");
    if (session.feedbackMode === "immediate" && session.checked[q.id]) {
      row.classList.add(isAnswerCorrect(q, given) ? "correct" : "incorrect");
    } else if (answered) {
      row.classList.add("answered");
    } else if (session.visited.has(q.id) && i !== session.index) {
      row.classList.add("skipped");
    }
    if (session.flagged.has(q.id)) row.classList.add("flagged");
  });

  const total = session.questions.length;
  document.getElementById("progressCount").textContent = `${session.index + 1}/${total}`;
  document.getElementById("progressBarFill").style.width = `${Math.round(((session.index + 1) / total) * 100)}%`;

  updateNavGrid();
}

// ---------- Compact overview grid (right side): complete / skipped / flagged ----------
function renderNavGrid() {
  const grid = document.getElementById("navGrid");
  grid.innerHTML = "";
  session.questions.forEach((q, i) => {
    const btn = document.createElement("button");
    btn.textContent = i + 1;
    btn.addEventListener("click", () => gotoQuestion(i));
    grid.appendChild(btn);
  });
  updateNavGrid();
}

function updateNavGrid() {
  const grid = document.getElementById("navGrid");
  [...grid.children].forEach((btn, i) => {
    const q = session.questions[i];
    // The grid can still hold the previous, longer test's cells (renderNavGrid
    // rebuilds it right after the sidebar) -- there is no question for those.
    if (!q) return;
    const given = session.answers[q.id];
    const answered = given && given.length > 0;
    btn.className = "";
    if (i === session.index) btn.classList.add("current");
    if (answered) btn.classList.add("complete");
    else if (session.visited.has(q.id) && i !== session.index) btn.classList.add("skipped");
    if (session.flagged.has(q.id)) btn.classList.add("flagged");
  });
}

function gotoQuestion(i) {
  if (i < 0 || i >= session.questions.length) return;
  session.index = i;
  renderQuestion();
  // Next/Skip/Prev can be pressed after scrolling down to read the previous
  // question's explanation — without this, the new question renders off the
  // top of the viewport and the page just looks blank until the user scrolls
  // back up themselves. On narrow screens the overview grid sits below the
  // question (see the max-width: 900px block in style.css), so the page top
  // is right above the question.
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderQuestion() {
  const q = session.questions[session.index];
  session.visited.add(q.id);
  document.getElementById("qTopicBar").textContent = q.section;
  document.getElementById("qNumberLabel").textContent = `Question #${session.index + 1}`;
  // innerHTML (not textContent) so a question can include an <img> if needed
  document.getElementById("questionText").innerHTML = formatQuestionText(q.text);

  const body = document.getElementById("questionBody");
  body.innerHTML = "";

  const selected = session.answers[q.id] || [];
  const locked = session.feedbackMode === "immediate" && session.checked[q.id];

  if (q.type === "single" || q.type === "truefalse") {
    q.options.forEach((opt) => {
      const div = document.createElement("div");
      let cls = "option";
      if (selected.includes(opt.id)) cls += " selected";
      if (locked) {
        cls += " locked";
        if (q.correct.includes(opt.id)) cls += " correct";
        else if (selected.includes(opt.id)) cls += " incorrect";
      }
      div.className = cls;
      div.innerHTML = `<input type="radio" ${selected.includes(opt.id) ? "checked" : ""} tabindex="-1" /> ${opt.text}`;
      if (!locked) {
        div.addEventListener("click", () => {
          session.answers[q.id] = [opt.id];
          renderQuestion();
          updateQuestionSidebar();
        });
      }
      body.appendChild(div);
    });
  } else if (q.type === "multi") {
    const hint = document.createElement("div");
    hint.className = "question-meta";
    hint.style.marginBottom = "8px";
    hint.textContent = "Select all that apply";
    body.appendChild(hint);
    q.options.forEach((opt) => {
      const div = document.createElement("div");
      let cls = "option";
      if (selected.includes(opt.id)) cls += " selected";
      if (locked) {
        cls += " locked";
        if (q.correct.includes(opt.id)) cls += " correct";
        else if (selected.includes(opt.id)) cls += " incorrect";
      }
      div.className = cls;
      div.innerHTML = `<input type="checkbox" ${selected.includes(opt.id) ? "checked" : ""} tabindex="-1" /> ${opt.text}`;
      if (!locked) {
        div.addEventListener("click", () => {
          const set = new Set(selected);
          set.has(opt.id) ? set.delete(opt.id) : set.add(opt.id);
          session.answers[q.id] = [...set];
          renderQuestion();
          updateQuestionSidebar();
        });
      }
      body.appendChild(div);
    });
  } else if (q.type === "fillblank") {
    if (q.clue) {
      const clue = document.createElement("div");
      clue.className = "question-meta";
      clue.style.marginBottom = "8px";
      clue.textContent = `Clue: ${q.clue}`;
      body.appendChild(clue);
    }
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Type your answer";
    input.value = selected[0] || "";
    input.disabled = locked;
    if (locked) {
      input.classList.add(isAnswerCorrect(q, selected) ? "correct-input" : "incorrect-input");
    }
    input.addEventListener("input", () => {
      session.answers[q.id] = [input.value];
      updateQuestionSidebar();
      const checkBtn = document.querySelector("#checkAnswerArea button");
      if (checkBtn) checkBtn.disabled = input.value.trim().length === 0;
    });
    body.appendChild(input);
  } else if (q.type === "ordering") {
    const hint = document.createElement("div");
    hint.className = "question-meta";
    hint.style.marginBottom = "8px";
    hint.textContent = locked ? "Your order is shown below" : "Use the arrows to put these in the correct order";
    body.appendChild(hint);

    // Initialize with a shuffled order the first time it's viewed
    let order = selected.length ? selected : startingOrder(q);
    session.answers[q.id] = order;

    const ul = document.createElement("ul");
    ul.className = "order-list";
    order.forEach((optId, idx) => {
      const opt = q.options.find((o) => o.id === optId);
      const li = document.createElement("li");
      if (locked) li.className = optId === q.correct[idx] ? "correct" : "incorrect";
      li.innerHTML = `
        <span>${idx + 1}. ${opt.text}</span>
        ${
          locked
            ? ""
            : `<span class="order-btns">
                <button type="button" data-dir="up" ${idx === 0 ? "disabled" : ""}>↑</button>
                <button type="button" data-dir="down" ${idx === order.length - 1 ? "disabled" : ""}>↓</button>
              </span>`
        }
      `;
      if (!locked) {
        li.querySelector('[data-dir="up"]').addEventListener("click", () => moveOrderItem(q, idx, -1));
        li.querySelector('[data-dir="down"]').addEventListener("click", () => moveOrderItem(q, idx, 1));
      }
      ul.appendChild(li);
    });
    body.appendChild(ul);
  }

  // Flag toggle (checkbox — checked state is intrinsic, so no re-render needed here)
  const flagEl = document.getElementById("flagToggle");
  flagEl.checked = session.flagged.has(q.id);
  flagEl.onchange = () => {
    session.flagged.has(q.id) ? session.flagged.delete(q.id) : session.flagged.add(q.id);
    updateQuestionSidebar();
  };

  // Report Question button — rebound each render so it always reports the
  // question currently on screen.
  document.getElementById("reportQuestionBtn").onclick = () => openReportModal(q);

  // Check-answer / instant-feedback area (Practice Test mode only)
  const checkArea = document.getElementById("checkAnswerArea");
  checkArea.innerHTML = "";
  if (session.feedbackMode === "immediate") {
    if (!locked) {
      // Read afresh: an ordering question records its shown order while it renders.
      const hasAnswer = (session.answers[q.id] || []).length > 0;
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.textContent = "Check Answer";
      btn.disabled = !hasAnswer;
      btn.addEventListener("click", () => {
        session.checked[q.id] = true;
        renderQuestion();
        updateQuestionSidebar();
      });
      checkArea.appendChild(btn);
    } else {
      const given = session.answers[q.id] || [];
      const correct = isAnswerCorrect(q, given);
      const correctText =
        q.type === "fillblank"
          ? q.correct[0]
          : q.type === "ordering"
          ? orderingText(q, q.correct)
          : q.options.filter((o) => q.correct.includes(o.id)).map((o) => o.text).join(", ");
      const hasOptionExpl =
        (q.type === "single" || q.type === "multi" || q.type === "truefalse") &&
        Array.isArray(q.options) &&
        q.options.some((o) => o.explanation);
      const wrap = document.createElement("div");
      wrap.innerHTML = `
        <div class="verdict-banner ${correct ? "correct" : "incorrect"}">
          <div class="verdict-title">${correct ? "✓ Correct" : "✗ Incorrect"}</div>
          ${!correct && !hasOptionExpl ? `<div class="verdict-answer">Correct answer: ${correctText}</div>` : ""}
        </div>
        ${renderExplanationBreakdown(q, given)}
      `;
      checkArea.appendChild(wrap);
    }
  }

  // Prev/Next/Submit — always available. You can skip a question (answered, flagged,
  // or blank) and come back to it later via the sidebar, same as the real exam.
  const isLast = session.index === session.questions.length - 1;
  document.getElementById("prevQBtn").disabled = session.index === 0;
  document.getElementById("nextQBtn").textContent = isLast ? "Submit Test →" : "Skip / Next →";
  document.getElementById("nextQBtn").disabled = false;

  updateQuestionSidebar();
}

function moveOrderItem(q, idx, delta) {
  const order = session.answers[q.id];
  const newIdx = idx + delta;
  if (newIdx < 0 || newIdx >= order.length) return;
  [order[idx], order[newIdx]] = [order[newIdx], order[idx]];
  renderQuestion();
}

async function onSubmitTest() {
  const unanswered = session.questions.filter((q) => !session.answers[q.id] || session.answers[q.id].length === 0).length;
  const msg = unanswered > 0
    ? `You have ${unanswered} unanswered question(s). Submit anyway?`
    : "Submit this test now?";
  if (!(await showConfirm(msg))) return;
  finishTest();
}

function finishTest() {
  clearInterval(session.timerHandle);
  clearPausedSession();

  let correctCount = 0;
  const reviewItems = session.questions.map((q) => {
    const given = session.answers[q.id] || [];
    const isCorrect = isAnswerCorrect(q, given);
    if (isCorrect) correctCount++;
    return { question: q, given, isCorrect };
  });

  const timeTakenSec =
    session.timerMode === "countdown" ? session.durationSec - session.remainingSec : session.elapsedSec;

  const attempt = {
    date: Date.now(),
    mode: session.mode,
    score: correctCount,
    total: session.questions.length,
    timeTakenSec,
    review: reviewItems.map((r) => ({
      qid: r.question.id,
      given: r.given,
      isCorrect: r.isCorrect,
    })),
  };

  DB.saveAttempt(attempt);

  renderResults(reviewItems, attempt);
  resultsReady = true;
  show("view-results");
}

function renderResults(reviewItems, attempt) {
  const pct = Math.round((attempt.score / attempt.total) * 100);
  document.getElementById("scorePct").textContent = `${pct}%`;
  document.getElementById("scoreDetail").textContent =
    `${attempt.score} / ${attempt.total} correct · ${attempt.mode} · ${formatDuration(attempt.timeTakenSec)}`;
  const badge = document.getElementById("passBadge");
  badge.textContent = pct >= PASS_PERCENT ? "Pass" : "Below passing (70%)";
  badge.className = "badge " + (pct >= PASS_PERCENT ? "pass" : "fail");

  // Section breakdown
  const bySection = {};
  reviewItems.forEach((r) => {
    const sec = r.question.section;
    bySection[sec] = bySection[sec] || { correct: 0, total: 0 };
    bySection[sec].total++;
    if (r.isCorrect) bySection[sec].correct++;
  });
  const secBody = document.getElementById("sectionBreakdownBody");
  secBody.innerHTML = "";
  Object.entries(bySection).forEach(([sec, s]) => {
    const weight = EXAM_WEIGHTS[sec] ? ` (${EXAM_WEIGHTS[sec]})` : "";
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${sec}${weight}</td><td>${s.correct}/${s.total}</td>`;
    secBody.appendChild(tr);
  });

  // Full review
  const reviewList = document.getElementById("reviewList");
  reviewList.innerHTML = "";
  reviewItems.forEach((r, i) => {
    const q = r.question;
    const div = document.createElement("div");
    div.className = "review-item";
    const givenText =
      q.type === "fillblank"
        ? r.given[0] || "(no answer)"
        : q.type === "ordering"
        ? orderingText(q, r.given) || "(no answer)"
        : q.options.filter((o) => r.given.includes(o.id)).map((o) => o.text).join(", ") || "(no answer)";
    const correctText =
      q.type === "fillblank"
        ? q.correct[0]
        : q.type === "ordering"
        ? orderingText(q, q.correct)
        : q.options.filter((o) => q.correct.includes(o.id)).map((o) => o.text).join(", ");
    const hasOptionExpl =
      (q.type === "single" || q.type === "multi" || q.type === "truefalse") &&
      Array.isArray(q.options) &&
      q.options.some((o) => o.explanation);
    div.innerHTML = `
      <div class="question-meta">Question ${i + 1} · ${q.section}</div>
      <div class="question-text" style="font-size:1.05rem; font-weight:400;">${formatQuestionText(q.text)}</div>
      <div class="verdict-banner ${r.isCorrect ? "correct" : "incorrect"}">
        <div class="verdict-title">${r.isCorrect ? "✓ Correct" : "✗ Incorrect"}</div>
        <div class="verdict-answer">Your answer: ${givenText}</div>
        ${!r.isCorrect && !hasOptionExpl ? `<div class="verdict-answer">Correct answer: ${correctText}</div>` : ""}
      </div>
      ${renderExplanationBreakdown(q, r.given || [])}
      <div class="btn-row" style="justify-content:flex-end;">
        <button class="btn ghost small report-question-btn" type="button">⚠️ Report Question</button>
      </div>
    `;
    div.querySelector(".report-question-btn").addEventListener("click", () => openReportModal(q));
    reviewList.appendChild(div);
  });
}

boot();
