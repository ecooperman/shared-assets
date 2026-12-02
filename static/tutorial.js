// Tutorials: a small shared wrapper around Driver.js (vendor/driver/, MIT) that gives every app the same "Tutorials" menu and the same
// way of pointing at the real page. An app only supplies its scripts as plain data. See README.md ("Tutorials") for the full contract.
//
//   Tutorials.register([
//     {
//       id: "around",                       // unique within the app; the finished checkmark is remembered under it
//       page: "/",                          // optional: the page step 1 is on (default: wherever it is started); started from
//                                           // another page, the tutorial goes there first
//       title: "Find your way around",
//       summary: "A quick look at the page.",
//       series: "Selling an item",          // optional: a numbered group, followed in order (the group's title)
//       position: 1,                        // optional: place in the series (1, 2, 3 ...)
//       needs: { label: "at least one item", check: () => boolean },   // optional: what must exist first
//       before: async () => {},             // optional, once before step 1; return false to cancel
//       after: ({ completed }) => {},       // optional, when it ends for any reason: put the page back as it was
//       steps: [
//         {
//           page: "/pickups.html",              // optional, written before `target`: this step and the ones after it are on that
//                                               // page of the same app; the runner goes there and carries on (see "tutorials that
//                                               // cross pages" below). A tutorial never crosses into another app: link to that
//                                               // app's own tutorial instead (https://other.../?tutorial=<id>)
//           target: '[data-tour="add-item"]',   // a data-tour attribute, never a styling class
//           text: "What this is and what to do.",
//           advanceOn: "click",                 // "click": the person clicks the highlighted thing | "input": types in it, then
//                                               // leaves the box (or presses Enter) | "next": only Next (the default)
//           title: "...",                       // optional heading (default: the tutorial's title)
//           before: async () => {},             // optional: open the panel this step points into (runs before it is looked for)
//           lookOnly: true,                     // optional: the highlighted thing can not be pressed (a button that would save)
//           missing: "No items yet.",           // optional: why it is skipped when the target is not on the page
//           stopIfMissing: true,                // optional: if the target is not on the page, the tutorial stops here with `missing`
//                                               // in a caption and a Close button (not marked finished), instead of skipping on
//                                               // through steps that all depend on this one
//           side: "bottom",                     // optional: which side the caption sits on
//         },
//       ],
//     },
//   ]);
//   Tutorials.openMenu();      // the menu of small tutorials (finished ones checkmarked, series numbered with progress)
//   Tutorials.run("around");   // start one directly
//
// While a tutorial runs, every form submit on the page is blocked (a tutorial never saves anything), the page behind the dim layer can not
// be clicked, and Next / Back / Skip are always there. A step whose target is not on the page is skipped with a one-line explanation.
(function () {
  "use strict";

  const DRIVER_VERSION = "1.14.0"; // the pinned copy in vendor/driver/ (see README.md); also the cache key for it
  const STORAGE_KEY = "brassworks-tutorials-done";
  const SYNCED_KEY = "brassworks-tutorials-synced"; // set once this browser's own checkmarks have been sent to the app
  const PROGRESS_URL = "/api/tutorials/progress";
  const DRIVER_DIR = document.currentScript && document.currentScript.src ? new URL("vendor/driver/", document.currentScript.src).href : "/vendor/driver/";

  const scripts = [];
  let memoryDone = {}; // what was finished this visit, for a browser that blocks storage
  let current = null; // the tutorial running right now
  let driverLoading = null;
  let menuOverlay = null;
  let progressOff = false; // this app keeps no checkmarks (no route, or no dashboard behind it): the browser's copy is all there is
  let syncing = null; // the one ask of the app per visit

  // --- what is finished -------------------------------------------------------

  function readDone() {
    let stored = {};
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) stored = parsed;
    } catch (e) {
      /* storage blocked or unreadable: only this visit's memory counts */
    }
    return Object.assign({}, stored, memoryDone);
  }

  // The checkmarks are the person's, not the browser's: the app's own /api/tutorials/progress (shared_python.tutorial_progress) passes
  // them to the dashboard, which keeps them once per person and app, so they follow the person to every device. localStorage is a
  // copy that draws the menu at once while the app is asked. Where the app has no such route, or no dashboard behind it (local
  // development answers 503), the browser's copy is all there is, quietly. The first time an app answers in a browser, checkmarks that
  // browser had from before are sent up once (SYNCED_KEY), after which the app's answer replaces the copy, so a Reset on one device is
  // not undone by another device's old copy.
  function writeDone(done) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(done));
    } catch (e) {
      /* storage blocked: memoryDone carries it for this visit */
    }
  }

  function saveToApp(method, body) {
    if (progressOff) return Promise.resolve(null);
    const options = { method, headers: { Accept: "application/json" }, keepalive: true };
    if (body) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }
    return fetch(PROGRESS_URL, options)
      .then((res) => {
        if (res.status === 404 || res.status === 405 || res.status === 503) progressOff = true; // this app keeps none: stay in the browser
        return res.ok ? res.json() : null;
      })
      .then((answer) => (answer && answer.done && typeof answer.done === "object" && !Array.isArray(answer.done) ? answer.done : null))
      .catch(() => null);
  }

  function isSynced() {
    try {
      return localStorage.getItem(SYNCED_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  // Ask the app once per visit; resolves true when the checkmarks shown changed.
  function syncProgress() {
    if (!syncing) {
      const before = JSON.stringify(readDone());
      syncing = saveToApp("GET").then(async (theirs) => {
        if (!theirs) return false;
        if (!isSynced()) {
          const browserOnly = Object.keys(readDone()).filter((id) => !theirs[id]).slice(0, 50);
          if (browserOnly.length) theirs = (await saveToApp("POST", { done: browserOnly })) || theirs;
          try {
            localStorage.setItem(SYNCED_KEY, "1");
          } catch (e) {
            /* sent again next visit: a repeat keeps the first time */
          }
        }
        memoryDone = Object.assign({}, theirs);
        writeDone(theirs);
        return JSON.stringify(readDone()) !== before;
      });
    }
    return syncing;
  }

  function markDone(id) {
    memoryDone[id] = new Date().toISOString();
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      stored[id] = memoryDone[id];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch (e) {
      /* the checkmark lasts until the page is closed */
    }
    saveToApp("POST", { done: [id] });
  }

  function resetProgress() {
    memoryDone = {};
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      /* nothing stored to forget */
    }
    return saveToApp("DELETE");
  }

  const isDone = (id) => Boolean(readDone()[id]);

  // --- the scripts ------------------------------------------------------------

  function register(list) {
    for (const script of [].concat(list)) {
      if (!script || !script.id || !Array.isArray(script.steps) || !script.steps.length) {
        console.warn("[tutorials] ignoring a script with no id or no steps", script);
        continue;
      }
      const at = scripts.findIndex((s) => s.id === script.id);
      if (at >= 0) scripts[at] = script;
      else scripts.push(script);
    }
  }

  const find = (id) => scripts.find((s) => s.id === id);

  // The earlier tutorial in its series that is not finished yet, or null (a free-standing one is never locked).
  function lockedBy(script) {
    if (!script.series) return null;
    const earlier = scripts
      .filter((s) => s.series === script.series && (s.position || 0) < (script.position || 0))
      .sort((a, b) => (a.position || 0) - (b.position || 0));
    return earlier.find((s) => !isDone(s.id)) || null;
  }

  // Why this one can not start yet ("at least one item"), or "".
  function unmetNeeds(script) {
    const needs = script.needs;
    if (!needs || typeof needs.check !== "function") return "";
    if (!samePath(stepPages(script, location.pathname)[0], location.pathname)) return ""; // checked on the page it starts on
    try {
      return needs.check() ? "" : needs.label || "something it needs";
    } catch (e) {
      return needs.label || "something it needs";
    }
  }

  const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function notify(text, kind) {
    if (window.Global && Global.showMessage) Global.showMessage(text, kind || "success");
  }

  // --- Driver.js, loaded the first time it is needed --------------------------

  const driverReady = () => Boolean(window.driver && window.driver.js && window.driver.js.driver);

  function ensureDriver() {
    if (driverReady()) return Promise.resolve();
    if (!driverLoading) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = `${DRIVER_DIR}driver.css?v=${DRIVER_VERSION}`;
      const script = document.createElement("script");
      script.src = `${DRIVER_DIR}driver.js?v=${DRIVER_VERSION}`;
      const loaded = (node) =>
        new Promise((resolve, reject) => {
          node.onload = resolve;
          node.onerror = () => reject(new Error("The tutorial helper could not be loaded."));
        });
      const both = Promise.all([loaded(css), loaded(script)]);
      document.head.append(css, script);
      driverLoading = both.then(() => {
        if (!driverReady()) throw new Error("The tutorial helper could not be loaded.");
      });
      driverLoading.catch(() => {
        driverLoading = null; // allow another try
        css.remove();
        script.remove();
      });
    }
    return driverLoading;
  }

  // --- running a tutorial -----------------------------------------------------

  const visible = (node) => node.getClientRects().length > 0;

  function findTarget(step) {
    try {
      return [...document.querySelectorAll(step.target)].find(visible) || null;
    } catch (e) {
      return null; // a selector that is not valid CSS is the same as a missing one
    }
  }

  // --- tutorials that cross pages (within one app) ------------------------------
  //
  // A step may name its page (`page: "/pickups.html"`); a step without one is on the same page as the step before it, and the first step is
  // on the script's `page` (or, with none, wherever the tutorial was started). When the next step is on another page, the runner notes
  // "tutorial X, step N" in this tab's sessionStorage and goes there; tutorial.js on that page picks it up once the page's scripts have
  // registered theirs. Only same-origin paths: going on into ANOTHER app is a separate tutorial there (link to it with ?tutorial=<id>).

  const RESUME_KEY = "brassworks-tutorial-resume";
  const RESUME_FOR_MS = 60 * 1000; // a note older than this is from a page change that never finished: ignore it

  const samePath = (a, b) => normalPath(a) === normalPath(b);
  function normalPath(path) {
    const p = String(path || "/").split(/[?#]/)[0].replace(/\/index\.html$/, "/");
    return p || "/";
  }

  // The page each step is on, as paths.
  function stepPages(script, startedOn) {
    let page = script.page || startedOn;
    return script.steps.map((step) => (page = step.page || page));
  }

  function saveResume(note) {
    try {
      sessionStorage.setItem(RESUME_KEY, JSON.stringify(Object.assign({ at: Date.now() }, note)));
      return true;
    } catch (e) {
      return false; // storage blocked: the tutorial can not follow the person to another page
    }
  }

  function takeResume() {
    try {
      const note = JSON.parse(sessionStorage.getItem(RESUME_KEY) || "null");
      sessionStorage.removeItem(RESUME_KEY);
      if (note && typeof note === "object" && Date.now() - note.at < RESUME_FOR_MS) return note;
    } catch (e) {
      /* nothing to pick up */
    }
    return null;
  }

  // Leave this page for step `index` on another one. Nothing is "finished" and `after` is not run: the page is being left anyway.
  function goToPage(index, dir) {
    const { script, pages, notes, startedOn } = current;
    if (!saveResume({ id: script.id, index, dir, notes, startedOn })) {
      finish(false);
      notify("This tutorial continues on another page, but this browser does not let it remember where it was.", "error");
      return;
    }
    teardown();
    current = null;
    location.assign(pages[index]);
  }

  // On page load: carry on with a tutorial that came from another page of this app (or was started from a page it does not begin on).
  async function resumeFromAnotherPage() {
    // ?tutorial=<id> starts one (a link from another app's tutorial, or from anywhere); ?tutorials=1 opens the menu. Either is taken off
    // the address first, so a reload does not do it again.
    const params = new URLSearchParams(location.search);
    const askedFor = params.get("tutorial");
    const askedForMenu = params.has("tutorials");
    if (askedFor || askedForMenu) {
      params.delete("tutorial");
      params.delete("tutorials");
      const rest = params.toString();
      history.replaceState(null, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
      if (askedFor && find(askedFor)) startOnArrival(askedFor);
      else openMenu();
      return;
    }
    const note = takeResume();
    if (!note) return;
    const script = find(note.id);
    if (!script) return;
    if (note.start) {
      if (samePath(stepPages(script, location.pathname)[0], location.pathname)) startOnArrival(script.id);
      return;
    }
    const pages = stepPages(script, note.startedOn);
    const index = Number(note.index);
    if (!(index >= 0 && index < script.steps.length) || !samePath(pages[index], location.pathname)) return; // went somewhere else: drop it
    try {
      await ensureDriver();
    } catch (err) {
      notify(err.message, "error");
      return;
    }
    begin(script, note.startedOn, Array.isArray(note.notes) ? note.notes : []);
    current.arrived = true; // give this page's content a moment to load before a step is called missing
    await go(index, note.dir < 0 ? -1 : 1);
  }

  // Starting a tutorial on a page that has only just loaded: what it needs (an item in a list filled by a fetch) may not be there yet,
  // so give the page up to 3 seconds before the needs check says no.
  async function startOnArrival(id) {
    const script = find(id);
    for (let waited = 0; script && waited < 3000 && unmetNeeds(script); waited += 100) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return run(id);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", resumeFromAnotherPage);
  else setTimeout(resumeFromAnotherPage, 0);

  async function run(id) {
    const script = find(id);
    if (!script) return false;
    if (current) finish(false);
    const startPage = stepPages(script, location.pathname)[0];
    if (!samePath(startPage, location.pathname)) {
      // It starts on another page of this app: go there and start it (its needs are checked there, where they make sense).
      if (!saveResume({ id: script.id, start: true })) {
        notify("This tutorial starts on another page, but this browser does not let it remember that.", "error");
        return false;
      }
      location.assign(startPage);
      return true;
    }
    const unmet = unmetNeeds(script);
    if (unmet) {
      notify(`"${script.title}" needs ${unmet} first.`, "error");
      return false;
    }
    const lock = lockedBy(script);
    if (lock) {
      notify(`Do "${lock.title}" first.`, "error");
      return false;
    }
    try {
      await (window.Global && Global.withLoading ? Global.withLoading(menuPanel() || document.body, ensureDriver()) : ensureDriver());
    } catch (err) {
      notify(err.message, "error");
      return false;
    }
    closeMenu();
    if (script.before) {
      try {
        if ((await script.before()) === false) return false;
      } catch (err) {
        console.warn("[tutorials] before failed", err);
        return false;
      }
    }
    begin(script, location.pathname, []);
    await go(0, 1);
    return true;
  }

  // Sets up a running tutorial on this page (Driver, the guards); `go` then shows a step.
  function begin(script, startedOn, notes) {
    const driverFactory = window.driver.js.driver;
    const pages = stepPages(script, startedOn);
    current = { script, pages, startedOn, index: -1, token: 0, notes, busy: false, finishing: false, detach: null, el: null };
    current.driver = driverFactory({
      animate: true,
      smoothScroll: true,
      allowClose: true,
      allowKeyboardControl: true,
      overlayColor: "var(--overlay)",
      overlayOpacity: 1,
      stagePadding: 6,
      stageRadius: 8,
      popoverClass: "tour-popover",
      onPopoverRender: decoratePopover,
      onDestroyed: () => {
        if (current && !current.finishing) finish(false); // Escape, or a click on the dim layer
      },
    });
    document.addEventListener("submit", blockSubmit, true);
    GUARDED_EVENTS.forEach((type) => window.addEventListener(type, blockOutside, true));
  }

  // Undoes `begin` (listeners, Driver) without deciding whether the tutorial finished.
  function teardown() {
    if (current.detach) current.detach();
    document.removeEventListener("submit", blockSubmit, true);
    GUARDED_EVENTS.forEach((type) => window.removeEventListener(type, blockOutside, true));
    current.finishing = true; // Driver's onDestroyed must not treat this as the person closing it
    try {
      current.driver.destroy();
    } catch (e) {
      /* already gone */
    }
  }

  // A tutorial never saves anything: a form submitted while one runs (Enter in a box) is stopped here, before the page's own handler.
  function blockSubmit(event) {
    if (!current) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const step = current.script.steps[current.index];
    if (step && step.advanceOn === "input" && current.el && event.target.contains(current.el)) {
      advance(1); // Enter in a box counts as "done typing"
    } else if (current.driver.nudge) {
      current.driver.nudge("Nothing is saved during a tutorial.");
    }
  }

  // The dim layer already stops mouse clicks on the page, but not a key press on something that has focus (a Tab to a status box, then an
  // arrow key would change and save it). So while a tutorial runs, a click, key press or change on anything except the highlighted thing
  // and the caption box is stopped before the page sees it. A "lookOnly" step lets nothing through at all.
  const GUARDED_EVENTS = ["click", "dblclick", "keydown", "keypress", "keyup", "input", "change"];
  const KEYS_THAT_STAY = ["Tab", "Escape", "ArrowLeft", "ArrowRight", "Shift"]; // Driver's own keyboard control, and moving focus
  const ARROWS = { ArrowRight: 1, ArrowLeft: -1 };

  // A box the person can type in, where the arrow keys move the cursor and must not change the step.
  function isTypingBox(node) {
    if (!(node instanceof Element)) return false;
    if (node.isContentEditable || node.tagName === "TEXTAREA") return true;
    return node.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(node.type);
  }

  // A step's `before` acts on the page itself (presses Edit to open the form it points into); while it runs the guard below lets
  // its own clicks through, or the form would never open and the step would look missing.
  async function asTutorial(fn) {
    if (current) current.scripting = (current.scripting || 0) + 1;
    try {
      return await fn();
    } finally {
      if (current) current.scripting -= 1;
    }
  }

  function blockOutside(event) {
    if (!current || !(event.target instanceof Node)) return;
    if (current.scripting && !event.isTrusted) return; // the tutorial's own setup, not the person (see asTutorial)
    // Right and left arrows are Next and Back. Driver's own arrow keys do nothing here, because each step is shown on its own with
    // highlight() rather than as one Driver tour. Taken before the page sees them, so an arrow on a focused status box can not change it.
    if (event.type === "keydown" && ARROWS[event.key] && !event.altKey && !event.ctrlKey && !event.metaKey && !isTypingBox(event.target)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const dir = ARROWS[event.key];
      if (event.repeat) return;
      if (current.stopped) {
        if (dir > 0) finish(false); // the stopped caption's only button is Close
      } else if (!(dir < 0 && current.index <= 0)) {
        advance(dir);
      }
      return;
    }
    if (event.target.closest && event.target.closest(".driver-popover, .driver-overlay, .driver-layer")) return;
    const step = current.script.steps[current.index];
    const allowed = current.el && !(step && step.lookOnly) && current.el.contains(event.target);
    if (allowed) return;
    if (event.type.startsWith("key") && KEYS_THAT_STAY.includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "click" && current.driver.nudge) current.driver.nudge("Use Next to carry on, or Skip to leave the tutorial.");
  }

  async function advance(dir) {
    if (!current || current.busy || current.stopped) return;
    current.busy = true;
    current.token += 1; // anything waiting on the step being left (a click listener) is now stale
    try {
      await go(current.index + dir, dir);
    } finally {
      if (current) current.busy = false;
    }
  }

  // Shows the step at `index`, or the next one in direction `dir` whose target is on the page. A step with no target is skipped (its reason
  // is shown on the next caption), and running off the end finishes the tutorial.
  async function go(index, dir) {
    const steps = current.script.steps;
    let i = index;
    while (i >= 0 && i < steps.length) {
      const step = steps[i];
      if (!samePath(current.pages[i], location.pathname)) {
        goToPage(i, dir); // this step is on another page of the app
        return;
      }
      try {
        if (step.before) await asTutorial(step.before);
      } catch (err) {
        console.warn("[tutorials] a step's before failed", err);
      }
      if (!current) return; // stopped while waiting
      const el = current.arrived ? await waitForTarget(step) : findTarget(step);
      if (!current) return;
      current.arrived = false;
      if (el) {
        showStep(i, el);
        return;
      }
      if (step.stopIfMissing && dir > 0) {
        // The rest depends on this step: end here rather than skip through every later step (each would add a note, and the
        // tutorial would then count as finished although the person saw none of it).
        showStopped(step.missing || "This tutorial stopped: what it needs is not on the page right now.");
        return;
      }
      current.notes.push(step.missing || null); // null = skipped with no reason of its own; counted, not repeated (see skipNotes)
      i += dir;
    }
    if (dir > 0) {
      finish(true);
    } else {
      const here = steps[current.index];
      const el = here && findTarget(here);
      if (el) showStep(current.index, el);
      else finish(false);
    }
  }

  // Just after arriving from another page, its content (a list filled by a fetch) may not be there yet: look again for up to 3 seconds.
  async function waitForTarget(step) {
    for (let waited = 0; waited < 3000; waited += 100) {
      const el = findTarget(step);
      if (el || !current) return el;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return findTarget(step);
  }

  function showStep(i, el) {
    const script = current.script;
    const step = script.steps[i];
    const last = i === script.steps.length - 1;
    if (current.detach) current.detach();
    current.index = i;
    current.el = el;
    const token = current.token;

    const hints = {
      click: "Click it to carry on, or press Next.",
      input: "Type something, then click away or press Enter. Or press Next.",
    };
    let html = `<p class="tour-caption">${esc(step.text)}</p>`;
    if (step.lookOnly) html += `<p class="tour-hint">For looking only: it can not be pressed during the tutorial.</p>`;
    else if (hints[step.advanceOn]) html += `<p class="tour-hint">${hints[step.advanceOn]}</p>`;
    for (const note of skipNotes(current.notes)) html += `<p class="tour-skipped">${esc(note)}</p>`;
    current.notes = [];

    const buttons = i === 0 ? ["next"] : ["previous", "next"];
    current.driver.highlight({
      element: el,
      disableActiveInteraction: Boolean(step.lookOnly),
      popover: {
        title: esc(step.title || script.title),
        description: html,
        side: step.side,
        showButtons: buttons,
        showProgress: true,
        progressText: `Step ${i + 1} of ${script.steps.length}`,
        nextBtnText: last ? "Done" : "Next",
        prevBtnText: "Back",
        popoverClass: "tour-popover",
        onNextClick: () => advance(1),
        onPrevClick: () => advance(-1),
        onCloseClick: () => finish(false),
      },
    });

    // "click": the person pressing the highlighted thing moves on, after the page's own handler has run. "input": they type in it and
    // leave the box (a change event); Enter is handled by blockSubmit.
    const type = step.advanceOn === "click" ? "click" : step.advanceOn === "input" ? "change" : null;
    if (type) {
      const handler = () => {
        if (type === "change" && !String(el.value || "").trim()) return;
        // A click that leaves the page (a menu link) can unload it before the step below runs, so note where to carry on first.
        const next = current.pages[i + 1];
        if (type === "click" && next && !samePath(next, location.pathname)) {
          saveResume({ id: script.id, index: i + 1, dir: 1, notes: [], startedOn: current.startedOn });
        }
        setTimeout(() => {
          if (current && current.token === token) advance(1);
        }, 0);
      };
      el.addEventListener(type, handler);
      current.detach = () => el.removeEventListener(type, handler);
    } else {
      current.detach = null;
    }
  }

  // A stopIfMissing step was not there: say why in a caption of its own, centred on the screen (the page's message bar may be scrolled
  // out of sight), with only Close. Closing ends the tutorial without marking it finished.
  function showStopped(reason) {
    if (current.detach) current.detach();
    current.detach = null;
    current.el = null; // nothing on the page is highlighted, so nothing on it can be pressed
    current.stopped = true;
    current.driver.highlight({
      popover: {
        title: esc(current.script.title),
        description: `<p class="tour-skipped">${esc(reason)}</p>`,
        showButtons: ["next"],
        nextBtnText: "Close",
        onNextClick: () => finish(false),
        onCloseClick: () => finish(false),
      },
    });
  }

  // The lines shown for the steps skipped since the last caption: each step's own reason once, and the steps with no reason of their
  // own as one counted line, so a run of missing steps reads as one sentence instead of a stack of identical ones.
  function skipNotes(notes) {
    const own = [...new Set(notes.filter(Boolean))];
    const plain = notes.filter((note) => !note).length;
    if (plain === 1) own.push("Skipped a step: what it points at is not on the page right now.");
    else if (plain > 1) own.push(`Skipped ${plain} steps: what they point at is not on the page right now.`);
    return own;
  }

  // Driver's own buttons get their icons like every other button (data-btn-icon, then Global.iconifyButtons), and a plain Skip is added.
  function decoratePopover(popover) {
    const label = popover.nextButton ? popover.nextButton.textContent.trim() : "";
    if (popover.nextButton) popover.nextButton.dataset.btnIcon = /^done$/i.test(label) ? "check" : /^close$/i.test(label) ? "x" : "arrow-right";
    if (popover.previousButton) popover.previousButton.dataset.btnIcon = "arrow-left";
    if (popover.footerButtons && !(current && current.stopped) && !popover.footerButtons.querySelector(".tour-skip")) {
      const skip = document.createElement("button");
      skip.type = "button";
      skip.className = "driver-popover-footer-btn tour-skip";
      skip.dataset.btnIcon = "x";
      skip.textContent = "Skip";
      skip.setAttribute("aria-label", "Skip this tutorial");
      skip.addEventListener("click", () => finish(false));
      popover.footerButtons.prepend(skip);
    }
    if (window.Global && Global.iconifyButtons) Global.iconifyButtons(popover.wrapper);
  }

  function finish(completed) {
    if (!current || current.finishing) return;
    const { script } = current;
    teardown();
    current = null;
    try {
      if (script.after) script.after({ completed });
    } catch (err) {
      console.warn("[tutorials] after failed", err);
    }
    if (completed) {
      markDone(script.id);
      notify(`Finished: ${script.title}.`, "success");
    }
  }

  // --- the menu ---------------------------------------------------------------

  const menuPanel = () => (menuOverlay && !menuOverlay.classList.contains("hidden") ? menuOverlay.querySelector(".tour-menu") : null);

  function closeMenu() {
    if (menuOverlay) menuOverlay.classList.add("hidden");
  }

  function iconSpan(name) {
    return Global.el("span", { class: "btn-icon", "data-icon": name, "aria-hidden": "true" });
  }

  function buildRow(script, numbered) {
    const done = isDone(script.id);
    const lock = lockedBy(script);
    const unmet = unmetNeeds(script);
    const mark = Global.el("span", { class: `tour-mark${done ? " is-done" : ""}`, title: done ? "Finished" : "" });
    if (done) {
      mark.append(iconSpan("check"));
      mark.setAttribute("aria-label", "Finished");
    } else if (numbered) {
      mark.textContent = String(script.position);
    }
    const text = Global.el("div", { class: "tour-text" }, [
      Global.el("strong", { class: "tour-title" }, [script.title]),
      Global.el("span", { class: "tour-summary" }, [script.summary || ""]),
    ]);
    if (lock) text.append(Global.el("span", { class: "tour-note" }, [`Do "${lock.title}" first.`]));
    else if (unmet) text.append(Global.el("span", { class: "tour-note" }, [`Needs ${unmet} first.`]));
    const button = Global.el(
      "button",
      { type: "button", class: "secondary-btn tour-start", "data-btn-icon": done ? "refresh" : "arrow-right", "aria-label": `${done ? "Do again" : "Start"}: ${script.title}` },
      [done ? "Again" : "Start"]
    );
    if (lock || unmet) button.disabled = true;
    button.addEventListener("click", () => run(script.id));
    const row = Global.el("li", { class: `tour-row${lock || unmet ? " is-locked" : ""}` }, [mark, text, button]);
    if (done) row.dataset.done = "true";
    return row;
  }

  function renderMenu() {
    const panel = menuOverlay.querySelector(".tour-menu");
    panel.replaceChildren();
    const close = Global.el("button", { type: "button", class: "modal-close", "data-btn-icon": "x", "aria-label": "Close tutorials" }, ["×"]);
    close.addEventListener("click", closeMenu);
    panel.append(close, Global.el("h2", { id: "tour-menu-title" }, ["Tutorials"]));

    if (!scripts.length) {
      panel.append(Global.el("p", { class: "tour-intro" }, ["There are no tutorials for this page yet."]));
    } else {
      panel.append(Global.el("p", { class: "tour-intro" }, ["Short walk-throughs that point at the real page. Nothing you do in one is saved."]));
    }

    const free = scripts.filter((s) => !s.series);
    if (free.length) {
      panel.append(Global.el("h3", { class: "tour-group-title" }, ["Any time, in any order"]), Global.el("ul", { class: "tour-list" }, free.map((s) => buildRow(s, false))));
    }
    for (const title of [...new Set(scripts.filter((s) => s.series).map((s) => s.series))]) {
      const group = scripts.filter((s) => s.series === title).sort((a, b) => (a.position || 0) - (b.position || 0));
      const finished = group.filter((s) => isDone(s.id)).length;
      panel.append(
        Global.el("h3", { class: "tour-group-title" }, [title, Global.el("span", { class: "tour-progress" }, [`${finished} of ${group.length} done`])]),
        Global.el("ol", { class: "tour-list tour-series" }, group.map((s) => buildRow(s, true)))
      );
    }

    if (scripts.some((s) => isDone(s.id))) {
      const reset = Global.el("button", { type: "button", class: "cancel-btn tour-reset", "data-btn-icon": "undo" }, ["Reset checkmarks"]);
      reset.addEventListener("click", () => {
        resetProgress();
        renderMenu();
      });
      panel.append(Global.el("div", { class: "tour-footer" }, [reset]));
    }
    if (typeof applyIcons === "function") applyIcons(panel);
    if (Global.iconifyButtons) Global.iconifyButtons(panel);
  }

  function openMenu() {
    if (current) finish(false);
    if (!menuOverlay) {
      menuOverlay = Global.el("div", { class: "modal-overlay tour-menu-overlay hidden", id: "tour-menu" }, [
        Global.el("div", { class: "modal tour-menu", role: "dialog", "aria-modal": "true", "aria-labelledby": "tour-menu-title" }),
      ]);
      document.body.append(menuOverlay);
    }
    renderMenu();
    menuOverlay.classList.remove("hidden");
    const first = menuOverlay.querySelector(".tour-start:not(:disabled)");
    if (first) first.focus();
    syncProgress().then((changed) => {
      if (changed && menuPanel()) renderMenu(); // drawn from the browser's copy first, redrawn if the app knew better
    });
  }

  window.Tutorials = { register, openMenu, closeMenu, run, stop: () => finish(false), isDone, resetProgress, list: () => scripts.slice() };
})();
