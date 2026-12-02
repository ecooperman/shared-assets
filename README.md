# shared-assets

Not an app - the shared look-and-feel host for every app under
`evancooperman.com`. Deployed like every other app in the fleet (systemd
unit + cloudflared ingress entry, see the root `DEPLOYMENT.md`), but it has
no database and does nothing but serve static files:

| File | What it is |
|---|---|
| `static/theme.css` | Design tokens (`:root` colors/spacing) and shared component styles - accordion cards, add-toggle forms, message toasts, `.app-nav`, buttons, forms, modals, multiselect dropdowns. |
| `static/theme.js` | Shared DOM/fetch/date/UI helpers, exposed as `window.Global` (see table below). |
| `static/icons.js` | Shared inline-SVG icon registry (`ICONS` + `applyIcons()`) for `<span data-icon="name">` elements. |
| `static/tutorial.js` + `static/tutorial.css` | The tutorial layer (`window.Tutorials`): a menu of small tutorials and a runner that points at the real page. **Opt-in per page** (see "Tutorials" below); a page that does not load them is unaffected. |
| `static/vendor/driver/` | Driver.js 1.14.0 (MIT), vendored, which `tutorial.js` loads on first use. |

`window.Global`'s full surface:

| Function | What it replaces |
|---|---|
| `Global.el(tag, attrs, children)` | The DOM-builder helper every app had its own copy of. |
| `Global.showMessage(text, kind, target?)` | The toast/feedback-bar helper (targets `#page-message` by default). |
| `Global.wireAccordionToggle(card, summary, details)` | The expand/collapse `toggle()` closure every card-builder had inline. |
| `Global.fetchJSON(url, options)` | The fetch-wrapper-with-error-detail every app had its own near-identical copy of. |
| `Global.domainFromUrl(url)` | Byte-identical in 3 apps before this move. |
| `Global.toISODate(isoDateTime)` / `Global.dateInputToISO(value)` / `Global.formatDateBadge(isoDateTime)` | Plain-date (no time-of-day) helpers duplicated in gifts/social-planning; trip-planning's richer time-of-day-aware helpers stayed local since nothing else needs them. |
| `Global.openModal(id)` / `Global.closeModal(id)` | Convenience wrappers around the `.hidden` class toggle; not required - the automatic Escape-key/backdrop-click dismiss wiring (below) works on any `.modal-overlay` regardless of how it was opened. |
| `Global.buildNav(items, mountId?)` | Renders `.app-nav` into `<div id="app-nav-mount">` from `[{href, icon, label, active}]` (or `{icon, label, onclick}` for an action button like Refresh) - generalized from trip-planning's `nav.js`, the only app that had this instead of hand-written nav HTML per page. |
| `Global.withLoading(target, promiseOrFn)` / `Global.showLoading(target)` / `Global.hideLoading(target)` | The loading-spinner helpers promoted from finances (`.is-loading`/`.spinner`/`.loading-inline` in theme.css). **Any section that waits on async data should use these** - `const rows = await Global.withLoading(listEl, Global.fetchJSON(url))` shows the spinner, always clears it (even on error), and handles overlapping requests. Empty sections spin immediately; already-populated ones only dim+spin if the wait passes 250ms, so quick refreshes don't flicker. |
| `Global.askForName(anchor, {placeholder?, maxlength?, formClass?, inputClass?, cancelClass?, submit}, done)` | The "make a new one from inside a dropdown" prompt: swaps `anchor` for a name box with Add and Cancel (Enter adds, Escape cancels). `submit(name)` creates the thing and resolves with a result (null if it failed, having shown why); `done(result)` gets it, or null if cancelled. Used for categories (lists, trip-planning) and link labels (lists). |
| `Global.buildMultiSelect({options, selected?, placeholder?, onChange, addNew?})` | A trigger button that opens a checklist panel - for filtering a list by an open-ended set of values (categories, tags, ...) where a `<select>` only picks one at a time and a row of toggle chips stops scaling past a handful. `options` is `[{value, label, color?}]` (`color` renders a small swatch, e.g. a category's color); `onChange(selectedValues)` fires on every check/uncheck/Clear with the full current selection. `addNew: {label?, placeholder?, create(name)}` adds an "Add new..." button to the panel that asks for a name, calls `create` (resolving with an option, or null) and adds the result ticked; a name already in the list is just ticked. Returns the `.multiselect` element to insert wherever - promoted from trip-planning's agenda category filter, its first use. |
| `Global.suggest(input, {items, onPick?, limit?, avatar?})` | Our own suggestion dropdown for a text box (the browser's `<datalist>` menu can't be styled and differs per browser): `items()` returns what to offer right now as `[{value, title?, detail?, ...}]` - `value` goes in the box when picked, `title` is the bold line, `detail` the small grey one under it - and typing narrows by any of the three, starts-with first (at most `limit`, default 8). Up/Down move, Enter picks only once a row is highlighted (so Enter in the box still does what it did, such as Add), Escape or Tab closes, click or tap picks. Floats above the page (no card or modal clips it), flips above the box when there is no room below, follows scrolling, `role=combobox`/`listbox` for screen readers. `onPick(item)` runs after the box is filled; a picked value also fires an `input` event. `avatar: false` leaves out the round initial before each row (right for people, not for places like cities). Styles: `.suggest-*` in `theme.css`. |
| `Global.personSuggestion(person)` | Turns `{email, name?}` (or a bare email string) into a `suggest` item: the name in bold with the address under it, or just the address. |
| `Global.suggestEmails(input, url)` | `suggest` for an email box, filled from `url` (a JSON array of `{email, name}`; a bare email string also works): shows each person's name with their address, and typing a name matches it too. Returns a function that reloads the list (call it after someone is added). A failed load just means no suggestions. Used by the administrators' Add box on every app's Users page (`/api/admin/users/suggestions` or `/api/users/suggestions`, admin-only); `access.js` (the sharing box) and the dashboard's People add box use `suggest` directly. |
| `Global.inlineEdit({type, value, options?, placeholder?, required?, requiredMessage?, className?, rows?, format?, onSave})` / `Global.supportsInlineEdit()` | A value that reads as plain text until clicked, then becomes an input - Enter or clicking away saves just that field, Esc cancels, a `<select>` saves on pick. `type` is `text`/`url`/`date`/`textarea`/`select` (`options` is `[{value, label}]`); `value` is always a string; `onSave(newValue)` persists it and resolves with the value to display (throw to revert and show the error). **Desktop only** - callers gate on `supportsInlineEdit()` (a mouse-style `(hover: hover) and (pointer: fine)` device) and keep their ordinary form with a Save button on touch, where tap-to-edit fights scrolling and blur-to-save misfires when the keyboard dismisses. First used by lists' item accordion. |

theme.js also wires two **global, automatic** behaviors that need no per-app setup: pressing Escape or clicking a `.modal-overlay`'s backdrop closes any open modal (`theme.css`'s `.modal-overlay`/`.modal` component, promoted from time-management - the one app that had a modal pattern, extracted as reusable even though nothing else uses it yet); the same goes for a `.multiselect-panel` - Escape or an outside click closes it, and opening one closes any other that's already open.

