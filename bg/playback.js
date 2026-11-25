/**
 * playback.js — playing scenarios: playActionsOnTab (the loop over the actions),
 * single runs, resume from a checkpoint, sequences, CSV runs.
 *
 * Each action type is a step in bg/playback/steps/; the keep-alive is
 * bg/playback/keepalive.js, a failed action's prompt bg/playback/failure-prompt.js.
 */

import { state, persistCsvState, clearCsvState } from './state.js';
import { getScenarios, getVariables } from './storage.js';
import { updateBadge } from './badge.js';
import { sendCompletionNotification, sendAlertNotification } from './notify.js';
import { resolveRandomVars, interpolateAction } from './interpolate.js';
import { getActiveTabId, getTabUrl } from './tabs.js';
// The steps load bg/screenshot.js, whose listeners have always registered at this point.
import { STEPS, runOnPage, STOP } from './playback/steps/index.js';
import { moveRunTo } from './playback/steps/switch-tab.js';
import { ssWrite, ssClear, csvResultWrite, csvResultClear, csvResultReadAll } from './idb-screenshots.js';
import { beginDbGuard, endDbGuard } from './dbguard.js';
import { anyBlocks, getSwitchLayout, hasBlock, blockEnd, continueIndex, resumeSegments } from '../shared/switch-blocks.js';
import { normalizeVarName, normalizeVarRef, selectorStrings, writtenVarNames } from '../shared/var-name.js';
import { pickStrings } from '../shared/dropdown-pick.js';
import { CHILD_COND_KEYS } from '../shared/child-cond.js';
import { failCountsText, partSpan, runVerdict, tallyText, tallyVerdicts, verdictLabel } from '../shared/verdict.js';
import { LAST_RUN_KEY, LAST_RUN_SHOT_KEY, RUN_HISTORY_KEY } from '../shared/storage-keys.js';
import { historyEntry, pushHistory } from '../shared/run-history.js';
import { captureFailureShot } from './screenshot/capture-tab.js';
import { withRunPanelHidden } from './run-panel.js';
import { isAnyPlaybackActive, runClaimed, runPause } from './run-state.js';
import { startKeepalive, stopKeepalive } from './playback/keepalive.js';
import { pauseBefore } from './playback/breakpoints.js';
import { notifyActionFailed, onActionFailed, recordFailure, FAIL_RETRY, FAIL_STOP } from './playback/failure-prompt.js';
import { closeOpenSessions } from './cdp/session.js';
import { holdRunSession, releaseRunSession } from './cdp/run-session.js';
import { runAsText } from '../shared/run-as.js';

/* ── Concurrency Guard ──────────────────────────────────────────────────────── */

function _notifyAlreadyRunning() {
  chrome.runtime.sendMessage({ type: 'PLAYBACK_ALREADY_RUNNING' }).catch(() => {});
  sendAlertNotification('⚠ Already Running', 'Playback is already running — stop it first', 'already_running');
}

/* ── Recording ⇄ Playback mutual exclusion ──────────────────────────────────────
 * Recording and playback drive the same tab, and the recorder cannot tell a
 * synthesized event from a human one. Whichever mode started first wins; the
 * second request is refused rather than queued, because the two cannot be
 * interleaved without corrupting the scenario being recorded.
 *
 * Both refusals notify as well as return, because most callers cannot surface a
 * rejection themselves: the popup closes its own window right after dispatching,
 * the hotkey path in content.js sends without a callback, and scheduled playback
 * fires from an alarm with no response channel at all.
 * ────────────────────────────────────────────────────────────────────────────── */

/**
 * Refuse to start playback while a recording is in progress. Called from every
 * playback entry point, not just the message router, so the scheduled-alarm path
 * is covered too.
 *
 * @returns {boolean} true if the request was refused — the caller must return.
 */
export function refuseIfRecording() {
  if (!state.recording) return false;
  chrome.runtime.sendMessage({ type: 'PLAYBACK_BLOCKED_RECORDING' }).catch(() => {});
  sendAlertNotification(
    '⚠ Recording Active',
    'Cannot start playback while recording — stop recording first',
    'blocked_recording',
  );
  return true;
}

/**
 * Refuse to start recording while any playback is running — the mirror of
 * refuseIfRecording(). Lives in this module because it owns the playback-active
 * state; the START_RECORD handler calls it.
 *
 * @returns {boolean} true if the request was refused — the caller must return.
 */
export function refuseRecordingIfPlaying() {
  if (!isAnyPlaybackActive()) return false;
  chrome.runtime.sendMessage({ type: 'RECORD_BLOCKED_PLAYBACK' }).catch(() => {});
  sendAlertNotification(
    '⚠ Playback Active',
    'Cannot start recording while playback is running — stop it first',
    'blocked_playback',
  );
  return true;
}

/** " — 2 checks failed · 1 step broken", or nothing at all for a clean run. */
function _failCounts(verdict) {
  const counts = failCountsText(verdict);
  return counts ? ` — ${counts}` : '';
}

/**
 * How a run came out (shared/verdict.js), kept for the badge until the next run
 * (state.runVerdict); the caller's updateBadge shows it.
 */
function _endVerdict(failures, completed) {
  const verdict = { ...runVerdict(failures, { completed }), checks: _checksRun };
  state.runVerdict = verdict.status === 'passed' ? null : verdict.status;
  return verdict;
}

/**
 * The verdict as the run's last notification: in the title, and the counts after
 * `done`. A failed or broken run goes out as an alert, so muting completion
 * notices never silences a failure — the per-action alerts would be the only
 * sign, and CSV runs raise none of those.
 */
function _notifyVerdict(name, verdict, done) {
  const send = verdict.status === 'failed' || verdict.status === 'broken' ? sendAlertNotification : sendCompletionNotification;
  const unchecked = verdict.status === 'passed' && verdict.checks === 0 ? ' — no Assert ran, so nothing was checked' : '';
  return send(`${verdictLabel(verdict.status, verdict)} — ${name}`, `${done}${_failCounts(verdict)}${unchecked}`);
}

/**
 * What a Play or Resume's first failure keeps for its bug report: the tab's URL,
 * when, the loop, and the steps run so far in that loop (`evidence.trace`, indices
 * of the scenario played). The tab as the failure left it goes to `evidence.shot`
 * (null when it cannot be taken), saved with the run as lastRunShot.
 */
async function _evidence(tabId, evidence) {
  const url = await getTabUrl(tabId);
  // The page as the action left it, without the run panel over it.
  evidence.shot = await withRunPanelHidden(tabId, () => captureFailureShot(tabId));
  return { url, at: Date.now(), loop: evidence.loop, trace: [...evidence.trace] };
}

// A run keeps this many 🩹 notes (bg/playback/steps → noteLocator), one a step.
const NOTES_MAX = 20;

