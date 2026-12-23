/**
 * record/preview.js — the action list preview: rows, Switch blocks and
 * Conditions with their numbering, collapsing, drag & drop and row buttons.
 */

import { CASE_COLORS, SWITCH_SELF, actionUnit, anyBlocks, anyConditions, caseLabel, caseValueError, conditionChoices, conditionSkip, getConditionLayout, getSwitchLayout, insertActions, isAlwaysSwitch, isBlockCase, planDrop, splitCaseAt, validateExternalCase, validateSwitch } from '../../shared/switch-blocks.js';
import { normalizeVarName, normalizeVarRef } from '../../shared/var-name.js';
import { actionCount, actionsEl, conditionSkipCount, preview, runListDisplay, scenarioList } from '../dom.js';
import { updateRunListDisplay } from '../run/playback-controls.js';
import { ui } from '../ui-state.js';
import { escHtml, getActionIcon, getDragAfterElement, showConfirm, showPrompt, showToast } from '../utils.js';
import { followListEdit, startEdit } from './action-form.js';
import { debouncedSaveDraft } from './draft.js';
import { anchorAfterUnit, clearInsertPoint, fitInsertPoint, gapAnchor, insertAnchor, moveInsertPoint, pickInsertAfter, renderInsertPoint } from './insert-point.js';
import { SWITCH_SELF_LABEL, candidateActions, noOf, setSwitchContext, swCtx, switchSelfIdx, switchStartSuffix } from './switch-case-builder.js';
import { updateUndoRedoState } from './undo-redo.js';

export function getActionDisplayValue(a) {
  const value = a.selector || a.url || a.value || a.code || "";
  if (a.type === "wait") {
    const dur = a.delay || a.value;
    return dur ? `${dur}ms` : "(no duration)";
  }
  if (a.type === "condition") {
    return `${a.conditionType || 'elementExists'}: ${a.selector || a.expectedValue || ''} [skip ${conditionSkip(a)}]`;
  }
  if (a.type === "assert") {
    // "textEquals: #msg = "Saved"", "urlContains: /done", "elementVisible: #go"
    const target = a.selector && a.expectedValue ? `${a.selector} = "${a.expectedValue}"` : a.selector || a.expectedValue || "";
    return `${a.conditionType || 'elementExists'}: ${target}`;
  }
  if (a.type === "switchTab") {
    if (a.tabTarget === "back") return `↩ Back to the tab that opened this one${a.closeTab ? " · closes this one" : ""}`;
    return `↗ New tab this one opens · waits ${Math.round((Number(a.timeout) || 10000) / 1000)} s`;
  }
  if (a.type === "dragdrop") {
    return `${a.selector || "(no source)"} → ${a.targetSelector || "(no target)"}`;
  }
  if (a.type === "dropdown") {
    const pick = a.pick ? ` → item #${a.pick.index ?? "?"}` : "";
    return (a.selector || "(no selector)") + pick;
  }
  if (a.type === "screenshot_element") {
    return a.selector || "(no selector)";
  }
  if (a.type === "screenshot_tovar") {
    let tgt;
    if (a.target === "element") tgt = a.selector || "?";
    else if (a.target === "full") tgt = "full-page";
    else tgt = "visible";
    return `${tgt} → $\{${normalizeVarName(a.varName) || a.varName || "?"}}`;
  }
  if (a.type === "switch") {
    if (isAlwaysSwitch(a)) {
      const c = a.cases[0];
      return `always → ${c.scenarioName || c.scenarioId}${switchStartSuffix(c)}`;
    }
    const caseLabels = (a.cases || []).map(c =>
      `${c.value === "__default__" ? "default" : c.value}→${c.scenarioId === SWITCH_SELF ? "this" : (c.scenarioName || c.scenarioId || "?")}${switchStartSuffix(c)}`
    ).join(" | ");
    return `${normalizeVarRef(a.switchVar) || "?"}: ${caseLabels || "(no cases)"}`;
  }
  if (a.type === "readdom") {
    const from = a.readFrom === "attr" ? `attr:${a.attrName || "?"}` : (a.readFrom || "text");
    const vn = normalizeVarName(a.varName) || a.varName;
    // With an Extract pattern, the pattern shows which ${name}s the step fills.
    const to = [vn && `$\{${vn}}`, a.pattern && String(a.pattern).trim()].filter(Boolean).join(" · ") || "${?}";
    return `${a.selector || "(no selector)"} → ${from} → ${to}`;
  }
  return value;
}

/* === Switch blocks in the preview ===
 * A row's number is its position, as in every message and the run report; the
 * blocks show as indentation, and cases get a header row and their own colour.
 * The number's tooltip names the Switch and case the row is in. A collapsed
 * Switch hides its case chips and its block, a collapsed case hides that case's
 * rows. Collapsed state is per scenario, in localStorage.
 */
let _previewCollapsed = new Set();      // Switch indexes

let _previewCaseCollapsed = new Set();  // "switchIdx:caseIdx"

const _collapseKey = (scenarioId) => `pqa.switchCollapsed.${scenarioId || "current"}`;

const _caseCollapseKey = (scenarioId) => `pqa.switchCaseCollapsed.${scenarioId || "current"}`;

function _loadCollapsed(scenarioId) {
  try {
    const raw = JSON.parse(localStorage.getItem(_collapseKey(scenarioId)) || "[]");
    return new Set(Array.isArray(raw) ? raw.map(Number) : []);
  } catch (_) { return new Set(); }
}

function _saveCollapsed(scenarioId, set) {
  try { localStorage.setItem(_collapseKey(scenarioId), JSON.stringify([...set])); } catch (_) { /* storage blocked or full: collapse state just isn't remembered */ }
}

function _loadCaseCollapsed(scenarioId) {
  try {
    const raw = JSON.parse(localStorage.getItem(_caseCollapseKey(scenarioId)) || "[]");
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch (_) { return new Set(); }
}

function _saveCaseCollapsed(scenarioId, set) {
  try { localStorage.setItem(_caseCollapseKey(scenarioId), JSON.stringify([...set])); } catch (_) { /* storage blocked or full: collapse state just isn't remembered */ }
}

/** Enter / Space on a role="button" span acts like a click. */
function _onActivate(el, fn) {
  el.addEventListener("click", (ev) => { ev.stopPropagation(); fn(); });
  el.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    ev.stopPropagation();
    fn();
  });
}

/** Everything wrong with a Switch row: validateSwitch + ranges into other scenarios. */
function _switchIssues(actions, i, layout) {
  const { errors, warnings } = validateSwitch(actions, i, layout);
  for (const c of (actions[i]?.cases || [])) {
    const err = validateExternalCase(c, ui.scenariosCache?.[c.scenarioId]?.actions);
    if (err) errors.push(err);
  }
  return { errors, warnings };
}

/** "2" for an action index, or "end" past the last action. */
function _contNo(idx, layout) {
  return idx < layout.length ? String(idx + 1) : "end";
}

/** The colour of a block's stripe: a Condition's, a case colour, or none. */
function _stripeColor(color) {
  if (color === "cond") return "var(--sw-cond)";
  if (color != null) return `var(--sw-c${color})`;
  return "var(--muted)";
}

