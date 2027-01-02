/**
 * run/last-run.js — the Last run card: how the last Play or Resume came out
 * (bg/playback.js keeps it as lastRun), its failures, each leading to its action
 * in the list, its bug report (shared/bug-report.js) to copy into an issue, and
 * the steps whose locators did not agree (run/locator-review.js) and the last
 * runs of its scenario (run/run-history.js).
 */

import { buildBugReport } from '../../shared/bug-report.js';
import { LAST_RUN_KEY, LAST_RUN_SHOT_KEY, RUN_HISTORY_KEY } from '../../shared/storage-keys.js';
import { formatStamp } from '../../shared/time-format.js';
import { activeValueText } from '../../shared/var-spec.js';
import { partSpan, verdictLabel } from '../../shared/verdict.js';
import { runAsText } from '../../shared/run-as.js';
import { scenarioList } from '../dom.js';
import { downloadBlob, safeFileName } from '../lib/download.js';
import { previewActions } from '../record/preview.js';
import { initLocatorReview, renderNotesLine } from './locator-review.js';
import { initRunHistory, renderHistory } from './run-history.js';
import { attachModalKeyHandlers, closeModal, openModal } from '../ui/modal.js';
import { ui } from '../ui-state.js';
import { showToast } from '../utils.js';

// The endedAt of the run whose card × hid: the card comes back with the next run.
const DISMISSED_KEY = 'lastRunDismissed';