/**
 * How a run keeps its 🩹 notes (`notes`; null keeps none) for the steps of
 * `scenarioId` (a scenario a Switch went into; none: the one played): one note a
 * step, the first seen — a loop or a retry plays it again.
 */
function _locatorNoter(notes, scenarioId) {
  return (i, action, locator) => {
    if (!notes || notes.length >= NOTES_MAX) return;
    if (notes.some((n) => n.index === i + 1 && n.scenarioId === scenarioId)) return;
    notes.push({ index: i + 1, type: action.type, label: action.label || '', ...(scenarioId ? { scenarioId } : {}), locator });
  };
}

/** Add `step` to the trace unless it is the last one there (a retry). */
function _traceStep(trace, step) {
  const last = trace.at(-1);
  if (typeof step === 'number' ? last !== step : last?.scenarioId !== step.scenarioId || last.i !== step.i) trace.push(step);
}

/* ── Screenshot settings cache ──────────────────────────────────────────────── */

// Cached per playback run so repeated screenshot actions don't each issue a
// storage read.  Reset at the start of each public entry point.
let _ssSettings = null;

// Asserts played in the current Play, Resume or Sequence, Switch cases and other
// scenarios included: a run that played none checked nothing (_endVerdict).
// Runs never overlap (runClaimed), so one counter, reset by each entry point.
let _checksRun = 0;

async function _getSsSettings() {
  if (!_ssSettings) {
    _ssSettings = await new Promise(r => chrome.storage.sync.get(['screenshotSaveMode', 'screenshotPrefix'], r));
  }
  return _ssSettings;
}

/* ── Playback Core ──────────────────────────────────────────────────────────── */

/**
 * The checkpoint the popup offers to resume from (startPlaybackFromCheckpoint).
 * Inside another scenario a Switch went into, actionIndex stays on that Switch
 * and `nested` says where in the other scenario(s) the run is.
 */
function _saveCheckpoint(frames, tabId) {
  if (!state.playback.scenarioId) return;
  const [root, ...nested] = frames;
  chrome.storage.local.set({
    playbackCheckpoint: {
      scenarioId: state.playback.scenarioId,
      actionIndex: root.actionIndex, tabId,
      timestamp: Date.now(),
      ...(nested.length ? { nested: nested.map((f) => ({ ...f })) } : {}),
    },
  });
}

/**
 * How a run records its failures. `fail` pauses on the in-page prompt: each call
 * site steps i back on FAIL_RETRY and stops the run on FAIL_STOP; FAIL_SKIP falls
 * through to the action's usual tail. `recordFail` records one the run goes on
 * past without asking (a false Assert). A Play or Resume's first failure carries
 * its bug report's facts (_evidence), taken before a prompt shows, and `nested`
 * when it is a step of another scenario a Switch plays (its index is that one's).
 * A step of another scenario (`scenarioId`) says which, every time: its index is
 * that scenario's, and without it the popup told it on the step of that number
 * of the scenario that was played.
 */
function _failureRecorders(tabOf, actions, failedActions, { evidence, scenarioId }) {
  // tabOf(): the tab the run plays on now — a ↗ Switch tab step moves it (steps/switch-tab.js).
  const firstFacts = async () => (evidence && !failedActions?.length
    ? { ...(await _evidence(tabOf(), evidence)), ...(scenarioId ? { nested: true } : {}) }
    : {});
  const where = async () => (scenarioId
    ? { scenarioId, scenarioName: (await getScenarios())[scenarioId]?.name || scenarioId }
    : {});
  return {
    fail: async (i, action, reason, record) =>
      onActionFailed({ tabId: tabOf(), i, actions, action, reason, failedActions, record, facts: { ...(await where()), ...(await firstFacts()) } }),
    recordFail: async (i, action, reason, facts) =>
      recordFailure({ i, action, reason, failedActions, facts: { ...facts, ...(await where()), ...(await firstFacts()) } }),
  };
}

/**
 * The run's tabs while `playActionsOnTab` plays (`tabRef`, steps/switch-tab.js): the tab
 * it is on closing ends the run (`ctx.tabClosed`) — unless a ↗ step went there and the
 * page closed it (a sign-in popup, done): then back to the tab that opened it. The call
 * that started the run's tab (`own`) also keeps the tabs the run's tabs open, for ↗.
 * Returns what stops watching.
 */
function _watchRunTabs(tabRef, ctx, own) {
  const onRemoved = (removedTabId) => {
    if (removedTabId !== tabRef.id) {
      const k = tabRef.stack.indexOf(removedTabId);
      if (k >= 0) tabRef.stack.splice(k, 1);
      return;
    }
    if (tabRef.stack.length) {
      tabRef.closedBack++;
      moveRunTo(tabRef, tabRef.stack.pop());
      return;
    }
    ctx.tabClosed = true;
    state.playback.active = false;
  };
  const onCreated = (t) => { if (t?.openerTabId != null) tabRef.opened.push({ id: t.id, opener: t.openerTabId }); };
  chrome.tabs.onRemoved.addListener(onRemoved);
  if (own) chrome.tabs.onCreated.addListener(onCreated);
  return () => {
    chrome.tabs.onRemoved.removeListener(onRemoved);
    if (own) chrome.tabs.onCreated.removeListener(onCreated);
  };
}

/**
 * Play `actions` from `startFromIndex`. `endAtIndex` (0-based, inclusive) stops
 * the run early — a Switch block case plays only its own range this way, then
 * the caller moves on to the block's continueAt (see shared/switch-blocks.js).
 * `strict`: "Click through" is off for the scenario the actions belong to
 * (scenario.clickThrough === false) — see steps/click-through.js.
 * `screenshotNames`: a CSV row's { varName: Filename } of its Screenshot →
 * Variable steps, the names their images get in the ZIP export.
 * `evidence`: a Play or Resume's { trace, loop, shot } — see _evidence.
 * `notes`: a Play or Resume's 🩹 notes — the steps whose other locators did not
 * agree on their element (content.js _locatorNote), for the Last run card.
 * `tab`: the run's tab as a Switch case played one level up has it (steps/switch-tab.js):
 * { id, stack, opened, used, closedBack } — `id` moves with a ↗ Switch tab step, and
 * the levels share it. None: this call starts it on `tabId`.
 * `pause`: a run somebody started by hand (Play, Resume, a part) waits before the
 * steps set to pause, and after a ⤼ Step (playback/breakpoints.js).
 */
