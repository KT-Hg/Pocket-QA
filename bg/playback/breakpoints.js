/**
 * playback/breakpoints.js — ⏸ a run that waits before a step: the steps set in the
 * popup's row-number menu (BREAKPOINTS_KEY), every step after a ⤼ Step, and the
 * next step after a ⏸ Pause (RUN_PAUSE, from the same places). It goes
 * on with ▶ Go on (RUN_GO_ON) or ⤼ Step (RUN_STEP), from the run panel on the page
 * or the popup's Now Playing; any Stop ends it. Still the same run: one Last run,
 * one line of history.
 *
 * Only a run somebody started by hand waits (playActionsOnTab's `pause`: Play,
 * Resume, a part). The pauses are kept here and followed through storage.onChanged,
 * so a step costs no chrome.* call, and a pause set mid-run counts at once.
 *
 * While it waits, the step may be edited in the popup: ▶ Go on / ⤼ Step play it as
 * saved now. Steps added, removed or dragged take their pauses along (movePauses,
 * from bg/handlers/actions.js).
 */

import { state } from '../state.js';
import { updateBadge } from '../badge.js';
import { sendAlertNotification } from '../notify.js';
import { getScenarios } from '../storage.js';
import { BREAKPOINTS_KEY } from '../../shared/storage-keys.js';

// How often a waiting run checks whether it was stopped elsewhere (as the failed-action prompt).
const STOP_POLL_MS = 250;

let _pauses = {};
const _loaded = new Promise((resolve) => {
  chrome.storage.local.get(BREAKPOINTS_KEY, (r) => {
    void chrome.runtime.lastError;
    _pauses = r?.[BREAKPOINTS_KEY] || {};
    resolve();
  });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[BREAKPOINTS_KEY]) _pauses = changes[BREAKPOINTS_KEY].newValue || {};
});

let _answer = null;   // ends the wait in progress: 'go' | 'step' | 'stop'
let _stepping = null; // the run (state.playback) that waits before its next step: ⤼ Step
let _last = null;     // { run, key } of the step looked at last: a Retry plays it again, and must not wait again

function _wait() {
  return new Promise((resolve) => {
    const done = (choice) => {
      clearInterval(poll);
      _answer = null;
      resolve(choice);
    };
    // A Stop (page, popup, hotkey) or the tab closing ends the run while it waits.
    const poll = setInterval(() => { if (!state.playback.active) done('stop'); }, STOP_POLL_MS);
    _answer = done;
  });
}

/**
 * The step the run waited before, as saved now: edited in the popup meanwhile, it
 * plays edited. Only when every other step is as the run has it: steps added,
 * removed or dragged put another step at its number (the run's numbers are the old
 * ones). Nor a Switch (its block was laid out when the run started). Then it plays
 * as it was, and says so.
 */
async function _asSavedNow(scenarioId, i, actions) {
  const now = (await getScenarios())[scenarioId]?.actions;
  if (!now) return;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const othersKept = now.length === actions.length && now.every((a, k) => k === i || same(a, actions[k]));
  if (othersKept && actions[i]?.type !== 'switch' && now[i]?.type !== 'switch') {
    actions[i] = now[i];
    return;
  }
  if (JSON.stringify(now[i]) !== JSON.stringify(actions[i])) {
    sendAlertNotification(`⏸ Step ${i + 1} played as it was`,
      'Steps were added, removed or moved (or it is a Switch) while the run waited: this run plays them as they were when it started', 'run_pause');
  }
}

/**
 * Before step `i` (0-based) of `scenarioId` (the scenario the step is in: a Switch's
 * other scenario counts its own steps) of the run's `actions`: wait there when it
 * has a pause, or a ⤼ Step came before. Resolves once the run may go on (false),
 * or to true when it was stopped while it waited (a Stop, its tab closed).
 */
export async function pauseBefore(scenarioId, i, actions) {
  await _loaded;
  const run = state.playback;
  const key = `${run.loopCurrent || 1}:${scenarioId}:${i}`;
  if (_last?.run === run && _last.key === key) return false;
  _last = { run, key };
  if (_stepping !== run && !_pauses[scenarioId]?.includes(i)) return false;
  _stepping = null;
  delete run.pausing;
  run.halted = true;
  updateBadge();
  const choice = await _wait();
  delete run.halted;
  updateBadge();
  if (!run.active) return true;
  if (choice === 'step') _stepping = run;
  await _asSavedNow(scenarioId, i, actions);
  return !run.active;
}

/**
 * ⏸ Pause (RUN_PAUSE): the run playing now finishes its step and waits before the
 * next, as after a ⤼ Step; `pausing` until then. False when it cannot wait (not
 * started by hand: `canPause`, set by playActionsOnTab) or already waits.
 */
export function pauseNext() {
  const run = state.playback;
  if (!run.active || !run.canPause || run.halted || run.pausing) return false;
  _stepping = run;
  run.pausing = true;
  updateBadge();
  return true;
}

/** ▶ Go on ('go') or ⤼ Step ('step') for the run waiting now; false when none is. */
export function goOn(choice) {
  if (!_answer) return false;
  _answer(choice);
  return true;
}

/**
 * The pauses `list` (0-based, ascending) after an edit of the steps: `{ insertAt, count }`
 * steps added there, `{ removeAt }` that step removed (its pause with it), or
 * `{ newOrder }` (new place → old index) a drag. Pure.
 */
export function shiftPauses(list, op) {
  if (op.newOrder) return op.newOrder.flatMap((old, p) => (list.includes(old) ? [p] : []));
  if (op.removeAt != null) return list.filter((p) => p !== op.removeAt).map((p) => (p > op.removeAt ? p - 1 : p));
  return list.map((p) => (p >= op.insertAt ? p + op.count : p));
}

/**
 * The pauses of `scenarioId` follow an edit of its steps (shiftPauses). The kept
 * copy changes at once, so a second edit right after shifts from this one.
 * Undo, Restore and Import do not move them: the dots show where they are.
 */
export function movePauses(scenarioId, op) {
  const list = _pauses[scenarioId];
  if (!list?.length) return;
  const next = shiftPauses(list, op);
  _pauses = { ..._pauses };
  if (next.length) _pauses[scenarioId] = next; else delete _pauses[scenarioId];
  chrome.storage.local.set({ [BREAKPOINTS_KEY]: _pauses });
}