function _applyBlockStyle(el, depth, color) {
  if (!depth) return;
  el.classList.add("sw-in-block");
  el.style.setProperty("--sw-depth", depth);
  el.style.setProperty("--sw-color", _stripeColor(color));
}

/** Conditions guarding action `i` (outermost first) — see getConditionLayout. */
function _condsOf(i) {
  return swCtx.condLayout?.[i]?.conds || [];
}

/** Add Condition indices to a row's data-blocks, so collapsing one hides the row. */
function _withConds(blocks, conds) {
  return [blocks, ...conds].filter(x => x !== "" && x != null).join(" ");
}

/** Everything wrong with a Condition's range, for its ⚠. */
function _conditionIssues(i, layout) {
  const r = swCtx.condLayout?.[i]?.range;
  if (!r) return [];
  const out = [];
  if (r.skip === 0) return ["Guards no action — a false result skips nothing. Drop an action right below it, or pick one in its form"];
  if (r.end < r.start) return ["Nothing follows this Condition — it guards no action"];
  const acts = (n) => `${n} action${n === 1 ? "" : "s"}`;
  if (r.short) out.push(`Skips ${acts(r.skip)} when false, but only ${r.units} follow`);
  if (r.cut) {
    const inner = layout[i]?.chain?.[layout[i].chain.length - 1];
    const sw = inner ? inner.switchIdx + 1 : "?";
    out.push(`Skipping ${acts(r.skip)} when false runs past the end of its case in Switch ${sw} — playback then continues after that Switch`);
  }
  if (r.past != null) out.push(`Guards actions past the end of the Condition at ${noOf(r.past)}`);
  return out;
}

/** The Condition as the form describes it: the action in the form, with its "Then run". */
export function conditionCandidate() {
  const self = switchSelfIdx();
  // "0" is the emptied state (guards nothing); anything else reads like playback does.
  const cur  = conditionSkipCount.value === "0" ? 0 : conditionSkip({ skipCount: conditionSkipCount.value });
  const cand = { ...(self < swCtx.actions.length ? swCtx.actions[self] : {}), type: "condition", skipCount: Math.max(1, cur) };
  if (cur === 0) cand.empty = true; else delete cand.empty;
  return cand;
}

/**
 * "Then run" in the Condition form: one option per possible skipCount, counted
 * in actions, with the actions it guards listed below (_renderConditionGuarded).
 * The hidden #conditionSkipCount keeps the number that is saved, so drafts and
 * older code paths read it as before.
 */
export function renderConditionRunTo() {
  const sel = document.getElementById("conditionRunTo");
  if (!sel || !conditionSkipCount) return;
  const cand = conditionCandidate();
  const cur  = cand.empty ? 0 : cand.skipCount;
  // A new Condition counts the actions after the place it will go (insert-point.js).
  const anchor = !ui.editing && insertAnchor();
  const placed = anchor ? insertActions(swCtx.actions, [cand], anchor) : null;
  const self = placed ? placed.index : switchSelfIdx();
  const list = placed ? placed.actions : candidateActions(cand);
  const layout = getSwitchLayout(list);
  const ends = conditionChoices(list, self, layout);
  // Counted in actions; a Switch's block is in its unit, so counts can jump.
  let html = `<option value="0">No actions — guards nothing</option>`;
  ends.forEach((end, k) => {
    const count = end - self;
    html += `<option value="${k + 1}">${count === 1 ? "Only the next action" : `The next ${count} actions`}</option>`;
  });
  if (!ends.length) {
    html += `<option value="1">The next action</option>`;
  } else if (cur > ends.length) {
    html += `<option value="${cur}">${cur} actions — more than follow (saved)</option>`;
  }
  sel.innerHTML = html;
  sel.value = String(cur);
  if (!sel.value) { sel.value = "1"; conditionSkipCount.value = "1"; }
  _renderConditionGuarded(list, self, ends, parseInt(sel.value, 10) || 0);
}

/** The actions "Then run" guards, one row per unit (a Switch stands for its block). */
function _renderConditionGuarded(list, self, ends, units) {
  const ol   = document.getElementById("conditionGuarded");
  const hint = document.getElementById("conditionRunHint");
  if (!ol) return;
  ol.textContent = "";
  if (hint) {
    if (units === 0) hint.textContent = "Nothing is guarded — this Condition has no effect.";
    else if (!ends.length) hint.textContent = "No action follows yet — the next one added after this Condition is guarded.";
    else hint.textContent = "If the condition is false, these are skipped.";
  }
  const MAX_ROWS = 6;
  const shown = Math.min(units, ends.length);
  for (let k = 0; k < shown; k++) {
    const li = document.createElement("li");
    if (k === MAX_ROWS) {
      li.className = "cg-more";
      li.textContent = `+ ${ends[shown - 1] - ends[k - 1]} more`;
      ol.appendChild(li);
      break;
    }
    const start = k === 0 ? self + 1 : ends[k - 1] + 1;
    const a = list[start] || {};
    const inBlock = ends[k] - start;
    const no = document.createElement("span");
    no.className = "cg-no";
    no.textContent = noOf(start);
    const type = document.createElement("span");
    type.className = "cg-type";
    type.textContent = `${getActionIcon(a.type)} ${a.type || ""}`.trim();
    const val = document.createElement("span");
    val.className = "cg-val";
    val.textContent = (a.label || getActionDisplayValue(a) || "") + (inBlock > 0 ? `  + ${inBlock} in its block` : "");
    val.title = val.textContent;
    li.append(no, type, val);
    ol.appendChild(li);
  }
}

/** "Drop here to move out of If N" zone, shown while dragging. */
function _condOutsideLi(c, layout) {
  const li = document.createElement("li");
  li.className = "sw-outside cond-outside";
  li.dataset.cond = c;
  const conds = _condsOf(c);
  _applyBlockStyle(li, (layout[c]?.depth || 0) + conds.length, conds.length ? "cond" : layout[c]?.color);
  li.dataset.blocks = _withConds(_blockKeys(layout[c]?.chain || []).blocks, conds);
  li.textContent = `⤓ Drop here to move out of If ${noOf(c)}`;
  return li;
}

/** Where a row sits, outermost first: 'Switch 4 › case "admin" › Switch 6 › case default'. */
function _placeOf(chain, actions) {
  return chain.map(c => `Switch ${c.switchIdx + 1} › ${c.caseIdx == null
    ? "in no case" : `case ${caseLabel(actions[c.switchIdx].cases[c.caseIdx])}`}`).join(" › ");
}

/** Space-separated keys used to find a block's / a case's rows. */
function _blockKeys(chain) {
  return {
    blocks: chain.map(c => c.switchIdx).join(" "),
    cases: chain.filter(c => c.caseIdx != null).map(c => `${c.switchIdx}:${c.caseIdx}`).join(" "),
  };
}