export async function playActionsOnTab(tabId, actions, {
  vars = null, screenshotsResult = null, forceAutoSave = false, skipDownload = false,
  startFromIndex = 0, failedActions = null, depth = 0, endAtIndex = null, frames = null, strict = false,
  screenshotNames = null, evidence = null, notes = null, tab = null, pause = false,
} = {}) {
  if (depth > 10) {
    console.error('[PLAYBACK] Max switch/nested-scenario depth (10) exceeded — aborting branch');
    notifyActionFailed(startFromIndex, null, 'Max nested scenario depth exceeded (possible infinite loop in switch)');
    return vars || {};
  }

  const resolvedVars = resolveRandomVars(vars !== null ? vars : await getVariables());
  const tabRef = tab || { id: tabId, stack: [], opened: [], used: new Set(), closedBack: 0 };
  // The tab the run plays on, for its panel there (bg/run-panel.js).
  state.playback.tabId = tabRef.id;
  // ⏸ Pause on the panel and Now Playing: only a run that waits (playback/breakpoints.js).
  if (pause) state.playback.canPause = true;

  // Where the run is, for the checkpoint: the scenario it started from, then each
  // other scenario a Switch case went into, innermost last. A block case plays
  // in its own scenario, so it shares its caller's frames.
  const _frames = frames || [{ actionIndex: startFromIndex }];
  const _frame = _frames[_frames.length - 1];

  // The run, as every step sees it (bg/playback/steps/). tabClosed and selfJumps
  // (Switch → "this scenario" hops taken in this run) change as it goes.
  const ctx = {
    tab: tabRef, actions, resolvedVars, screenshotsResult, screenshotNames, forceAutoSave, skipDownload,
    tabClosed: false, selfJumps: 0, strict,
  };
  // The tab the steps play on now: a ↗ Switch tab step moves it.
  Object.defineProperty(ctx, 'tabId', { get: () => tabRef.id, enumerable: true });
  const _unwatchTabs = _watchRunTabs(tabRef, ctx, !tab);

  // Only scenarios that use Switch blocks pay for the layout; without one every
  // Switch and Condition step takes exactly its old path.
  const _layout = anyBlocks(actions) ? getSwitchLayout(actions) : null;
  const _last = endAtIndex == null
    ? actions.length - 1
    : Math.min(endAtIndex, actions.length - 1);

  // The other scenario these actions are of, if a Switch went into one; a block
  // case shares its scenario's frames.
  const _otherId = _frames.findLast((f) => f.scenarioId)?.scenarioId;
  const { fail, recordFail } = _failureRecorders(() => tabRef.id, actions, failedActions, { evidence, scenarioId: _otherId });

  // Sticky fallback resolution: if the content script resolved a {fallback:...}
  // variable, persist the winning value into resolvedVars so every subsequent
  // action in this run uses the same value (not A→B→C again from scratch).
  const _stickFallbacks = (result) => {
    if (!result?.resolvedFallbacks || typeof result.resolvedFallbacks !== 'object') return;
    for (const [spec, resolvedVal] of Object.entries(result.resolvedFallbacks)) {
      for (const varName of Object.keys(resolvedVars)) {
        if (resolvedVars[varName] === spec) resolvedVars[varName] = resolvedVal;
      }
    }
  };

  Object.assign(ctx, {
    layout: _layout, fail, recordFail, stickFallbacks: _stickFallbacks, getSsSettings: _getSsSettings, noteLocator: _locatorNoter(notes, _otherId),
    // A Switch case played as a run of its own, one level deeper. It shares this
    // run's screenshots (and their names), save options and failure list; its
    // variables are a copy.
    // `other`: the case plays another scenario — { scenarioId } for a new
    // checkpoint frame, and its own "Click through" (`strict`), which then applies.
    playNested: (acts, nestedVars, start, end, other = null) => playActionsOnTab(tabRef.id, acts, {
      vars: nestedVars, screenshotsResult, screenshotNames, forceAutoSave, skipDownload, startFromIndex: start,
      failedActions, depth: depth + 1, endAtIndex: end, strict: other ? other.strict : strict,
      frames: other ? [..._frames, { scenarioId: other.scenarioId, actionIndex: start, endAtIndex: end }] : _frames,
      evidence, notes, tab: tabRef, pause,
    }),
  });

  try {
    for (let i = startFromIndex; i <= _last; i++) {
      if (!state.playback.active || ctx.tabClosed) break;

      state.playback.actionIndex = i;
      updateBadge();

      // ⏸ Before the checkpoint: while it waits that is the step before, so a Resume starts (and waits) here.
      if (pause && !actions[i]?.disabled && await pauseBefore(_otherId || state.playback.scenarioId, i, actions)) break;

      // Persist a checkpoint after every action so the popup can offer resume
      // if the tab reloads mid-playback (e.g. from a navigate action).
      _frame.actionIndex = i;
      _saveCheckpoint(_frames, tabRef.id);

      try {
        const action = interpolateAction(actions[i], resolvedVars);
        if (action.disabled) {
          // A disabled block Switch takes its block with it; a disabled Switch
          // without one still lets playback run on into the next action as before.
          if (_layout && hasBlock(action)) i = blockEnd(actions, i);
          continue;
        }
        // Once per step: Retry plays the same step again. A step of another
        // scenario a Switch went into: { scenarioId, i, depth } (Switches deep).
        if (evidence) _traceStep(evidence.trace, _otherId ? { scenarioId: _otherId, i, depth: _frames.length - 1 } : i);
        if (action.type === 'assert') _checksRun++;

        // Each action type is a step in bg/playback/steps/; any other is played by
        // the content script.
        const step = STEPS.get(action.type) || runOnPage;
        const next = await step(ctx, i, action);
        if (next === STOP) break;
        i = next;
      } catch (err) {
        console.error(`[PLAYBACK] Action ${i} failed:`, err);
        const next = await fail(i, actions[i], err?.message || null, err?.message || 'unknown error');
        if (next === FAIL_RETRY) { i--; continue; }
        if (next === FAIL_STOP) break;
      }
    }
  } finally {
    _unwatchTabs();
    if (ctx.tabClosed) {
      chrome.runtime.sendMessage({ type: 'PLAYBACK_TAB_CLOSED', tabId: tabRef.id }).catch(() => {});
      sendAlertNotification('⚠ Playback Stopped', 'Tab was closed — playback stopped', 'tab_closed');
    }
  }
  return resolvedVars;
}

/* ── 📱 Run as ─────────────────────────────────────────────────────────────── */

/**
 * The scenario's device and network (shared/run-as.js) for the run on `tabId`,
 * held until releaseRunSession(); kept on state.playback for the run panel. The
 * browser refusing (DevTools open on the tab): said, and the run plays as it is.
 */
async function _holdRunAs(tabId, scenario) {
  const res = await holdRunSession(tabId, scenario?.runAs);
  if (res?.error) {
    sendAlertNotification('⚠ Run as', `Could not play as ${runAsText(scenario.runAs)}: ${res.error} — playing as the browser is`, 'run_as');
  }
  if (res?.held) state.playback.runAs = res.held;
  return res?.held || null;
}

/* ── Single Scenario Playback ───────────────────────────────────────────────── */

