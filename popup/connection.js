/**
 * connection.js — Popup status indicator.
 *
 * Responsibilities:
 *  - Drive the "Now Playing" bar, mini panel, and progress bar based on
 *    background playback/recording state polled via GET_EXTENSION_STATUS.
 *  - Throttle the poll rate: 150 ms while active, 2 000 ms when idle.
 */

// How often the status line is refreshed while nothing runs.
const STATUS_REFRESH_MS = 2000;

let _lastActiveState = false;
let statusInterval = null;

let _panelOpen = false;
// Guards the "done" bar hold period: while true, the idle branch of
// updateStatusIndicator must not call _setNowPlaying(false) and clear the bar.
let _csvDoneActive = false;
let _csvDoneTimeout = null;

function _setNowPlaying(show, { icon = '▶', name = '', step = '', pct = 0, paused = false, halt = false, canPause = false, pausing = false } = {}) {
  const bar      = document.getElementById('nowPlayingBar');
  const iconEl   = document.getElementById('nowPlayingIcon');
  const nameEl   = document.getElementById('nowPlayingName');
  const stepEl   = document.getElementById('nowPlayingStep');
  const fill     = document.getElementById('nowPlayingFill');
  const thinBar  = document.getElementById('playbackProgressWrap');
  if (!bar) return;
  if (!show) {
    bar.style.display = 'none';
    if (thinBar) thinBar.style.display = '';
    _setPanelOpen(false);
    return;
  }
  bar.style.display = '';
  if (thinBar) thinBar.style.display = 'none'; // hidden — step shown in Now Playing bar
  bar.classList.toggle('paused', paused);
  bar.classList.toggle('halt', halt); // ⏸ waiting before a step: ▶ Go on / ⤼ Step show
  bar.classList.toggle('can-pause', canPause); // ⏸ Pause shows
  const pauseBtn = document.getElementById('nowPlayingPause');
  if (pauseBtn) { pauseBtn.disabled = pausing; pauseBtn.textContent = pausing ? '⏸ Pausing…' : '⏸ Pause'; }
  if (iconEl) iconEl.textContent = icon;
  if (nameEl) nameEl.textContent = name;
  if (stepEl) stepEl.textContent = step;
  if (fill) fill.style.width = `${Math.round(pct)}%`;
  bar.title = `${name}${step ? ` — ${step}` : ''} · click for details`;
}

/** The run line as the page's run panel words it (status.run, bg/run-panel.js); `fallback` until the run has its tab. */
function _showRun(run, fallback) {
  if (!run) { _setNowPlaying(true, fallback); return; }
  let icon = '▶';
  if (run.paused || run.pausing) icon = '⏸';
  else if (run.waiting) icon = '⏳';
  _setNowPlaying(true, {
    icon, name: run.head, step: run.counter, pct: run.pct, paused: run.paused || !!run.pausing, halt: !!run.halt,
    canPause: !!run.canPause && !run.paused, pausing: !!run.pausing,
  });
}

function _setPanelOpen(open) {
  _panelOpen = open;
  const panel = document.getElementById('playbackPanel');
  const bar   = document.getElementById('nowPlayingBar');
  if (panel) panel.style.display = open ? 'block' : 'none';
  if (bar)   bar.setAttribute('aria-expanded', String(open));
}

function _updatePanel({ name = '', origName = '', progress = '', pct = 0, csvRow = 0, csvTotal = 0 } = {}) {
  const nameEl   = document.getElementById('pbPanelName');
  const origRow  = document.getElementById('pbPanelSwitchedRow');
  const origEl   = document.getElementById('pbPanelOrigName');
  const progEl   = document.getElementById('pbPanelProgress');
  const fill     = document.getElementById('pbPanelFill');
  const csvRowEl = document.getElementById('pbPanelCsvRow');
  const csvFill  = document.getElementById('pbPanelCsvFill');
  const csvRowWrap = document.getElementById('pbPanelCsvRowWrap');
  if (nameEl) nameEl.textContent = name;
  const isSwitched = origName && origName !== name;
  if (origRow) origRow.style.display = isSwitched ? 'flex' : 'none';
  if (origEl)  origEl.textContent = origName;
  if (progEl)  progEl.textContent = progress;
  if (fill)    fill.style.width = Math.round(pct) + '%';
  // CSV row progress
  const csvPrgWrap = document.getElementById('pbPanelCsvProgressWrap');
  if (csvRowWrap)  csvRowWrap.style.display  = csvTotal > 0 ? 'flex'  : 'none';
  if (csvPrgWrap)  csvPrgWrap.style.display  = csvTotal > 0 ? 'block' : 'none';
  if (csvRowEl && csvTotal > 0) csvRowEl.textContent = `${csvRow}/${csvTotal}`;
  if (csvFill && csvTotal > 0)  csvFill.style.width = Math.round(csvRow / csvTotal * 100) + '%';
}