function _caseHeadLi(s, k, actions, layout, empty) {
  const li = document.createElement("li");
  li.className = "sw-case-head";
  li.dataset.switch = s;
  li.dataset.case = k;
  const sw = layout[s];
  _applyBlockStyle(li, sw.depth + 1 + _condsOf(s).length, k % CASE_COLORS);
  const keys = _blockKeys(sw.chain);
  li.dataset.blocks = _withConds(`${keys.blocks} ${s}`.trim(), _condsOf(s));
  // Cases this header sits inside, so collapsing an outer case hides it too.
  if (keys.cases) li.dataset.cases = keys.cases;
  const c = actions[s].cases[k];
  const toggle = empty ? ""
    : `<span class="sw-toggle sw-case-toggle" role="button" tabindex="0" data-switch="${s}" data-case="${k}" aria-label="Collapse or expand case ${escHtml(caseLabel(c))}" aria-expanded="true"><span class="chev" aria-hidden="true">▸</span></span>`;
  li.innerHTML = `<span class="sw-case-head-label">case ${escHtml(caseLabel(c))}</span>`
    + toggle
    + (empty ? `<span class="sw-case-empty" title="This case has no actions — it does nothing">(empty) ⚠</span>` : "")
    + `<span class="sw-case-count"></span>`
    + `<span class="sw-case-head-rule"></span>`;
  li.title = "Drop an action here to put it first in this case";
  if (!empty) {
    const onToggle = () => _toggleCaseCollapsed(s, k);
    _onActivate(li.querySelector(".sw-case-toggle"), onToggle);
    // The whole header row is the target, not just the arrow or the label.
    li.classList.add("sw-case-head-click");
    li.title = "Click to collapse / expand this case · drop an action here to put it first in the case";
    li.addEventListener("click", onToggle);
  }
  li.appendChild(_gapBtn(li, `Insert an action as the first of case ${caseLabel(c)}`));
  return li;
}

/** The "+" in the gap under a row or a case header: the next action goes right below it. */
function _gapBtn(li, title) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ins-gap";
  b.textContent = "+";
  b.title = title;
  b.setAttribute("aria-label", title);
  b.addEventListener("click", (ev) => { ev.stopPropagation(); pickInsertAfter(li); });
  if (!ui.actionClipboard?.length) return b;
  // Something was copied: a 📋 beside the + pastes it right here, in one click.
  const wrap = document.createDocumentFragment();
  const p = document.createElement("button");
  p.type = "button";
  p.className = "ins-gap ins-gap-paste";
  p.textContent = "📋\uFE0E";   // text form: one colour, as the + and the ✂
  p.title = title.replace(/^Insert an action/, "Paste the copied action");
  p.setAttribute("aria-label", p.title);
  p.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const anchor = gapAnchor(li);
    if (anchor) _paste(anchor, false);
  });
  wrap.append(b, p);
  return wrap;
}

/** Paste the clipboard at `anchor` (last when none); `keepPlace`: the insertion point moves past it. */
function _paste(anchor, keepPlace) {
  const clip = ui.actionClipboard;
  if (!clip?.length) return;
  const unit = JSON.parse(JSON.stringify(clip));
  // Pasted switched on — and the actions under it, if switching it off took them along.
  if (clip[0].disabled) unit.forEach((x) => delete x.disabled);
  const sid = scenarioList.value || null;
  chrome.runtime.sendMessage({ type: "ADD_MANUAL_ACTION", actions: unit, scenarioId: sid, anchor }, (res) => {
    showToast(clip.length > 1 ? `Pasted ${clip.length} actions` : "Action pasted", "success");
    // A place picked elsewhere is a place in the list as it was.
    if (res?.success) { if (keepPlace) moveInsertPoint(anchorAfterUnit(res.index, unit)); else ui.insertPoint = null; }
    previewActions(() => revealAction(res?.index));
    updateUndoRedoState();
  });
}

/** The Switch at `s` is open in the form: its cases are the form's to change until it is saved. */
const _switchInForm = (s, scenarioId) => !!ui.editing && ui.editing.index === s && (ui.editing.scenarioId || null) === (scenarioId || null);

/** Store `action` as the Switch at `s` — its cases changed from the list — and redraw. */
function _saveSwitchCases(s, action, scenarioId, done) {
  chrome.runtime.sendMessage({ type: "UPDATE_ACTION", scenarioId, index: s, action }, (res) => {
    if (res?.success) done?.();
    else showToast("Could not change the Switch", "error");
    previewActions();
    updateUndoRedoState();
  });
}

/** Ask for a new case's value; `onValue` gets it ('__default__' when left empty) unless a case has it already. */
function _askCaseValue(s, msg, onValue) {
  showPrompt(msg, (raw) => {
    const value = raw === "" ? "__default__" : raw;
    const sw = swCtx.actions[s];
    const taken = sw?.type === "switch" ? caseValueError(sw.cases, value) : "The Switch is no longer there";
    if (taken) { showToast(taken, "error"); return; }
    onValue(value);
  }, { title: "New case", okLabel: "Add case" });
}

/**
 * The ✂ in the gap above action `i`, when the case it is in can be split there
 * (splitCaseAt): action `i` and the rest of the case become a new case. Null
 * when it cannot, or while that Switch is open in the form (setEditing hides
 * the ones already drawn: data-cases-of).
 */
function _splitBtn(i, scenarioId) {
  const split = splitCaseAt(swCtx.actions, i, "", swCtx.layout, swCtx.condLayout);
  if (!split || _switchInForm(split.switchIdx, scenarioId)) return null;
  const old = swCtx.actions[split.switchIdx].cases[split.caseIdx];
  const moved = split.action.cases[split.action.cases.length - 1];
  const many = moved.endAt > moved.startAt;
  const what = `action${many ? "s" : ""}${switchStartSuffix(moved)}`;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ins-gap ins-gap-split";
  b.dataset.casesOf = split.switchIdx;
  b.textContent = "✂";
  b.title = `Split case ${caseLabel(old)} here: ${what} become${many ? "" : "s"} a new case`;
  b.setAttribute("aria-label", b.title);
  b.addEventListener("click", (ev) => {
    ev.stopPropagation();
    _askCaseValue(split.switchIdx, `Value of the new case — it takes ${what} from case ${caseLabel(old)}. Empty = default.`, (value) => {
      // The list as it is now: it may have changed while the question was open.
      const now = splitCaseAt(swCtx.actions, i, value, swCtx.layout, swCtx.condLayout);
      if (!now) { showToast("That case can no longer be split here", "error"); return; }
      const cases = now.action.cases;
      _saveSwitchCases(now.switchIdx, now.action, scenarioId, () => showToast(
        `Case ${caseLabel(cases[cases.length - 1])} runs${switchStartSuffix(cases[cases.length - 1])} · case ${caseLabel(cases[now.caseIdx])} runs${switchStartSuffix(cases[now.caseIdx])}`, "success"));
    });
  });
  return b;
}

/**
 * The "+ case" row closing a block's cases: asks for a value and adds an empty
 * case to the Switch at `s` — drop actions on it, or + one in. Never a drop
 * target: it is hidden while dragging (12-switch-blocks.css).
 */