/**
 * Resume a scenario from a saved checkpoint after a tab reload mid-playback.
 * `fromIndex` is the checkpoint's actionIndex + 1; `nested` its other scenarios
 * a Switch went into, when the run was inside one.
 */
export async function startPlaybackFromCheckpoint(scenarioId, fromIndex, tabId, nested = null) {
  if (refuseIfRecording()) return;
  // Guard: never start a checkpoint resume while CSV (or any other) playback is
  // active.  CSV has its own per-row resume path; running startPlaybackFromCheckpoint
  // on top of an active CSV run would bypass forceAutoSave/skipDownload and cause
  // screenshot save-as dialogs instead of accumulating results for the zip.
  if (!(await runClaimed(() => _resumeScenario(scenarioId, fromIndex, tabId, nested)))) _notifyAlreadyRunning();
}

// Where playback goes on once the Switch at `i` has played another scenario:
// the next action, or a block Switch's continueAt (as steps/switch.js does).
function _afterSwitch(actions, i) {
  return hasBlock(actions[i]) ? continueIndex(actions, i) : i + 1;
}

/**
 * Resume inside the other scenarios a Switch went into (`nested`, innermost
 * last): the innermost from the action after its checkpoint, then each outer
 * one after the Switch that entered the next. Variables carry over.
 */
async function _resumeNested(tabId, scenarios, rootSwitchIdx, nested, { failedActions, evidence, notes }) {
  let vars = null;
  for (let k = nested.length - 1; k >= 0; k--) {
    const { scenarioId, actionIndex, endAtIndex = null } = nested[k];
    const acts = scenarios[scenarioId]?.actions;
    if (!acts?.length) continue;
    const from = k === nested.length - 1 ? actionIndex + 1 : _afterSwitch(acts, actionIndex);
    const outer = [{ actionIndex: rootSwitchIdx }, ...nested.slice(0, k).map((f) => ({ ...f }))];
    for (const seg of resumeSegments(acts, from)) {
      const end = endAtIndex == null ? seg.end : Math.min(seg.end ?? endAtIndex, endAtIndex);
      if (!state.playback.active || seg.start >= acts.length || (end != null && seg.start > end)) break;
      vars = await playActionsOnTab(tabId, acts, {
        vars, screenshotsResult: null, forceAutoSave: false, skipDownload: false,
        startFromIndex: seg.start, failedActions, depth: k + 1, endAtIndex: end,
        frames: [...outer, { scenarioId, actionIndex: seg.start, endAtIndex }],
        strict: scenarios[scenarioId].clickThrough === false, evidence, notes, pause: true,
      });
    }
  }
  return vars;
}

async function _resumeScenario(scenarioId, fromIndex, tabId, nested) {
  _ssSettings = null; // read again, like every other entry point: they may have changed since
  const scenarios = await getScenarios();
  const scenario  = scenarios[scenarioId];
  if (!scenario) return;
  // A session of its own: the run it picks up from closed (and rolled back) its
  // session when it ended, which is why the resume was offered at all.
  const dbGuard = await beginDbGuard(`${scenario.name || scenarioId} · resume`);
  if (dbGuard && dbGuard.refused) return;
  const actions = scenario.actions || [];
  state.playback = {
    active: true, tabId, scenarioId, scenarioName: scenario.name || scenarioId,
    originalScenarioName: scenario.name || scenarioId,
    actionIndex: fromIndex, totalActions: actions.length, loopCurrent: 1, loopTotal: 1,
  };
  updateBadge();
  chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  await startKeepalive();
  const runAs = await _holdRunAs(tabId, scenario);
  // Collected so the completion notification can say whether "finished" means
  // "finished cleanly". Sequence and CSV runs already reported their failure
  // counts; single and resumed runs claimed success no matter how many actions
  // had failed along the way — playback does not stop at the first one.
  const failedActions = [];
  const evidence = { trace: [], loop: 1, shot: null };
  const notes = [];
  const startedAt = Date.now();
  let completed = false;
  try {
    // Resuming inside a Switch block case: finish that case, then go on at the
    // block's continueAt (and each enclosing block's) rather than running the
    // other cases. Without blocks this is a single segment from fromIndex.
    let vars = null;
    // Stopped inside another scenario a Switch went into: finish that first,
    // then go on here where the Switch (at the checkpoint's actionIndex) would.
    if (nested?.length) {
      vars = await _resumeNested(tabId, scenarios, fromIndex - 1, nested, { failedActions, evidence, notes });
      fromIndex = _afterSwitch(actions, fromIndex - 1);
    }
    for (const seg of resumeSegments(actions, fromIndex)) {
      if (!state.playback.active || seg.start >= actions.length) break;
      vars = await playActionsOnTab(tabId, actions, {
        vars, screenshotsResult: null, forceAutoSave: false, skipDownload: false,
        startFromIndex: seg.start, failedActions, depth: 0, endAtIndex: seg.end,
        strict: scenario.clickThrough === false, evidence, notes, pause: true,
      });
    }
    // Still active: not stopped, the tab not closed.
    completed = state.playback.active;
  } finally {
    await stopKeepalive();
    await releaseRunSession();
    await closeOpenSessions();
    chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
    state.playback.active = false;
    // Asserts before the checkpoint ran in the run that was cut off: a count from
    // here says nothing about the whole run.
    const verdict = _endVerdict(failedActions, completed);
    delete verdict.checks;
    updateBadge();
    chrome.storage.local.remove('playbackCheckpoint');
    _saveLastRun(scenarioId, scenarios, {
      startedAt, loops: 1, completed, verdict, failures: failedActions, shot: evidence.shot, resumed: true, notes, runAs,
    });
    await _addHistory(scenarioId, actions, { how: 'resume', startedAt, verdict, failures: failedActions });
    await _notifyVerdict(`"${scenario.name}"`, verdict,
      `"${scenario.name}" ${completed ? 'resumed & finished' : 'resumed, stopped before its end'}`);
    await endDbGuard(dbGuard);
  }
}

/**
 * The run Play or Resume just ended, for the popup's Last run card and its bug
 * report; its first failure's screenshot, if one was taken, as lastRunShot.
 */