/* === Progress Bar (private) === */

function _setProgress(show, current, total) {
  const playbackProgressWrap = document.getElementById('playbackProgressWrap');
  const playbackProgressFill = document.getElementById('playbackProgressFill');

  if (!playbackProgressWrap || !playbackProgressFill) return;
  if (show && total > 0) {
    playbackProgressWrap.classList.add('show');
    playbackProgressFill.style.width = Math.round((current / total) * 100) + '%';
    const progressLabel = document.getElementById('playbackProgressLabel');
    if (progressLabel) progressLabel.textContent = `Action ${current}/${total}`;
  } else {
    playbackProgressWrap.classList.remove('show');
    playbackProgressFill.style.width = '0%';
    const progressLabel = document.getElementById('playbackProgressLabel');
    if (progressLabel) progressLabel.textContent = '';
  }
}

/**
 * Switch the status-poll interval based on whether the extension is active.
 * 150 ms while recording/playing keeps the progress bar and step counter
 * visually smooth. 2 000 ms when idle avoids unnecessary background CPU usage.
 * Rate changes are applied only when the state actually transitions so we don't
 * reset a running interval on every poll tick.
 */
function _scheduleNextPoll(isActive) {
  if (isActive === _lastActiveState) return;
  _lastActiveState = isActive;
  if (statusInterval) clearInterval(statusInterval);
  statusInterval = setInterval(updateStatusIndicator, isActive ? 150 : 2000);
}

/**
 * Poll GET_EXTENSION_STATUS once and sync all UI elements to the response:
 * status dot, text badge, "Now Playing" bar, detail panel, and progress bar.
 * Called on a recurring interval managed by `_scheduleNextPoll`.
 */
/**
 * Start and Stop as the recording stands: while one runs, Start says so and
 * cannot start another, and Stop is the button to press. Start used to stay
 * green, with only a small "● REC" in the header to tell.
 */
function _syncRecordButtons(recording) {
  const start = document.getElementById('startRecord');
  const stop = document.getElementById('stopRecord');
  if (!start || !stop || start.disabled === recording) return;
  start.disabled = recording;
  start.textContent = recording ? '● Recording…' : '▶ Start Recording';
  start.classList.toggle('primary-gradient', !recording);
  start.classList.toggle('secondary', recording);
  stop.classList.toggle('danger', recording);
  stop.classList.toggle('secondary', !recording);
}

/** The dot as the tab's own state has it when nothing runs: green on, grey off (tab-activation.js). */
function _restoreIdleDot(statusDot) {
  if (statusDot) statusDot.className = statusDot.dataset.idleClass || 'status-dot';
}

