// Tutorials: a small shared wrapper around Driver.js (vendor/driver/, MIT) that gives every app the same "Tutorials" menu and the same
// way of pointing at the real page. An app only supplies its scripts as plain data. See README.md ("Tutorials") for the full contract.
//
//   Tutorials.register([
//     {
//       id: "around",                       // unique within the app; the finished checkmark is remembered under it
//       title: "Find your way around",
//       summary: "A quick look at the page.",
//       series: "Selling an item",          // optional: a numbered group, followed in order (the group's title)
//       position: 1,                        // optional: place in the series (1, 2, 3 ...)
//       needs: { label: "at least one item", check: () => boolean },   // optional: what must exist first
//       before: async () => {},             // optional, once before step 1; return false to cancel
//       after: ({ completed }) => {},       // optional, when it ends for any reason: put the page back as it was
//       steps: [
//         {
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
  const DRIVER_DIR = document.currentScript && document.currentScript.src ? new URL("vendor/driver/", document.currentScript.src).href : "/vendor/driver/";

  const scripts = [];
  let memoryDone = {}; // what was finished this visit, for a browser that blocks storage
  let current = null; // the tutorial running right now
  let driverLoading = null;
  let menuOverlay = null;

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

  function markDone(id) {
    memoryDone[id] = new Date().toISOString();
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      stored[id] = memoryDone[id];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch (e) {
      /* the checkmark lasts until the page is closed */
    }
  }

  function resetProgress() {
    memoryDone = {};
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      /* nothing stored to forget */
    }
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

  async function run(id) {
    const script = find(id);
    if (!script) return false;
    if (current) finish(false);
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
    const driverFactory = window.driver.js.driver;
    current = { script, index: -1, token: 0, notes: [], busy: false, finishing: false, detach: null, el: null };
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
    await go(0, 1);
    return true;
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

  function blockOutside(event) {
    if (!current || !(event.target instanceof Node)) return;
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
      try {
        if (step.before) await step.before();
      } catch (err) {
        console.warn("[tutorials] a step's before failed", err);
      }
      if (!current) return; // stopped while waiting
      const el = findTarget(step);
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
    const { script, driver } = current;
    current.finishing = true;
    if (current.detach) current.detach();
    document.removeEventListener("submit", blockSubmit, true);
    GUARDED_EVENTS.forEach((type) => window.removeEventListener(type, blockOutside, true));
    try {
      driver.destroy();
    } catch (e) {
      /* already gone */
    }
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
  }

  window.Tutorials = { register, openMenu, closeMenu, run, stop: () => finish(false), isDone, resetProgress, list: () => scripts.slice() };
})();