function _saveLastRun(scenarioId, scenarios, run) {
  const scenario = scenarios[scenarioId];
  // The other scenarios the first failure's steps ran in, Switched into, and those
  // of the 🩹 notes (the popup checks a step is unchanged before writing to it).
  const otherIds = new Set([
    ...(run.failures[0]?.trace || []).filter((t) => typeof t === 'object').map((t) => t.scenarioId),
    ...(run.notes || []).filter((n) => n.scenarioId).map((n) => n.scenarioId),
  ]);
  const lastRun = {
    scenarioId, scenarioName: scenario.name || scenarioId, startedAt: run.startedAt, endedAt: Date.now(),
    loops: run.loops, completed: run.completed, verdict: run.verdict, failures: run.failures,
    ...(run.resumed ? { resumed: true } : {}),
    ...(run.part ? { part: run.part } : {}),
    ...(run.runAs ? { runAs: run.runAs } : {}),
    // 🎯 Steps whose element was picked again on their failure prompt (playback/run-pick.js).
    ...(state.playback.picks?.length ? { picks: state.playback.picks } : {}),
    ...(run.notes?.length ? { notes: run.notes } : {}),
    // As saved, before variables: the report tells the steps, the scenario may change after.
    actions: scenario.actions || [],
    ...(otherIds.size ? { otherActions: Object.fromEntries([...otherIds].map((id) => [id, scenarios[id]?.actions || []])) } : {}),
  };
  // A shot of a failure retried away is not the run's: it has no failure then.
  const shot = run.failures.length ? run.shot : null;
  if (shot) chrome.storage.local.set({ [LAST_RUN_KEY]: lastRun, [LAST_RUN_SHOT_KEY]: shot });
  else {
    chrome.storage.local.set({ [LAST_RUN_KEY]: lastRun });
    chrome.storage.local.remove(LAST_RUN_SHOT_KEY); // an earlier run's
  }
}

/**
 * A run of `scenarioId` that just ended, added to its history (shared/run-history.js):
 * `run` = { how, startedAt, verdict, failures, rows? }; `actions` as played. The
 * history of a scenario deleted since is dropped on the way.
 */
async function _addHistory(scenarioId, actions, run) {
  try {
    const entry = historyEntry({ ...run, endedAt: Date.now(), actions });
    const [all, live] = await Promise.all([
      new Promise((r) => chrome.storage.local.get(RUN_HISTORY_KEY, (x) => { void chrome.runtime.lastError; r(x?.[RUN_HISTORY_KEY]); })),
      getScenarios(),
    ]);
    const next = pushHistory(all, scenarioId, entry, new Set(Object.keys(live)));
    const failed = await new Promise((r) => chrome.storage.local.set({ [RUN_HISTORY_KEY]: next }, () => r(chrome.runtime.lastError?.message)));
    if (failed) throw new Error(failed);
  } catch (e) {
    // A history that could not be written (storage full) never ends a run badly.
    console.warn('[PLAYBACK] Run history not saved:', e?.message || e);
  }
}

/**
 * `tabId`: play on that tab (a scheduled run's own); otherwise on the active tab.
 * `how`: what started it, for its history — 'play', or 'schedule'.
 */
export async function startPlayback(scenarioId, loopCount = 1, loopDelay = 0, tabId = null, how = 'play') {
  if (refuseIfRecording()) return;
  if (!(await runClaimed(() => _playScenario(scenarioId, loopCount, loopDelay, tabId, how)))) _notifyAlreadyRunning();
}

async function _playScenario(scenarioId, loopCount, loopDelay, givenTabId, how) {
  _ssSettings = null; // reset screenshot settings cache for this run
  _checksRun = 0;

  const scenarios = await getScenarios();
  const scenario  = scenarios[scenarioId];
  if (!scenario) return;

  const tabId = givenTabId ?? await getActiveTabId();
  if (!tabId) {
    chrome.runtime.sendMessage({ type: 'PLAYBACK_NO_TAB' }).catch(() => {});
    sendAlertNotification('⚠ No Active Tab', 'No active tab found — open a tab and try again', 'no_tab');
    return;
  }

  // Wrapped in a DB test session when that is switched on — see bg/dbguard.js.
  const dbGuard = await beginDbGuard(scenario.name || scenarioId);
  if (dbGuard && dbGuard.refused) return;

  const actions = scenario.actions || [];
  const loops   = Math.max(1, Math.floor(loopCount));
  state.playback = {
    active: true, tabId, scenarioId, scenarioName: scenario.name || scenarioId,
    originalScenarioName: scenario.name || scenarioId,
    actionIndex: 0, totalActions: actions.length, loopCurrent: 1, loopTotal: loops,
  };
  updateBadge();
  chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  await startKeepalive();
  const runAs = await _holdRunAs(tabId, scenario);

  // Accumulates across every loop iteration, so a 10-loop run reports the total.
  const failedActions = [];
  const evidence = { trace: [], loop: 1, shot: null };
  const notes = [];
  const startedAt = Date.now();
  let completed = false;
  try {
    // Pass resolved vars from one loop to the next so readdom variables
    // accumulate across loop iterations.
    let loopVars = null;
    for (let loop = 0; loop < loops; loop++) {
      if (!state.playback.active) break;
      state.playback.loopCurrent = loop + 1;
      state.playback.actionIndex = 0;
      updateBadge();
      // A failure's trace is the loop it happened in.
      evidence.trace = [];
      evidence.loop = loop + 1;
      loopVars = await playActionsOnTab(tabId, actions, {
        vars: loopVars, screenshotsResult: null, forceAutoSave: false, skipDownload: false,
        startFromIndex: 0, failedActions, strict: scenario.clickThrough === false, evidence, notes,
        pause: how === 'play',
      });
      if (loop < loops - 1 && loopDelay > 0) await runPause(loopDelay);
    }
    // Still active: not stopped, the tab not closed.
    completed = state.playback.active;
  } finally {
    await stopKeepalive();
    await releaseRunSession();
    await closeOpenSessions();
    chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
    state.playback.active = false;
    const verdict = _endVerdict(failedActions, completed);
    updateBadge();
    chrome.storage.local.remove('playbackCheckpoint');
    _saveLastRun(scenarioId, scenarios, { startedAt, loops, completed, verdict, failures: failedActions, shot: evidence.shot, notes, runAs });
    await _addHistory(scenarioId, actions, { how, startedAt, verdict, failures: failedActions });
    await _notifyVerdict(`"${scenario.name}"`, verdict, completed
      ? `"${scenario.name}" finished${loops > 1 ? ` (${loops} loops)` : ''}`
      : `"${scenario.name}" stopped before its end`);
    await endDbGuard(dbGuard);
  }
}

/* ── Part of a scenario ─────────────────────────────────────────────────────── */

/**
 * Play actions #from…#to (1-based, as the list numbers them) of a scenario on the
 * active tab, from the popup's row numbers: to try a step again without playing
 * the steps before it. `prelude`: 0-based indices before `from` played first —
 * the Read DOM / Screenshot → Variable steps whose variables the part uses.
 * A part is not a run of the scenario: it is kept as the Last run (with `part`)
 * but not in the run history, whose Flaky? / Failing since read whole runs.
 */
export async function startPlayRange(scenarioId, from, to, prelude = []) {
  if (refuseIfRecording()) return;
  if (!(await runClaimed(() => _playRange(scenarioId, from, to, prelude)))) _notifyAlreadyRunning();
}