function updateStatusIndicator() {
  const statusDot = document.getElementById('statusDot');
  const statusIndicator = document.getElementById('statusIndicator');
  const statusText = document.getElementById('statusText');
  const scenarioList = document.getElementById('scenarioList');

  chrome.runtime.sendMessage({ type: 'GET_EXTENSION_STATUS' }, (status) => {
    _syncRecordButtons(!chrome.runtime.lastError && !!status?.recording);
    // While a run is on (paused on a failed step too), the Last run card would
    // show the run before it — a "✓ Passed" next to a run stuck at step 3.
    // The card comes back with this run's result once it ends.
    document.body.toggleAttribute('data-running',
      !chrome.runtime.lastError && !!(status?.playing || status?.sequencePlaying || status?.csvPlaying));
    if (chrome.runtime.lastError || !status) {
      if (statusIndicator) {
        statusIndicator.classList.remove('active', 'recording', 'playing', 'sequence');
      }
      _restoreIdleDot(statusDot);
      if (statusText) statusText.textContent = '';
      _setProgress(false, 0, 0);
      _scheduleNextPoll(false);
      return;
    }

    if (status.recording) {
      statusIndicator.classList.add('active', 'recording');
      statusIndicator.classList.remove('playing', 'sequence');
      if (statusText) statusText.textContent = '● REC';
      if (statusDot) statusDot.className = 'status-dot recording';
      if (status.recordingScenarioId && scenarioList && !scenarioList.value) {
        scenarioList.value = status.recordingScenarioId;
      }
      _setNowPlaying(false);
      _setProgress(false, 0, 0);
      _scheduleNextPoll(true);
    } else if (status.sequencePlaying) {
      statusIndicator.classList.add('active', 'sequence');
      statusIndicator.classList.remove('recording', 'playing');
      const seqProgress = `${status.currentScenarioIndex + 1}/${status.totalScenarios}`;
      if (statusText) statusText.textContent = '▶▶';
      if (statusDot) statusDot.className = 'status-dot active';
      const seqPct = status.totalScenarios > 0 ? (status.currentScenarioIndex + 1) / status.totalScenarios * 100 : 0;
      _showRun(status.run, { icon: '▶▶', name: status.scenarioName || 'Sequence', step: `seq ${seqProgress}`, pct: seqPct });
      _updatePanel({
        name: status.scenarioName || 'Sequence',
        origName: '',
        progress: seqProgress,
        pct: seqPct,
      });
      _setProgress(true, status.currentScenarioIndex + 1, status.totalScenarios);
      _scheduleNextPoll(true);
    } else if (status.playing) {
      statusIndicator.classList.add('active', 'playing');
      statusIndicator.classList.remove('recording', 'sequence');
      const stepProgress = `${status.actionIndex + 1}/${status.totalActions}`;
      // CSV: show row context in step
      const csvStep = status.csvPlaying
        ? `row ${status.csvCurrentRow + 1}/${status.csvTotalRows} · ${stepProgress}`
        : stepProgress;
      if (statusText) statusText.textContent = '▶';
      if (statusDot) statusDot.className = 'status-dot active';
      const isSwitched = !!(status.originalScenarioName && status.scenarioName !== status.originalScenarioName);
      const stepPct = status.totalActions > 0 ? (status.actionIndex + 1) / status.totalActions * 100 : 0;
      _showRun(status.run, { name: status.scenarioName || '', step: csvStep, pct: stepPct });
      _updatePanel({
        name: status.scenarioName || '',
        origName: isSwitched ? status.originalScenarioName : '',
        progress: csvStep,
        pct: stepPct,
        csvRow: status.csvPlaying ? status.csvCurrentRow + 1 : 0,
        csvTotal: status.csvPlaying ? status.csvTotalRows : 0,
      });
      _setProgress(true, status.actionIndex + 1, status.totalActions);
      _scheduleNextPoll(true);
    } else if (status.csvPlaying) {
      // Between CSV rows (delay phase) — keep bar visible
      statusIndicator.classList.add('active', 'playing');
      statusIndicator.classList.remove('recording', 'sequence');
      if (statusText) statusText.textContent = '▶';
      if (statusDot) statusDot.className = 'status-dot active';
      const betweenStep = `row ${status.csvCurrentRow + 1}/${status.csvTotalRows} · waiting…`;
      const rowPct = status.csvTotalRows > 0 ? status.csvCurrentRow / status.csvTotalRows * 100 : 0;
      _showRun(status.run, { icon: '⏳', name: status.csvScenarioName || '', step: betweenStep, pct: rowPct });
      _updatePanel({
        name: status.csvScenarioName || '',
        origName: '',
        progress: betweenStep,
        pct: rowPct,
        csvRow: status.csvCurrentRow + 1,
        csvTotal: status.csvTotalRows,
      });
      _setProgress(true, status.csvCurrentRow, status.csvTotalRows);
      _scheduleNextPoll(true);
    } else {
      statusIndicator.classList.remove('active', 'recording', 'playing', 'sequence');
      // The red dot of a recording that just stopped would stay until the popup reopened.
      _restoreIdleDot(statusDot);
      if (statusText) statusText.textContent = '';
      if (!_csvDoneActive) _setNowPlaying(false);
      _setProgress(false, 0, 0);
      _scheduleNextPoll(false);
    }
  });
}