function _addCaseLi(s, layout, scenarioId) {
  const li = document.createElement("li");
  li.className = "sw-case-add";
  li.dataset.switch = s;
  li.dataset.casesOf = s;
  const sw = layout[s];
  const n = swCtx.actions[s].cases.length;
  _applyBlockStyle(li, sw.depth + 1 + _condsOf(s).length, n % CASE_COLORS);
  const keys = _blockKeys(sw.chain);
  li.dataset.blocks = _withConds(`${keys.blocks} ${s}`.trim(), _condsOf(s));
  if (keys.cases) li.dataset.cases = keys.cases;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "secondary sw-case-add-btn";
  b.textContent = "+ case";
  b.title = `Add an empty case to Switch ${s + 1} — then drop actions on it`;
  b.setAttribute("aria-label", b.title);
  b.addEventListener("click", () => {
    _askCaseValue(s, `Value of the new case of Switch ${s + 1}. Empty = default.`, (value) => {
      const cur = swCtx.actions[s];
      const added = { value, scenarioId: SWITCH_SELF, scenarioName: SWITCH_SELF_LABEL, empty: true };
      _saveSwitchCases(s, { ...cur, cases: [...cur.cases, added] }, scenarioId,
        () => showToast(`Case ${caseLabel(added)} added — drop an action on it`, "success"));
    });
  });
  const rule = document.createElement("span");
  rule.className = "sw-case-head-rule";
  li.append(b, rule);
  return li;
}

/**
 * A case with no actions in the block — it runs another scenario, or jumps (old
 * style): shown with the block's cases, so every case is in the list, but never
 * a drop target (_dropAnchor: "denied").
 */
function _otherCaseLi(s, k, actions, layout) {
  const li = document.createElement("li");
  li.className = "sw-case-head sw-case-other";
  li.dataset.switch = s;
  li.dataset.case = k;
  const sw = layout[s];
  _applyBlockStyle(li, sw.depth + 1 + _condsOf(s).length, k % CASE_COLORS);
  const keys = _blockKeys(sw.chain);
  li.dataset.blocks = _withConds(`${keys.blocks} ${s}`.trim(), _condsOf(s));
  if (keys.cases) li.dataset.cases = keys.cases;
  const c = actions[s].cases[k];
  const self = c.scenarioId === SWITCH_SELF;
  const name = c.scenarioName || c.scenarioId || "?";
  const where = self ? `↪ jumps to${switchStartSuffix(c)}` : `↗ runs scenario “${name}”${switchStartSuffix(c)}`;
  li.innerHTML = `<span class="sw-case-head-label">case ${escHtml(caseLabel(c))}</span>`
    + `<span class="sw-case-other-to">${escHtml(where)}</span>`
    + `<span class="sw-case-head-rule"></span>`;
  li.title = self
    ? "This case jumps to another action of this scenario — no action can be dropped into it"
    : `This case runs the scenario "${name}" — its actions are there, so no action can be dropped into it`;
  return li;
}

function _outsideLi(s, layout) {
  const li = document.createElement("li");
  li.className = "sw-outside";
  li.dataset.switch = s;
  const sw = layout[s];
  const conds = _condsOf(s);
  _applyBlockStyle(li, sw.depth + conds.length, conds.length && conds[conds.length - 1] > (sw.chain[sw.chain.length - 1]?.switchIdx ?? -1) ? "cond" : sw.color);
  li.dataset.blocks = _withConds(_blockKeys(sw.chain).blocks, conds);
  li.textContent = `⤓ Drop here to move out of Switch ${s + 1}`;
  return li;
}

function _toggleCollapsed(s) {
  const scenarioId = swCtx.scenarioId;
  if (_previewCollapsed.has(s)) _previewCollapsed.delete(s); else _previewCollapsed.add(s);
  _saveCollapsed(scenarioId, _previewCollapsed);
  _applyCollapsed();
}

function _toggleCaseCollapsed(s, k) {
  const key = `${s}:${k}`;
  if (_previewCaseCollapsed.has(key)) _previewCaseCollapsed.delete(key); else _previewCaseCollapsed.add(key);
  _saveCaseCollapsed(swCtx.scenarioId, _previewCaseCollapsed);
  _applyCollapsed();
}

/**
 * A block Switch's cases in one short line for the row ("3 cases · else → 5"),
 * and in full, one per line, for its tooltip. The value column is too narrow for
 * a chip per case, and the block's cases already have headers of their own.
 */
function _switchSummary(a, i, layout) {
  const e = layout[i];
  const cases = a.cases || [];
  const lines = cases.map((c, k) => {
    let where;
    if (isBlockCase(c)) {
      const cc = e.block?.cases?.[k];
      if (c.empty || cc?.start == null) where = "nothing";
      else if (cc.start === cc.end) where = String(cc.start + 1);
      else where = `${cc.start + 1}–${cc.end + 1}`;
    } else if (c.scenarioId === SWITCH_SELF) {
      where = `jump${switchStartSuffix(c)}`;
    } else {
      where = `→ ${c.scenarioName || c.scenarioId}${switchStartSuffix(c)}`;
    }
    return `${caseLabel(c)}  ${where}`;
  });
  let short = `${cases.length} case${cases.length === 1 ? "" : "s"}`;
  if (!cases.some(c => c.value === "__default__")) {
    const other = `else → ${_contNo(e.block.continueIdx, layout)}`;
    lines.push(other);
    short += ` · ${other}`;
  }
  return { short, full: lines.join("\n") };
}

/** Hide every row inside a collapsed Switch's block or a collapsed case. */
function _applyCollapsed() {
  actionsEl.querySelectorAll("[data-blocks], [data-cases]").forEach(el => {
    const blocks = (el.dataset.blocks || "").split(" ").filter(Boolean).map(Number);
    const cases  = (el.dataset.cases || "").split(" ").filter(Boolean);
    el.classList.toggle("sw-hidden",
      blocks.some(k => _previewCollapsed.has(k)) || cases.some(c => _previewCaseCollapsed.has(c)));
  });
  actionsEl.querySelectorAll("li.action[data-index]").forEach(li => {
    li.classList.toggle("sw-collapsed", _previewCollapsed.has(Number(li.dataset.index)));
  });
  actionsEl.querySelectorAll(".sw-toggle").forEach(t => {
    const s = Number(t.dataset.switch);
    const open = t.dataset.case != null
      ? !_previewCaseCollapsed.has(`${s}:${t.dataset.case}`)
      : !_previewCollapsed.has(s);
    t.setAttribute("aria-expanded", String(open));
  });
  // A collapsed Switch / Condition says how many actions it hides.
  actionsEl.querySelectorAll("li.action[data-index] .sw-hidden-count").forEach(out => {
    const s = Number(out.closest("li").dataset.index);
    if (!_previewCollapsed.has(s)) { out.textContent = ""; return; }
    const n = actionsEl.querySelectorAll(`li.action[data-blocks~="${s}"]`).length;
    out.textContent = `${n} action${n === 1 ? "" : "s"} hidden`;
  });
  // A collapsed case says how many rows it hides.
  actionsEl.querySelectorAll(".sw-case-head[data-case]").forEach(h => {
    const key = `${h.dataset.switch}:${h.dataset.case}`;
    const out = h.querySelector(".sw-case-count");
    if (!out) return;
    if (!_previewCaseCollapsed.has(key)) { out.textContent = ""; return; }
    const n = actionsEl.querySelectorAll(`li.action[data-cases~="${key}"]`).length;
    out.textContent = `${n} action${n === 1 ? "" : "s"} hidden`;
  });
}