async function _playRange(scenarioId, from, to, prelude) {
  _ssSettings = null;
  _checksRun = 0;
  const scenarios = await getScenarios();
  const scenario  = scenarios[scenarioId];
  const actions   = scenario?.actions || [];
  const first = Math.max(0, Math.floor(from) - 1);
  const last  = Math.min(actions.length - 1, Math.floor(to) - 1);
  if (!scenario || !(first <= last)) return;
  const tabId = await getActiveTabId();
  if (!tabId) {
    chrome.runtime.sendMessage({ type: 'PLAYBACK_NO_TAB' }).catch(() => {});
    sendAlertNotification('⚠ No Active Tab', 'No active tab found — open a tab and try again', 'no_tab');
    return;
  }
  const part = { from: first + 1, to: last + 1 };
  const name = scenario.name || scenarioId;
  const dbGuard = await beginDbGuard(`${name} · #${part.from}–#${part.to}`);
  if (dbGuard && dbGuard.refused) return;
  state.playback = {
    active: true, tabId, scenarioId, scenarioName: name, originalScenarioName: name,
    actionIndex: first, totalActions: actions.length, loopCurrent: 1, loopTotal: 1, part,
  };
  updateBadge();
  chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  await startKeepalive();
  const runAs = await _holdRunAs(tabId, scenario);
  const failedActions = [];
  const evidence = { trace: [], loop: 1, shot: null };
  const notes = [];
  const startedAt = Date.now();
  const strict = scenario.clickThrough === false;
  const common = { screenshotsResult: null, forceAutoSave: false, skipDownload: false, failedActions, strict, evidence, notes, pause: true };
  let completed = false;
  try {
    let vars = null;
    const before = [...new Set((Array.isArray(prelude) ? prelude : []).filter((n) => Number.isInteger(n) && n >= 0 && n < first))].sort((a, b) => a - b);
    for (const i of before) {
      if (!state.playback.active) break;
      vars = await playActionsOnTab(tabId, actions, { ...common, vars, startFromIndex: i, endAtIndex: i });
    }
    // Starting inside a Switch block case: that case, then on at its continueAt — as a Resume.
    for (const seg of resumeSegments(actions, first)) {
      if (!state.playback.active || seg.start > last) break;
      const end = seg.end == null ? last : Math.min(seg.end, last);
      vars = await playActionsOnTab(tabId, actions, { ...common, vars, startFromIndex: seg.start, endAtIndex: end });
    }
    completed = state.playback.active;
  } finally {
    await stopKeepalive();
    await releaseRunSession();
    await closeOpenSessions();
    chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
    state.playback.active = false;
    const verdict = _endVerdict(failedActions, completed);
    updateBadge();
    chrome.storage.local.remove('playbackCheckpoint');
    _saveLastRun(scenarioId, scenarios, { startedAt, loops: 1, completed, verdict, failures: failedActions, shot: evidence.shot, notes, part, runAs });
    const span = partSpan(part);
    await _notifyVerdict(`"${name}" ${span}`, verdict, `"${name}" ${span} ${completed ? 'finished' : 'stopped before its end'}`);
    await endDbGuard(dbGuard);
  }
}

/* ── Sequence Playback ──────────────────────────────────────────────────────── */

export async function startSequence(runList) {
  if (refuseIfRecording()) return;
  if (!(await runClaimed(() => _playSequence(runList)))) _notifyAlreadyRunning();
}

/**
 * One scenario of a Sequence on `tabId`, added to its history; its failures.
 * `sequenceGoesOn()`: the Sequence was not stopped, nor its tab closed.
 */
async function _playSequenceItem(tabId, scenarioId, scenario, sequenceGoesOn) {
  const actions = scenario.actions || [];
  state.playback = {
    active: true, tabId, scenarioId,
    scenarioName: scenario.name || scenarioId,
    originalScenarioName: scenario.name || scenarioId,
    actionIndex: 0, totalActions: actions.length,
  };
  const failures = [];
  const startedAt = Date.now();
  // Each scenario of a Sequence plays as its own Run as says.
  await _holdRunAs(tabId, scenario);
  try {
    await playActionsOnTab(tabId, actions, {
      vars: null, screenshotsResult: null, forceAutoSave: false, skipDownload: false,
      startFromIndex: 0, failedActions: failures, strict: scenario.clickThrough === false,
    });
  } finally {
    await releaseRunSession();
  }
  // Still active: this scenario ran to its end — not stopped, its tab not closed.
  const completed = state.playback.active && sequenceGoesOn();
  state.playback.active = false;
  await _addHistory(scenarioId, actions, { how: 'sequence', startedAt, verdict: runVerdict(failures, { completed }), failures });
  return failures;
}

async function _playSequence(runList) {
  _ssSettings = null;
  _checksRun = 0;

  state.sequencePlayback = { active: true, runList, currentIndex: 0 };
  updateBadge();
  const tabId = await getActiveTabId();
  if (!tabId) {
    state.sequencePlayback.active = false;
    updateBadge();
    chrome.runtime.sendMessage({ type: 'PLAYBACK_NO_TAB' }).catch(() => {});
    sendAlertNotification('⚠ No Active Tab', 'No active tab found — open a tab and try again', 'no_tab');
    return;
  }

  const scenarios = await getScenarios();

  const dbGuard = await beginDbGuard(`Sequence · ${runList.length}`);
  if (dbGuard && dbGuard.refused) {
    state.sequencePlayback.active = false;
    updateBadge();
    return;
  }

  let _seqTabClosed = false;
  const _onSeqTabRemoved = (removedId) => {
    if (removedId === tabId) { _seqTabClosed = true; state.sequencePlayback.active = false; }
  };
  chrome.tabs.onRemoved.addListener(_onSeqTabRemoved);
  chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  await startKeepalive();

  let _seqCompleted = 0;
  // Every item's failures in run order: one verdict for the whole sequence.
  const _seqFailures = [];

  try {
    for (let i = 0; i < runList.length; i++) {
      if (!state.sequencePlayback.active || _seqTabClosed) break;
      state.sequencePlayback.currentIndex = i;
      updateBadge();

      const item     = runList[i];
      if (item.disabled) continue;
      const scenario = scenarios[item.id];
      if (!scenario) continue;

      const _seqItemFailed = await _playSequenceItem(tabId, item.id, scenario, () => state.sequencePlayback.active && !_seqTabClosed);
      _seqCompleted++;
      _seqFailures.push(..._seqItemFailed);

      if (i < runList.length - 1 && item.delay > 0) {
        await runPause(item.delay);
      }
    }
    const completed = state.sequencePlayback.active && !_seqTabClosed;
    const verdict = _endVerdict(_seqFailures, completed);
    if (_seqTabClosed) {
      chrome.runtime.sendMessage({ type: 'PLAYBACK_TAB_CLOSED', tabId }).catch(() => {});
      sendAlertNotification('⚠ Sequence Stopped', 'Tab was closed — sequence playback stopped', 'tab_closed');
    } else {
      await _notifyVerdict(`sequence of ${runList.length}`, verdict,
        completed ? `${_seqCompleted} scenario(s) done` : `stopped after ${_seqCompleted} scenario(s)`);
    }
  } catch (err) {
    console.error('[SEQUENCE] Error during sequence playback:', err);
  } finally {
    chrome.tabs.onRemoved.removeListener(_onSeqTabRemoved);
    await stopKeepalive();
    await releaseRunSession();
    await closeOpenSessions();
    chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
    state.sequencePlayback.active = false;
    state.playback.active = false;
    updateBadge();
    await endDbGuard(dbGuard);
  }
}

