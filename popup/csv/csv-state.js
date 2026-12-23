/**
 * csv/csv-state.js — the CSV card's states (idle / running / done), starting and
 * stopping a run, polling its progress.
 */

import { tallyText, tallyVerdicts } from '../../shared/verdict.js';
import { clearCsvDoneBar, openPbPanel, setCsvDoneBar } from '../connection.js';
import { whenTabOn } from '../tab-activation.js';
import { ui } from '../ui-state.js';
import { showConfirm, showToast } from '../utils.js';
import { csvMissingColumns, stopCsvCountdown, updateCsvBadges } from './csv-run.js';

/* === CSV state machine: 'idle' | 'running' | 'done' === */
export function setCsvState(s) {
  const formatSel    = document.getElementById("csvExportFormat");
  const formatLocked = document.getElementById("csvFormatLocked");
  const startBtn     = document.getElementById("startCsvRun");
  const dlBtn        = document.getElementById("csvDownloadResult");
  const statusEl     = document.getElementById("csvStatus");
  const pbCsvSection = document.getElementById("pbPanelCsvSection");
  const pbStopSingle = document.getElementById("pbPanelStop");
  const pbStopSplit  = document.getElementById("pbPanelCsvStopSplit");
  const pbStopAfter  = document.getElementById("pbStopCsvAfterRow");

  // Undo the "Stopping…" latch left by a previous run's graceful stop.
  if (pbStopAfter && s !== 'done') {
    pbStopAfter.disabled = false;
    pbStopAfter.textContent = "⏸ After row";
  }

  if (s === 'idle') {
    if (formatSel)    { formatSel.disabled = false; formatSel.style.pointerEvents = ""; formatSel.style.cursor = ""; }
    if (formatLocked) formatLocked.style.display = "none";
    if (startBtn)     { startBtn.style.display = ""; startBtn.disabled = false; }
    if (dlBtn)        dlBtn.style.display = "none";
    if (statusEl)     statusEl.textContent = "";
    if (pbCsvSection) pbCsvSection.style.display = "none";
    if (pbStopSingle) pbStopSingle.style.display = "";
    if (pbStopSplit)  pbStopSplit.style.display = "none";
    stopCsvCountdown();
  } else if (s === 'running') {
    if (formatSel)    { formatSel.disabled = true; formatSel.style.pointerEvents = ""; formatSel.style.cursor = ""; }
    if (formatLocked) formatLocked.style.display = "none";
    if (startBtn)     { startBtn.style.display = ""; startBtn.disabled = true; }
    if (dlBtn)        dlBtn.style.display = "none";
    if (pbCsvSection) pbCsvSection.style.display = "";
    if (pbStopSingle) pbStopSingle.style.display = "none";
    if (pbStopSplit)  pbStopSplit.style.display = "";
    openPbPanel();
  } else if (s === 'done') {
    if (formatSel)    { formatSel.disabled = true; formatSel.style.pointerEvents = "none"; formatSel.style.cursor = "not-allowed"; }
    if (formatLocked) formatLocked.style.display = "none";
    if (startBtn)     { startBtn.style.display = ""; startBtn.disabled = false; }
    if (dlBtn)        dlBtn.style.display = "block";
    if (pbCsvSection) pbCsvSection.style.display = "";
    if (pbStopSingle) pbStopSingle.style.display = "none";
    if (pbStopSplit)  pbStopSplit.style.display = "none";
    stopCsvCountdown();
  }
}

export function startCsvPoll(statusEl) {
  const DONE_POLL_MS = 800; // how often the finished run's results are looked for
  const poll = setInterval(() => {
    chrome.runtime.sendMessage({ type: "GET_CSV_STATUS" }, (res) => {
      if (!res) { clearInterval(poll); return; }
      if (res.active) {
        // The worker's own count: the row in flight is not done, and the failed rows stay
        // counted (a 0 here wiped the ✗ that CSV_ROW_DONE had just set, every 800 ms).
        updateCsvBadges(res.doneRows ?? 0, res.totalRows, res.failRows ?? 0, false);
      } else {
        chrome.runtime.sendMessage({ type: "GET_CSV_RUN_RESULTS" }, (idbData) => {
          const results  = idbData?.results || [];
          updateCsvBadges(results.length, results.length, 0, true, tallyVerdicts(results));
        });
        setCsvState('done');
        clearInterval(poll);
      }
    });
  }, DONE_POLL_MS);
}

function _handleCsvStop(label) {
  chrome.runtime.sendMessage({ type: "STOP_CSV_PLAYBACK" }, () => {
    stopCsvCountdown();
    showToast(`CSV run ${label}`, "info");
    chrome.runtime.sendMessage({ type: "GET_CSV_RUN_RESULTS" }, (idbData) => {
      const results = idbData?.results || [];
      if (results.length > 0) {
        const tally = tallyVerdicts(results);
        updateCsvBadges(results.length, results.length, 0, true, tally);
        setCsvState('done');
        const statusEl = document.getElementById("csvStatus");
        if (statusEl) statusEl.textContent = `Stopped · ${tallyText(tally)}`;
        setCsvDoneBar(ui._csvRunScenarioName || "CSV Run", `Stopped · ${tallyText(tally)} of ${results.length}`);
      } else {
        setCsvState('idle');
      }
    });
  });
}