function createActionListItem(a, i, scenarioId, view = null) {
  const li = document.createElement("li");
  li.classList.add("action", `action-${a.type}`);
  if (a.disabled) li.classList.add("action-disabled");
  li.dataset.index = i;
  li.draggable = true;

  const layout = view?.layout;
  const e = layout?.[i];
  const no = String(i + 1);
  const isBlockSwitch = !!e?.block;
  const condRange = swCtx.condLayout?.[i]?.range;
  const isCondBlock = !!condRange && condRange.end >= condRange.start;
  const hasToggle = isBlockSwitch || isCondBlock;

  // A block Switch lists its cases in the summary, so the line itself only names
  // the variable; a Condition's "[skip N]" is shown as its block instead.
  let value;
  if (isBlockSwitch) value = normalizeVarRef(a.switchVar) || "?";
  else if (a.type === "condition") value = getActionDisplayValue(a).replace(/ \[skip \d+\]$/, "");
  else value = getActionDisplayValue(a);
  const delayText = (a.delay && a.type !== "wait") ? ` (${a.delay}ms)` : "";
  // A named step reads by its name ("Password"); what it targets ("#p") goes on
  // the line under it. A recorded step is named after the element (content.js).
  const mainText = a.label || value;
  const labelHtml = a.label
    ? `<span class="value-target">${escHtml(value)}</span>`
    : "";
  // Typed into a password field while recording (content.js): kept as typed.
  const secretHtml = a.secret
    ? `<span class="secret-mark" title="Typed into a password field. The password is saved in this scenario as plain text, and goes into JSON exports and exported code — put it in a variable (Tools tab) to keep it out.">🔒</span>`
    : "";
  const clickThroughHtml = a.clickThrough === false
    ? `<span class="ct-off" title="Click through off: fails when its element is disabled, read-only, not visible or covered">⊘</span>`
    : "";

  // Switch blocks: nesting, problems, where playback goes next.
  let warnHtml = "", notesHtml = "", summaryHtml = "";
  if (e) {
    // Conditions guarding this row nest like Switch blocks; the innermost
    // structure (the later-starting one) gives the colour.
    const conds = _condsOf(i);
    const innerCond = conds.length ? conds[conds.length - 1] : -1;
    const innerSw = e.chain.length ? e.chain[e.chain.length - 1].switchIdx : -1;
    _applyBlockStyle(li, e.depth + conds.length, innerCond > innerSw ? "cond" : e.color);
    const keys = _blockKeys(e.chain);
    const blocks = _withConds(keys.blocks, conds);
    if (blocks) li.dataset.blocks = blocks;
    if (keys.cases) li.dataset.cases = keys.cases;
    if (a.type === "condition") {
      const issues = _conditionIssues(i, layout);
      if (issues.length) warnHtml = `<span class="sw-warn" title="${escHtml(issues.join("\n"))}">⚠</span>`;
      if (isCondBlock) {
        const n = condRange.end - condRange.start + 1;
        const full = `If true: runs ${noOf(condRange.start)}${n > 1 ? `–${noOf(condRange.end)}` : ""}\nIf false: skips them`;
        summaryHtml = `<span class="sw-summary" title="${escHtml(full)}">if true → runs ${n} action${n === 1 ? "" : "s"}</span>`
          + `<span class="sw-hidden-count"></span>`;
      }
    }
    if (a.type === "switch") {
      const { errors, warnings } = _switchIssues(view.actions, i, layout);
      if (errors.length) li.classList.add("sw-invalid");
      const msgs = [...errors, ...warnings];
      if (msgs.length) warnHtml = `<span class="sw-warn" title="${escHtml(msgs.join("\n"))}">⚠</span>`;
      if (isBlockSwitch) {
        const { short, full } = _switchSummary(a, i, layout);
        // The hidden count takes the summary's place while the Switch is collapsed.
        summaryHtml = `<span class="sw-summary" title="${escHtml(full)}">${escHtml(short)}</span>`
          + `<span class="sw-hidden-count"></span>`;
      }
    }
    if (e.role === "orphan") {
      li.classList.add("sw-orphan");
      warnHtml = `<span class="sw-warn" title="Inside the block of Switch ${e.parent.switchIdx + 1} but in no case — it never runs">⚠</span>`;
    }
    if (e.blockLast.length) {
      const inner = Math.max(...e.blockLast);
      notesHtml += `<span class="sw-note">↳ then go to ${escHtml(_contNo(layout[inner].block.continueIdx, layout))}</span>`;
    }
    if (e.continueOf.length) {
      notesHtml += `<span class="sw-note">⤴ continues after Switch ${e.continueOf.map(s => s + 1).join(", ")}</span>`;
    }
  }

  // One line under the value for everything else — the label, the Switch-block
  // notes and a block Switch's case summary (or "N actions hidden" once
  // collapsed) — so a row is always two lines tall, whatever it carries.
  const subHtml = labelHtml || notesHtml || summaryHtml
    ? `<span class="value-sub">${labelHtml}${notesHtml}${summaryHtml}</span>`
    : "";

  const toggleHtml = hasToggle
    ? `<span class="sw-toggle" role="button" tabindex="0" data-switch="${i}" aria-label="Collapse or expand the ${isBlockSwitch ? "Switch cases and block" : "actions this Condition guards"}" aria-expanded="true"><span class="chev" aria-hidden="true">▸</span></span>`
    : "";

  // A saved scenario's number is ▶: play from / to / only this step (run/play-range.js).
  const place = e?.chain.length ? _placeOf(e.chain, view.actions) : "";
  const playTip = scenarioId ? `Play from here, up to here or only this step, or pause before it — Shift+click another number: the steps between` : "";
  // A row in a Switch block keeps its place as the tooltip; aria-label says what a click does.
  const indexTitle = place || playTip;
  const indexAttrs = (indexTitle ? ` title="${escHtml(indexTitle)}"` : "")
    + (scenarioId ? ` role="button" tabindex="0" aria-haspopup="menu" aria-label="Play action ${escHtml(no)}…"` : "");
  li.innerHTML = `
    <span class="index"${indexAttrs}>${escHtml(no)}.</span>
    <span class="type">${getActionIcon(a.type)}${escHtml(a.type)}${toggleHtml}</span>
    <span class="value" title="${a.label ? `${escHtml(a.label)}&#10;` : ""}${escHtml(value)}${escHtml(delayText)}">
      <span class="value-main">${warnHtml}${secretHtml}${clickThroughHtml}${escHtml(mainText)}${escHtml(delayText)}</span>
      ${subHtml}
    </span>
  `;

  if (hasToggle) {
    _onActivate(li.querySelector(".sw-toggle"), () => _toggleCollapsed(i));
    // Bigger target: a click anywhere on "🔀 SWITCH ▾" / "❓ CONDITION ▾" collapses too.
    const typeCell = li.querySelector(".type");
    typeCell.classList.add("sw-type-toggle");
    typeCell.title = isBlockSwitch ? "Collapse / expand the Switch" : "Collapse / expand what this Condition guards";
    typeCell.addEventListener("click", (ev) => { ev.stopPropagation(); _toggleCollapsed(i); });
  }

  li.addEventListener("dragstart", (dragEvent) => {
    ui.dragFromIndex = Number(li.dataset.index);
    ui._actionDragActive = true;
    ui._actionDropped = false;
    _dragAnchorKey = null;
    li.classList.add("dragging");
    dragEvent.dataTransfer.effectAllowed = "move";
    // Chrome ends a drag at once when dragstart moves the dragged row out from
    // under the pointer. Showing the "move out of …" drop zones inserts rows
    // above every row that comes after a Switch / If block — the last action of
    // a list scrolled to the bottom most of all — so the zones come in once
    // dragstart has returned, with the list scrolled to keep the dragged row
    // where it was.
    setTimeout(() => {
      if (!ui._actionDragActive || !li.isConnected) return;
      const before = li.getBoundingClientRect().top;
      actionsEl.classList.add("sw-dragging");
      actionsEl.scrollTop += li.getBoundingClientRect().top - before;
      // The row's own "move out of …" zones sit right below it; at the bottom
      // of the list that is past the visible area, so scroll just enough to
      // show them.
      let lastZone = null;
      for (let n = li.nextElementSibling; n && n.classList.contains("sw-outside"); n = n.nextElementSibling) {
        if (n.getClientRects().length) lastZone = n;
      }
      if (lastZone) {
        const over = lastZone.getBoundingClientRect().bottom - actionsEl.getBoundingClientRect().bottom;
        if (over > 0) actionsEl.scrollTop += over + 2;
      }
    }, 0);
  });
  li.addEventListener("dragend", () => {
    ui._actionDragActive = false;
    _dragAnchorKey = null;
    li.classList.remove("dragging");
    actionsEl.classList.remove("sw-dragging");
    actionsEl.querySelectorAll(".drop-target").forEach(el => el.classList.remove("drop-target"));
    // Released outside the list (e.g. just below its last row), or under a case
    // that refuses it: no drop fired, so nothing was saved — put the rows back
    // instead of leaving the row where the last dragover moved it.
    if (!ui._actionDropped) {
      if (li.classList.contains("drop-denied")) _deniedToast();
      previewActions();
    }
    document.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
  });

  const btnRow = document.createElement("div");
  btnRow.className = "btn-row";

  const actionLabel = a.label ? `"${a.label}"` : `${a.type} ${no}`;

  const toggleBtn = document.createElement("button");
  const toggleVerb = a.disabled ? "Enable" : "Disable";
  toggleBtn.textContent = toggleVerb;
  toggleBtn.className = "secondary";
  // A block Switch / Condition switches the actions under it too (toggleDisabled
  // in shared/switch-blocks.js); each of those can still be switched on its own.
  let nested;
  if (isBlockSwitch) nested = Math.max(0, e.block.end - i);
  else if (isCondBlock) nested = condRange.end - condRange.start + 1;
  else nested = 0;
  const nestedText = nested ? ` and the ${nested} action${nested === 1 ? "" : "s"} under it` : "";
  toggleBtn.setAttribute("aria-label", `${toggleVerb} action ${no}: ${actionLabel}${nestedText}`);
  if (nested) toggleBtn.title = `${toggleVerb} this ${a.type === "switch" ? "Switch" : "Condition"}${nestedText} — each can still be switched on its own`;
  toggleBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage(
      { type: "TOGGLE_ACTION_DISABLED", scenarioId, index: i },
      (res) => {
        previewActions(); updateUndoRedoState();
        if (res?.success && res.children > 0) {
          const n = res.children;
          showToast(`${res.disabled ? "Disabled" : "Enabled"} ${actionLabel} and the ${n} action${n === 1 ? "" : "s"} under it`, "info");
        }
      }
    );
  });

  const editBtn = document.createElement("button");
  editBtn.textContent = "Edit";
  editBtn.className = "secondary";
  editBtn.setAttribute("aria-label", `Edit action ${no}: ${actionLabel}`);
  editBtn.addEventListener("click", () => startEdit(i, a));

  const delBtn = document.createElement("button");
  delBtn.textContent = "Delete";
  delBtn.className = "danger";
  delBtn.setAttribute("aria-label", `Delete action ${no}: ${actionLabel}`);
  delBtn.addEventListener("click", () => {
    // A block Switch's actions stay where they are and become regular actions.
    const inBlock = isBlockSwitch ? e.block.end - i : 0;
    const msg = inBlock > 0
      ? `Delete this Switch? The ${inBlock} action${inBlock === 1 ? "" : "s"} in its block stay and become regular actions.`
      : "Delete this action?";
    showConfirm(msg, () => {
      const follow = followListEdit(scenarioId, { removed: i });
      clearInsertPoint();
      chrome.runtime.sendMessage(
        { type: "REMOVE_ACTION", scenarioId, index: i },
        (res) => { if (res?.success) follow(); previewActions(); updateUndoRedoState(); }
      );
    }, { title: isBlockSwitch ? 'Delete Switch' : 'Delete Action', danger: true });
  });

  const copyBtn = document.createElement("button");
  copyBtn.textContent = "Copy";
  copyBtn.className = "secondary";
  copyBtn.setAttribute("aria-label", `Copy action ${no}: ${actionLabel}${nestedText}`);
  copyBtn.addEventListener("click", () => {
    // A Switch takes its block, a Condition what it guards: the clipboard is a unit.
    ui.actionClipboard = actionUnit(view?.actions || [a], view ? i : 0);
    const n = ui.actionClipboard.length - 1;
    showToast(n
      ? `Copied the ${a.type === "switch" ? "Switch" : "Condition"} and the ${n} action${n === 1 ? "" : "s"} ${a.type === "switch" ? "in its block" : "it guards"}`
      : "Action copied", "success");
    previewActions();
  });

  btnRow.appendChild(toggleBtn);
  btnRow.appendChild(copyBtn);
  btnRow.appendChild(editBtn);
  btnRow.appendChild(delBtn);
  li.appendChild(btnRow);
  li.appendChild(_gapBtn(li, `Insert an action below action ${no}`));
  // ✂ beside that +: split the case between this action and the next.
  const splitBtn = view ? _splitBtn(i + 1, scenarioId) : null;
  if (splitBtn) li.appendChild(splitBtn);
  return li;
}

/** Render the action rows, case headers and "out of the block" drop zones. */
function _renderActionRows(actions, scenarioId) {
  const layout = swCtx.layout;
  const blocksOn = anyBlocks(actions);
  // Switch blocks and Conditions collapse and indent; only Switch blocks have cases.
  const structOn = blocksOn || anyConditions(actions);
  _previewCollapsed = structOn ? _loadCollapsed(scenarioId) : new Set();
  _previewCaseCollapsed = blocksOn ? _loadCaseCollapsed(scenarioId) : new Set();
  const widest = Math.max(String(actions.length).length, 2);
  actionsEl.style.setProperty("--idx-w", `${Math.max(18, widest * 6 + 4)}px`);
  const view = { layout, actions };

  actions.forEach((a, i) => {
    if (a == null) return;
    const e = layout[i];
    if (e?.caseStart) {
      actionsEl.appendChild(_caseHeadLi(e.caseStart.switchIdx, e.caseStart.caseIdx, actions, layout, false));
    }
    actionsEl.appendChild(createActionListItem(a, i, scenarioId, view));
    if (!structOn || !e) return;
    // Blocks and Conditions ending on this row, innermost (latest start) first:
    // a block's empty cases, then each one's "move out" drop zone.
    const ending = [...e.blockLast];
    if (e.block && e.block.end === i) ending.push(i);
    const condEnding = [];
    (swCtx.condLayout || []).forEach((cl, c) => {
      if (cl.range && cl.range.end >= cl.range.start && cl.range.end === i) condEnding.push(c);
    });
    [...ending.map(s => ({ s })), ...condEnding.map(c => ({ c }))]
      .sort((x, y) => (y.s ?? y.c) - (x.s ?? x.c))
      .forEach(({ s, c }) => {
        if (c != null) { actionsEl.appendChild(_condOutsideLi(c, layout)); return; }
        layout[s].block.cases.forEach((cc) => {
          if (!cc.isBlock) actionsEl.appendChild(_otherCaseLi(s, cc.caseIdx, actions, layout));
          else if (cc.start == null) actionsEl.appendChild(_caseHeadLi(s, cc.caseIdx, actions, layout, true));
        });
        if (!_switchInForm(s, scenarioId)) actionsEl.appendChild(_addCaseLi(s, layout, scenarioId));
        actionsEl.appendChild(_outsideLi(s, layout));
      });
  });
  if (structOn) _applyCollapsed();
}

/** Scroll the list — not the page — to action `i` and flash it. */
export function revealAction(i) {
  const li = Number.isInteger(i) ? actionsEl.querySelector(`li.action[data-index="${i}"]`) : null;
  if (!li || !li.getClientRects().length) return;
  const row = li.getBoundingClientRect();
  const box = actionsEl.getBoundingClientRect();
  if (row.top < box.top) actionsEl.scrollTop += row.top - box.top - 4;
  else if (row.bottom > box.bottom) actionsEl.scrollTop += row.bottom - box.bottom + 4;
  li.classList.add("sw-flash");
  li.addEventListener("animationend", () => li.classList.remove("sw-flash"), { once: true });
}

/** The "📋 Paste" row under the list, when something was copied. */
function _appendPasteRow() {
  const clip = ui.actionClipboard;
  if (!clip?.length) return;
  const head = clip[0];
  const more = clip.length - 1;
  const pasteLi = document.createElement("li");
  pasteLi.className = "action-navigate action-paste-li";
  const pasteBtn = document.createElement("button");
  pasteBtn.textContent = `📋 Paste: ${head.type}${head.label ? ` (${head.label})` : ""}${more ? ` + ${more} action${more === 1 ? "" : "s"}` : ""}`;
  pasteBtn.className = "secondary action-paste-btn";
  // At the insertion point, when one is picked — and the next paste goes after this one.
  pasteBtn.addEventListener("click", () => { const anchor = insertAnchor(); _paste(anchor, !!anchor); });
  const clearClipboardBtn = document.createElement("button");
  clearClipboardBtn.textContent = "✕";
  clearClipboardBtn.className = "secondary action-paste-btn";
  clearClipboardBtn.title = "Clear clipboard";
  clearClipboardBtn.style.opacity = "0.65";
  clearClipboardBtn.addEventListener("click", () => { ui.actionClipboard = null; previewActions(); });
  pasteLi.appendChild(pasteBtn);
  pasteLi.appendChild(clearClipboardBtn);
  actionsEl.appendChild(pasteLi);
}

/** `onRendered`: run once this call's rows are in — not when a later call overtakes it. */
export function previewActions(onRendered) {
  const scenarioId = scenarioList.value || null;
  const savedScroll = actionsEl.scrollTop;
  // Increment before the async call; if another call starts before this response
  // arrives, currentRequestId will be stale and we discard the late response.
  const currentRequestId = ++ui.previewRequestId;

  // The rows shown stay until the new ones are in: emptied to "Loading…" meanwhile, the
  // list shrank the popup and grew it back on every Disable, Copy or Delete.
  if (!actionsEl.querySelector("li.action")) actionsEl.innerHTML = '<li class="action-loading">Loading…</li>';

  chrome.runtime.sendMessage(
    { type: "GET_PREVIEW_ACTIONS", scenarioId },
    (res) => {
      if (currentRequestId !== ui.previewRequestId) return;

      actionsEl.innerHTML = "";
      setSwitchContext(scenarioId, res?.actions || []);
      // An insertion point is a place in one list.
      fitInsertPoint(scenarioId, swCtx.actions.length);

      if (!res?.actions?.length) {
        actionsEl.innerHTML = `<li class="empty">No actions recorded — use the Add Manual Action card below to add one</li>`;
        // An empty scenario takes a paste too: it is the quickest way to start one.
        _appendPasteRow();
        renderInsertPoint();
        if (actionCount) actionCount.style.display = "none";
        updateUndoRedoState();
        onRendered?.();
        return;
      }

      _renderActionRows(res.actions, scenarioId);
      _appendPasteRow();
      renderInsertPoint();

      const count = res.actions?.length || 0;
      if (actionCount) {
        actionCount.textContent = count;
        actionCount.style.display = count > 0 ? "inline-block" : "none";
      }

      actionsEl.scrollTop = savedScroll;
      updateUndoRedoState();
      onRendered?.();
    }
  );
}

/**
 * While dragging, show the dragged row where it would land: indented and
 * coloured for the Switch case / If it would join (worked out by planDrop, so
 * it matches what the drop does), and the "move out" zone or case header it
 * sits under highlighted.
 */
let _dragAnchorKey = null;

/** Indent and colour row `el` as action `at` of `list` sits: its Switch cases and Conditions. */
export function applyPlacement(el, list, at) {
  const lay  = getSwitchLayout(list);
  const e    = lay[at];
  const conds = getConditionLayout(list, lay)[at]?.conds || [];
  // The innermost structure (the later-starting one) gives the colour.
  const innerCond = conds.length ? conds[conds.length - 1] : -1;
  const innerSw = e?.chain?.length ? e.chain[e.chain.length - 1].switchIdx : -1;
  el.classList.remove("sw-in-block");
  el.style.removeProperty("--sw-depth");
  el.style.removeProperty("--sw-color");
  if (e) _applyBlockStyle(el, e.depth + conds.length, innerCond > innerSw ? "cond" : e.color);
}

/** 'Switch 6 › case "admin" › If 8': the cases and Conditions action `at` of `list` is in. */
export function placeText(list, at) {
  const lay = getSwitchLayout(list);
  const parts = (lay[at]?.chain || []).map((c) => ({ at: c.switchIdx, text: _placeOf([c], list) }));
  for (const c of getConditionLayout(list, lay)[at]?.conds || []) parts.push({ at: c, text: `If ${c + 1}` });
  return parts.sort((x, y) => x.at - y.at).map((p) => p.text).join(" › ");
}

function _previewDropPlacement(dragging) {
  if (ui.dragFromIndex == null) return;
  const anchor = _dropAnchor(dragging);
  const key = JSON.stringify(anchor);
  if (key === _dragAnchorKey) return;
  _dragAnchorKey = key;

  const plan = planDrop(swCtx.actions, ui.dragFromIndex, anchor);
  const list = plan ? plan.actions : swCtx.actions;
  const at   = plan ? plan.newOrder.indexOf(ui.dragFromIndex) : ui.dragFromIndex;
  applyPlacement(dragging, list, at);

  actionsEl.querySelectorAll(".drop-target, .drop-denied").forEach(el => el.classList.remove("drop-target", "drop-denied"));
  const prev = dragging.previousElementSibling;
  if (anchor.kind === "denied") {
    // Under a case that runs another scenario: red, and the "no drop" cursor (dragover).
    dragging.classList.add("drop-denied");
    prev?.classList.add("drop-denied");
  } else if (prev && (prev.classList.contains("sw-outside") || prev.classList.contains("sw-case-head"))) {
    prev.classList.add("drop-target");
  }
}

const _deniedToast = () => showToast("This case runs another scenario — drop the action somewhere else", "info");

/**
 * Where the dragged row landed, from the visible row right above it — see
 * planDrop in shared/switch-blocks.js for what each kind means.
 */
function _dropAnchor(dragging) {
  let prev = dragging.previousElementSibling;
  while (prev && (prev.getClientRects().length === 0 || prev.classList.contains("action-paste-li")
    || prev.classList.contains("action-loading") || prev.classList.contains("action-ghost"))) {
    prev = prev.previousElementSibling;
  }
  return anchorOf(prev);
}

/**
 * What putting an action right after `prev` — a row, a case header, a "move
 * out" zone; null: the top — means to planDrop. The insertion point uses it too.
 */
export function anchorOf(prev) {
  if (!prev) return { kind: "top" };
  // planDrop knows no "denied": the drop is refused.
  if (prev.classList.contains("sw-case-other")) return { kind: "denied", switchIdx: Number(prev.dataset.switch), caseIdx: Number(prev.dataset.case) };
  if (prev.classList.contains("sw-case-head")) {
    return { kind: "caseHead", switchIdx: Number(prev.dataset.switch), caseIdx: Number(prev.dataset.case) };
  }
  if (prev.classList.contains("cond-outside")) return { kind: "outsideCond", condIdx: Number(prev.dataset.cond) };
  if (prev.classList.contains("sw-outside")) return { kind: "outside", switchIdx: Number(prev.dataset.switch) };
  const j = Number(prev.dataset.index);
  if (!Number.isInteger(j)) return { kind: "top" };
  if (swCtx.layout[j]?.block && _previewCollapsed.has(j)) return { kind: "afterCollapsed", switchIdx: j };
  if (swCtx.condLayout?.[j]?.range && _previewCollapsed.has(j)) return { kind: "afterCollapsedCond", condIdx: j };
  return { kind: "after", index: j };
}

function updateActionOrderFromDOM() {
  const scenarioId = scenarioList.value || null;
  const dragging = actionsEl.querySelector("li.dragging");
  // Read the anchor while the "move out of …" drop zones are still shown:
  // _dropAnchor skips hidden rows, so once sw-dragging is gone a drop on one of
  // those zones read as a drop after the block's last action.
  const anchor = dragging ? _dropAnchor(dragging) : null;
  actionsEl.classList.remove("sw-dragging");
  if (!dragging || ui.dragFromIndex == null || swCtx.scenarioId !== scenarioId) { previewActions(); return; }

  // A dragged Switch / Condition takes its block along, and where a row lands
  // decides which case and which Conditions it joins — worked out by planDrop.
  const plan = planDrop(swCtx.actions, ui.dragFromIndex, anchor);
  if (!plan) {
    if (anchor?.kind === "denied") _deniedToast();
    previewActions();
    return;
  }

  const follow = followListEdit(scenarioId, { order: plan.newOrder, move: plan.move });
  clearInsertPoint();
  chrome.runtime.sendMessage(
    {
      type: "REORDER_ACTIONS",
      scenarioId,
      newOrder: plan.newOrder,
      move: plan.move,
    },
    (res) => {
      if (res?.success) follow();
      // Refresh preview to update STT immediately after reorder
      previewActions();
      updateUndoRedoState();
    }
  );
}

export function initPreview() {
  document.getElementById("conditionRunTo")?.addEventListener("change", (e) => {
    if (conditionSkipCount) conditionSkipCount.value = e.target.value;
    renderConditionRunTo();
    debouncedSaveDraft?.();
  });
  actionsEl.addEventListener("dragover", (e) => {
    e.preventDefault();

    const dragging = document.querySelector(".dragging");
    if (!dragging) return;

    const afterElement = getDragAfterElement(actionsEl, e.clientY);

    // Move only when the spot changes: every move re-lays the list out.
    const moved = afterElement == null
      ? dragging !== actionsEl.lastElementChild && (actionsEl.appendChild(dragging), true)
      : dragging.nextElementSibling !== afterElement && (actionsEl.insertBefore(dragging, afterElement), true);
    if (moved || _dragAnchorKey == null) _previewDropPlacement(dragging);
    if (e.dataTransfer) e.dataTransfer.dropEffect = dragging.classList.contains("drop-denied") ? "none" : "move";
  });
  actionsEl.addEventListener("drop", (e) => {
    e.preventDefault();
    ui._actionDropped = true;
    updateActionOrderFromDOM();
  });
  // Drag & drop for runListDisplay
  runListDisplay.addEventListener("dragover", (e) => {
    e.preventDefault();
    const dragging = runListDisplay.querySelector(".dragging");
    if (!dragging) return;
    const after = getDragAfterElement(runListDisplay, e.clientY);
    runListDisplay.querySelectorAll(".drag-over").forEach(el => el.classList.remove("drag-over"));
    if (after == null) runListDisplay.appendChild(dragging);
    else { after.classList.add("drag-over"); runListDisplay.insertBefore(dragging, after); }
  });
  runListDisplay.addEventListener("drop", () => {
    runListDisplay.querySelectorAll(".drag-over").forEach(el => el.classList.remove("drag-over"));
    const newOrder = [...runListDisplay.querySelectorAll("li[data-index]")].map(li => Number(li.dataset.index));
    ui.runList = newOrder.map(i => ui.runList[i]);
    updateRunListDisplay();
  });
  preview.addEventListener('click', previewActions);
}