**Before adding a new function here**, check for a same-named function already local to an app - a name collision with *different* behavior is a real risk, not just a rename. Confirmed one during this pass: time-management's own `toISODate(date)` takes a `Date` object and formats it to a string (calendar-grid logic) - the *opposite* direction of `Global.toISODate(isoString)` above, which slices an ISO string. Left local, not shared, specifically because of that collision.

## Tutorials (opt-in; built as a proof of concept on Sales, 2026-12-01)

A page adds the layer with two tags, after `theme.js`/`icons.js`: `tutorial.css` in `<head>` and `tutorial.js` at the end (`{{ shared_asset('tutorial.css') }}`
/ `{{ shared_asset('tutorial.js') }}`). Nothing else changes for the page. Put both, and the app's own scripts file, on **every page** of the app, so a tutorial
can carry on wherever it goes and the menu opens anywhere. The app then registers its scripts, as plain data, and puts a
"Tutorials" entry in its nav (`{ icon: "help", label: "Tutorials", onclick: () => Tutorials.openMenu() }`). Sales' `static/tutorials.js` is the
reference. `window.Tutorials`:

| Call | What it does |
|---|---|
| `Tutorials.register(scripts)` | Adds scripts (see the shape below). Registering the same `id` again replaces it. |
| `Tutorials.openMenu()` | Opens the menu. Free-standing tutorials are a plain list; a `series` is a numbered group with "n of m done", and a later one is greyed with "Do X first" until the earlier ones are finished. A tutorial whose `needs.check()` fails is greyed with "Needs ... first". Finished ones carry a checkmark and say "Again". "Reset checkmarks" forgets them. |
| `Tutorials.run(id)` | Starts one (what a row's Start does). Resolves `false` if it was refused (locked, needs something) or could not load. |
| `Tutorials.stop()` / `closeMenu()` / `isDone(id)` / `resetProgress()` / `list()` | As named. |

A script: `{id, title, summary, page?, series?, position?, needs?: {label, check}, before?, after?, steps: [...]}`. A step:
`{page?, target, text, advanceOn?: "click"|"input"|"next", title?, before?, lookOnly?, missing?, stopIfMissing?, side?}`. The header comment of `tutorial.js` explains each field.

**Across pages (within one app).** A script's `page` is where step 1 is (`"/"`); a step's `page` moves the tutorial to that path, for that step and the ones after it
(write it before `target`). When the next step is on another page, the runner notes "tutorial, step" in this tab's `sessionStorage` (`brassworks-tutorial-resume`, kept
for a minute) and goes there, or lets the person's click on a highlighted menu link take them; the next page picks it up once its scripts have registered, and gives its
content up to 3 seconds to load before calling a step missing. Back works across pages too. Started from a page it does not begin on, a tutorial goes to its first
page and starts there (its `needs` are checked there, not on the menu's page). If the person leaves some other way (the address bar, the browser's back button),
the tutorial simply ends. **A tutorial never crosses into another app**: a hand-off is a separate tutorial in that app, linked as `https://<app>/?tutorial=<id>`.
`?tutorial=<id>` on any page starts that tutorial and `?tutorials=1` opens the menu; both are taken off the address first.