/**
 * Show the "CSV run complete" bar and hold it for 3 minutes.
 *
 * The 3-minute hold gives users time to read the summary, click into the
 * results panel, or copy data before the bar auto-dismisses. It is intentionally
 * longer than the active-playback poll interval (150 ms) — without the
 * `_csvDoneActive` flag the idle branch of `updateStatusIndicator` would clear
 * the bar on the very next poll tick.
 *
 * @param {string} scenarioName - Scenario label shown in the bar.
 * @param {string} summary      - Short result string (e.g. "12 ok · 1 fail").
 */
export function setCsvDoneBar(scenarioName, summary) {
  _csvDoneActive = true;
  clearTimeout(_csvDoneTimeout);
  _setNowPlaying(true, { icon: '✓', name: scenarioName, step: summary, pct: 100 });
  _updatePanel({ name: scenarioName, progress: summary, pct: 100 });
  const bar = document.getElementById('nowPlayingBar');
  if (bar) bar.classList.add('csv-done');
  _csvDoneTimeout = setTimeout(() => {
    _csvDoneActive = false;
    _csvDoneTimeout = null;
    const b = document.getElementById('nowPlayingBar');
    if (b) b.classList.remove('csv-done');
    _setNowPlaying(false);
  }, 3 * 60 * 1000);
}

/** Imperatively dismiss the CSV done bar (e.g. when a new run starts or format is changed). */
export function clearCsvDoneBar() {
  _csvDoneActive = false;
  clearTimeout(_csvDoneTimeout);
  _csvDoneTimeout = null;
  const bar = document.getElementById('nowPlayingBar');
  if (bar) bar.classList.remove('csv-done');
  _setNowPlaying(false);
}

export function openPbPanel() { _setPanelOpen(true); }

// Bootstrap: run an immediate poll and start the idle (2 s) interval.
// The interval is later tightened to 150 ms by _scheduleNextPoll when playback
// or recording is detected.
const _statusIndicator = document.getElementById('statusIndicator');
if (_statusIndicator) {
  updateStatusIndicator();
  statusInterval = setInterval(updateStatusIndicator, STATUS_REFRESH_MS);
}

document.getElementById('nowPlayingBar')?.addEventListener('click', () => {
  _setPanelOpen(!_panelOpen);
});

// ⏸ Pause a run, and one waiting before a step goes on, as from the page panel's buttons (bg/playback/breakpoints.js).
for (const [id, type] of [['nowPlayingPause', 'RUN_PAUSE'], ['nowPlayingGoOn', 'RUN_GO_ON'], ['nowPlayingStepOn', 'RUN_STEP']]) {
  document.getElementById(id)?.addEventListener('click', (e) => {
    e.stopPropagation();
    chrome.runtime.sendMessage({ type });
  });
}

// The mini panel's Stop and the run line's own (as the page panel's): the run ends, whatever kind.
for (const id of ['pbPanelStop', 'nowPlayingStop']) {
  document.getElementById(id)?.addEventListener('click', (e) => {
    e.stopPropagation();
    // STOP_SEQUENCE_PLAYBACK, not STOP_SEQUENCE — the latter has no handler and
    // only produced an unchecked-lastError warning. Sequences happened to stop
    // anyway because STOP_PLAYBACK also clears sequencePlayback.active, which
    // would have quietly stopped being true after any refactor of that handler.
    chrome.runtime.sendMessage({ type: 'STOP_PLAYBACK' });
    chrome.runtime.sendMessage({ type: 'STOP_SEQUENCE_PLAYBACK' });
    chrome.runtime.sendMessage({ type: 'STOP_CSV_PLAYBACK' });
    _setPanelOpen(false);
  });
}
