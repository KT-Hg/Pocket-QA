/**
 * handlers/playback.js — messages about starting and stopping playback and
 * sequences, resume after a reload, and the status the popup polls.
 *
 * Each handler is (request, sender, sendResponse) and returns what the
 * onMessage listener returns: `true` while sendResponse is still to come.
 */

import { state, clearCsvState } from '../state.js';
import { updateBadge } from '../badge.js';
import { fromExtensionPage } from '../sender.js';
import { startPlayRange, startPlayback, startPlaybackFromCheckpoint, startSequence } from '../playback.js';
import { runPanelState } from '../run-panel.js';
import { markStopped } from '../run-state.js';
import { goOn, pauseNext } from '../playback/breakpoints.js';

export const playbackHandlers = {
  // The popup was opened: the last run's verdict is on its Last run card now,
  // so the badge stops telling it (state.runVerdict, bg/badge.js).
  CLEAR_RUN_VERDICT(request, sender, sendResponse) {
    state.runVerdict = null;
    updateBadge();
    sendResponse({ ok: true });
    return;
  },

  RESUME_PLAYBACK(request, sender, sendResponse) {
    const { scenarioId, actionIndex, tabId, nested } = request;
    chrome.storage.local.remove("playbackCheckpoint");
    startPlaybackFromCheckpoint(scenarioId, actionIndex + 1, tabId, Array.isArray(nested) ? nested : null);
    sendResponse({ started: true });
    return;
  },

  DISMISS_RESUME(request, sender, sendResponse) {
    chrome.storage.local.remove("playbackCheckpoint");
    sendResponse({ ok: true });
    return;
  },

  /* --- Extension status --- */
  GET_EXTENSION_STATUS(request, sender, sendResponse) {
    sendResponse({
      recording: state.recording,
      recordingScenarioId: state.recordingScenarioId,
      playing: state.playback.active && !state.sequencePlayback.active,
      sequencePlaying: state.sequencePlayback.active,
      csvPlaying: state.csvPlayback.active,
      csvCurrentRow: state.csvPlayback.currentRow,
      csvTotalRows: state.csvPlayback.rows.length,
      csvScenarioName: state.csvPlayback.active ? (state.playback.scenarioName || null) : null,
      actionIndex: state.playback.actionIndex,
      totalActions: state.playback.totalActions,
      loopCurrent: state.playback.loopCurrent || 1,
      loopTotal: state.playback.loopTotal || 1,
      scenarioName: state.playback.scenarioName || null,
      originalScenarioName: state.playback.originalScenarioName || null,
      currentScenarioIndex: state.sequencePlayback.currentIndex,
      totalScenarios: state.sequencePlayback.runList.length,
      csvInterrupted: state.csvInterrupted,
      run: runPanelState(), // the run line: in the page panel's words
    });
    return;
  },

  /* --- Playback dispatch --- */
  // request.tabId: the tab the dashboard picked (it is the active tab itself); the popup
  // sends none and the run takes the active tab. Only extension pages may send this.
  START_PLAYBACK_SCENARIO(request, sender, sendResponse) {
    startPlayback(request.scenarioId, request.loopCount || 1, request.loopDelay || 0, request.tabId || null);
    sendResponse({ started: true });
    return;
  },

  // Actions #from…#to of a scenario (the popup's row numbers, 1-based); `prelude`:
  // 0-based steps before `from` played first (the ones setting variables the part uses).
  PLAY_RANGE(request, sender, sendResponse) {
    startPlayRange(request.scenarioId, Number(request.from), Number(request.to), request.prelude || []);
    sendResponse({ started: true });
    return;
  },

  STOP_PLAYBACK(request, sender, sendResponse) {
    state.playback.active = false;
    state.csvPlayback.active = false;
    state.sequencePlayback.active = false;
    markStopped();
    updateBadge();
    sendResponse({ stopped: true });
    return;
  },

  START_SEQUENCE_PLAYBACK(request, sender, sendResponse) {
    startSequence(request.runList);
    sendResponse({ started: true });
    return;
  },

  STOP_SEQUENCE_PLAYBACK(request, sender, sendResponse) {
    state.sequencePlayback.active = false;
    state.playback.active = false;
    markStopped();
    updateBadge();
    sendResponse({ stopped: true });
    return;
  },

  /**
   * The run panel's ■ Stop (content.js RUN PANEL): the whole run ends, as the
   * popup's Stop does — a scenario, a sequence or a CSV run (its checkpoint
   * dropped, as STOP_CSV_PLAYBACK does). From a web page, only the run playing
   * on that page.
   */
  STOP_RUN(request, sender, sendResponse) {
    if (!fromExtensionPage(sender) && sender.tab?.id !== state.playback.tabId) { sendResponse({ stopped: false }); return; }
    const wasCsv = state.csvPlayback.active;
    state.playback.active = false;
    state.sequencePlayback.active = false;
    state.csvPlayback.active = false;
    state.csvPlayback.stopAfterRow = false;
    if (wasCsv) clearCsvState().catch(() => {});
    markStopped();
    updateBadge();
    sendResponse({ stopped: true });
    return;
  },

  /**
   * ⏸ A run waiting before a step (playback/breakpoints.js) goes on: ▶ Go on to the
   * next pause, ⤼ Step to the step after this one. From the run panel or the popup;
   * from a web page, only the run playing on that page — as STOP_RUN.
   */
  RUN_GO_ON(request, sender, sendResponse) {
    sendResponse({ ok: _goOnFrom(sender, 'go') });
    return;
  },

  RUN_STEP(request, sender, sendResponse) {
    sendResponse({ ok: _goOnFrom(sender, 'step') });
    return;
  },

  /** ⏸ Pause: the run playing now waits before its next step (playback/breakpoints.js pauseNext). */
  RUN_PAUSE(request, sender, sendResponse) {
    sendResponse({ ok: _goOnFrom(sender, 'pause') });
    return;
  },
};

function _goOnFrom(sender, choice) {
  if (!fromExtensionPage(sender) && sender.tab?.id !== state.playback.tabId) return false;
  return choice === 'pause' ? pauseNext() : goOn(choice);
}