- **Selectors are `data-tour` attributes** (`target: '[data-tour="add-item"]'`), never styling classes, so a restyle does not break a tutorial. Each app should have
  a test that every target exists in its page (Sales' `tests/test_tutorials.py` is the pattern).
- **A step whose target is not on the page (or not visible) is skipped**, and the next caption says why: each skipped step's own `missing` once, and the steps with no
  `missing` as one counted line ("Skipped 3 steps: ..."). When the steps after one all depend on it (the people under an item, when nobody has asked yet), give that step
  `stopIfMissing: true`: if its target is missing the tutorial stops there with its `missing` in a caption of its own (centred, only a Close button, since the page's
  message bar may be scrolled out of sight), and it is NOT marked finished.
- Next, Back and Skip are always there. Escape ends the tutorial; the right and left arrow keys are Next and Back (except while typing in a box, where they move the
  cursor). `tutorial.js` handles the arrows itself: Driver's own arrow keys do nothing, because each step is shown with `highlight()` rather than as one Driver tour.
- **A tutorial never saves anything.** While one runs, form submits are stopped, and a click, key press or change on anything but the highlighted thing and the caption box is
  stopped before the page sees it (the dim layer alone does not stop a key press). A step's `before` may press things itself to set the page up (open the form the step
  points into): while it runs, its own scripted clicks get through; the person's do not. A step that sits in front of a saving button is `lookOnly` (nothing in it can be pressed)
  and its `text` says what pressing it would do. `after({completed})` puts the page back (close a form, empty a box).
- **Finished state is the person's**, kept once on the dashboard per person and app, so it follows them to every device. The page
  talks only to its own app's `/api/tutorials/progress` (add `tutorial_progress.install(app, "<key>")` from shared-python, next to
  `feedback_relay`), which passes it on with the person's sign-in cookie. Opening the menu draws from the browser's copy
  (`localStorage`, `brassworks-tutorials-done`) at once and redraws if the app knew better; finishing one POSTs it; "Reset
  checkmarks" DELETEs this app's. The first time an app answers in a browser, that browser's older checkmarks are sent up once
  (`brassworks-tutorials-synced`). An app without the route, or without a dashboard behind it (local development answers 503), keeps
  them in the browser only, quietly.