/* ── CSV Playback ───────────────────────────────────────────────────────────── */

/**
 * Variable names a scenario actually touches. Only these are kept in the per-row
 * IndexedDB record, which is what the CSV/XLSX/HTML export turns into columns.
 *
 * The field list must stay in step with interpolateAction() in bg/interpolate.js
 * (selectors, targetSelectors and attrName included) — a
 * field that gets variables substituted but is not scanned here silently loses
 * its column. folderPath, fileName, fileNames and the idContains/classContains
 * conditions were missing, so a scenario uploading `${docFolder}/${invoiceFile}`
 * ran correctly but exported neither value.
 */
function collectRelevantKeys(actions) {
  const keys   = new Set();
  const VAR_RE = /\$\{([^}]+)\}/g;
  const FIELDS = [
    'selector', 'value', 'url', 'code', 'expectedValue',
    'folderPath', 'fileName',
  ];

  const scan = (v) => {
    if (typeof v !== 'string') return;
    let m; VAR_RE.lastIndex = 0;
    while ((m = VAR_RE.exec(v)) !== null) keys.add(m[1]);
  };

  for (const a of actions) {
    for (const f of FIELDS) scan(a[f]);
    // A bare Switch name reads `${name}` at run time — see normalizeVarRef.
    scan(normalizeVarRef(a.switchVar));
    selectorStrings(a).forEach(scan);
    scan(a.attrName);
    if (Array.isArray(a.fileNames)) a.fileNames.forEach(scan);
    pickStrings(a).forEach(scan);
    if (a.conditions && typeof a.conditions === 'object') {
      for (const f of CHILD_COND_KEYS) scan(a.conditions[f]);
    }
    // readdom and screenshot_tovar produce variables that are also "relevant".
    for (const vn of writtenVarNames(a)) keys.add(vn);
  }
  return keys;
}

// Results go to IndexedDB one row at a time (O(1)/row vs the previous O(n²) array-rewrite approach).
export async function startCsvPlayback(scenarioId, rows, delayBetween, exportFormat = 'csv', startRowIndex = 0) {
  if (refuseIfRecording()) return;
  if (!(await runClaimed(() => _playCsv(scenarioId, rows, delayBetween, exportFormat, startRowIndex)))) _notifyAlreadyRunning();
}