const _relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "just now", "3 minutes ago", "yesterday". */
function _ago(endedAt) {
  const minutes = Math.round((Date.now() - endedAt) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return _relative.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return hours < 24 ? _relative.format(-hours, 'hour') : _relative.format(-Math.round(hours / 24), 'day');
}

/** Mark the action at `index` in the list just drawn. */
function _markRow(index) {
  const li = document.querySelector(`#actions li.action[data-index="${index}"]`);
  if (!li) return;
  li.classList.add('lr-target');
  li.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/** The failed action in the list: its scenario selected, its row marked. */
function _showAction(scenarioId, index) {
  if (!ui.scenariosCache?.[scenarioId]) { showToast('That scenario no longer exists', 'warn'); return; }
  if (![...scenarioList.options].some((o) => o.value === scenarioId)) {
    showToast('Clear the scenario search or folder filter to show it', 'warn');
    return;
  }
  scenarioList.value = scenarioId;
  scenarioList.dispatchEvent(new Event('change', { bubbles: true }));
  // Once the scenario's own rows are in: the list shown until then (another
  // scenario's) may have a row of that number too.
  previewActions(() => _markRow(index));
}

function _failureButton(run, f) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lr-failure';
  button.dataset.kind = f.kind === 'assert' ? 'assert' : 'broken';
  // A step of another scenario a Switch played: its number is that one's.
  const where = f.scenarioId ? ` in "${f.scenarioName || f.scenarioId}"` : '';
  // textContent: the reason holds text read from the page under test.
  button.textContent = `${f.kind === 'assert' ? '✗' : '⚠'} #${f.index}${where} ${f.label || f.type} — ${f.reason}`;
  // In full: the line is cut to the card's width.
  button.title = `${button.textContent}\nClick to show this action in the list`;
  button.addEventListener('click', () => _showAction(f.scenarioId || run.scenarioId, f.index - 1));
  const li = document.createElement('li');
  li.append(button);
  return li;
}

/** `history`: the runs of its scenario, oldest first (run/run-history.js). */
function _render(card, run, dismissedAt, history) {
  card.hidden = !run?.endedAt || run.endedAt === dismissedAt;
  if (card.hidden) return;
  const status = run.verdict?.status || 'stopped';
  // Passed with no Assert played: it ran to its end, which says nothing of the page.
  const unchecked = status === 'passed' && run.verdict?.checks === 0;
  card.dataset.status = unchecked ? 'unchecked' : status;
  card.querySelector('.lr-verdict').textContent = verdictLabel(status, run.verdict);
  const hint = card.querySelector('.lr-hint');
  if (hint) hint.hidden = !unchecked;
  const name = card.querySelector('.lr-name');
  name.textContent = run.scenarioName || run.scenarioId || '';
  name.title = name.textContent;
  // A part (▶ on the row numbers, run/play-range.js): its steps, and no history.
  const how = [run.part && `▶ ${partSpan(run.part)} only`, runAsText(run.runAs), run.resumed && 'resumed', run.loops > 1 && `${run.loops} loops`].filter(Boolean);
  card.querySelector('.lr-when').textContent = [...how, _ago(run.endedAt)].join(' · ');
  card.querySelector('.lr-failures').replaceChildren(...(run.failures || []).map((f) => _failureButton(run, f)));
  // A report tells a failure: a run that passed, or stopped with none, has nothing to report.
  const report = document.getElementById('lastRunBugReport');
  if (report) report.hidden = status !== 'failed' && status !== 'broken';
  _renderPicks(run);
  renderNotesLine(run);
  renderHistory(history);
}

/** 🎯 The steps whose element was picked again on their failure prompt, and whether it was saved. */
function _renderPicks(run) {
  const list = document.getElementById('lastRunPicks');
  if (!list) return;
  const picks = run.picks || [];
  list.hidden = !picks.length;
  list.replaceChildren(...picks.map((p) => {
    const li = document.createElement('li');
    let how = 'this run only';
    if (p.saved) how = 'saved in the step';
    else if (p.notSaved) how = 'not saved: the step changed since the run began';
    const where = p.scenarioId ? ` in "${ui.scenariosCache?.[p.scenarioId]?.name || p.scenarioId}"` : '';
    const how2 = document.createElement('span');
    how2.className = 'lr-pick-how';
    how2.textContent = ` — ${how}`;
    li.append(`🎯 #${p.index}${where} ${p.label || p.type} → ${p.picked}`, how2);
    return li;
  }));
}

/** The browser, the OS and Pocket QA's version, for the report. */
function _env() {
  const ua = navigator.userAgentData;
  // Chromium names itself next to the branded browser; "Not A Brand" is a decoy.
  const brands = (ua?.brands || []).filter((b) => !/not.?a.?brand/i.test(b.brand));
  const brand = brands.find((b) => b.brand !== 'Chromium') || brands[0];
  const browser = brand ? `${brand.brand} ${brand.version}` : (/Chrome\/(\d+)/.exec(navigator.userAgent)?.[0] || '');
  return { browser, os: ua?.platform || navigator.platform, version: chrome.runtime.getManifest().version };
}

/** "pocketqa-bug-Checkout-2026-10-18_14-03-05.jpg": the run's screenshot when downloaded. */
function _shotName(run) {
  return `pocketqa-bug-${safeFileName(run.scenarioName || run.scenarioId)}-${formatStamp(new Date(run.endedAt))}.jpg`;
}

async function _copy(textarea) {
  try {
    await navigator.clipboard.writeText(textarea.value);
  } catch {
    // The clipboard API wants the document focused; a selection copies without it.
    textarea.select();
    if (!document.execCommand('copy')) { showToast('Could not copy — select the text and copy it', 'error'); return; }
  }
  showToast('Bug report copied — paste it into the issue', 'success');
}

/**
 * The Bug report window of the run `getRun()` gives: the Markdown, typed values
 * hidden until "Include typed values" (never remembered), Copy, and the
 * screenshot to download and attach.
 */
function _initBugReport(getRun) {
  const MODAL = 'bugReportModal';
  const text = document.getElementById('bugReportText');
  const showValues = document.getElementById('bugReportShowValues');
  const shotButton = document.getElementById('bugReportShot');
  if (!text || !showValues || !shotButton) return;
  let shot = null, vars = null, opener = null;
  const render = () => {
    const run = getRun();
    text.value = run ? buildBugReport(run, {
      showValues: showValues.checked, env: _env(), shotName: shot ? _shotName(run) : null, vars,
    }) : '';
  };
  const close = () => closeModal(MODAL, opener);
  attachModalKeyHandlers(MODAL, close);
  document.getElementById('lastRunBugReport')?.addEventListener('click', (e) => {
    opener = e.currentTarget;
    showValues.checked = false;
    // The run kept no variable values: the saved ones, which the report says may differ.
    chrome.storage.local.get([LAST_RUN_SHOT_KEY, 'variables'], (x) => {
      shot = x[LAST_RUN_SHOT_KEY] || null;
      vars = Object.fromEntries(Object.entries(x.variables || {}).map(([k, v]) => [k, activeValueText(v)]));
      shotButton.style.display = shot ? '' : 'none';
      render();
      openModal(MODAL, '#bugReportCopy');
    });
  });
  showValues.addEventListener('change', render);
  document.getElementById('bugReportCopy')?.addEventListener('click', () => _copy(text));
  shotButton.addEventListener('click', async () => {
    const run = getRun();
    if (shot && run) downloadBlob(await (await fetch(shot)).blob(), _shotName(run));
  });
  document.getElementById('bugReportClose')?.addEventListener('click', close);
}

export function initLastRun() {
  const card = document.getElementById('lastRunCard');
  if (!card) return;
  let shown = null;
  let history = [];
  const load = () => chrome.storage.local.get([LAST_RUN_KEY, DISMISSED_KEY, RUN_HISTORY_KEY], (x) => {
    shown = x[LAST_RUN_KEY] || null;
    history = (shown && x[RUN_HISTORY_KEY]?.[shown.scenarioId]) || [];
    _render(card, shown, x[DISMISSED_KEY], history);
  });
  // The card tells the verdict now; the badge stops telling it.
  const clearBadge = () => chrome.runtime.sendMessage({ type: 'CLEAR_RUN_VERDICT' }, () => void chrome.runtime.lastError);
  document.getElementById('lastRunDismiss')?.addEventListener('click', () => {
    card.hidden = true;
    if (shown?.endedAt) chrome.storage.local.set({ [DISMISSED_KEY]: shown.endedAt });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[LAST_RUN_KEY]) {
      load();
      clearBadge(); // a run that ended while the popup was open
    } else if (changes[RUN_HISTORY_KEY]) load(); // written right after lastRun
  });
  _initBugReport(() => shown);
  initLocatorReview(() => shown, _showAction);
  initRunHistory(() => ({ id: shown?.scenarioId, name: shown?.scenarioName || shown?.scenarioId || '', entries: history }));
  load();
  clearBadge();
}