- **Driver.js is loaded the first time a tutorial starts** (not with the page), from `vendor/driver/` on this host with `?v=1.14.0`, behind `Global.withLoading`.
  Its caption box and dim layer are themed in `tutorial.css` with the shared tokens only.
- Driver's own buttons and the Skip button get their icons through `data-btn-icon` + `Global.iconifyButtons`, like every other button.

### Vendored Driver.js

| | |
|---|---|
| Version | **1.14.0** (npm `driver.js`, published 2026-11-13; the latest stable when vendored, 2026-12-01). Pinned: change it only on purpose, and bump `DRIVER_VERSION` in `tutorial.js` with it. |
| Licence | MIT, (c) Kamran Ahmed. `static/vendor/driver/LICENSE` is the package's own file, kept with the code. |
| Files | `driver.js` = the package's `dist/driver.js.iife.js` (renamed; exposes `window.driver.js.driver`), `driver.css` = `dist/driver.css`, `LICENSE`. |
| Source | `https://cdn.jsdelivr.net/npm/driver.js@1.14.0/dist/driver.js.iife.js` and `.../dist/driver.css`; the licence from `https://unpkg.com/driver.js@1.14.0/LICENSE` (jsDelivr had no file at that name). The three hashes below equal the integrity values unpkg lists for the package. npm tarball: `https://registry.npmjs.org/driver.js/-/driver.js-1.14.0.tgz`, integrity `sha512-BnCFuNU8QO2rrYiDra43Ortx6D6chqMvEMF1q3fWQfsC3xNyCX4T1P1vZDTXTxGdtcXh2v5r11hxSpNLF3DJVw==`. |
| `driver.js` | 47,077 bytes, sha256 `9ef0eb2b57694145f881c225e61c988df73c03da36f3b2b176de744c17cf1e0d` |
| `driver.css` | 7,539 bytes, sha256 `9b47907a54c7629054ff09e5fbb7bcd139d672f69efd39df47862f337a3f9a9e` |
| `LICENSE` | 1,067 bytes, sha256 `ec3ce3a08736fefd6a03a6d5b52b0705e6919fe06de9d7bd3fb63dcfb492d76d` |

Checked before use: the licence text is the MIT licence; the code is the real library (a single IIFE, no dependencies, 47 KB); a search finds no `eval`, `new Function`,
`document.write`, `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` or dynamic `import()`, and no URL except the SVG namespace `http://www.w3.org/2000/svg`. The only
`innerHTML` uses set the caption's title and description (so `tutorial.js` escapes every string it passes in) and fixed button labels. To update: fetch the new version into an
empty directory, repeat those checks, replace the three files, update the table and `DRIVER_VERSION`.

## Run it

```bash
cd shared-assets
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python -m app.main
```

Then open http://127.0.0.1:8070 (host/port are set in `app/config.py`). No
database, no `alembic upgrade head` - this app is just static files
behind one cache rule (`shared_python.pages.install_cache_headers`): `no-store`, except a file asked for with `?v=<hash>` (the address every app page uses, built by `shared_asset('theme.js')`), which the browser keeps for a year. A changed file gets a new address, so nothing is stale. It needs `shared-python` installed (`-e ../shared-python` in requirements.txt).

## Why this exists

gifts, social-planning, time-management, and trip-planning independently
converged on the same visual language (collapsible accordion cards, a
"+ Add ___" toggle form, message toasts, a nav bar) by copy-pasting CSS/JS
between each other rather than sharing a source - to the point where some of
the duplicated code has comments literally saying "same as the jobs admin
page pattern." This repo is the fix: a single place to make a global
look-and-feel change, so it never means touching four (or more) separate
repos again.

## Consuming this from an app

Every consuming app's HTML pages are Jinja2 templates (in `templates/`, not
`static/` - rendered by an explicit `GET` route in `app/main.py`, not served
via `StaticFiles`), so the base URL is a template variable rather than a
hardcoded string:

```html
<link rel="stylesheet" href="{{ shared_assets_base }}/theme.css" />
...
<script src="{{ shared_assets_base }}/theme.js"></script>
<script src="{{ shared_assets_base }}/icons.js"></script>
```

`shared_assets_base` comes from `app/config.py`'s `SHARED_ASSETS_BASE`,
which is env-driven (see "Local dev" below) - so an app never needs a code
edit to switch between pointing at this repo's production deploy and a
locally-running copy of it. See the `fastapi-sqlite-scaffold` skill's
template (`app/main.py`, `app/config.py`, `templates/index.html`) for the
exact reference pattern any new HTML page should follow.

Local per-app files (`style.css`, `app.js`) should only contain what's
genuinely specific to that app - anything shared belongs here instead. If
you find yourself copy-pasting a CSS rule or a JS helper into a second app,
that's the signal to move it here instead.

## Signed-in user (apps with accounts)

Apps with accounts (see the `fastapi-sqlite-scaffold` skill's `app/auth.py`)
learn who's signed in from Cloudflare Access and answer `GET /api/me` with
`{id, email}`. Two helpers in `theme.js` build on that:

- `Global.currentUser()` - fetches `/api/me` once per page; resolves to
  `{id, email}`, or `null` if the app has no accounts or the call fails.
- `Global.mountUserBadge()` - puts the email and a **Log out** link
  (`/cdn-cgi/access/logout`, which ends the Access session for that app) in
  the top corner of `.app-header` (`.user-badge` in `theme.css`). It does
  nothing when there's no user. Call it once from the app's `nav.js`, after
  `buildNav`.

Only call these from pages of apps that actually have `/api/me` - elsewhere
they just find nothing, but there's no reason to make the request.

## The new look (dark/light theme, sidebar, menus)

An app moves to the new look by opting in, one app at a time. Until it does it
renders exactly as before (apart from the refreshed light colours that every
app picks up from the shared tokens).

To opt an app in, on every template:

- `<html lang="en" data-ui="v2">`
- right after the theme.css link, `<script src="{{ shared_assets_base }}/theme-init.js"></script>`
  (runs in `<head>` so the theme is set before the first paint - no flash)
- an app's own `style.css` must use the colour tokens (`--bg --surface --muted-bg
  --border --border-strong --text --muted --hover --accent --accent-text --accent-bg
  --danger[-bg] --success[-bg] --warning[-bg] --shadow --overlay`), never a hard-coded
  hex, so both themes follow. An app may keep its own accent by overriding `--accent`,
  `--accent-bg` (and `--accent-text`) in `:root` and again in `:root[data-theme="dark"]`.
  User-chosen colours (e.g. category chips) stay as chosen.

What an opted-in page gets:

- **Theme**: Light, Dark or Match my device (the default), chosen with the small
  button at the top right of the header (`Global.mountThemeToggle`, added by
  `Global.buildNav`). The choice is a cookie on `.evancooperman.com` (`theme`), so it
  follows the person across apps. `Global.themeChoice()` / `setThemeChoice()`.
- **Logo**: a brass-gears mark (steampunk) in front of the title in `.app-header h1`, drawn inline
  by `mountLogo` in `theme.js` (so it needs no request and works in both themes) and styled by
  `.app-logo` in `theme.css`. The same drawing is `logo.svg`, for favicons or anywhere else
  (`<link rel="icon" type="image/svg+xml" href="{{ shared_assets_base }}/logo.svg">`), with `favicon.png` (64px) as the fallback for browsers that
  don't draw SVG tab icons. **The tab icon needs no tags on a page:** `theme-init.js` (already in every page's head) adds both links
  once the head is read, taking the address from its own URL, and leaves a page that links its own icon alone. So a new page gets the
  favicon just by loading `theme-init.js`; the icon links most templates still carry are redundant but harmless. Pages that don't
  load `theme-init.js` (the resume's baked public pages and cover letters) link the two files themselves. Home-screen (PWA) icons stay per app on purpose, so each app is
  recognisable on a phone. A page with
  no `.app-header h1` (the time-management planner) shows none. Change the drawing in both places.
- **Way back to the dashboard**: `Global.buildNav` adds a **Dashboard** entry (home icon, just before Refresh) to every app's
  menu, and the header logo links there too (`dashboardUrl()` in `theme.js` picks `dashboard.evancooperman.com`, or
  `localhost:8090` locally, and nothing on the dashboard itself). No app needs to list it. On a phone it sits behind More.
- **Sidebar nav**: `Global.buildNav` renders a collapsible sidebar from 900px up
  (collapsed state is the shared `nav` cookie) and the old bottom tab bar below that.
  An item's optional `group` ("Setup", "Admin") starts a titled section, and
  `badge: {id, count}` adds a count. Calling `buildNav` again replaces the nav (used
  once it is known whether the person is an administrator). The sidebar is also where
  links to other apps and the planned dashboard go.
  **On a phone** a bottom bar holds about 5 tabs, so `Global.buildNav(items, mountId, {barItems: 3})`
  keeps the first 3 entries on the bar and puts the rest behind a **More** tab that opens a sheet
  (grouped like the sidebar; the tab lights up when the current page is one of them and shows the
  total of their badges). The default is all entries when there are 5 or fewer, else the first 4, so
  list the main destinations first. Nothing changes from 900px up.
- **`Global.buildMenu({icon, label, ariaLabel, items, align})`**: a button that opens a
  menu of actions (`.menu`, `.menu-item`, `.menu-sep`, `.danger`), closed by an outside
  click, Escape or choosing an item. Items may be a function (re-evaluated on open).
  Use it for the "..." on a card or header and for the Share menu, so secondary
  actions stop competing with the one thing worth a button.
- **`Global.foldActions(row, {keep, ariaLabel, icon})`**: folds the buttons of a row into
  one "..." menu, keeping only the ones matching `keep` visible. The real buttons stay in
  the page (hidden) and each menu item presses its button, so existing handlers and code
  that shows or hides a button with the `hidden` class keep working (a hidden button is
  left out of the menu). `.danger` / `.danger-btn` buttons go last, set apart. Returns
  `null` on a page that hasn't opted in.
- **Theme button with no page header**: when a page has no `.app-header`, the theme button
  is added to the sidebar as a "Theme" entry instead of the top-right corner.
- An open menu is not clipped by its card (`.item-card` / `.archived-section` allow
  overflow while one of their menus is open).
- **Start collapsed on narrow screens**: a page that already has a wide panel of its own (the
  time-management planner) can set `<html data-nav-collapse-below="1300">`: until the person
  clicks Collapse or Expand once (the `nav` cookie then holds "collapsed" or "expanded"), its
  sidebar starts collapsed on a screen narrower than that many pixels.
- **The browser's own form controls** are drawn to match the theme in both light and dark:
  file chooser, colour swatch, checkbox, radio, slider, date / month / time / date-time fields
  (and their calendar and clock buttons), number, phone, search, password and week fields.
  Checkboxes, radios and sliders take the app's accent colour. An app may still size one for its
  own layout (a colour swatch in a table row); the look comes from here.
- New icons: sun, moon, theme-auto, panel-left, more, edit, trash, external,
  archive, share, mail, users, plus, copy, map-pin, arrow-right, alert-triangle, plane, help.

- **Badges with an icon:** `Global.iconBadge(icon, text, extraClass, title)` builds a summary-row
  pill (`.item-badge`) that leads with an `icons.js` icon instead of a text glyph (`✈`, `⚠`, `✓`).
  Leave `text` empty for an icon-only badge and give it a `title` (it becomes the accessible name).
- **Starting light:** `<html data-ui="v2" data-theme-default="light">` makes a page light for anyone
  who has not chosen a theme (instead of following the device). A choice made with the theme
  button still wins, and "Match my device" is remembered as `theme=device`. The resume admin uses it.
- **The phone's status / address bar** (`<meta name="theme-color">`) follows the page background
  for the current theme on v2 pages - set by `theme-init.js` before paint and kept in step by
  `theme.js` when the theme changes. A page's own fixed `theme-color` is overridden, so apps need
  not carry one (and should not: a fixed light colour is what made dark mode hard to read).

### Disabled buttons

`button:disabled` is styled once in `theme.css` (faded to 55%, a "progress" cursor, no hover brightening), so a Save or Add that is busy
or not allowed looks it in every app. An app's own more specific `:disabled` rule (the resume builder's, `.icon-btn`, `.schedule-btn`) still wins.
Checkboxes and selects keep their own handling.

### Icons on buttons (the rule)

Every action button carries **one line icon from `icons.js`** in front of its label - never an
emoji, a text glyph (`+`, `⇣`, a trailing `→`) or nothing. `Global.iconifyButtons` (theme.js)
does it for you on a page with `<html data-ui="v2">`, once the page loads and again for
anything a script adds later (cards, panels and modals), so a new button just works:

- **Which buttons:** `.save-btn`, `.cancel-btn`, `.danger-btn`, `.secondary-btn`, `.add-toggle`,
  `.scrape-btn` (buttons or links), and anything with `data-btn-icon`.
- **Which icon:** `data-btn-icon="name"` if given; otherwise the label (the `BUTTON_ICON_RULES`
  list in theme.js: "Save" -> check, "Add ..." -> plus, "Delete" -> trash ...); otherwise the
  class. A label with no rule logs `[icons] no icon rule for the button "..."` in the console:
  add a rule or a `data-btn-icon`. `data-btn-icon="none"` opts a button out.
- **Icon-only buttons** (a close "x", a "<" or ">" in a toolbar): write the glyph as the button's
  text, add `data-btn-icon="x"` (or `arrow-left`, `arrow-right`, ...) and an `aria-label`; the
  glyph is swapped for the icon.
- The icon stays when a script changes the words ("Share" -> "Hide access"), and the same icon is
  used for that button's entry in a `foldActions` menu.
- Not action buttons, so left as they are: tabs and segmented toggles (Day / Week / Month), filter
  chips, accordion headers and dropdown triggers.

### Back link (up one level)

A page that sits under another one starts with a quiet link to that parent, as a second way up beside
the sidebar. Put it first inside `<main>`, with the **parent's name** as the label; it always goes to
the fixed parent page (not the browser's history), so it behaves the same after a refresh or a pasted
link. `.back-link` (theme.css) styles it; the icon is filled in like any `data-icon`:

```html
<a class="back-link" href="/"><span class="btn-icon" data-icon="arrow-left" aria-hidden="true"></span> Lists</a>
```

Top-level pages (the sidebar's own entries) do not get one. If the parent depends on the page (a trip's
agenda -> that trip), set the `href` from the page's script.

### The apps list at the bottom of every menu

Every sidebar (on a page with `data-ui="v2"`) ends with a "Your apps" group: the apps this person may open, except the one they are in.
The list comes from one place, the dashboard's `GET /api/apps` (it asks each app whether the person has an account, administrators get
every app), so a new app added in the dashboard's `config.APPS` shows up in every menu with no change here. Nothing for an app to do:
`Global.buildNav` adds it. How it stays cheap: the last answer is kept in this browser (`localStorage`, key `brassworks-apps`) and drawn
at once, so the menu never waits on the network; it is refreshed in the background at most once a minute per browser tab; and the
dashboard remembers each person's answer for up to a day (dropped at once when an administrator changes that person's access there), so opening pages does not ask every app every time. Cross-origin: the dashboard
answers only the apps' own addresses, with the cookie (`credentials: "include"`). The dashboard's check carries `X-Brassworks-Probe: 1`,
so an app does not count it as the person being there (`shared_python.probe`). A change of someone's access (the dashboard's People page, an approval, an app's own Users page, an
in-app invite) makes the dashboard forget that person's answer at once (the apps tell it: `shared_python.access_events`), so the menu
follows within about a minute (the browser's refresh). If a menu ever looks wrong, an administrator can clear the remembered lists by hand: the dashboard's People page, "Refresh everyone's menus" (`POST /api/apps/forget`, optionally for one email). The list sits just above Refresh, which stays the last entry.

### Send feedback (in every menu)

Every v2 menu has a "Send feedback" entry (before the apps list) that opens one small form over the page: a kind (a problem, an idea or a
question) and a message. `Global.openFeedback()` opens it from anywhere, and `?feedback=1` on any page opens it on load (so a link from
the Chrome extension can). It posts to the app's own `POST /api/feedback` (`shared_python.feedback_relay`), which passes it to the one
inbox on the dashboard, separated by app; the app and the page (a path only) go with it. An app that already has its own menu item labelled
"Send feedback" keeps it and does not get a second. Nothing for an app to do beyond `feedback_relay.install` in its `main.py`.

### Whole-row link (a row that opens its page)

A summary row that opens its own page when clicked (a trip under All trips) puts a transparent
`<a class="row-link" href="...">` stretched over the row (`.item-summary.row-host`), so keyboard focus,
middle-click and "open in new tab" all work. Anything in the row with its own job (an icon link, the
expand arrow) carries `.row-above`; the arrow is a `<button class="row-chevron-btn row-above">` and
is the only thing that expands the card. Styles: `.row-host`, `.row-link`, `.row-above`,
`.row-chevron-btn` in theme.css. (Lists' index rows still use their own older copy of the same
pattern, `.list-row` / `.list-row-link` / `.list-chevron-btn`.)

Cache note: browsers hold theme.css/js and icons.js for a while - hard-refresh
(Cmd+Shift+R) after deploying a change to them.

## Cloudflare Access: deliberately public (Bypass)

Unlike every other hostname in the fleet, `static.evancooperman.com` is
carved out of the wildcard Access application with its own `Bypass`
policy - it loads with no login. This is intentional, not an oversight:

- It serves nothing sensitive - just CSS/JS, no user data, no API.
- Even under the wildcard Access app, Access issues a separate
  per-hostname session cookie. Nothing in normal app usage ever causes a
  browser to visit `static.evancooperman.com` directly, so gating it
  behind login meant a brand-new device/browser's first visit to *any*
  app would silently fail to load the shared theme (looked like a broken
  page, wasn't) until someone happened to visit this hostname on its own
  and log in - confirmed on 2026-08-17 (mobile Safari, private-window
  cookie isolation made it easy to reproduce).

Don't add an `Allow`/login requirement back to this hostname without
solving that cookie-dependency problem some other way first. See the
"Cloudflare Access" step in the root `DEPLOYMENT.md` for the full
reasoning and how the same pattern is used for the public
`resume.evancooperman.com` page.

## Local dev

Every consuming app's `SHARED_ASSETS_BASE` (`app/config.py`) is env-driven:

```python
ENV = os.environ.get("APP_ENV", "local")
SHARED_ASSETS_BASE = "https://static.evancooperman.com" if ENV == "production" else "http://127.0.0.1:8070"
```

`APP_ENV` defaults to `"local"` - so running any app locally with plain
`uvicorn app.main:app --reload` (no env var set) automatically points its
`theme.css`/`theme.js`/`icons.js` links at a **local** shared-assets
instance on port 8070, with no HTML/code edits and nothing to remember to
revert. To actually test against local changes here, just also run this
app locally (`uvicorn app.main:app --reload`, port 8070) alongside the app
you're testing.

On the droplet, `APP_ENV=production` is set once, system-wide, via
systemd's `DefaultEnvironment` (see `DEPLOYMENT.md`'s "One-time droplet
setup") - not per-service - so every app, including future ones, inherits
it automatically with zero deploy-config changes.

## Adding a new shared component

1. Check for a same-named function/class already local to an app first -
   see the collision note above. A shared/local name collision with
   different behavior is a real bug waiting to happen, not just a rename.
2. Add the CSS/JS/icon here first.
3. Update every consuming app to use it (rename local classes/call sites to
   match rather than inventing app-specific ones alongside the shared
   version).
4. Delete the now-redundant local copy from each app.

## Deploying a change

Same as any other app in the fleet - push to `main`, GitHub Actions
deploys it. Because 100% of this app's traffic is cacheable-by-extension
static assets, the Cloudflare Cache Rule bypass for
`static.evancooperman.com` (see `DEPLOYMENT.md`) matters more here than for
any other app - without it, a theme change can silently not show up
anywhere until a manual "Purge Everything."

## To do

The running to-do list for all projects is `../TODO.md` (in the personal-projects
folder, one level up; not in git).
