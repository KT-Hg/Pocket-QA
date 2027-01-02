# Pocket QA

A Chrome Manifest V3 extension that records browser interactions and replays them with conditional logic, variable substitution, scheduling, and CSV-driven data execution — no coding required.

> Formerly **Fast Recorder & Playback** (renamed 2026-09-26, together with the repository and its GitHub Pages URL). A few internal identifiers keep the old name on purpose, because renaming them would orphan data that installed copies already hold: the IndexedDB names (`FastRecorder_*`) and the `frp…` keys and DOM ids of the Adminer panel, which the sibling extensions also look for.

---

## Features

| Category | Capabilities |
|---|---|
| **Recording** | `click` and `input` events (input debounced to one action per field). All other action types are added manually. |
| **Playback** | Single scenario, sequence, loop N×, scheduled (one-off or daily), CSV data-driven; runs inside iframes and resumes after a mid-playback page reload; **part of a scenario** from the list's row numbers (from / up to / only a step); follows a **new tab** the page opens (↗ / ↩); **📱 Run as** a phone or tablet and on a slower network |
| **Actions** | 18 action types including upload file, conditions, assertions, switch branching, readDOM, JS script, switch tab |
| **Action list** | Drag to reorder (a Switch or Condition takes the actions under it along), **＋** in the gap between rows to add an action right there, Copy / Paste a Switch or Condition with the actions under it (**📋** in a gap pastes right there), Undo / Redo |
| **Run result** | Every run ends with a verdict — ✓ Passed / ✗ Failed / ⚠ Test broken / ⏹ Stopped — in its notification, on the badge and on the popup's **Last run** card, with a **bug report** (Markdown + screenshot) to paste into an issue; the card also shows the scenario's last runs as dots (**Flaky?** / **Failing since …**) and 🩹 the steps whose locators no longer agree, with one click to take them again |
| **Variables** | 4 types: Static, Random (alpha/numeric/alphanumeric/datetime, and test data: email, phone, full name, number between, date ± days, UUID), Pick, Fallback — `${varName}` substitution across selectors, values, URLs, and scripts |
| **Upload File** | Inject local files into `<input type="file">` or drag-and-drop zones; supports multiple files and `${variable}` filenames |
| **Screenshot** | Visible, full page, scroll (V/H), segment, element, whole OS window, **📱 all sizes** (full page at phone, tablet and desktop widths, saying which one scrolls sideways) — with crop editor, standalone image editor, image diff, and watermark |
| **Highlight** | Select text on any page to highlight it in 5 colours with notes; auto-restored on revisit, scoped by URL patterns |
| **CSV Run** | Run a scenario once per row; export results to XLSX / HTML / ZIP with screenshots and a **Run Result** per row |
| **SQL Test Cases** | English/Vietnamese. Parse a SELECT/INSERT/UPDATE/DELETE statement and derive a test case list — EP + BVA, decision table / MC-DC, NULL & 3-valued logic, JOIN cardinality, grouping and paging — with one panel for editing the sample values every case draws on, exported as CSV or JSON |
| **API Tests** | Keep API requests in folders, send them (paste a cURL from DevTools), check the response — status, JSON path, header, body, time — with environments, values saved from a response (a login token) and auth set on a folder; run a folder one request at a time; Postman Collection v2.1 export (for Newman in CI) and import; results as CSV |
| **DB Test Session** | Records every row changed through **Adminer** — edit form, grid edits, bulk delete, `INSERT`, and hand-written SQL — and rolls a whole test run back, with a preview of the exact SQL and a drift check per row. (Whole-table snapshots, backup tables and rollback after Playback are built but temporarily hidden.) |
| **Export** | Scenario JSON, folder JSON, full backup/restore, JS Bookmarklet, Selenium Python (script or pytest), Playwright Test, Robot Framework, Selenium Java (TestNG) |
| **Dashboard** | A full page (`dashboard.html`) over the same data as the popup: the suite at a glance, scenarios by folder, runs, schedules, captures with the image editor and diff, highlights, variables, Export code, API Tests, SQL Test Cases, DB sessions, settings and backup — with search (Ctrl K) |
| **UI** | Dark/light theme, 5 drag-to-reorder tabs, collapsible cards, hotkeys |

---

## Installation

Requires **Chrome 109 or newer**.

1. Clone or download this repository
2. Open Chrome → `chrome://extensions/`
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** → select this folder
5. Pin the extension icon for easy access

> No build step, no npm, no bundler required.

---

## Quick Start

1. Navigate to the page you want to automate
2. Open the extension popup and turn Pocket QA on for the tab: **Turn on** in the status bar, or **Turn on** when Start Recording, Play, a Sequence, a CSV run or 🎯 Pick asks (nothing records, plays or picks on a tab it is off on; the tab stays on until turned off or closed); the record hotkeys wait for it too. Or turn on **Settings → Allow on all tabs** to skip this on every page
3. Go to the **Record & Play** tab → click **▶ Start Recording**; the page shows a **● Recording — Pocket QA** pill while it records
4. Click and type on the page — those are the two event types the recorder captures. Each step is named after what the page calls the element (a field's label or placeholder, a button's text)
5. Click **■ Stop** (in the popup or on the pill) → name and save the scenario; it stays selected, ready to play
6. Add any further steps (hover, drag & drop, navigate, screenshot, upload…) with **Add Action**
7. Click **▶ Play** to replay

---

## Dashboard