async function _playCsv(scenarioId, rows, delayBetween, exportFormat, startRowIndex) {
  _ssSettings = null;

  // xlsx/html/zip formats post-process screenshots client-side — skip downloading
  // individual files during the run to avoid the browser download dialog.
  const skipDownload = exportFormat === 'xlsx' || exportFormat === 'html' || exportFormat === 'zip';
  // A run picking up from a checkpoint must keep everything the earlier rows wrote.
  const isResume = startRowIndex > 0;
  state.csvPlayback = {
    active: true, rows, currentRow: startRowIndex, scenarioId, delayBetween,
    stopAfterRow: false, doneRows: 0, failRows: 0,
  };
  state.csvInterrupted = null;
  updateBadge();

  let tabId         = null;
  let scenario      = null;
  let completedRows = 0;
  let failedRows    = 0;
  // The rows by verdict, as the result file's Run Result column tells them.
  const tally = { passed: 0, failed: 0, broken: 0, stopped: 0 };
  let runError      = null;
  let keepaliveOn   = false;
  let dbGuard       = null;
  // Each row's first failure, with its row, for the run's history: the first decides.
  const rowFirsts   = [];
  const startedAt   = Date.now();
  let allRowsRan    = false;

  // The whole run lives inside try/catch/finally, matching startPlayback and
  // startSequence. A throw anywhere — an IndexedDB quota error while writing a
  // row, a rejected CDP command, a tab closing mid-action — otherwise leaves
  // csvPlayback.active stuck true: the keep-alive alarm then re-arms itself every
  // 20 s for the life of the worker, and every later Play is refused with
  // "already running" for a run that is not running. The only escape was
  // disabling the extension.
  try {
    // Rows are not re-saved here: the popup wrote them to csvSessionData before
    // dispatching START_CSV_PLAYBACK, and restoreCsvState() reads that record.
    await persistCsvState(scenarioId, startRowIndex, delayBetween, exportFormat);

    const [scenarios, baseVars] = await Promise.all([getScenarios(), getVariables()]);
    scenario = scenarios[scenarioId];
    if (!scenario) return;

    tabId = await getActiveTabId();
    if (!tabId) {
      chrome.runtime.sendMessage({ type: 'PLAYBACK_NO_TAB' }).catch(() => {});
      sendAlertNotification('⚠ No Active Tab', 'No active tab found — open a tab and try again', 'no_tab');
      return;
    }

    dbGuard = await beginDbGuard(`${scenario.name || scenarioId} · CSV`);
    if (dbGuard && dbGuard.refused) return;

    const actions      = scenario.actions || [];
    const relevantKeys = collectRelevantKeys(actions);

    // Collect screenshot varNames in action order, including nested scenarios
    // reached via Switch, so XLSX/HTML column headers match the full action sequence.
    function _collectSsVars(acts, visited) {
      const out = [];
      for (const a of acts) {
        const vn = a.type === 'screenshot_tovar' ? normalizeVarName(a.varName) : null;
        if (vn && !visited.has('var:' + vn)) {
          visited.add('var:' + vn);
          out.push(vn);
        }
        if (a.type === 'switch' && a.cases) {
          for (const c of a.cases) {
            if (c.scenarioId && !visited.has('sc:' + c.scenarioId)) {
              visited.add('sc:' + c.scenarioId);
              const nested = scenarios[c.scenarioId];
              if (nested?.actions) out.push(..._collectSsVars(nested.actions, visited));
            }
          }
        }
      }
      return out;
    }
    const ssVarOrder = _collectSsVars(actions, new Set(['sc:' + scenarioId]));
    chrome.storage.local.set({ csvSsVarOrder: ssVarOrder });

    // Clear the previous run's results and screenshots — a fresh run must never
    // show stale data from the prior one.
    //
    // Skipped on resume. startRowIndex > 0 means rows 0..startRowIndex-1 already
    // ran and their results are the entire point of resuming; clearing here wiped
    // them, so a run resumed at row 120 of 200 exported only the last 80 rows.
    if (!isResume) {
      await Promise.all([
        new Promise(r => chrome.storage.local.remove('csvRunResults', r)),
        ssClear(),
        csvResultClear(),
      ]);
    } else {
      // A resumed run counts the rows it kept, as its result file holds them: the
      // popup's tally, CSV_ROW_DONE and the closing notification would otherwise
      // start again from 0 at row startRowIndex.
      const before = (await csvResultReadAll().catch(() => [])).filter((r) => r.rowIndex < startRowIndex);
      completedRows = before.length;
      failedRows = before.filter((r) => r.failures?.length > 0).length;
      Object.assign(tally, tallyVerdicts(before));
      Object.assign(state.csvPlayback, { doneRows: completedRows, failRows: failedRows });
    }
    // Always dropped: a leftover single-scenario checkpoint would trigger a false
    // OFFER_RESUME on top of the CSV run.
    await new Promise(r => chrome.storage.local.remove('playbackCheckpoint', r));

    chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
    await startKeepalive();
    keepaliveOn = true;
    // One Run as for every row: the scenario's.
    const runAs = await _holdRunAs(tabId, scenario);

    for (let i = startRowIndex; i < rows.length; i++) {
      if (!state.csvPlayback.active) break;
      state.csvPlayback.currentRow = i;
      updateBadge();

      await persistCsvState(scenarioId, i, delayBetween, exportFormat);

      // Merge base variables with row data; CSV columns override base vars when
      // names collide so per-row data always takes precedence.
      const rowVars = { ...baseVars, ...rows[i] };
      state.playback = {
        active: true, tabId, scenarioId,
        scenarioName: scenario.name || scenarioId,
        originalScenarioName: scenario.name || scenarioId,
        actionIndex: 0, totalActions: actions.length, ...(runAs ? { runAs } : {}),
      };
      const screenshotsResult = {};
      const screenshotNames   = {};
      const failedActions     = [];
      const finalVars = await playActionsOnTab(
        tabId, actions, {
          vars: rowVars, screenshotsResult, screenshotNames, forceAutoSave: true, skipDownload, startFromIndex: 0,
          failedActions, strict: scenario.clickThrough === false,
        },
      );
      // Still active: the row ran to its end — not stopped, its tab not closed.
      const rowCompleted = state.playback.active;
      state.playback.active = false;

      completedRows++;
      if (failedActions.length > 0) failedRows++;
      tally[runVerdict(failedActions, { completed: rowCompleted }).status]++;
      if (failedActions.length) rowFirsts.push({ ...failedActions[0], row: i + 1 });
      Object.assign(state.csvPlayback, { doneRows: completedRows, failRows: failedRows });

      // Only store variables that are actually referenced by the scenario to
      // keep IDB records lean.
      // Screenshot vars are placed last in action-capture order so that XLSX/HTML
      // column headers match the scenario's action sequence rather than the order
      // the vars were defined (CSV column order or baseVars order).
      const filteredVarsRaw = Object.fromEntries(
        Object.entries(finalVars).filter(([k]) => relevantKeys.has(k)),
      );
      const ssKeys = new Set(Object.keys(screenshotsResult));
      const filteredVars = {};
      for (const [k, v] of Object.entries(filteredVarsRaw)) {
        if (!ssKeys.has(k)) filteredVars[k] = v;
      }
      for (const k of Object.keys(screenshotsResult)) {
        if (k in filteredVarsRaw) filteredVars[k] = filteredVarsRaw[k];
      }

      // ssNames only when a Screenshot → Variable has a Filename, so a row without
      // one is recorded exactly as before.
      const rowResult = { rowIndex: i, vars: filteredVars, failures: failedActions };
      if (Object.keys(screenshotNames).length) rowResult.ssNames = screenshotNames;
      // Only a row cut short says so: a whole row is recorded as before, and reads as
      // completed (popup/csv/result-export.js).
      if (!rowCompleted) rowResult.completed = false;
      await csvResultWrite(i, rowResult);

      for (const [vn, b64] of Object.entries(screenshotsResult)) {
        await ssWrite(i, vn, b64);
      }

      // "Stop after this row" was requested while this row was running. The row
      // is complete and its result is written, so leaving now is the graceful
      // exit the button promises — as opposed to STOP_CSV_PLAYBACK, which clears
      // `active` and abandons the row mid-action.
      const gracefulStop = state.csvPlayback.stopAfterRow === true;
      const isLast = gracefulStop || i === rows.length - 1;
      chrome.runtime.sendMessage({
        type: 'CSV_ROW_DONE', rowIndex: i, total: rows.length,
        failRows: failedRows, isLast, delayBetween,
      }).catch(() => {});

      if (gracefulStop) break;

      if (!isLast && delayBetween > 0) {
        await runPause(delayBetween);
      }
    }
    // Every row ran: not stopped, nor ended early by "Stop after this row".
    allRowsRan = state.csvPlayback.active && state.csvPlayback.stopAfterRow !== true;
  } catch (err) {
    runError = err;
    console.error('[CSV] Run aborted by an unexpected error:', err);
  } finally {
    if (keepaliveOn) stopKeepalive();
    await releaseRunSession();
    await closeOpenSessions();
    if (tabId != null) chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
    state.csvPlayback.active = false;
    state.playback.active    = false;
    await Promise.all([
      clearCsvState(),
      new Promise(r => chrome.storage.local.remove('playbackCheckpoint', r)),
    ]).catch(() => {});
    updateBadge();
    await endDbGuard(dbGuard);
  }

  // Report the crash rather than letting the run end in silence. Results written
  // before the throw stay in IndexedDB, so the export button still works.
  if (runError) {
    const msg = runError?.message || String(runError);
    sendAlertNotification('⚠ CSV Run Failed', `Stopped after ${completedRows} row(s): ${msg}`, 'csv_error');
    chrome.runtime.sendMessage({
      type: 'CSV_RUN_ERROR', error: msg, total: completedRows, failRows: failedRows, tally,
    }).catch(() => {});
    return;
  }

  // Nothing ran: missing scenario or no eligible tab, both already reported above.
  if (!scenario || tabId == null) return;
  await _addHistory(scenarioId, scenario.actions || [], {
    how: 'csv', startedAt, verdict: runVerdict(rowFirsts, { completed: allRowsRan && !tally.stopped }), failures: rowFirsts, rows: tally,
  });

  // Rows that failed or broke make it an alert, as for a single run (_notifyVerdict).
  const send = tally.failed || tally.broken ? sendAlertNotification : sendCompletionNotification;
  await send('CSV Run complete', `${tallyText(tally)} of ${completedRows} row(s) — "${scenario.name}"`);
  chrome.runtime.sendMessage({
    type: 'CSV_RUN_DONE',
    total: completedRows,
    failRows: failedRows,
    tally,
    scenarioName: scenario.name || scenarioId,
  }).catch(() => {});
}