// The card's choices, kept across popup reopens: the export format and the ZIP's
// naming come back in csv-restore.js; the scenario only feeds the Folder name's
// suggestions (csv-run.js).
function _rememberChoices() {
  const keep = (id, event, key, read) => document.getElementById(id)?.addEventListener(event, (e) => {
    chrome.storage.local.set({ [key]: read(e.target) });
  });
  keep("csvExportFormat",   "change", "csvExportFormat",  (el) => el.value);
  keep("csvScenarioSelect", "change", "csvScenarioId",    (el) => el.value);
  keep("csvZipFolderName",  "input",  "csvZipFolderName", (el) => el.value);
  keep("csvZipRowNumber",   "change", "csvZipRowNumber",  (el) => el.checked);
}

export function initCsvState() {
  // The rows play on this tab: only one Pocket QA is on (whenTabOn asks first).
  document.getElementById("startCsvRun")?.addEventListener("click", () => {
    const scenarioId = document.getElementById("csvScenarioSelect")?.value;
    if (!scenarioId) { showToast("Select a scenario first", "error"); return; }
    if (!ui.csvParsed || !ui.csvParsed.rows.length) { showToast("Load a CSV file first", "error"); return; }
    whenTabOn(() => _startCsvRun(scenarioId));
  });
  function _startCsvRun(scenarioId) {
    clearCsvDoneBar();
    ui._csvRunScenarioName = document.getElementById("csvScenarioSelect")?.selectedOptions[0]?.text || "CSV Run";

    const _csvPresetEl = document.getElementById("csvDelayBetweenPreset");
    const delayVal = _csvPresetEl?.value === "custom"
      ? document.getElementById("csvDelayBetween")?.value?.trim()
      : (_csvPresetEl?.value || "500");
    const delayMs = parseInt(delayVal, 10);
    const delayBetween = !isNaN(delayMs) && delayMs >= 500 ? delayMs : 500;
    ui._csvDelayBetween = delayBetween;

    // Warn if the scenario reads ${variables} that no column, Tools tab variable or step gives
    csvMissingColumns(scenarioId, ui.csvParsed.headers).then((missingCols) => {
      if (missingCols.length > 0) showToast(`CSV missing columns used by scenario: ${missingCols.join(", ")}`, "warn");
    });

    updateCsvBadges(0, ui.csvParsed.rows.length, 0, false);
    const status = document.getElementById("csvStatus");
    if (status) status.textContent = "";

    setCsvState('running');

    // Persist CSV data so popup can restore session after reopen
    chrome.storage.local.set({ csvSessionData: { headers: ui.csvParsed.headers, rows: ui.csvParsed.rows, fileName: ui.csvParsed.fileName } });
    // This run's results open the card once, on the first popup after it ends (csv-restore.js).
    chrome.storage.local.remove("csvDoneShown");

    const exportFormat = document.getElementById("csvExportFormat")?.value || "csv";

    chrome.runtime.sendMessage({
      type: "START_CSV_PLAYBACK",
      scenarioId,
      rows: ui.csvParsed.rows,
      delayBetween,
      exportFormat,
    });
  }
  // Hard stop — the row in flight is abandoned and never recorded.
  document.getElementById("pbStopCsvNow")?.addEventListener("click", () => _handleCsvStop("aborted"));
  // Graceful stop — the worker finishes and records the current row, then ends the
  // run through the normal completion path (CSV_ROW_DONE with isLast, then
  // CSV_RUN_DONE), which is what flips the card to its 'done' state. The button
  // latches so a second click cannot be mistaken for "it didn't work".
  document.getElementById("pbStopCsvAfterRow")?.addEventListener("click", (e) => {
    const btn = e.currentTarget;
    chrome.runtime.sendMessage({ type: "STOP_CSV_AFTER_ROW" }, (res) => {
      if (chrome.runtime.lastError) return;
      if (res?.alreadyStopped) { showToast("CSV run already finished", "info"); return; }
      btn.disabled = true;
      btn.textContent = "⏸ Stopping…";
      showToast(`Will stop after row ${(res?.currentRow ?? 0) + 1} finishes`, "info");
    });
  });
  document.getElementById("csvChangeFormat")?.addEventListener("click", () => {
    showConfirm(
      "Changing the export format will clear the current run results. You will need to run again.",
      () => {
        clearCsvDoneBar();
        chrome.runtime.sendMessage({ type: "CLEAR_CSV_SCREENSHOTS" }, () => {
          chrome.runtime.sendMessage({ type: "CLEAR_CSV_RESULTS" }, () => {
            const status = document.getElementById("csvStatus");
            if (status) status.textContent = "";
            updateCsvBadges(0, 0, 0, false);
            setCsvState('idle');
            showToast("Format unlocked — results cleared", "info");
          });
        });
      },
      { title: "Change Export Format?", danger: true, okLabel: "Clear & change" }
    );
  });
  _rememberChoices();
  // Show format-locked warning when user clicks the format area while in done state
  // pointer-events:none on the select lets clicks fall through to this parent div
  document.getElementById("csvFormatRow")?.addEventListener("click", () => {
    const formatSel = document.getElementById("csvExportFormat");
    const locked    = document.getElementById("csvFormatLocked");
    if (!formatSel?.disabled || !locked) return;
    locked.style.display = "";
  });
}