The dashboard button at the right of the popup's status bar opens the dashboard, `dashboard.html`: a page of the
extension, so it reads the popup's own storage and the Recent captures, and changes them through the service worker as
the popup does. What needs a wide screen lives there; the popup keeps the quick actions. There is one dashboard tab: a
button that opens it again brings that tab forward on the page it names. While scenarios are failing or broken, the
dashboard button becomes a red pill with their count ("2 Failed"), the same count as the Overview;
pressing it clears the pill until a scenario fails again. The sidebar's **Runs** counts them too, until the Runs page is
opened: then only a scenario that fails after that brings its count back. The two are cleared apart. A scenario fails by its last run that was neither stopped nor
a CSV run, as the [Run history](#run-history) reads it: a CSV run's failed rows show in Runs, never as a failing scenario.

| Page | Route | What it shows |
|---|---|---|
| Overview | `#/overview` | The last run (the step it stopped at, a likely cause: a DB session never rolled back, an API request that failed), runs and pass rate over 7 days, every scenario's last 20 runs, today's schedules, recent captures and highlights |
| Scenarios | `#/scenarios`, `#/scenarios/<id>` | Scenarios by folder; one scenario's actions, Run as, schedules and folder, and its Run history: its last 20 runs as dots (hover tells a run), the last 5 with what went wrong, a CSV run's rows and ✎ when the steps were edited before it; a dot or a run opens it on Runs. Play and Record ask which open tab to use, the web tab used last first. Import, export, rename, duplicate, move, delete |
| Runs | `#/runs?scenario=<id>&run=<id>` | Every scenario's runs, by verdict, folder, scenario, how they started (Play, schedule, sequence, CSV, resume) and a search of the scenario or the failure. A run's verdict opens it under its row: its checks, a CSV run's rows, the failing step and why, Play again; CSV export of what is shown |
| Schedules | `#/schedules` | Today's runs on a line, the schedules (on / off, add, edit, delete), the last CSV run row by row |
| Captures | `#/captures` | Recent captures: copy, save again, edit, compare, remove; open an image, capture a tab |
| Image editor · Image diff | `#/editor?capture=<id>` · `#/diff?a=<id>&b=<id>` | The editor (`editor.html` in a frame) on a capture; two captures compared (pink, drag, blink, side by side). Each side also takes a picture dropped on it, pasted with Ctrl+V, from Browse file or From clipboard; two files at once fill A and B. They join Recent captures |
| Highlights | `#/highlights` | Highlights by page and colour, notes, URL patterns |
| Variables | `#/variables` | The global variables, all four kinds, rename everywhere |
| Export code | `#/export?scenario=<id>&lang=<js\|py\|pw\|rf\|java>` | The Export Code card and its preview (`export.html` in a frame) |
| API tests · SQL test cases · DB sessions | `#/api?r=<id>` · `#/sql` · `#/db?s=<id>&change=<id>` | `apitest.html`, `sqltest.html` and `dbtest.html` in a frame (`?embed=1`). Opened on their own, these pages go to the dashboard |
| Settings · Data & backup | `#/settings` · `#/data` | The popup's settings; storage used, backup, restore, clear |

From the popup: **SQL Test Case Designer**, **API Tests** and **DB Test Session** open their dashboard pages; ✂ Edit
on a recent capture, and an image opened or pasted in the popup's 🖼 Image Editor, open the dashboard's editor;
**View** on the Adminer panel opens DB sessions on that session.

---

## Popup Tabs

The popup has five tabs, reorderable by drag-and-drop. The last active tab is remembered across sessions.

### Record & Play
- Start/stop recording; undo/redo on the action list (up to 50 steps, cleared by **New** or loading another scenario)
  - Only the tab the recording started on is recorded; clicks and input events the page's own scripts dispatch are left out, and text typed just before a click is recorded before it
  - Each recorded step gets a name from the page: the element's aria-label / aria-labelledby, a field's `<label>`, its placeholder, title or alt, the text of the button or link clicked, then its `name` — never what was typed. The list shows the name with the selector under it; Edit → Label changes it
  - While recording, the tab shows a **● Recording — Pocket QA** pill (bottom right) whose **■ Stop** stops and saves like the hotkey, and the popup's Start button reads **● Recording…**
  - **✓ Check** on the pill, then a click on an element — or **Alt + click** it — opens a menu of checks taken from that element: *Text is “…”*, *Text contains …* (the text to edit), *Value is “…”* (not for a password field), *Is visible*, *URL contains “/path”*. The one chosen is recorded as an **Assert**, after the text typed before it. The click that picks (or closes the menu, or Esc) is not a step, and the page gets none of it — an Alt + click on a link downloads nothing. ✓ Check holds for the next click in any frame of the tab (`RECORD_CHECK_ARM`); the menu is in `content-overlays.js`, loaded into the frame that needs it (`LOAD_OVERLAYS`)
  - **Turn off** in the status bar takes Pocket QA off the tab (the page reloads); scenarios are kept
  - On a tab Pocket QA is off on (grey dot, *Off on this tab*), Start Recording, ▶ Play, a Sequence, a CSV run and 🎯 Pick (Selector and Drop on) start nothing: they all ask the same question (*Off on this tab*, `TAB_OFF` in `popup/tab-activation.js`), whose **Turn on** turns the tab on — remembered until it is turned off or closed — and goes on. A scheduled run and Resume are left as they are: no one is there to ask
  - The status dot is red and blinks while recording, and goes back to green (on) or grey (off) once the recording stops
- **Last run** card at the top: how the last Play or Resume came out, its failures, its bug report — see [Run result](#run-result--bug-report)
- Add manual actions (all 17 types)
  - While a new action is filled in, **Cancel** sits beside **Add Action** (as beside Save Edit when editing), and the faded dummy row in the list has **✕**: both empty the card, and the dummy row goes
  - After 🎯 Pick, the line under the selector names the element (`button` “Sign in” · 5 locators); it is struck out once the box holds another selector, which Add Action would save instead
  - **👁** in the Selector and Drop on boxes, and the picked element's name: hover (or Tab onto it) to outline the element on the page without scrolling — off-screen, an ↑ / ↓ arrow at the page edge says where; click to scroll it to the middle and flash it. 👁 looks for what its box holds, the name for the element picked; both find it the way playback would. Under the box: not found, hidden, several matches (playback uses the first, outlined solid), `${…}` in the selector, or **Under this popup — press Esc to see it** (the outline stays until a click on the page, or 10 s). "Under this popup" comes from where the popup really is: it sends its screen position, size and `devicePixelRatio`, and the page turns that into its own pixels, page zoom included (`_popupRectOnPage`) — the popup hangs under the extension's icon, not at the window's edge
- **Click through** on each action (checkbox under Label) and on each scenario (⊘ on its toolbar) — see [Click through](#click-through)
- Save and manage scenarios (rename, duplicate, move to folder, delete)
- Playback controls: loop count, loop delay
- While a run plays, its page shows a **run panel** at the bottom right (like the recording pill): ▶ what plays (`Checkout · loop 2/3`, `Sequence 2/5 · Checkout`, `CSV row 4/20 · Checkout`, `Checkout → Login` when a Switch case plays another scenario), `step 3/8`, a bar for the whole run, and **■ Stop** (it ends the run, as the popup's Stop does). Amber with ⏸ while a failed action waits for an answer. It is taken off the page for every screenshot step and for a failed action's picture, and comes back with the next page after a Navigate. Clicks go through it except on Stop (`bg/run-panel.js`, content.js RUN PANEL). The recording pill and the run panel are one size (420 px wide). The popup's **Now Playing** line is the same panel: the same words, step, whole-run bar, amber pause and ■ Stop — the worker words the run once (`runWords`, `runFraction`) and hands it to the page and, with GET_EXTENSION_STATUS, to the popup; a click on the line opens its details as before
- **Run several · on a schedule · from a CSV**, a group at the end of the tab:
  - Sequence playback (run multiple scenarios in order, each with its own delay)
  - Scheduled playback at a set time — one-off, or **Repeat daily**
  - CSV data-driven runs (one scenario execution per CSV row). The CSV card opens by itself once, on the first popup after a run ends, to show its results; after that it stays as you leave it (it used to open on every popup for as long as the last run's results were kept). A run still going shows its progress at the top of the popup

### Tools
(The tab was called **Data** until 1.0.29, and held the schedule and the CSV run too.)
- Global variables table (`${varName}` → value); renaming a variable renames it in every scenario using it — see [Variable System](#variable-system)
- **Export Code** — turn any saved scenario into a JS Bookmarklet, a Selenium Python script or pytest test, a Playwright Test spec, a Robot Framework test or a Selenium Java TestNG class
- **SQL Test Case Designer** — opens the dashboard's SQL test cases page (see below)
- **API Tests** — opens the dashboard's API tests page: API requests in folders, checks, environments, Postman / cURL import (see below)
- **DB Test Session** — opens the dashboard's DB sessions page: the changes recorded in Adminer and the SQL to undo them

### Capture
- Screenshot: Visible, Full Page, Scroll (down / across), Segment (down / across), Element, Window — a line under the buttons says what each kind does. A Full Page capture starts from the top of the page and puts it back where it was afterwards, the zoom too
- Crop/edit mode for all capture types
- **Every capture is copied to the clipboard** as well as saved (paste it with Ctrl+V), with no setting for it (`bg/screenshot/after-capture.js`). Only a focused page in a secure context may write the clipboard: the popup copies when it is open (a Full or Scroll capture keeps it open), otherwise the captured page's content script does (`COPY_IMAGE`), the editor copies what it saves, and the window-capture page copies its frame (without the watermark). A page that cannot — `http://` other than localhost, no focus, `chrome://` — leaves the toast or notification saying "not copied", and Recent captures can still copy it. A run's Screenshot steps, CSV shots and failure pictures are not copied
- **Recent captures** under the buttons: the last 20 captures or 50 MB, newest first, kept in IndexedDB on this computer (`shared/recent-captures.js`; not in Backup / Restore). A click on one: 📋 Copy, ✂ Edit (in the dashboard's editor), ⬇ Save again (as the Settings save captures), 🔍 Compare with… (then a second one: Image Diff opens on the two), 🗑 Remove; Clear forgets the list, the files stay
- **Image Diff** (pixel-level comparison, `shared/pixel-diff.js`): two files, or two Recent captures. Four ways to look — Pink (changed pixels in pink, the rest dimmed), ↔ Drag (A left of a line moved by dragging on the picture or with ← / →), ◑ Blink, ▥ Side by side. Pictures of two sizes are compared over the part they share, and a ⚠ line says so (the box can be unticked to count the rest as changed). **▭ Leave a box out**: boxes drawn on the picture (a clock, an ad) are left out of the count, and remembered for that pair of sizes (`diffIgnore_v1`, 20 pairs)
- 🖼 Image Editor: an image from the clipboard or a file joins Recent captures and opens in the dashboard's editor (`editor.html`, which the crop after a capture opens in a window too). Its tools: crop, draw, rectangle, ellipse, arrow, text, blur, **① Step** (`N`: numbered circles, Undo takes the number back too), **▮ Redact** (`X`: a solid black box — blur only pixelates), **◎ Spotlight** (`S`: everything outside the box dimmed), rotate, flip. Undo keeps as many steps as fit in 400 MB (at least one): a 1000 × 40 000 full-page shot keeps 2, and the Undo button says so

### Highlight
- Select text on a page to highlight it in one of 5 colours (yellow, green, pink, blue, orange), with an optional note per highlight
- Highlights are **painted, not put into the page**: the CSS Custom Highlight API (`CSS.highlights`, a Range per highlight, `::highlight(pqa-hl-<colour>)`), so no `<mark>` is added and no text node is split — a page that later changes its own text node (React, Vue) shows its text whole. A click on a highlighted passage (hit-tested against the ranges) opens its edit panel, except while recording, when the click is a step the page must get
- Text a page makes unselectable (`user-select: none`) can be highlighted while **Alt** is held; otherwise the page keeps its own `user-select`
- Highlights are re-applied automatically on the next visit (a `MutationObserver`, running only on a page that has highlights, re-runs restoration on late-loading content)
- Browse, search, and filter every highlight by colour or by page; per-page and total counts. A click on one of this page's highlights scrolls to it and closes the popup — or, when its text is no longer on the page, says so and leaves the popup open
- **URL Patterns** — wildcards in path *and* subdomain (`site.com/*/settings`, `*.myapp.com/app/*`) group several pages under one shared set of highlights; a builder turns the current tab's URL into a pattern
  - Adding or removing a pattern re-groups what is already stored, so highlights never go missing when the rules change — each one records the page it was made on
  - A pattern that names no query string matches any query (`site.com/products` covers `?page=2`); one that names a query is matched against it
  - `#anchor` links are ignored (same document), while `#/route` and `#!/route` hashes are kept — a hash router names a real page
- Export all highlights as JSON

### Settings
- **Tabs → Allow on all tabs** (off by default, this browser only): every web page counts as turned on — record, pick and use the record hotkeys anywhere without turning Pocket QA on per tab; the status bar reads *Active · all tabs* and has no Turn off. The "Off on this tab" question links here (*Not ask again: Allow on all tabs in Settings →*)
- Hotkey bindings (configurable, synced across devices)
- Screenshot save mode (auto/ask), filename prefix
- Watermark (format, font size)
- Segment scroll speed (V/H)
- Notifications in four groups (run ended, errors, captures, scheduled runs), all on by default
- Import/Export scenarios and folders — an import holding Run JS or Upload File actions warns, naming the folders the uploads read
- Backup/Restore all data

---

## Action Types

### DOM Actions *(executed by content script on page)*
| Type | Description |
|---|---|
| `click` | Mouse click on target element |
| `input` | Set value + fire input/change/blur events |
| `hover` | mouseover/mouseenter/mousemove events |
| `dropdown` | Trusted click via CDP — for native dropdowns that ignore a synthetic JS click. With **Choose item #** (`pick: { by: "index", index, itemSelector? }`) it also chooses item *i*: counted from 1 as the list shows it (a placeholder line included), `-1` = last, `random` = any enabled item, `${var}` allowed. A `<select>` gets its option set by the page; any other dropdown is opened, then the item is clicked once the list shows it — found through `aria-controls` / `role="option"`, or by the **Items** CSS selector. A virtualized list (only the rows in view rendered, as react-window and MUI do) is scrolled to the item: straight to it when its rows are of one height, walked from the top otherwise. |
| `dragdrop` | HTML5 drag from source selector to target selector |

`click`, `input`, `hover` (and `readdom`) support **Child Condition**: the selector targets a parent container, and a matching child is found by value, text, id, class, or input type.

#### Click through

Playback dispatches its events straight to the element, so by default an action acts on it whatever it looks
like — a disabled button just ignores the click. **Click through** can be turned off for one action (checkbox in
the Add / Edit form) or for a whole scenario (⊘ on the scenario toolbar; a line above the action list says so).
With it off, `click`, `hover`, `input`, `dropdown`, `dragdrop` and `uploadFile` fail — with the usual
retry / skip / stop prompt — when their element has no size, is disabled (or read-only, for a text field), or
something else covers its middle (a floating `<label>` of it, the extension's own overlays and its own shadow
tree excepted). A Drag & drop checks its drop target too, "Choose item #" the item, and Upload File only whether
a file input is disabled, since pages hide it on purpose. An action may click through only when both it and its
scenario allow it: turning the scenario off checks every action of it, and turning it back on leaves each action
with its own setting. A Switch into another scenario takes that scenario's setting. Stored as
`clickThrough: false` (absent = allowed) on the action or the scenario.

### Navigation & Control *(executed by background service worker)*
| Type | Description |
|---|---|
| `navigate` | Go to URL (`chrome.tabs.update`) |
| `wait` | Pause for N milliseconds |
| `script` | Run arbitrary JavaScript via CDP (bypasses page CSP) |
| `switchTab` | **↗** play on in the tab the page just opened (`tabTarget: 'new'`, waits up to `timeout` ms, 10 s by default), or **↩** back to the tab that opened this one (`tabTarget: 'back'`, `closeTab` closes this one first) — see [Following a new tab](#following-a-new-tab-) |

### Control Flow
| Type | Description |
|---|---|
| `condition` | 12-type DOM/URL check → skip next N actions if false |
| `assert` | The same 12 checks, which must **hold**: checked again until they do, for up to 5 s; a false one is recorded and the run **goes on** — see [Run result](#run-result--bug-report) |
| `switch` | Variable value → run a matching scenario, jump within this one, or run only the matching case's **block** of actions. **Always** mode: no variable — the chosen scenario (optionally a `#`–`#` range of it) plays every time, then this scenario carries on; stored as `switchVar: ""` with one `__default__` case (`isAlwaysSwitch`), so playback and older versions need nothing new |

**Condition types:** `elementExists`, `elementNotExists`, `elementVisible`, `elementHidden`, `textContains`, `textEquals`, `valueEquals`, `valueContains`, `urlContains`, `urlEquals`, `hasClass`, `hasAttribute`

### Switch blocks

A `switch` case that targets **↻ This scenario** can own a range of the actions after it (**From** / **to** in
the form). Only the matched case's actions run; playback then continues after the block:

```
#1 Switch ${a}   "1" → #2..#3   |   "2" → #4..#5   |   anything else → nothing
#2..#5 actions,  #6 action
a = 1 → 1, 2, 3, 6      a = 2 → 1, 4, 5, 6      other → 1, 6
```

- **Stored** as absolute 1-based indices: `{ value, scenarioId: '__self__', startAt, endAt }`, plus
  `continueAt` on the Switch (absent = right after the block). A case that runs nothing is `{ empty: true }`.
  A case **without** `endAt` works exactly as before (jump to `startAt` and play on, or run another scenario from
  `startAt`); a case into another scenario may also carry `endAt` to play just that range.
- **Numbering**: an action's number is its position `#N`, in the preview as in the form's lists, failure
  messages, the Last run card and the bug report. Blocks show as indentation, with a header row and a colour per
  case; the number's tooltip names the Switch and case the action is in (`Switch 4 › case "admin"`). An action
  inside a block but in no case gets ⚠ (it never runs).
- **Playback** (`bg/playback/steps/switch.js` + `shared/switch-blocks.js`): the matched case plays its range, then `continueAt`;
  no match → skip the block, no error; a disabled block Switch skips its block; a Condition's `skipCount` counts a
  Switch and its block as one action, and a skip landing inside a block goes to its `continueAt`; resuming after
  a reload inside a case finishes that case, then continues after the block. A broken block (range before the
  Switch, overlapping cases, block past its parent case, …) stops on the Switch with Retry / Skip / Stop.
- **Editing the list** keeps the ranges right: deleting shrinks/shifts them (a case that loses every action becomes
  empty ⚠), dragging an action into a case / onto a case header / onto the "⤓ out of the block" zone changes its
  case, dragging the Switch moves its whole block. Old-style `startAt` jump targets and `continueAt` follow their
  action too (pointing at the next action, with ⚠, if theirs was deleted). Cases that point into *another*
  scenario are never rewritten — they get ⚠ when their range no longer fits. Undo restores ranges and actions
  together. An action open in the form follows a drag or a Delete, so Save Edit writes it and keeps the ranges
  the edit made; Undo / Redo wait until the edit is saved or cancelled.
- **Cases from the list**: ✂ in the gap between two actions of a case splits it there (`splitCaseAt`) — the
  lower actions become a new case, added last; not between a Condition and the actions it guards. "+ case"
  under the last case adds an empty one. Both ask for the value, refuse one a case already has
  (`caseValueError`), store the Switch with `UPDATE_ACTION` (one Undo), and are hidden while that Switch is
  open in the form. In the form a new case starts after the block, and a case overlapping another offers
  "Take from case …" (`carveCases`): the other cases are cut back, or emptied.
- **A new Switch over actions already there**: picking existing actions in a new Switch's cases (the form lists
  them as the preview numbers them now) adds the Switch right in front of the first of them (`addIndex` +
  `remapAfterInsert`): it takes that action's place — its case, the Conditions guarding it, a `continueAt` or
  jump that named it — and the actions it runs become its block. Until it is added, its cases follow their
  actions through a Delete or a drag in the list (`remapDraftSwitch`): an action deleted or dragged away leaves
  its case, one dropped between two of a case's actions joins it. The form also refuses a Switch whose case would
  cut through the block of a Switch inside it (`nestedBlockErrors`), new or edited; playback and export of saved
  scenarios do not check this.
- **Export:** the code exports skip a block Switch *with its whole block* (otherwise
  every case would run), and say so in the warnings. A scenario or folder export that uses blocks carries `minVersion` — the
  version that wrote it; older versions ignore `endAt` and would play every case one after the other.
- Tests: `node --test "tests/*.test.mjs"` (Node 21+, no npm install). Newer Node reads the arguments as globs, so
  passing the bare directory (`tests/`) fails instead of running the files in it.

### Data, Screenshot & File
| Type | Description |
|---|---|
| `readdom` | Read **Text content** (textContent, unchanged), **Visible text** (innerText, whitespace collapsed; `<select>` → chosen option, input → value), **Input value** (multi-select → `a, b`; contenteditable → text) or an **Attribute** → store in a variable. The name is saved without `${ }` (older `${abc}` names still work) and used as `${abc}` later. Supports Child Condition; an element picked with 🎯 in an iframe is read in that iframe. A failed read that is skipped leaves the variable empty. |
| `screenshot` | Capture visible viewport |
| `screenshot_full` | Full page via CDP |
| `screenshot_element` | Specific element via CDP clip; in a frame of the page's origin too |
| `screenshot_tovar` | Visible / full page / element → the variable receives the **filename**; the image itself is carried into the CSV export. Optional **Filename** (`value`): the image's name in the CSV run's **ZIP** export only — `${var}` filled in per row, `a/b` makes a subfolder, `.png` added; empty = the variable name |
| `uploadFile` | Inject local file(s) into `<input type="file">` (CDP) or drag-and-drop zone (DataTransfer bridge); supports multiple files and `${variable}` filenames. Works in a frame of the page's origin; in a frame of another origin it fails and says why (CDP reaches the page and its same-origin frames only), and a Dropdown there is opened by the page's own click. |

---

## Run Result & Bug Report

### Assert

**Assert (Expect)** in the Add Action form has a Condition's fields — the check ("Expect" for "If"), its element, its
value — and no "Then run": it guards nothing, it must hold. Stored as `{ type: 'assert', conditionType, selector,
selectors, expectedValue }`.

- **Waited for:** the page is asked every 250 ms until the check holds, for up to **5 s** — the time an action gives
  its element, so a page still loading is not a failure. A page that cannot evaluate the check (an unknown type) or
  never answers fails with the usual Retry / Skip / Stop prompt.
- **Soft:** a check still false is recorded and the run **goes on**, with no prompt — a CSV or scheduled run never
  waits for a click. The failure says what was expected and what the page held: `Expected text "Saved", got "Error"`.
- **What failed:** an Assert that is false is `kind: 'assert'` — the page was wrong. A text / value / class /
  attribute check whose element **is not there** is `kind: 'broken'` ("Element not found — could not check"): the test
  could not look. Every other failure (element not found for a click, a script error, a broken block) is broken too.
  A password field's value never leaves the page: its Assert says only that it did not match.

### The verdict

`shared/verdict.js`: the **first failure decides**, being most often the cause of the rest — a click that broke makes
the Assert after it fail too, and that is a broken test, not a failing app.

| Verdict | When |
|---|---|
| ✓ Passed | no failure, and the run reached its end |
| ✓ Finished · no checks | Passed, but no Assert ran (none in the scenario, or all switched off or skipped): it ran to its end, which says nothing of the page. The Last run card tells you to add an Assert. A resumed run is never called this: the Asserts before its checkpoint ran in the run that was cut off |
| ✗ Failed | its first failure is a false Assert |
| ⚠ Test broken | its first failure is anything else |
| ⏹ Stopped | no failure, but the run did not reach its end (Stop, its tab closed) — never Passed |

- **Notification:** `✗ Failed — "Checkout"` / `"Checkout" finished (3 loops) — 1 check failed · 1 step broken`. A
  Sequence has one verdict, from every scenario's failures in order.
- **Badge:** ✗ (red), ! (amber) or ■ (grey) once a run ends that did not pass, until the next run or until the popup
  opens.
- **CSV:** each row's verdict is its **Run Result** — see [CSV Data-Driven Runs](#csv-data-driven-runs).

### Last run card

The last Play or Resume (`lastRun`) shows at the top of Record & Play: its verdict, scenario, loops, how long ago it
ended, and one line per failure (`✗ #2 Toast — Expected text "Saved", got "Error"`). A failure selects its scenario and
marks its action in the list. × hides the card until the next run. A Sequence or a CSV run leaves no card. While a
run is on — paused on a failed step too — the card is hidden: it would tell the run before; it comes back with this
run's result.

### Run history

Every run that ends — Play, a scheduled run, Resume, each scenario of a Sequence, a whole CSV run (with its rows by
verdict) — adds an entry to its scenario's history (`runHistory`, the last 20 kept; `shared/run-history.js`): the
verdict, what started it, when, how long, the first failure in short, and a fingerprint of the actions played. The
Last run card shows its scenario's last 10 as dots, oldest first, with how many failed; a dot clicked tells that run;
**All runs** lists all 20. Read together (stopped runs and CSV runs left out — a CSV run fails on its data too):

- **〰 Flaky?** — it failed after a pass and passed again after a failure, with the same steps: a pass that needed no
  edit. The line names the step it fails on most.
- **⤵ Failing since …** — the last 2 or more runs failed, right after 2 or more that passed.

A deleted scenario's history goes with the next run of any scenario.

### Locator check (🩹)

Playback acts on the element the first locator finds (see [Selector Strategy](#selector-strategy)), as the code
exports do. Once a step has found it, its other locators are asked once, without waiting (`_locatorNote`, content.js),
and the step gets a 🩹 note when:

- **they point elsewhere** — another element is found by at least as many locators as the one used: a field put at the
  top of a form moves the full XPath onto it, and the run types into the wrong field. A text or name that matches
  another element with the same words while most locators agree is not told;
- **few still find it** — fewer than half of the step's locators find the element used: one more change and it breaks.

Notes come from actions played on the page and from Asserts and Conditions, one per step, 20 per run, for Play and
Resume (`lastRun.notes`); they never change the verdict. A step whose selector type was chosen in the form, or that
has fewer than 2 locators, gets none. The card says **🩹 N steps: locators to check**; **Review** shows each locator,
what it recorded and what it found this run, and takes the locators again from the element the run used (**Keep** /
**Take locators again**) or from the other one (**Use “…”**) — written with `UPDATE_ACTION`, one Undo. Not offered
when the step's locators use `${…}`, or when the step changed since the run.

### Pick it (🎯)

A step that cannot find its element (click, input, hover, dropdown, Read DOM, Upload File, an element screenshot —
not a Drag & drop, nor a step with a Child Condition) pauses on the page's prompt with **🎯 Pick it** beside Retry /
Skip / Stop. The form's picker starts on the page (`START_PICK_MODE` with `forRun`, so the popup's form keeps its own
picked element); the element clicked is outlined and named, and the prompt asks **Save & go on** (its locators, as the
form's 🎯 takes them, written into the step with `mutateScenarioActions`: one Undo; a selector type chosen in the form
is dropped), **This run only**, **🎯 Pick again** or **Cancel** (back to Retry / Skip / Stop). Either way the run plays
the step again on the picked element, and the loops and CSV rows after it use it too. A step of another scenario a
Switch went into is saved there. Not saved when the step changed since the run began (said in a notification). The
Last run card lists the steps picked again (`lastRun.picks`). `bg/playback/run-pick.js`.

### Part of a scenario (▶ on the row numbers)

A saved scenario's row number is a button (▶ on hover): **Play from #N**, **Play #1–#N** (then stop: the page stays as
#N left it), **Play only #N**; a number clicked, then **Shift + click** on another, plays the steps between them —
`PLAY_RANGE { scenarioId, from, to, prelude }`, on the active tab, through `playActionsOnTab` with
`startFromIndex` / `endAtIndex`. Starting inside a Switch block case plays that case, then goes on after the block, as
a Resume does. A Read DOM or Screenshot → Variable step left out sets its variable only in a run, so when the part uses
it the popup asks first, with **Play #k first** ticked (`prelude`). The run is kept as the Last run with `part`
(“▶ #8–#9 only”, and in the bug report) and never in the run history. `popup/run/play-range.js`.

### Pause before a step (⏸)

The same menu has **● Pause before #N** (a red dot by the number) and, on a step with one, **○ Remove the pause at
#N**. A run somebody started by hand — Play, Resume, a part — waits before that step, and stays the same run: one Last
run, one line of history, its variables kept. The page's run panel and the popup's Now Playing turn amber, “paused
before #N”, with **▶ Go on** (on to the next pause), **⤼ Step** (this step, then wait again) and **■ Stop**; the badge
shows `II`. A sequence, a CSV run and a scheduled run never wait. A step switched off never pauses (⤼ Step goes on to
the next one); a Retry or 🎯 Pick it on a failed step plays it again without pausing. A pause in another scenario a
Switch plays counts by that scenario's numbers.

While such a run plays, the run panel and Now Playing have **⏸ Pause** too: the step playing ends (“pausing…”), then
the run waits before the next one as at a red dot — ▶ Go on, ⤼ Step, ■ Stop (`RUN_PAUSE`, `pauseNext()` in
`bg/playback/breakpoints.js`). A sequence, a CSV run and a scheduled run have no Pause.

The pauses are this machine's (`breakpoints`: `{ [scenarioId]: [0-based index, …] }` in `chrome.storage.local`), not
part of the scenario, a backup or an export. Steps added, removed or dragged take their pauses along; Undo, Restore and
Import do not. The checkpoint while a run waits is the step before, so a Resume after the worker restarts starts at the
paused step and waits there again. A step edited in the popup while the run waits before it plays edited — unless steps
were added, removed or moved meanwhile, or it is a Switch: then the run plays it as it was, and a notification says so.
`RUN_GO_ON` / `RUN_STEP` (a page may send them only for the run on its tab); `bg/playback/breakpoints.js`.

### Run as (📱)

**Run as**, under Loop, keeps a device and a network on the scenario (`runAs: { device, network }`,
`SET_SCENARIO_RUN_AS`; `shared/run-as.js`): iPhone SE, iPhone 14, Pixel 7, Galaxy S20, iPad, iPad Pro — screen size,
pixel ratio, mobile, touch and user agent — and Fast 4G, 3G, Slow 3G (DevTools' presets) or Offline. A run of it holds a
debugger session on its tab for as long as it plays (`bg/cdp/run-session.js`: `Emulation.setDeviceMetricsOverride`,
`setUserAgentOverride`, `setTouchEmulationEnabled`, `Network.emulateNetworkConditions`), so Chrome shows its
“started debugging” bar. Play, Resume, a part, each scenario of a Sequence (its own Run as) and a CSV run use it; a
Switch into another scenario keeps the first one's. The other CDP steps on that tab — Script, Dropdown, Upload File,
full-page and element screenshots — use the run's session and leave it attached; a full-page capture gives the device
back afterwards. The run panel and the Last run card say it (“📱 iPhone 14 · Slow 3G”). A page with no viewport meta
lays out 980 px wide, as on a phone; playback clicks are mouse events, not taps.

### Following a new tab (↗)

**Recording:** a tab the recorded tab opens (`tabs.onCreated`, `openerTabId`) that the user goes to (`tabs.onActivated`)
is followed: the scenario gets `{ type: 'switchTab', tabTarget: 'new' }` and the recording moves there. Back to the
tab that opened it, or that tab closed: `tabTarget: 'back'` (with `closeTab: true` when it was closed). The click that
opened the tab can reach the worker after it did: steps from the tab just left are taken for 3 s more, before the ↗.

**Playback:** `playActionsOnTab` keeps the run's tab as a shared `{ id, stack, opened, used, closedBack }`
(`bg/playback/steps/switch-tab.js`): ↗ takes the first tab opened from the current one since the run began that no step
took yet, waiting up to the step's time, activates it and waits for its page to answer; ↩ (closing the tab when asked)
returns to the tab it came from. The failure prompt, the screenshot, the checkpoint and the run panel follow the current
tab. A tab the page closes itself while the run is on it (a sign-in popup, done) sends the run back by itself, and the
↩ step after it has nothing to do. The first tab closing still ends the run.

### Bug report

On the card of a run that failed or broke, **📋 Bug report** opens the report to paste into an issue tracker
(`shared/bug-report.js`), as Markdown:

- the first failure, the page's URL, when (and in which loop), the run's result, the browser, OS and Pocket QA version;
- **Steps to reproduce** — the steps run up to the failure, in order, as sentences (`Click "Sign in" (#login)`,
  `Type ••• into #coupon`, `✗ Check that the text of #toast is "Saved"`): a step a Condition skipped is not listed, a
  Switch case of the same scenario is, a failure inside another scenario is told on the Switch that ran it;
- the other failures, the variables those steps use, and the screenshot to attach.

**Values stay hidden** (•••) — what was typed, uploaded, scripted, or compared in a value check, and the variables'
values — until **Include typed values** is ticked; it is never remembered. Variable names always show (`${password}`).
The run keeps no variable values: the report takes the saved ones, and says they may differ.

**Copy** puts the Markdown on the clipboard; **Download screenshot** saves the page as the first failure left it —
taken before the failure prompt can cover it, a JPEG kept as `lastRunShot` — as
`pocketqa-bug-<scenario>-<stamp>.jpg`, the file the report names. No screenshot when the run's tab was not the one its
window showed (a background run) or the capture failed.

---

## Export Code

From the **Tools** tab → **Export Code** card, select any saved scenario (the card starts on the one selected in Manage Scenarios; the list is grouped by folder) and pick one of five formats — the buttons wait for a scenario. All five open the same window, with four tabs:

- **Code** — the code, coloured (comments, strings, keywords; each `Step N` comment in bold), with *↧ Steps* (to Step 1, past the helpers), *wrap* (remembered) and *select all*. When some steps are not exported as is, one line above the code counts them (`⚠ 2 to check · 2 skipped · 1 note — see Actions`); a click opens Actions.
- **Variables** — the variables the scenario uses, with the values that will be baked in.
- **Actions** — at the top, by reason, the steps to check, the skipped ones and the export's notes (a renamed variable, an undefined `${x}`); then each step marked **✓ OK**, **⚠ Verify** (exported, check it by hand) or **— Skip**. A click on a row (or Enter) shows that step in the Code tab, its lines tinted.
- **Settings** — the code follows every change at once (a typed number once you pause), so Copy and Download always take what the Settings say. **↻ Reload scenario** reads the saved scenario again, for one edited while the window is open. The settings of each format, and *wrap*, are remembered the next time the popup opens.

The window keeps the popup's height whatever the tab, so Copy and Download stay put; ← → Home End move between the tabs.

| Format | File | Runs with |
|---|---|---|
| ⚡ JS Bookmarklet | `<name>_bookmarklet.js`, or **Copy** as a one-line bookmark URL | the browser — a bookmark or the Console |
| 🐍 Selenium Python | `<name>_selenium.py` (Script) or `test_<name>.py` (pytest) | `python` / `pytest` with `selenium` 4.x |
| 🎭 Playwright Test | `<name>.spec.js` | `npx playwright test` with `@playwright/test` |
| 🤖 Robot Framework | `<name>.robot` | `robot` with `robotframework-seleniumlibrary` |
| ☕ Selenium Java | `<Name>Test.java` (the class it holds) | `mvn test` / `gradle test` with `selenium-java` 4 and `testng` 7 |

The file name keeps letters of any language (`đăng_nhập_selenium.py`).

**Playback is the standard.** A code export does what a run of the scenario does, and where it cannot, the step says so in the Actions tab and in a comment in the code — nothing is dropped silently:

| Step type | Bookmarklet | Selenium | Playwright | Robot | Java |
|---|---|---|---|---|---|
| Click, Input, Hover, Dropdown (incl. *Choose item #*), Drag & Drop, Wait, Read DOM, Condition, Child Condition | ✓ | ✓ | ✓ | ✓ | ✓ |
| Navigate | one click per page (see below) ⚠ | ✓ | ✓ | ✓ | ✓ |
| Script (custom JS) | ⚠ pasted in as is | ⚠ `execute_script` | ⚠ `page.evaluate` | ⚠ `Execute Javascript` | ⚠ `executeScript` |
| Screenshot (visible / full page / element / → variable) | — | ✓ (Safari: visible part only ⚠) | ✓ | ✓ (Safari: visible part only ⚠) | ✓ (Safari: visible part only ⚠) |
| Upload File to an `<input type="file">` | — (no access to local files) | ✓ `send_keys` | ✓ `setInputFiles` | ✓ `Choose File` | ✓ `sendKeys` |
| Upload File to a drop zone | — | ✓ hidden bridge input, then a drop | ✓ hidden bridge input, then a drop | ✓ hidden bridge input, then a drop | ✓ hidden bridge input, then a drop |
| Element inside an open shadow root | ✓ | ✓ | ✓ | ✓ | ✓ |
| Step recorded inside an iframe | frames of the same site ⚠ | ✓ page, then its frames | ✓ page, then its frames | ✓ page, then its frames | ✓ page, then its frames |
| Switch block on a variable (its cases ranges of this scenario) | ✓ `if / else if` | ✓ `if / elif` | ✓ `if / else if` | ✓ `IF / ELSE IF` | ✓ `if / else if` |
| Switch to another scenario, to action #N, Always | — | — | — | — | — |
| Switch tab (↗ new tab / ↩ back) | — (plays in one page) | ✓ `window_handles` | ✓ `context.on('page')` | ✓ `Switch Window    NEW` | ✓ `getWindowHandles` |
| Assert (waited for up to 5 s; a false one fails the run at its end, not at once) | ✓ one alert at the end | ✓ `AssertionError` at the end | ✓ `expect.soft` + `poll` | ✓ `Run Keyword And Continue On Failure` | ✓ TestNG `SoftAssert` |

What the formats share:

- **Locators with fallbacks**, tried in playback's order: the selector type chosen in the form first, then full XPath → id → XPath → CSS → `data-testid` → `data-id` → `name` → text (the exact trimmed text of the innermost element, in the recorded tag). The first that finds an element wins (`getEl([...])`, `_find([...])`, `Find Element`, `find(...)`); a locator the page cannot parse is passed over. A CSS locator the page has no match for is looked for inside open shadow roots too.
- **The extension's own in-page code** where a plain driver call would do something else: Read DOM (each "Read from" choice), Child Condition, Conditions and *Choose item #* run the functions playback runs, and Input fills date / time / color / range fields through playback's value setter. The bookmarklet also clicks, hovers, fills every field and drags (HTML5 drag events) as playback does; Selenium, Playwright, Robot and Java use their own mouse and keyboard for those.
- **An Assert is waited for and soft, as in playback:** its check is made every 250 ms until it holds, for up to 5 s; one
  still false is reported (the step, what it expected) and the code goes on, then fails after the last step with each
  false Assert listed.
- **A Condition of a type the export does not know stops the exported code there**, as a run does — it throws with the type named in a comment — and the window shows a warning. A Switch with a block is skipped *together with its block*, otherwise every case would run. A disabled action is not exported, but the number of steps a Condition skips is still counted against the original list.
- **`${var}`** in values, selectors and the Read DOM attribute become template literals / f-strings / Robot `${var}` / Java variables; values are baked in at export time — edit the Variables table and export again, or set one from the environment when the code runs (below). A scenario's own text — its name, a label, a value, a dropdown item number, a Script's code — only ever reaches a string or a one-line comment, in every one of the five languages, so a scenario imported from someone else cannot turn its text into code in the file you export (a newline or a quote in it is escaped for the language it lands in).
- **A step recorded inside an iframe** is looked for in the page, then in its frames (frames in frames too) by Selenium, Playwright, Robot and Java. The bookmarklet reaches only the frames of its own site (⚠ Verify). A Condition recorded in a frame looks for its element the same way and is checked in the frame that holds it; a URL Condition recorded in a frame is checked on the top page's URL (⚠ Verify), where playback reads the frame's.

**Running the exported code.** Without exporting again, the environment can change a run of the Selenium script or test, the Playwright spec, the Robot test or the Java test (the bookmarklet has no environment):

| Variable | What it does | Formats |
|---|---|---|
| `PQA_BASE_URL` | Another site to run on (staging, production): every URL on the site of the first page opened goes to the same page there; other sites are left alone | Selenium, Playwright, Robot, Java |
| `PQA_BROWSER` | `Chrome`, `Edge`, `Firefox` or `Safari`, instead of the exported one | Selenium, Robot, Java (Playwright: the project's choice) |
| `PQA_HEADLESS` | `1` no browser window, `0` a window | Selenium, Robot, Java |
| `PQA_<name>` | The value of the variable `<name>` (`PQA_username=bob`) | Selenium, Playwright, Robot, Java |

Headless runs get a 1920 × 1080 window, so a responsive page shows its desktop layout. The file's opening comment lists the variables it reads.

**When a step fails**, the error names it and what it looked for — `Step 3: click — Sign in: no element found by …` — in the bookmarklet's alert, the script's `❌` line, the pytest, Robot and TestNG reports, and the Playwright report, where each step is a `test.step`. The page as the step left it is saved: `<file name>_failure.png` (Selenium script and pytest, beside the file; Robot, in its output folder), `<Class>_failure.png` (Java, where the test runs), a screenshot and a trace in `test-results/` (Playwright).

**📱 Run as and test data.** A scenario's **Run as** is exported as the same CDP commands a run sends
(`popup/export/run-as-code.js`): Selenium `execute_cdp_cmd`, Robot through the driver of SeleniumLibrary, Java
`HasCdp.executeCdpCommand` — right after the browser starts, Chrome and Edge only (Firefox and Safari play as they are,
and the export warns); Playwright takes the device through `test.use` (`viewport`, `deviceScaleFactor`, `isMobile`,
`hasTouch`, `userAgent`) and the network through a CDP session. The bookmarklet cannot (a warning). Random **test data**
variables (email, phone, name, number, date, UUID) are drawn in the exported code by the same rules and lists as in a
run (`popup/export/test-data-code.js`).

**A data file (CSV)** — the *Data file* setting of pytest, Playwright, Robot and Java — runs the test once per row of a CSV read beside the test file (Java: in the folder the test runs in, a TestNG `@DataProvider`; Robot: through DataDriver, below): each column sets the variable of its name (over the Variables tab's value), and a column no variable has is a variable too. The file is read as the extension reads a CSV (delimiter detected, quoted values).

### ⚡ JS Bookmarklet

- Nothing to install. **Copy** gives a single-line bookmark URL — the code as written, with `%`, tabs and line breaks percent-encoded, so a script without semicolons or with `//` comments still runs; **⬇ Download** saves `<name>_bookmarklet.js`, pretty-printed without the `javascript:` prefix.
- **One click per page.** A Navigate opens its page and stops; clicked again once that page has loaded, the bookmarklet goes on from the step after it. To a page of the same site (same origin) it saves where to go on and the variables' values in `sessionStorage`, so the next click goes on even when the page redirected (to a login page, say). To another site it stops: that site's storage is not this one's. A Navigate inside a Condition or a Switch case still reloads the page, and the steps after it do not run. A scenario whose only Navigate is its first step works as before: clicked on another page it opens the target and stops; clicked again there it sees it is already there (whatever the `#fragment` or trailing slash) and plays the rest.
- Finds an element inside an open shadow root, and in a frame of the same site.
- Settings: delay between steps (300 ms), element timeout (5 000 ms).

```js
javascript:(async () => {
  // ... helpers: sleep, _qsel, getEl, _setInput, _click ...
  try {
    // Step 1: navigate
    const _nav1 = "https://example.com/login";
    if (_at1(_nav1) !== _at1(location.href)) {
      alert('Opening ' + _nav1 + '. Run the bookmark again once it has loaded.');
      location.href = _nav1;
      return;
    }
    // Step 2: input — Email
    const _el2 = await getEl(["#email", "//input[@id=\"email\"]"], 5000);
    _setInput(_el2, `${username}`);
    // Step 3: click — Sign in
    const _el3 = await getEl(["//button", { text: "Sign in", tag: "button" }], 5000);
    _click(_el3);
  } catch (err) { alert('Error: ' + err.message); }
})();
```

### 🐍 Selenium Python

- **Output:** *Script* — a plain `.py` that quits the driver when it ends or fails; *pytest* — a `test_<name>.py` with a `browser` fixture, so `pytest` reports the failing step and its error.
- **Headless** runs the browser without a window, as on a CI server (Chrome / Edge `--headless=new`, Firefox `-headless`). Safari has no headless mode: choosing it turns Headless off.
- A full-page screenshot is taken through CDP on Chrome and Edge, with Firefox's own call on Firefox; Safari saves only the window.
- The script sets its output to UTF-8, so the ✅ / ❌ lines print on a Windows console too.

| Setting | Default | Description |
|---|---|---|
| Starting URL | *(the current tab, when empty)* | `driver.get()` before step 1 when the scenario does not start with a Navigate. 🔄 fills it from the current tab again. |
| WebDriver | Chrome | `Chrome`, `Firefox`, `Edge`, `Safari` |
| Headless | off | No browser window |
| Output | Script | `Script` or `pytest` |
| Data file (CSV) | — | pytest only: a test per row of the file (above) |
| Delay between steps (ms) | 500 | `time.sleep()` after each action |
| Element timeout (ms) | 10 000 | how long `_find` waits for an element |

```python
driver = _start_browser()

# --- VARIABLES ---
username = _var("username", "alice")

# --- MAIN FLOW ---
_at = ""
try:
    # Step 1: navigate
    _at = "Step 1: navigate"
    driver.get(_url("https://example.com/login"))
    time.sleep(0.5)

    # Step 2: input — Email
    _at = "Step 2: input — Email"
    el2 = _find([(By.ID, "email"), (By.XPATH, "//input[@id=\"email\"]"), (By.CSS_SELECTOR, "#email")], 10)
    ...
    # Step 3: click — Sign in
    _at = "Step 3: click — Sign in"
    el3 = _find([(By.XPATH, "//button"), ("text", "Sign in", "button")], 10, clickable=True)
    el3.click()
    time.sleep(0.5)

    print("✅ Scenario 'Login Form' completed successfully.")
except Exception as e:
    _save_failure()
    print(f"❌ {_at or 'Error'}: {e}")
    raise
finally:
    driver.quit()
```

### 🎭 Playwright Test

- One `test()` per scenario in a `.spec.js` (ES module). Put it in a Playwright project and run `npx playwright test`; the browser, headless or not, is the project's choice.
- Each step is a `test.step`, so the report names the one that failed; a failed test keeps a screenshot and a trace (`npx playwright show-trace`).
- Settings: Starting URL (opened first unless the scenario starts with a Navigate; 🔄 fills it from the current tab), delay between steps (300 ms), element timeout (10 000 ms — also the `actionTimeout`), Data file (CSV).

```js
import { test } from '@playwright/test';

const TIMEOUT = 10000;
test.use({ actionTimeout: TIMEOUT, screenshot: 'only-on-failure', trace: 'retain-on-failure' });
// ... helpers: _var, _url, _find, _setInput, _input ...

test("Login Form", async ({ page }) => {
  test.setTimeout(0);
  const username = _var("username", "alice");

  // Step 1: navigate
  await test.step("Step 1: navigate", async () => {
    await page.goto(_url("https://example.com/login"));
  });
  // Step 2: input — Email
  await test.step("Step 2: input — Email", async () => {
    const el2 = await _find(page, ["#email", "xpath=//input[@id=\"email\"]"]);
    await _input(el2, `${username}`);
  });
  // Step 3: click — Sign in
  await test.step("Step 3: click — Sign in", async () => {
    const el3 = await _find(page, ["xpath=//button", "button:text-is(\"Sign in\")"]);
    await el3.click();
  });
});
```

### 🤖 Robot Framework

- A `<name>.robot` test for [Robot Framework](https://robotframework.org) with SeleniumLibrary: `pip install robotframework robotframework-seleniumlibrary`, then `robot <name>.robot`. The steps read as keywords — `Find Element`, `Click Element`, `Set Input`, `Mouse Over`, `Check Condition` — and the variables are Robot's own `${name}`, in the `*** Variables ***` table.
- The keywords at the end of the file do what playback does, as the Selenium export does; where a SeleniumLibrary keyword would act otherwise they run the extension's own in-page code, kept there in base64 (as plain text Robot would read its spaces, `\` and `#` as syntax).
- A failed test's message starts with the step (`Step 3: click — Sign in: no element found by …`) and `<name>_failure.png` is saved in the output folder; Robot's own `log.html` shows every keyword.
- **Headless** and **Browser** as in Selenium (Safari: no headless mode).

| Setting | Default | Description |
|---|---|---|
| Starting URL | *(the current tab, when empty)* | `Go To` before step 1 when the scenario does not start with a Navigate. 🔄 fills it from the current tab again. |
| Browser | Chrome | `Chrome`, `Firefox`, `Edge`, `Safari` |
| Headless | off | No browser window |
| Delay between steps (ms) | 500 | `Sleep` after each action |
| Element timeout (ms) | 10 000 | how long `Find Element` waits for an element |
| Data file (CSV) | — | a test per row, through [DataDriver](https://github.com/Snooz82/robotframework-datadriver) (`pip install robotframework-datadriver`) |

With a data file the steps move into the keyword `Pocket QA Row`, the suite's `Test Template`, and DataDriver makes a
test of it for each row (Row 1, Row 2, …). DataDriver's own CSV readers take only columns headed `${name}`, so
**Download also saves `pqa_csv_reader.py`**, a reader that reads the file as the CSV run does; keep it beside the
`.robot` file (the browser may ask to keep a `.py` download). A column wins over the variable of its name and over
`PQA_<name>`; a name only the file gives must be a column of every row.

```robotframework
*** Test Cases ***
Login Form
    Start Browser
    ${username}=    Set Variable    %{PQA_username=${username}}

    # Step 2: input — Email
    Set Test Variable    \${PQA_AT}    Step 2: input — Email
    ${el2}=    Find Element    id:email    xpath://input[@id="email"]    css:#email
    Set Input    ${el2}    ${username}
    Sleep    0.5

    # Step 3: click — Sign in
    Set Test Variable    \${PQA_AT}    Step 3: click — Sign in
    ${el3}=    Find Element    xpath://button    text:button:Sign in    clickable=${True}
    Click Element    ${el3}
```

### ☕ Selenium Java

- A TestNG class for a Maven or Gradle project with `org.seleniumhq.selenium:selenium-java` 4 and `org.testng:testng` 7: put `<Name>Test.java` in `src/test/java` and run `mvn test` (Gradle: `test { useTestNG() }`). The file is UTF-8; with JDK 18 or later that is javac's default, else set the project's source encoding. The class is named after the scenario, as its file is (`Đăng nhập` → `ĐăngNhậpTest`).
- The steps call the class's own methods, which do what playback does: `find(...)` / `findClickable(...)` try each locator in turn (`css(...)` looks inside open shadow roots too, `text(...)` is the extension's Text search), `input(...)`, `checkCond(...)`, `findChild(...)`, `readVal(...)`, `chooseItem(...)` and `dropFiles(...)` run the extension's in-page code.
- A failed test's message starts with the step and `<Class>_failure.png` is saved where the test runs. A variable a step uses that nothing defines is its `${name}` text, as a run leaves it.
- Settings: Starting URL, **WebDriver**, **Headless** (as in Selenium Python), delay between steps (500 ms), element timeout (10 000 ms), Data file (CSV).

```java
@Test
public void testLoginForm() throws Exception {
    String username = var("username", "alice");
    try {
        // Step 2: input — Email
        at = "Step 2: input — Email";
        WebElement el2 = find(By.id("email"), By.xpath("//input[@id=\"email\"]"), css("#email"));
        input(el2, username);
        Thread.sleep(500);

        // Step 3: click — Sign in
        at = "Step 3: click — Sign in";
        WebElement el3 = findClickable(By.xpath("//button"), text("Sign in", "button"));
        el3.click();
    } catch (Exception | AssertionError e) {
        throw new AssertionError((at.isEmpty() ? "Error" : at) + ": " + ..., e);
    }
}
```

The limits that remain are listed in [docs/known-issues.md](docs/known-issues.md).

---

## SQL Test Case Designer

Opened from **Tools → Analyze a SQL query**, this is the dashboard's SQL page (`sqltest.html` in a frame) that parses a SQL
statement and derives a numbered test case list from it. Nothing is sent anywhere — tokenising, parsing and
generation all run locally in the page.

**Scope:** `SELECT` (joins, `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`, `LIMIT`/`OFFSET`, `UNION`, CTEs, `CASE`)
plus `INSERT`, `UPDATE` and `DELETE`. MySQL backticks, SQL Server brackets and ANSI double quotes are all
accepted, as are the `?` / `:name` / `@name` / `$1` parameter markers. Both MySQL (`INTERVAL 6 MONTH`) and
PostgreSQL (`INTERVAL '6 months'`) interval syntax parse.

**Language:** English by default, as the popup is; Vietnamese via the 🌐 button in the top bar; the choice is remembered.
Generation runs in the active language rather than translating afterwards, so an export always matches what is
on screen. SQL keywords stay in English in both — they are what the tester has to match against the query.
Catalogs live in [`sqlcases/i18n/`](sqlcases/i18n/); `technique` and `priority` stay stable English codes
internally and are localised only for display, so filtering and the JSON export are language-independent.

### Layout

The results column is a fixed shell rather than a scrolling one: **the case table is the only thing on the page
that scrolls**. Findings, coverage, the inferred schema and the parsed analysis are `<details>` panels that sit
shut by default, each showing a count in its summary line — `1 warning · 1 note`, `WHERE 100% / 100%`,
`3 tables · 11 columns` — so nothing important becomes invisible when collapsed. Findings open by themselves
when the query has an actual error in it.

That replaces an earlier arrangement where the column scrolled *and* the table inside it scrolled, putting two
vertical scrollbars side by side and squeezing the table as soon as a query produced findings and a coverage
card. Panel open/closed state is remembered per user. Below 900px the two columns stack and the page itself
becomes the scroller.

### Techniques

| Technique | What it produces |
|---|---|
| **EP + BVA** | One representative value per equivalence class of each predicate, plus the boundary and its two neighbours. Step size follows the inferred type — `1` for an integer, `0.01` for money, a day for a date, a second for a timestamp. String columns get length / empty / whitespace boundaries instead. |
| **Decision Table + Coverage** | The full 2ⁿ rule table up to the configured limit (4 conditions by default), then **pairwise** — every pair of conditions — up to 8, then **MC/DC** — one rule pair per condition. Reports conditions that cannot independently affect the outcome, and gives `CASE` expressions branch coverage including the implicit NULL branch of a missing `ELSE`. |
| **NULL & 3-valued logic** | The specific NULL behind each behaviour: `<>` dropping NULL rows, `NOT IN` returning nothing on a NULL subquery result, `COUNT(col)` vs `COUNT(*)`, NULL join keys never matching, NULL grouping keys collapsing into one group, engine-specific NULL placement in `ORDER BY`, nullability of written columns. |
| **JOIN / GROUP BY / ORDER-LIMIT** | Every join at 1:1, orphan and 1:n cardinality; a `WHERE` predicate on an outer-joined table silently turning it into an inner join; empty / single / multiple groups; ties in `ORDER BY`; pages at, below and beyond the row count. |

Above the case list, **findings** call out defects the query itself carries — a comma join, `= NULL`, a
`DELETE` with no `WHERE`, an aggregate sitting above a 1:n join — and **coverage** reports condition and
decision coverage per clause.

### Test data for manual runs

Clicking a case expands it into the rows that case needs and the query to run once they exist — read-and-type
fixtures for a manual tester, not `INSERT` statements.

**Inferred schema.** There is no real schema, so one is derived from the query: the columns it mentions, types
from the analysis, a primary key guessed from naming, and foreign keys read off the join conditions —
`ON o.user_id = u.id` is a statement about how two tables relate, which is exactly what linking fixture rows
requires. The left-hand panel shows what was inferred, because every generated value depends on it; a wrong
guess is visible there before anyone types the data in.

**Rows to prepare.** One block per table, with the value under test highlighted and child rows already pointing
at the parent row generated beside them. Conditions that are about row *counts* rather than column values are
honoured as such: `HAVING COUNT(o.id) > 3` seeds four child rows, and a join-orphan case seeds none at all.

**Query to run afterwards.** The original statement with its expected outcome recorded next to it, so a manual
run is self-checking.

Values come from the analysis, never from parsing a case's prose — that prose is translated, and re-reading it
would break the moment the page is in Vietnamese. Requirements that cannot be expressed as a row ("the subquery
must return no rows") are listed as such instead of quietly seeding something that does not reproduce the case.

### Sample values

Every value in the results is either read from the query or invented by the tool, and the invented ones are
collected into a single editable panel — **Sample values**, on the left, under the inferred schema. Change one
there and generation re-runs, so the cases and the fixture rows that use it change together instead of being
corrected case by case.

Two kinds of value are editable, because they enter the results by two different routes:

| | What it is | What changes when you set it |
|---|---|---|
| **Bind parameters** | `:amount`, `@id`, `?` — the markers the query has instead of a value | The parameter is treated as a literal from that point on, so `age >= :min` with `:min = 18` produces the real `17 / 18 / 19` boundary trio instead of `:min - 1`. The inferred type follows the value, exactly as it would for a literal written into the query. |
| **Column samples** | The filler used for a column no predicate constrains | Every fixture cell that would have held `name_1`, and every case that asks for "any non-NULL value" for that column. |

Anonymous `?` markers are numbered in source order (`?1`, `?2`) so two of them can hold different values; a
named parameter is one entry however often it appears. Primary and foreign keys are deliberately not editable —
those link the fixture rows to each other, and typing over them would break the join the fixture exists to
exercise. Each row shows how far the value reaches (`14 cells`, `1 condition`), so a value nothing uses says so
rather than looking like it had an effect.

Values are keyed by table *name* rather than alias, so rewriting `users u` as `users usr` keeps them, and they
persist across sessions. A value that does not look like the column's type — `abc` in an integer column — is
still used exactly as typed, and flagged rather than silently dropped. `↺` restores one generated value,
**Reset all** clears the book.

Because these values are not in the query text, they are reported above the results: `Values from the
sample-value book are in use: :min = 18`. Unbound parameters are reported too, since they are the reason a
boundary case can only describe itself relatively.

### Export

- **CSV** — UTF-8 with BOM, CRLF, every field quoted; opens cleanly in Excel (Vietnamese diacritics included)
  and imports into TestRail/Jira. Headers and case text follow the active language.
- **JSON** — the cases plus the parsed analysis (tables, joins, numbered conditions with inferred types,
  grouping, paging, parameters, findings, coverage) and the sample values in force, so a reader can tell where
  a value that is not in the SQL came from.
- **Data CSV** — one file per table, every fixture row tagged with the case it belongs to.
- **Verify SQL** — the query per case, with its expected result as a comment above it.

### Regression guard

```bash
node sqlcases/selftest.mjs
```

No framework or dependencies. Beyond a no-throw sweep it asserts **clause completeness** — that `GROUP BY`,
`HAVING`, `ORDER BY` and `LIMIT` actually reached the model. A parser that stops mid-statement still returns an
AST and still reports no error; it just silently drops every clause after the point it lost the thread, which is
exactly the failure that guard exists to catch.

It covers the **value book** end to end: that typed text becomes the right SQL literal for the column type,
that binding a parameter makes boundary cases concrete and clearing it puts them back exactly as they were,
that a column sample reaches both the case prose and the fixture row through the table alias, and that keys are
never offered as editable values.

It also covers the **translation catalogs**, for the same reason: a missing key degrades to the key itself
(`st.orphanKept` appearing in a case description) rather than crashing, so the suite generates every query shape
in both languages and asserts no key was missed, no placeholder differs between catalogs, and no raw key leaks
into the output.

Fixture generation is covered too: that a foreign key points at the parent row generated beside it, that a
boundary value actually lands in the row and is flagged, that `HAVING COUNT` drives the child-row count, and
that each per-table CSV comes out square.

### Limits

- The outer statement and its CTEs are analysed — a CTE's cases carry a `CTE · name ·` prefix. A subquery nested
  in it is only flagged; paste it separately for its own cases.
- There is no schema, so column types are inferred from comparison literals first and column names second.
  When neither settles it, the boundary value is a placeholder and the case says so.
- Expected results state what SQL semantics require, not what the current data contains.
- Generated data covers the columns the query mentions. A `NOT NULL` column the query never names is invisible
  to the tool, so a real insert may still need values it does not supply.

---

## API Tests

Opened from **Tools → API Tests → Manage API tests**, the dashboard's API page (`apitest.html` in a frame) that keeps API requests in
folders, sends them and checks what comes back. Requests go out with `fetch` from the extension page, so CORS
does not apply and the browser's cookies for the site go along (a request's **Settings** tab turns that off).
Nothing runs on its own: a request is sent on **Send** or **Run**.

### From a cURL to a run in CI

1. In DevTools → Network, right-click the login request → **Copy → Copy as cURL (bash)**. On the page:
   **Paste cURL → Add request**. Method, URL, headers and body are filled in; the `Cookie` header is left out,
   since the browser sends its own.
2. Write the host as a variable — `${baseUrl}/auth/login` — and in the top bar **Manage** an environment
   `Dev` with `baseUrl = https://shop.example.com`.
3. **Save values**: `token` from JSON `token`. **Send** writes the value into the environment in use.
4. On the folder, **Auth → Bearer** `${token}`; the login request sets its own Auth to **None** (it runs
   before there is a token).
5. **＋ Request** `GET ${baseUrl}/orders/42`, **Checks**: `data.status` equals `PAID` (or click `status` in
   the JSON response).
6. **▶ Run folder**: the login, then the order, one at a time; each row shows ✓, ✗ or ⚠.
7. **Export ▾ → Postman collection**, then in CI:

   ```bash
   npx newman run Shop.postman_collection.json --env-var baseUrl=https://shop.example.com
   ```

### Checks and the verdict

| Check | On | Example |
|---|---|---|
| `status` | the status | `201`, `2xx`, `200,201`, `not5xx` |
| `json` | a JSON path: `data.items[0].id`, `items[-1]`, `["x.y"]`, `items.length` | equals, contains, exists, does not exist, `>`, `<` |
| `header` | a header (any case) | exists, equals, contains |
| `body` | the body text | contains, does not contain |
| `time` | the total time | `< 1000` ms |

A request with no status check must answer **2xx**, so a 500 never passes unnoticed. An expected value may
hold `${variables}`. The verdict follows the popup's run result:

- **✓ Passed** — every check holds.
- **✗ Failed** — a check is false: the API is wrong.
- **⚠ Broken** — no response, a timeout, a body that is not JSON for a JSON check, a value to save not found,
  a `${variable}` with no value: the test is wrong.

### Environments, saved values, auth

- `${name}` is filled from the Tools tab's variables, then from the **environment** in use, which wins on a
  name both have.
- **Save values** takes a value from the response — a JSON path, a header, the status, the body or part of it
  (an Extract pattern, as Read DOM's) — and writes it into the environment in use, where it stays across
  visits, as `pm.environment.set` would.
- **Auth** — None, Bearer, Basic or API key (header or query) — is set on a folder and inherited by its
  requests, or set on one request. A header row of the same name wins over it.

### Running many

**▶ Run folder** (Run all under All requests, `Run N shown` while the list is filtered), **▶ Run selected**,
or ▶ on one row. Requests are sent one at a time, so a token one request saves is there for the next. A run
with POST, PUT, PATCH or DELETE asks first and names the hosts; **⏹ Stop** sends no more once the request on
its way is back. Each request keeps its last result — verdict, status, time, the URL sent (secret query
values masked) and the first 2 KB of the body (secret JSON keys masked) — and the list filters by it.
**Export ▾ → Results** saves them as CSV: UTF-8 with BOM, CRLF, a row per request, `Not run` for the
others.

### Postman

- **Export** — the open folder (or all) as a Postman Collection v2.1. `${x}` becomes `{{x}}`. Checks and saved
  values become each request's test script, `pm.test(…)` and `pm.environment.set(…)` written to pass and fail
  as the page does (the default 2xx check included, and a test for a timeout of its own, since Postman has no
  timeout per request). Its first line, `// pocket-qa: {…}`, keeps them as the page has them, so a file that
  went through Postman imports back whole. Tokens, passwords, API keys and secret headers written out in full
  are left blank, and listed, unless **Include secret values** is ticked; `${variables}` are always kept.
- **Import** — a Collection v2.0 / v2.1 or a Postman environment file, up to 5 MB. Before **Add**, the dialog
  shows the hosts the requests go to and everything left out or changed. Folders inside folders become
  `Parent / Child`; a folder takes the auth Postman would give it; the collection's variables become an
  environment (offered, not put in use). Postman's own scripts are never run. Form-data and file bodies,
  OAuth 2 and other auth types the page does not have are named in the notes; GraphQL becomes a JSON body. A
  v1 collection is refused with what to do instead.

### Limits of a browser

- Headers a page may not set — `Cookie`, `Origin`, `Host`, `Referer`, `User-Agent` — are not sent, so there
  is one identity: the browser's cookies.
- A request other than GET carries `Origin: chrome-extension://…`; a server that guards against CSRF by Origin
  may answer 403.
- `Set-Cookie` lands in the browser: calling logout logs you out for real.
- No turning off SSL checks, no client certificate, no proxy; redirects are always followed.
- The time is the total only; the size is the bytes after decompression.
- A **Backup** holds the cases and environments (`apiCasesState`) — tokens too, when written out or saved from
  a response.

### Tests

`node --test "tests/api-*.test.mjs"` (requests, responses, runs, Postman both ways, the results CSV) and the
e2e checks `api-tests`, `api-vars`, `api-run` and `api-postman` (`node tools/e2e.mjs --suite api`, or one with `--only api-postman`).

---

## DB Test Session & Rollback (Adminer)

Testing against master data means changing it: a flag here, a rate there, twenty rows of a lookup table. Putting
it back afterwards is the part nobody enjoys, and the part that goes wrong quietly.

This records every write made through **Adminer** into a *session*, and rolls the session back on request. It is
not a transaction — Adminer opens a new connection per request, so `BEGIN` cannot span two page loads — it is a
changeset kept by the extension, replayed backwards as ordinary SQL you read before it runs.

Design notes and the phases beyond what is built: [`docs/adminer-rollback-plan.md`](docs/adminer-rollback-plan.md).

### Using it

1. Open Adminer. A small panel appears bottom-right; nothing is recorded until you start a session. The
   **Adminer panel** switch on the DB Test Session card turns the whole thing off and on — off, no panel appears
   and nothing is recorded, and the Adminer tabs already open follow along without a reload.
2. **▶ Start session** — name the run. If the test goes through the application rather than Adminer, open **⋯**
   on the panel and press **📸 Snapshot** too, naming the tables it touches. Snapshot and Backup live behind that
   **⋯** because they are occasional, heavier decisions than the buttons next to them.
3. Change data as you normally would. A warning while the panel is shut — a row whose old values could not be
   read, a change that cannot be undone — puts a **⚠ n** badge on the panel's header, because a warning written
   to a log nobody can see is not a warning. Each log line carries its time; click a *Recorded* line to open that
   change, diff open, on the manager page. Reminders and status lines ("copied", "still has 3 changes not rolled
   back", "recording into … again") fade out after about eight seconds; what was recorded, what a rollback did and
   what failed stay. If the panel covers something, **⇤** in its header moves it to the other corner.
4. **↺ Roll back all**, or **↺ Undo last** (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> outside a text field)
   for just the change you made a moment ago. The preview opens with a line per change (grouped by table once
   there are more than twelve) — what it is, and what undoing it does to how many rows, including the ones it
   is going to skip and why — and then the exact SQL underneath. Confirm and the recorded changes are undone
   first, then the snapshotted tables are put back. Afterwards the log says what was skipped and, if the
   database refused a statement, what it said. A row someone else changed in the meantime is shown as a table
   (column / recorded / now) with **Skip these rows** or **Overwrite anyway**. A session is not spent by one
   rollback: press it again — after another run of the same test, or after the data moved — and it offers the
   same undo a second time, saying that is what it is.
5. **↷ Re-apply** appears once something has been rolled back, for the step nobody plans for: the rollback ran,
   something was wrong, and the same rows have to go back to the values the test gave them. It is the changeset
   run the other way — oldest change first, so a row exists again before the edit that followed it — with the
   same preview and the same drift check, so a row someone else has written over since is shown before anything
   is overwritten. One thing it will not repeat: a statement you typed on the SQL page, where the capture read
   the old values but never the new ones. That one is listed as skipped, with the reason, rather than guessed at
   — run the statement again yourself. On the manager page, **↷** on a change re-applies just that one.
6. **■ End** does not make the session disappear. It stays on the panel, marked *Ended*, still one click from
   **↺ Roll back all**, with **↻ Resume** to record into it again and **▶ New session** for the next one. Click
   the session's **name** on the panel for every session on this database, each with its own **↻ Resume**; past
   six of them a filter appears, and Enter resumes the first match. One session records per database: resuming
   or starting another ends whichever was recording, and says so first.

**Tools → DB Test Session** opens the full page — and the card itself says which session is recording, one click
from it. The page lists every change with the row it touched (`id=2`), a **↺** to undo just that one and a **↷** to put it back, its
before/after per column (diffs stay open while new changes arrive), the session's snapshots and backup tables,
and `.sql` / `.json` export. **Clean up…** deletes ended sessions with nothing left to undo (those still holding
changes are one tick away; those that still own a backup table are kept). **View** on the panel reuses an open
copy of the page rather than opening another. The panel follows the extension's light/dark setting. The rollback
button there says what it is about to do rather than what it is called — **Roll back all 12** with nothing
ticked, **Roll back 3 selected** with three, **Run 3 again** when a ticked change has already been undone.
**Re-apply** beside it counts the changes that were rolled back, because those are the ones it would run. The
run itself happens in the Adminer tab (the extension's own fetch would not carry Adminer's session cookie), so
the page says to confirm it over there and reports what came back — and when no Adminer tab is open for that
database, **Open Adminer** opens one and carries on once its panel answers. The **?** on that card is the in-popup guide.
The panel and the page are in English; 🌐 on the page switches to Vietnamese.

### What it records

| Where you changed it | What is captured | How it is undone |
|---|---|---|
| Row edit form (`?edit=`) | The values in the form **at load** — before you touched them | `UPDATE` back, only the columns that changed |
| "Save and continue editing" on that form | The row as the previous save left it, and as the database holds it afterwards (read back, so `now()` / `md5()` are the real values) | `UPDATE` back, one change per save |
| Delete button on that form | The whole row | `INSERT` it back |
| A cell edited in the grid (Ctrl+click, or `Modify`) | Each edited row, read through its edit form before the save; read again after | `UPDATE` back, only the columns that actually changed |
| Ticked rows → **Delete**, or **Whole result** → **Delete** | Every row it is about to delete — for *whole result*, all rows the search matches, not just the page | `INSERT` them back |
| Ticked rows → **Edit** (mass edit) | Each row before; the columns moved off *original* | `UPDATE` back |
| `UPDATE` / `DELETE` typed on the SQL page | The affected rows, read **before** the statement runs | `UPDATE` / `INSERT` per row |
| `INSERT` — edit form, **Clone**, or typed on the SQL page | The new row's key: typed into the form, from Adminer's *"Item 42 has been inserted"*, spelled out as literals in the statement, or found by comparing the table's keys before and after | `DELETE` of exactly those rows |

The old values on the edit form are free: they are already in the inputs when the page loads. Everywhere else the
rows are found first and each one is read through its own edit form, because Adminer abbreviates long text in a
grid and a shortened value restored as if it were the whole one would corrupt the row it was meant to protect. A
text key longer than 64 characters reaches the grid as an MD5 hash; the row is found by the hash and the undo uses
the real value read from it.

### Snapshots and backup tables

> **Temporarily hidden.** Snapshots, backup tables and the Playback guard are switched off by
> `TABLE_COPIES` in [`dbtools/features.js`](dbtools/features.js): nothing below is offered or run, including
> for sessions that already hold one. Rollback covers the change log only. Set the flag to `true` to bring it back.

The change log only sees writes made through Adminer. For a test that drives the application:

- **⋯ → 📸 Snapshot** copies whole tables into the session (`SELECT *` through the SQL page, which does not shorten
  values; 5,000 rows per table by default). On rollback each table is compared with its snapshot on the key and
  put back with `DELETE` for rows added since, `UPDATE` for rows that moved (only the columns that moved), and
  `INSERT` for rows removed — whoever made the change.
- **⋯ → 🗄 Backup** creates `<table>_bak_<yyyymmdd_hhmmss>` in the database with `CREATE TABLE … AS SELECT`
  (`SELECT … INTO` on SQL Server). It survives a lost laptop and removing the extension. Restoring diffs it
  against the table the same way; a table too large to diff is emptied and copied back, and the preview says so.

### Rolling back after Playback

> **Temporarily hidden** with snapshots (see above) — it works by snapshotting tables before the run.

Tick **Roll the database back after each Playback run** on the DB Test Session card, and choose the database and
the tables to snapshot under **Settings** on the manager page. Every Playback run — a scenario, a sequence, or a
CSV run — then opens a session and snapshots those tables before it starts, and rolls the session back when it
ends, without a preview (the person asked for it up front; rows someone else changed meanwhile are skipped, never
overwritten). An Adminer tab on that database has to be open: without one the run is refused, because changing
the data with no way back is the thing the setting exists to prevent.

### What it refuses to do

A refusal is shown on the change, not swallowed:

- a table with no primary or unique key — the undo predicate would match every row;
- a statement writing more than one table, or with no `WHERE`;
- a column it could not read (BLOB, file input);
- more affected rows than the configured cap (200 by default);
- a CSV import in the grid;
- an `INSERT` whose new rows could not be told apart (a table larger than the key-scan cap, 10,000 rows).

Finding an `INSERT`'s rows by comparing keys also catches a row someone else inserted in the same second; the
change is marked *found by difference* so you can see which ones those are.

Other things it cannot put back, and says so: a column with `ON UPDATE CURRENT_TIMESTAMP`, and rows removed by
`ON DELETE CASCADE` behind a delete.

### Drift

Before undoing a change it re-reads the row. If a column it wrote now holds something else, someone changed it
after you did — the row is named, with the value it expected and the value it found, and you decide whether to
skip it or overwrite. Only the columns that change wrote are compared, so a colleague editing a different column
of the same row is not a conflict, and drift is checked per change at the moment it is undone, so a session that
edited a row and then bulk-updated it does not report itself.

### Notes

- Nothing leaves the browser. The changeset is `chrome.storage.local`, keyed by origin + driver + server +
  database, and a changeset recorded against one database is never offered on another.
- Rollback runs from the Adminer tab, never from the extension page: a request from the extension's own origin
  is cross-site, and Adminer's PHP session cookie would not be sent with it.
- Statements are re-run newest first, one change per submission, and stop at the first failure — so what is
  marked undone is what actually was.

### Tests

```bash
node dbtools/selftest.mjs      # undo generation, quoting, predicates, catalogs — no dependencies
bash dbtools/e2e/setup.sh      # then, in another terminal:
node dbtools/e2e/run.mjs       # the extension against a real Adminer over a real database
```

The second one exists because half of this feature is a claim about somebody else's HTML, and every one of those
claims turned out to be different from the obvious guess — see [`dbtools/e2e/README.md`](dbtools/e2e/README.md).

---

## Variable System

```
Priority (highest → lowest):
  1. CSV row columns       — per-row override
  2. readdom results       — accumulated during current run
  3. chrome.storage.local  — global persistent variables
```

**Token syntax:** `${varName}` — applied to: selector (every flavour in `selectors`, drag-drop target too), value, URL, JS code, expected value, switchVar, folderPath, fileNames, Child Condition fields, Read DOM attribute name, Dropdown item # and items selector

**Suggestions while typing:** in the Add Action card, typing `${` (or Ctrl+Space) in any of those fields opens a list of names — the Tools tab's variables (with their type and current value), the ones earlier steps of the scenario write (Read DOM, Screenshot → Variable; for an edited step, only the steps above it) and the loaded CSV's columns. ↑ / ↓ move, Enter / Tab insert `${name}`, Escape closes; the keys do their usual thing whenever the list is closed. Name-only fields (Switch Variable, Read DOM and Screenshot → Variable names) list the names on focus and take the bare name. `shared/var-suggest.js` (what fits) + `popup/ui/var-suggest.js` (the list) + `popup/record/var-suggestions.js` (fields and sources).

**Renaming:** saving a variable under a new name (Edit in the Tools tab) renames it wherever it is used — every `${old}` in any field of any scenario (labels too), the bare names of a Switch, a Read DOM and a Screenshot → Variable step, the undo / redo history, actions recorded but not yet saved, and the Add Manual Action form with its draft; the toast counts the references and scenarios changed. Refused, nothing changed: a name another variable has, a name a scenario already uses (two variables would become one), a name holding `}` or starting with `${`, and while a run plays. Exported code, backups and CSV files keep the old name; when the CSV loaded last still has a column of the old name, the toast says to rename it. `renameVarRefs` (`shared/var-name.js`) + `RENAME_VARIABLE` (`bg/handlers/variables.js`).

**Variable types:**

| Type | Storage format | Resolved at run start |
|---|---|---|
| Static | Plain string | Used as-is |
| Random | `{random:alpha\|numeric\|alphanumeric\|datetime:len}` | Generated fresh each run; `datetime` → `YYYY-MM-DD_HH-MM-SS` |
| Random — test data | `{random:email:example.test}`, `{random:phone:vn}`, `{random:name:vi\|en}`, `{random:int:100:500}`, `{random:date:+1:dd/MM/yyyy}`, `{random:uuid}` | `qa_k3x9m2@example.test`; 03/05/07/08/09 + 8 digits; a Vietnamese or English full name; a whole number in the range; today ± N days (formats `dd/MM/yyyy`, `yyyy-MM-dd`, `MM/dd/yyyy`, `dd-MM-yyyy`, `dd.MM.yyyy`, the machine's time zone); a v4 UUID — `shared/test-data.js`, drawn by the same rules in every code export |
| Pick | `{pick:val1\|val2\|val3}` | One value chosen randomly per run; CSV column overrides |
| Fallback | `{fallback:A\|B\|C}` | Tries A→B→C in order with Child Condition; sticky per run |

**Scope:** one loop iteration — built fresh at start, cleared at loop start, never persisted.

```
Example:
  globalVars  = { baseUrl: "https://example.com" }
  csvRowVars  = { username: "alice" }

  Action: navigate → url: ${baseUrl}/login  →  "https://example.com/login"
  Action: input   → value: ${username}       →  "alice"
  Action: readdom → varName: greeting        →  adds greeting to resolvedVars
  Action: input   → value: ${greeting}       →  "Welcome, Alice!"
```

---

## Hotkeys

All hotkeys are configurable in the **Settings** tab and synced via `chrome.storage.sync`.

| Action | Default |
|---|---|
| Start Recording | `Alt+R` |
| Stop Recording | `Alt+S` |
| Screenshot (Visible) | `Alt+P` |
| Screenshot (Full Page) | `Alt+Shift+F` |
| Screenshot (Scroll V) | `Alt+V` |
| Screenshot (Scroll H) | `Alt+H` |
| Segment V — Start | `Alt+Shift+V` |
| Segment H — Start | `Alt+Shift+H` |
| Segment — Stop & Capture | `Alt+X` |
| Screenshot (Element) | `Alt+E` |

> **Start/Stop Recording hotkeys only fire on activated tabs.** The content script verifies `IS_TAB_ACTIVATED` before acting — the check is enforced at the logic layer, not just the UI.
>
> **Hotkeys fire only on a real key press.** The content script's `keydown` handler ignores untrusted events (`event.isTrusted`), so a page cannot dispatch a synthetic key to start a recording, take a capture, or cancel one with a fake Escape. A key sent over the DevTools protocol (Selenium, the e2e harness) is trusted and still works.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│  popup.html + popup/*.js  (UI Layer — ES modules)           │
│  main · variables · settings · screenshots · highlight      │
│  export-modal · export-bookmarklet · export-selenium        │
│  export-playwright · update-banner                          │
│  Sends messages → background.js                             │
└──────────────────────────┬───────────────────────────────────┘
                           │ chrome.runtime.sendMessage
                           ▼
┌──────────────────────────────────────────────────────────────┐
│  background.js + bg/*.js  (Service Worker — Orchestrator)   │
│  Message router · State machine · Storage CRUD              │
│  Playback engine · Screenshot/CDP · Alarms · Update check   │
└──────────────────────────┬───────────────────────────────────┘
                           │ chrome.tabs.sendMessage
                           ▼
┌──────────────────────────────────────────────────────────────┐
│  content.js  (Page Context — Execution Layer, all frames)   │
│  DOM event capture · Selector generation (8 candidates)     │
│  Action execution · Condition evaluation · Hotkey listener  │
│  + content-highlight.js: highlights, loaded only while on   │
│  + content-overlays.js: countdown, failed-action prompt,    │
│    segment bar, ✓ Check menu — injected by the worker when  │
│    one is needed                                            │
└──────────────────────────────────────────────────────────────┘
```

`content.js` is injected into **all frames**; recorded actions carry the originating `frameId` so playback targets the right frame.

The dashboard is `dashboard.html` + `dashboard/`: `app.js` (the frame, the router, search), `store.js` (reads
`chrome.storage` and the Recent captures, watches them, writes through the worker), `model.js` (pure: verdicts,
streaks, schedules of the day, the search index; `tests/dashboard-model.test.mjs`) and one file per group of pages
in `dashboard/views/`. API, SQL, DB, the editor and Export code are their own pages in a frame (`?embed=1`,
`shared/ui/rail.js`; `export.html` + `popup/export/page.js`).

The popup's Record & Play and Tools tabs start in `popup/main.js`, whose `initMain()` runs the parts in a fixed
order: `popup/record/` (recording, the action form, the preview, the Switch builder), `popup/scenarios/` (list,
save, folders, rename / delete, import / export, backup), `popup/run/` (playback, run list, schedules),
`popup/csv/` (the data-driven run and its result files), `popup/help/`, and the shared `popup/dom.js` (elements
looked up once) and `popup/ui-state.js` (state several of those parts write).

In the service worker, `background.js` only starts things up and wires listeners. Messages go through
`bg/router.js` (update-lock guard, screenshot passthrough, playback-while-recording guard) to one handler per
message type in `bg/handlers/` (recording, actions, scenarios, folders, data-io, variables, playback, csv,
schedules, capture, picker, update, dbtools). Scheduled runs are `bg/schedule-alarms.js`; "is anything
running" is `bg/run-state.js`. Capture is `bg/screenshot.js` (the public functions and the capture-message
listener) over `bg/screenshot/`: one file per capture kind (`visible`, `full-page`, `element`, `window`) and
per concern (queue, cancel, page scripts, watermark, diff, file names, download, crop, countdown, settings).
Playback is `bg/playback.js` (the loop over the actions and the single / resume / sequence / CSV entry points)
with one step per action type in `bg/playback/steps/`, the keep-alive in `bg/playback/keepalive.js` and the
failed-action prompt in `bg/playback/failure-prompt.js`. Shared by all of them: `bg/badge.js`, `bg/notify.js`
(notification categories), `bg/interpolate.js` (variables into actions), `bg/tabs.js` (active tab, wait for
load, message with timeout), `bg/sender.js` (whether a message came from an extension page or from a content
script in a web page) and `bg/cdp/` (debugger sessions; dropdown, script and upload through CDP).

`shared/*.js` holds the pure modules (no `chrome.*`) that both sides use and the Node tests import directly:
variable names (`var-name`), variable ordering (`var-order`), Read DOM patterns (`text-pattern`), Switch block
and Condition range math (`switch-blocks`), the update-lock deadline (`update-lock`), the action types Click
through covers (`click-through`), and `CSS.escape` for the service worker, which has no `CSS` global
(`css-escape`).

`sqltest.html` + `sqlcases/*.js` sit outside that pipeline: the SQL Test Case Designer is a self-contained
page that never messages the service worker or touches a tab. It is opened from the Tools tab and uses
`chrome.storage.local` only to remember the last query, the technique toggles and the shared theme.

`dbtools/` sits outside it too, with its own content script:

```
dbtools/boot.js            registered for all http(s) pages; two DOM lookups, then
                           dynamically imports the rest only on an Adminer page
dbtools/content-main.js    boots the panel; capture-*.js, rollback-commands.js, snapshot-commands.js,
                           playback-guard.js, page-state.js beside it
dbtools/adapters/adminer.js  every assumption about Adminer's HTML, in one file
dbtools/{params,sqlquote,undo,sqlcapture}.js   pure logic, shared with the Node selftest
dbtools/{session,executor,rollback,panel,i18n}.js
dbtest.html + dbtools/manager.js               the review-and-roll-back page (parts in dbtools/manager/)
```

The service worker's only involvement is opening the dashboard on that page (`shared/open-dashboard.js`). Rollback is driven from the Adminer tab, because a
request from the extension's own origin is cross-site and would not carry Adminer's session cookie.

### System States

The service worker enforces mutual exclusion — only one primary state at a time:

| State | Badge | Trigger |
|---|---|---|
| **IDLE** | — | Default |
| **RECORDING** | ● REC (red) | START_RECORD |
| **PLAYING** | ▶ (green) | START_PLAYBACK_SCENARIO |
| **SEQUENCING** | ▶▶ (green) | START_SEQUENCE_PLAYBACK |
| **CSV_PLAYING** | ▶ (green) | START_CSV_PLAYBACK |

Orthogonal states (can overlay IDLE): **PICK_MODE**, **SEGMENT_CAPTURING**

> **Important:** The service worker resets all in-memory state on idle (~30 s). A recording survives it: its state (`rec_*`, the recording tab included) is in session storage from Start, and the message that wakes the worker — a click, the popup's Stop — waits until it is read back. `chrome.storage` is never affected.

---

## Storage

```
chrome.storage.local (10 MB, 5 MB before Chrome 114 — device-local)
  scenarios, folders, variables, schedules
  settings (watermark, screenshot config, theme, tab order)
  highlights (hl_v1) and highlight URL patterns (hl_patterns_v1)
  csvRunResults (text results only), _csvRows (rows of the active CSV run)
  csvExportFormat, csvZipFolderName, csvZipRowNumber (the CSV card's export choices),
  csvScenarioId (the scenario last chosen in the CSV card)
  updateStatus, updateAvailableSince, lastUpdateAt, remoteConfig (version check + lock)
  Pending context flags (pick, drag-drop, form draft)
  activatedTabs whitelist
  apiCasesState (API Tests: folders, requests with their last results, environments)
  dbtoolsSessions / dbtoolsActive / dbtoolsPending / dbtoolsKeyCols / dbtoolsSettings
    (Adminer test sessions: the changeset, which session is recording per
     connection, a capture awaiting confirmation, and the key columns per table)

chrome.storage.sync (100 KB — synced across devices)
  hotkeys, screenshot save mode + filename prefix,
  segment scroll speeds, notification preference

chrome.storage.session (1 MB — survives SW restart, lost on browser close)
  undoStacks — max 50 snapshots per stack, LRU-capped at 20 scenarios
  Recording buffer and state (rec_*, the recording tab in rec_tabId) and CSV checkpoint (csv_pending, 30 min TTL)

IndexedDB — FastRecorder_CsvScreenshots (disk, no hard quota)
  CSV screenshot results: key = "rowIndex:varName", value = base64 PNG
  CSV row results: key = rowIndex, value = { rowIndex, vars, failures, ssNames? }
    (ssNames: { varName: Filename } of the row's Screenshot → Variable steps
     that have one, filled in — only the ZIP export reads it)
  No extra permissions needed — safe for Web Store publication

IndexedDB — FastRecorder_DbtoolsSnapshots (disk, no hard quota)
  DB Test Session table snapshots: key = snapshot id, value = { columns, rows }
  Opened only in the extension origin; the Adminer panel (a content script)
  reads and writes through the service worker (message "dbtools-snap")
```

### Key Settings Stored in `chrome.storage.local`

| Key | Type | Description |
|---|---|---|
| `scenarios` | `Record<id, Scenario>` | All saved scenarios; `clickThrough: false` on one turns [Click through](#click-through) off for all its actions |
| `folders` | `Record<id, Folder>` | Folder tree |
| `variables` | `Record<name, value>` | Global variables |
| `schedules` | `Schedule[]` | Scheduled playback entries |
| `activatedTabs` | `number[]` | Tab IDs with content script active |
| `lastTab` | `string` | Last active tab panel ID |
| `tabOrder` | `string[]` | Custom tab button order |
| `hotkeys` | `object` | Hotkey bindings (local fallback) |
| `popupTheme` | `"light"\|"dark"` | UI theme |
| `manualFormDraft` | `object` | Persisted Add Action form state |
| `playbackCheckpoint` | `object` | Resume point after mid-playback tab reload (60 s TTL) |
| `lastRun` | `object` | The last Play or Resume: verdict, failures (the first with `url`, `at`, `loop`, `trace`), loops, `completed`, its actions as saved, and its 🩹 `notes` |
| `lastRunShot` | `string` | That run's first-failure screenshot, a JPEG data URL; absent when it had none |
| `lastRunDismissed` | `number` | The `endedAt` of the run whose Last run card × hid |
| `breakpoints` | `object` | `{ [scenarioId]: [index, …] }`: the steps a run pauses before (0-based) — see [Pause before a step](#pause-before-a-step-) |
| `runHistory` | `object` | `{ [scenarioId]: [entry, …] }`, oldest first, 20 per scenario: `how`, `status`, `startedAt`, `endedAt`, the first failure in short, `fp` (the actions' fingerprint), `rows` for a CSV run — see [Run history](#run-history) |
| `hl_v1` | `Record<url, Highlight[]>` | Saved highlights, keyed by the *normalized* URL (a matching pattern, else the page URL minus any `#anchor`). Each entry keeps `srcUrl` — the page it was made on — so the whole store can be re-grouped when patterns change |
| `hl_patterns_v1` | `string[]` | URL patterns grouping pages under one shared highlight set |
| `updateStatus` | `object` | Result of the daily Web Store version check |
| `updateAvailableSince` | `number` | First sighting of a pending update — grace-clock start |
| `lastUpdateAt` | `number` | When this install last changed version — lock deadline anchor |
| `remoteConfig` | `object` | Cached critical-release floor (`minVersion`, `hardLock`, `message`, `fetchedAt`) |
| `autoApplyAt` / `autoApplyTries` | `number` | Cooldown and budget for the self-restart that installs a critical update |

---

## Selector Strategy

During recording, `getAllSelectors()` stores up to 8 selector candidates per element: `css`, `xpath`, `fullXpath`, `id`, `name`, `text` (+ `textTag`), `testId`, `dataId`. Unstable ids (React fiber ids like `:r0:`, and UUIDs) are rejected by `_isDynamicId()`; `text` is only stored for link/button/heading-like tags with ≤ 50 characters.

`findElementWithFallback()` turns those into 9 lookup strategies, tried in this order — most precise first, most ambiguous last (and the run then checks the others, see [Locator check](#locator-check-)):

```
  1. fullXpath   — Absolute XPath (exact recorded position)
  2. id          — document.getElementById (unique by spec)
  3. xpath       — Relative, id-anchored XPath
  4. css         — Computed CSS path
  5. cssShadow   — Same CSS path, recursed through open shadow roots
  6. testId      — [data-testid="..."]
  7. dataId      — [data-id="..."]
  8. name        — [name="..."]
  9. text        — Exact text content match on the recorded tag name
```

Strategy 5 exists because web components (LitElement, Stencil, …) render into shadow roots that `document.querySelector` cannot see.

The selector type chosen in the form (`selectorType`) is tried first; the rest keep the order above. A Text
selector typed in the form has no tag: it finds the deepest element whose trimmed text is exactly that text.

Every lookup goes through this one list (`_locators` in `content.js`): actions wait for the element
(`findElementWithFallback`), Conditions and the element-screenshot rect look once (`locateNow`). The steps
that act through CDP — Upload File, opening a Dropdown, the element screenshot's measurement after its scroll —
cannot call the content script's finder, so the page finds the element, tags it with a one-off
`data-pqa-target` attribute (`MARK_ELEMENT`), and CDP selects that; the tag comes off when the step ends.

If all strategies fail, the system waits using `MutationObserver` up to the configured timeout before reporting failure.

---

## Screenshot Capture

Seven capture modes — all support optional watermark overlay and crop/edit — and 📱 All sizes, a Full capture at four widths:

| Mode | Method | Notes |
|---|---|---|
| Visible | `chrome.tabs.captureVisibleTab()` | Viewport only |
| Full Page | CDP + `setDeviceMetricsOverride` | Handles fixed elements |
| Scroll V/H | CDP + scroll animation | Stitched panorama |
| Segment V/H | CDP + user-marked range | Start → scroll → stop |
| Element | CDP + `getBoundingClientRect` | Exact element bounds |
| Window | `desktopCapture` + `getUserMedia` | A whole OS window, browser chrome and all |
| 📱 All sizes | CDP + `setDeviceMetricsOverride` per size | Full page at 360, 390, 820, 1280 px, a sheet, which width scrolls sideways |

### All sizes (📱)

**📱 All sizes** (Capture → All → Sizes; `TAKE_SCREENSHOT_SIZES`, `bg/screenshot/sizes.js`) takes a Full capture of the
page at each of four widths — 360 (Galaxy S20), 390 (iPhone 14), 820 (iPad) and 1280 (Desktop) — one after another,
and saves them to one folder, `screenshots/<date>/<prefix>_sizes_<time>/`: `360-galaxy-s20.png`, … `1280-desktop.png`
and `sheet.png`, the four side by side under their labels (`shared/capture-sizes.js` lays it out, at most 8 000 px a
side). Each size is the Full capture with a `device` (`bg/screenshot/full-page.js`): once the debugger session is
acknowledged the page is laid out as that device at 1x (`applyDevice` in `bg/cdp/run-session.js`, which 📱 Run as uses
too: metrics, and for a phone or tablet its user agent and touch), then shot as any Full capture, and given back — the
metrics cleared, the detach drops the rest. The page is not reloaded.

At each size it checks for a **sideways scroll**: the page wider than its viewport (`overflowFn`,
`bg/screenshot/page-scripts.js`), and the outermost element past the right edge that nothing clips — the one reaching
furthest. The toast and the notification say it ("⚠ 360 px: the page is 388 px wide (div#wide)", or "no sideways scroll
at 360, 390, 820, 1280 px"); on the sheet that picture has a red frame, a red line where the screen ends and a red box
round what sticks out. A page with no viewport meta lays out 980 px wide at a phone size, as on a phone, and is not
counted as too wide. The sheet goes into Recent captures (kind `Sizes`) and onto the clipboard; the four pictures do
not. It is always saved without asking (five Save As dialogs otherwise), stops at a size that fails or is cancelled
(Esc), and is refused while a run plays.

### Countdown before a visible capture

*Settings → Countdown* delays the visible capture by 3, 5 or 10 seconds so a
dropdown or hover state can be opened before the shot. The **service worker owns
the timer**, and only delegates the display:

- On an http/https/file tab the countdown pill is drawn by `content-overlays.js`,
  which the worker injects into the top frame right before it asks (`content.js`
  does not carry it). The page acks the request and fires the capture itself when
  the count ends — cancellable with the pill's ✕ or **Esc**. The request is pinned
  to `frameId: 0`, so a page full of iframes gets one countdown and one shot, not
  one per frame. The screenshot hotkey's countdown goes the same way.
- **On every other tab** — this extension's own pages (`sqltest.html`,
  `editor.html`), `chrome://`, the Web Store — there is no content script to ask,
  because `content_scripts.matches` does not cover those schemes. The count then
  runs on the **toolbar badge** and the worker takes the shot itself, reporting the
  result as a notification since the popup is gone by then. The same fallback
  covers an ordinary page whose content script was never injected (one that was
  already open when the extension was installed or reloaded).

The capture itself always worked on those tabs; before the worker owned the
timer, only the countdown message did not, so switching the countdown on made the
button appear to do nothing at all there.

### Window capture

Every other mode goes through the page renderer, which by design sees nothing
outside the page viewport — no tab strip, no omnibox, no DevTools. This one goes
through the OS compositor instead, so it photographs **any application window**
exactly as it appears on screen: a browser window with DevTools docked, but just
as well an editor, a terminal or a design tool.

- **Optional permission.** `desktopCapture` is not requested at install time. The
  first use opens a capture window that asks for it; declining leaves every other
  feature untouched.
- **Why a separate window** (`capture-window.html`): the action popup is destroyed
  the moment the permission prompt or the window picker takes focus, and Chrome
  binds the desktop stream to the render frame that called `chooseDesktopMedia` —
  so the picker and `getUserMedia` must run in the same long-lived frame. Neither
  the service worker nor an offscreen document can host that.
- **The capture window is 960×720 on purpose.** Chrome sizes the window picker to
  fit its owner window; at the original 460×260 the thumbnail grid consumed the
  dialog and the Share button was clipped off, unreachable without maximising.
- **Only windows are offered**, never whole screens: capturing a screen would put
  the capture window itself into the shot, and it cannot be hidden without also
  stopping the frame delivery the page depends on.
- **Blank frames are rejected, not saved.** A desktop capturer's first frames are
  uniform black — the window is enumerated before its content is composited — and
  drawing one produces a black PNG with no error anywhere. The page inspects a
  downscaled copy of each frame and retries for ~5 s before giving up with a real
  error message.
- **Physical pixels.** The image is the window at device scale — a 1200×800 window
  at 128 % DPI produces a 1544×1032 PNG, not 1200×800.
- **Watermark stamps the timestamp only.** The `{url}` token is dropped rather
  than filled: this mode photographs whatever window was picked, which is often
  not a tab and often not a browser at all, so no URL describes it honestly. The
  separator left behind by the empty token is collapsed, so the bar reads as one
  clean line.
- **Countdown**, when *Settings -> screenshot countdown* is on, uses the same
  seconds as a visible capture. It runs **after** the window is picked, so there
  is time to switch to that window and open a menu or hover a control before the
  shot. The count is **never drawn in the capture window** — by the time it runs the
  user has been told to go and arrange the target, which raises that window over
  this one. It shows in a **Document Picture-in-Picture window**, the one
  always-on-top window Chrome grants a page (`chrome.windows` has no such option),
  and on the **toolbar badge**, which rides on the target itself whenever the target
  is a Chrome window. PiP needs transient user activation, so it is requested on the
  click that starts the capture, before the picker spends the gesture; where PiP is
  unavailable (Chrome under 116) the badge carries the count alone. The badge is
  cleared and given ~300 ms to repaint before the frame is taken, so it is never
  photographed. Neither surface lands in the image: this mode captures the target
  window's own surface, which overlapping windows do not appear in.
- **Cancelling** works from the moment Share is pressed until the shot is taken:
  the **Cancel** button in the floating countdown window, the **Cancel** button in
  the capture window, or **Esc** in either. The abort is checked where the flow
  already waits — the frame-ready loop and the countdown — so it never interrupts a
  half-finished draw. The stream is stopped, nothing is saved, and the capture
  window returns to its picker button rather than reporting an error. Before Share,
  the picker's own Cancel does the same.
- **The capture window closes before the save begins.** Chrome parents the "Save
  file as" dialog to the focused browser window; while the capture window was
  still up and closing on its own schedule, it took that dialog down with it
  before a folder could be chosen. The worker now waits for the window to be gone
  and only then downloads — and reports the result by notification, since nothing
  of the extension's own UI is left on screen.
- **Not automatable.** It needs a user gesture and a manual pick, so it cannot be
  used as a step inside record/playback.
- A **minimised** target window cannot be captured; restore it first.

**Browser zoom** is normalised to 100 % before full-page and scroll captures and restored afterwards, so a zoomed page does not produce a distorted image. Segment captures deliberately keep the user's zoom: the segment clip rect was measured at that zoom, and resetting it would reflow the layout and point the clip at the wrong content.

**Watermark** is applied in the service worker via `OffscreenCanvas` — supports `{url}` and `{datetime}` tokens, configurable font size.

**Image Diff** tool compares two screenshots pixel-by-pixel with adjustable sensitivity threshold. The **Image Editor** (`editor.html`) crops and annotates: in a detached window after a capture with crop, in the dashboard for a recent capture or an image from the clipboard or a file.

---

## CSV Data-Driven Runs

1. Select a scenario
2. Upload a CSV file (first row = headers = variable names)
3. The scenario runs once per row; each row's columns override `${varName}` tokens
4. Live progress shown in the Now Playing mini panel
5. Results exported as **XLSX** (images in cells), **HTML** (embedded images), or **ZIP** (screenshot files + CSV). Changing the format after a run clears the accumulated results.
   Every format ends with two columns: **Run Result** — the row's [verdict](#the-verdict) — then **Action Failed**,
   each failure with its reason (`[7] assert "Check toast": Expected text "Saved", got "Error"`). They are told apart by
   position, so a CSV column of the same name keeps its own values. A finished run counts its rows the same way:
   `12 passed · 2 failed · 1 broken`.
6. `screenshot_tovar` actions save screenshots per row into the export

**ZIP layout.** `results.csv`, then one folder per row holding that row's screenshots: `row_01/shot.png`, `row_02/shot.png` … The ZIP's **Advanced** section (under Export format, shown only while ZIP is chosen) names them:

- **Folder name** — a template filled in from each row, e.g. `abc ${name}` → `abc john/`, `abc kate/`. `${column}` takes the row's CSV value; a variable the run wrote (Read DOM) wins over a column of the same name. Characters Windows refuses and `/` become `_`, a trailing dot or space is dropped; a name that comes out empty (or an empty field) is `row_NN`. Typing `${` (or Ctrl+Space) lists the names it can use: the CSV's columns, the variables the scenario writes, and the Tools tab variables it reads (a row keeps only those). Nothing has to be chosen first: with no file in the card, the CSV loaded last stands in; with no scenario chosen, the one chosen last (`csvScenarioId`); with none ever chosen, every Tools tab variable is listed.
- **Add row number** — the row's number in the CSV after the name: `abc john_01`, `abc kate_02`, `abc john_03`. No effect on `row_NN`.
- Two rows that land on one name (case ignored, as on Windows) get `_2`, `_3` … in row order: `abc john`, `abc kate`, `abc john_2`.
- Inside a folder, an image is named by its Screenshot → Variable's **Filename** (filled in for that row; `a/b` makes a subfolder), else by its variable. Two images on one name get `_2`.

The section is never locked: after a run, change the names and download again — no new run needed. The folder name and the checkbox are remembered across popups. The Filename does not change the XLSX / HTML / CSV exports or the variable's value.

---

## Tab Navigation

- Tabs can be **reordered by drag and drop** — order is saved to `chrome.storage.local`
- The **last active tab** is restored when the popup reopens
- On first use (no saved state), the **first tab in current order** is shown
- Default order: **Record & Play → Tools → Capture → Highlight → Settings**

---

## Update Check

A daily alarm calls `chrome.runtime.requestUpdateCheck()` — the official API that asks Chrome to compare the installed version against the published one. No extra host permission and no scraping of the store listing. The single source of truth is `chrome.storage.local.updateStatus`:

```
{ state: "available" | "current" | "unavailable",
  currentVersion, latestVersion?, checkedAt, downloaded?, reason? }
```

Unpacked/dev installs cannot be checked — `requestUpdateCheck()` throws there, which is recorded as `"unavailable"` so the popup stays quiet instead of nagging about an update it cannot verify.

### Update Lock

Once the store has a newer version, the user has a grace period to install it; after that, anything that *starts* a capture, a recording or a playback run is refused until the update is applied. Read-only actions, `STOP_*`, export and backup stay available so a locked install can still be stopped and emptied.

The deadline (`shared/update-lock.js`) is the later of:

* `lastUpdateAt + 30 days` — 30 days since this install last changed version, and
* `updateAvailableSince + 7 days` — a floor, so someone who sat on the newest build for months is not locked the instant a release ships.

The last 5 days before the deadline show a non-dismissible countdown banner.

| Key | Meaning |
|---|---|
| `updateAvailableSince` | First sighting of the pending update; also the "is an update pending" flag. Kept outside `updateStatus`, which is overwritten on every check — one offline check would otherwise reset the grace clock. |
| `lastUpdateAt` | When this install last changed version; written by `onInstalled`, so applying an update lifts the lock immediately. |

Enforcement lives in the service worker (`LOCKED_MESSAGE_TYPES` in `bg/router.js` and the guards in `bg/screenshot.js` and `bg/screenshot/window.js`), because hotkeys and scheduled runs never pass through the popup. The popup's greyed-out buttons and click guard are UX only. A dev install never sets `updateAvailableSince`, so it can never lock itself.

### Critical releases

A version floor cannot ship inside the extension — users on the broken build would have to update in order to receive the rule telling them to update. So it lives in a JSON file fetched daily from GitHub Pages (`bg/remote-config.js`), published from `docs/update-config.json`:

```json
{ "minVersion": "1.0.9", "hardLock": true, "message": "Security fix" }
```

`hardLock` locks every install below `minVersion` immediately, skipping the grace period. Once Chrome reports the CRX downloaded (`onUpdateAvailable`), `maybeAutoApply()` restarts the extension to install it — no user action at all — deferring while a recording or playback run is in progress.

Because this file can disable the extension for everyone, the client treats it as hostile input: a hard lock still requires Chrome to have independently confirmed a newer version on the store (so a wrong `minVersion` cannot strand anyone), unreachable/malformed/expired configs fail open, a cached config stops applying after 7 days without a refresh, and the self-restart is capped at once per 30 minutes and 3 times per version. See `docs/update-config.README.md`.

---

## Permissions

| Permission | Purpose |
|---|---|
| `<all_urls>` | Content script injection on any site |
| `debugger` | CDP access: full-page/element screenshots, `script` actions, `dropdown` trusted clicks, `uploadFile` into file inputs |
| `scripting` | Inject content scripts on demand |
| `alarms` | Per-schedule alarms (`sched_<id>`), playback keep-alive, daily Web Store update check |
| `downloads` | Auto-save screenshots without file picker |
| `windows` | Open screenshot editor as detached window |
| `notifications` | Completion alerts when popup is closed |
| `tabs` | Read tab info; navigate tabs during playback |
| `storage` | All persistent data |

**Optional permission** (requested on first use, never at install):

| Permission | Purpose |
|---|---|
| `desktopCapture` | Window capture — lets Chrome show the window picker |

**Web-accessible resources.** `dbtools/*.js` plus `sqlcases/tokenizer.js` and `sqlcases/parser.js` are exposed to
pages, because the Adminer integration loads as ES modules through a dynamic `import()` from its content script
and the SQL parser is shared with it. The cost of that is the usual one: a page can detect the extension by
requesting one of those URLs. The alternative — a second, bundled copy of the same logic as globals — would have
guaranteed the two copies drift apart.

---

## Design Principles

1. **Zero dependencies** — No npm, no bundler, no external CDNs
2. **Storage-first state** — All durable state in `chrome.storage`; in-memory is a cache
3. **Graceful degradation** — A failed action is never fatal: playback pauses and a popup on the page asks to Retry, Skip (logged as failed, playback continues) or Stop; on pages that cannot show it, the failure is notified and playback continues
4. **Non-destructive** — Undo/redo for all edits; export before import
5. **Explicit over magic** — No implicit retries or hidden variable scopes

---

## Code Quality Standards

All source files follow a uniform comment policy enforced across the codebase:

| Rule | Standard |
|---|---|
| **Language** | English only in all comments, JSDoc, and non-bilingual strings. Exception: the `{ vi, en }` bilingual help content in `popup/help/*.js`. |
| **Content** | Comments explain **WHY** — business rules, edge cases, workarounds, performance constraints, API limits, magic numbers. Never restate what the code already says. |
| **JSDoc** | Required for all exported functions and non-trivial module-level functions (`@param`, `@returns`). |
| **No audit refs** | No `// Fix #N`, `P0-E fix`, or `XSS-NEW-N` codes — replaced with descriptive context. |
| **No dead code** | Commented-out code is deleted; use git history instead. |

Naming:

| What | Convention |
|---|---|
| Files | kebab-case (`full-page.js`, `failure-prompt.js`). |
| Functions | camelCase, starting with a verb (`takeElementScreenshot`, `resetZoomTo100`). |
| Constants | UPPER_SNAKE, named for what the value means: `NAV_TIMEOUT_MS`, `DETACH_SETTLE_MS` — two equal numbers that mean different things are two constants. |
| Private | In an ES module, private means not exported — exported names carry no `_`. A leading `_` on a module-internal name is optional. In the classic scripts, where everything shares one scope, the `_hl*`, `_ext*`, `_rd*` prefixes of `content.js` and `content-highlight.js` act as namespaces and stay. |
| Abbreviations | Not for anything used beyond a few lines (`effectiveScale`, not `es`; `nameBytes`, not `nb`). |

### Development checks

The extension has no build step and no dependencies; the checks below need only Node (Playwright and ESLint are
fetched or pointed at, never added to the repo; without Playwright, the browser checks run over plain CDP in Edge or
Chromium). Bugs and limits seen but not fixed yet are listed in
[`docs/known-issues.md`](docs/known-issues.md).

```bash
node tools/verify.mjs            # check-imports + node --check + tests + both selftests
node tools/verify.mjs --all      # … + ESLint vs baseline + smoke and e2e runs in a real browser
```

| Tool | What it proves |
|---|---|
| `tools/check-imports.mjs` | Every `import` resolves and every imported name is exported; manifest paths, `<script>`/`<link>` in the pages, `getURL('…')` and `files: ['…']` exist; every module an Adminer page imports is in `web_accessible_resources`. |
| `tests/*.test.mjs` | Unit tests, plus four characterization tests. `golden.test.mjs`: the pure modules, the CSV result files and the five exports (bookmarklet, Selenium, Playwright, Robot, Java) must return exactly what is stored in `tests/golden/` (rewrite with `node tests/golden/update.mjs`). `router.test.mjs`: background.js driven through 140 steps against an in-memory `chrome` (`tests/helpers/chrome-fake.mjs`) must reproduce `tests/golden/router.json` — answers, chrome.* calls, storage and state (rewrite with `node tests/router.test.mjs --update`). `playback.test.mjs`: every action type through its success and failure paths (prompt retry / skip / stop / no answer), Condition skips, Switch jumps, nested scenarios and blocks, and the single / resume / sequence / CSV entry points → `tests/golden/playback.json`. `capture.test.mjs`: visible, full page, scroll, segment, element and window capture with zoom, tiling past 4 000 px, cancels and the capture messages → `tests/golden/capture.json`; frames and canvases are described rather than drawn (`tests/helpers/bg-fakes.mjs`), so the transcript shows every tile and where it was stitched. Both rewrite with `--update`. Rewrite only for an intended change, in its own commit. |
| `tools/smoke.mjs` | Loads the unpacked extension in Chromium: the service worker starts and answers, the five pages load without errors and follow the shared theme key, `content.js` answers PING, the DB tools modules load on an Adminer-looking page. `--shots <dir>` saves light/dark screenshots of every popup tab (as if opened on an activated http page) and of the other pages, for a before/after comparison. Needs Playwright: `NODE_PATH` to an install, or `PLAYWRIGHT_CORE` = a `playwright-core` directory; `CHROMIUM_PATH` picks the browser (branded Chrome ignores `--load-extension`; Edge and Chromium accept it). |
| `tools/smoke-cdp.mjs` | The same checks as `smoke.mjs` (and `--shots`, with animations stopped so two runs give identical images) without Playwright: it drives the browser over the DevTools protocol with Node's own WebSocket (Node 22+, `tools/lib/cdp-browser.mjs`). It also checks the popup on an activated page: the status bar says Active and the Now Playing bar opens its panel. `CHROMIUM_PATH` picks the browser, else the usual Edge / Chromium install; downloads stay in a temporary profile. `verify --smoke` runs it when Playwright is missing. |
| `tools/e2e.mjs` | Plays real scenarios in the browser (same driver) against a test page and checks the page: Dropdown "Choose item #" in a custom list and in a `<select>`, a Dropdown known only by an escaped id or by an XPath, Switch Always, the 512-character Random cap, two visible screenshots within a second, variable suggestions in the popup, a Switch draft listing the scenarios when the popup reopens, and the export window (`export-*`: the formats the card offers and the card itself, skipped steps, Reload scenario, the code following the Settings, its size in a 600 and a 500 px popup, a row of Actions leading to its code, the colours, the tabs by keyboard, Headless, Output, the start URL from the tab, Settings kept between popups, Playwright). `export-run` plays each case of `EXPORT_CASES` and runs it as the exported bookmarklet, Selenium script (headless Edge), pytest test, Playwright spec, Robot test and Java test, then compares the page each one leaves with what playback left; it also checks that a failing step is named, the environment variables and the CSV data file. Without python + selenium, pytest, `PQA_PLAYWRIGHT_DIR` (a folder outside the repo with `@playwright/test` installed) `PQA_ROBOT_PYTHON` (a python, e.g. of a venv outside the repo, with `robotframework-seleniumlibrary`), or `PQA_JAVA_HOME` + `PQA_JAVA_LIBS` (a JDK and a folder of the `selenium-java` and `testng` jars, outside the repo) those runs are skipped, not failed. `tests/export-robot.test.mjs` runs Robot too (escaping, `--dryrun`) when `PQA_ROBOT_PYTHON` has it; `tests/export-java.test.mjs` runs Java (escaping) and javac (every synthetic scenario, `-Werror`) with those two. The checks live in ten suites, one file each in `tools/e2e/` (`locate`, `run`, `editor`, `vars`, `record`, `export`, `export-run`, `csv`, `api`, `pages`; shared helpers in `tools/e2e/harness.mjs`): `--suite <a,b>` runs some suites, `--only <a,b>` some checks, `--list` prints what would run without opening a browser; `--changed` runs the suites the files being edited can break (`git diff HEAD` and the untracked files, through the table in `tools/e2e/changed.mjs`: a file it does not know runs every suite, docs and tests none). After a small change run `--changed` (or the `--suite` concerned); run them all (`node tools/verify.mjs --all`) before a push. `--ext <dir>` runs another checkout, e.g. an older commit in a `git worktree`, to see a check fail there. |
| `tools/eslint.config.mjs` | `npx --yes eslint@9.39.5 -c tools/eslint.config.mjs .` — a change may not raise any rule's count above `tools/eslint-baseline.json`. |

### Key Technical Constraints (WHY knowledge)

These non-obvious system constraints are documented in source comments and should not be removed:

- **CDP session serialization** — All CDP captures for the same tab are serialized through `queueScreenshot` to prevent "Another debugger is already attached" errors from concurrent attach calls.
- **`captureTabDouble` 80ms delay** — Discarding the first frame and waiting ~80ms lets the compositor finish before the stable second frame is captured.
- **4000px CDP clip limit** — `Page.captureScreenshot` silently corrupts output beyond 4000px per dimension. Full-page captures tile in 4000px bands.
- **Tile-via-CSS-transform** — Full-page stitching uses CSS transforms to position content (not `window.scroll`), avoiding fixed/sticky element repositioning artifacts.
- **Sticky pinned in the flow** — Captures render the page from scroll 0, where a `position: sticky; bottom: …` footer further down sticks to the first viewport and leaves a white band in its own place. Full-page, segment and element captures set page-scroll sticky elements to `position: relative` with no offsets for the capture (`pinStickyFn`) and put the inline styles back afterwards; sticky elements inside another scroll box are left alone.
- **Frames force the tile path** — `captureBeyondViewport` draws only what the page's own renderer paints: an iframe of another origin (a YouTube embed) outside the viewport comes out white, even after being scrolled past. A full-page clip with a frame in it is tiled, and a tile over a frame waits for it to paint. `loading="lazy"` images and frames are switched to eager and awaited first (`loadLazyFn`, at most 4 s), except for segment captures, whose clip must not move.
- **16384px OOM guard** — `OffscreenCanvas` allocations are capped at 16384px per side to stay within GPU driver limits.
- **Zoom normalisation** — Browser zoom compounds with the CDP device-metrics override, shrinking the emulated layout viewport and flipping sites into their mobile layout. Full/scroll captures reset zoom to 100 % first and restore it on both the success and failure paths; segment captures skip the reset because their clip rect was measured at the current zoom.
- **`_isDynamicId` filter** — React fiber ids (`:r0:`) and UUIDs are regenerated on every render, so they are excluded from both the `css` path and the `id` candidate rather than producing a selector that breaks on the next page load.
- **`_csvDoneActive` flag** — Guards the idle polling branch from clearing the 3-minute CSV done bar on the next poll tick after a CSV run completes.
- **Double rAF** — CSS transition initialization requires two `requestAnimationFrame` ticks so the browser commits the reset paint before the shrink animation begins.
- **`previewRequestId` guard** — Stale preview responses are discarded by comparing the request ID incremented before the async call against the module-level counter.
