/**
 * csv/csv-run.js — the CSV data-driven run card: picking the file and scenario,
 * progress badges and countdown, result download.
 */

import { formatStamp } from '../../shared/time-format.js';
import { writtenVarNames } from '../../shared/var-name.js';
import { variableType } from '../../shared/var-order.js';
import { varValueDetail } from '../../shared/var-suggest.js';
import { downloadBlob, downloadCsvText } from '../lib/download.js';
import { attachVarSuggest } from '../ui/var-suggest.js';
import { ui } from '../ui-state.js';
import { showToast } from '../utils.js';
import { getReadVarNames } from '../../shared/var-used.js';
import { parseCSV } from './csv-parse.js';
import { generateResultCsv, generateResultHtml, generateResultXlsx, generateResultZip } from './result-export.js';
import { tallyText } from '../../shared/verdict.js';

/* === CSV DATA-DRIVEN RUN === */

/**
 * The ${names} the steps read that nothing gives a value: no CSV column, no Tools tab
 * variable (each row runs with those under its own columns) and no step of the scenario
 * itself (Read DOM, Screenshot → Variable). Same fields as playback substitutes — see
 * getReadVarNames in shared/var-used.js.
 */
export function missingCsvColumns(actions, headers, tableNames) {
  const given = new Set([...headers, ...tableNames, ...(actions || []).flatMap(writtenVarNames)]);
  return [...getReadVarNames(actions || [])].filter((name) => !given.has(name));
}

/** missingCsvColumns for scenario `scenarioId`, with the Tools tab's variables as they are now. */
export async function csvMissingColumns(scenarioId, headers) {
  const table = await new Promise((r) => chrome.runtime.sendMessage({ type: "GET_VARIABLES" }, (res) => { void chrome.runtime.lastError; r(res); }));
  return missingCsvColumns(ui.scenariosCache[scenarioId]?.actions, headers, Object.keys(table?.variables || {}));
}

/**
 * The names a ZIP Folder name can use: what a row's folder is filled in from
 * (zipEntries) — the CSV's columns, then what the scenario writes (Read DOM,
 * Screenshot → Variable), then the Tools tab variables it reads (a row keeps
 * only the variables its scenario reads or writes). Nothing has to be chosen
 * first: the CSV loaded last (csvSessionData) and the scenario chosen last
 * (csvScenarioId) stand in, and with no scenario at all every Tools tab
 * variable is offered.
 */
async function folderNameVars() {
  const [last, table] = await Promise.all([
    chrome.storage.local.get(["csvSessionData", "csvScenarioId"]),
    new Promise((r) => chrome.runtime.sendMessage({ type: "GET_VARIABLES" }, (res) => { void chrome.runtime.lastError; r(res); })),
  ]);
  const scenarioId = document.getElementById("csvScenarioSelect")?.value || last.csvScenarioId;
  const actions = ui.scenariosCache[scenarioId]?.actions;
  const vars = table?.variables || {};
  const out = [];
  const seen = new Set();
  const add = (name, kind, detail) => { if (!seen.has(name)) { seen.add(name); out.push({ name, kind, detail }); } };
  for (const name of (ui.csvParsed || last.csvSessionData)?.headers || []) add(name, "c", { text: "CSV column" });
  for (const name of (actions || []).flatMap(writtenVarNames)) add(name, "w", { text: "set by the scenario" });
  const dataNames = actions ? [...getReadVarNames(actions)].filter((n) => Object.hasOwn(vars, n)) : Object.keys(vars);
  for (const name of dataNames) add(name, variableType(vars[name]), varValueDetail(vars[name]));
  return out;
}

export function renderCsvScenarioSelect() {
  const sel = document.getElementById("csvScenarioSelect");
  if (!sel) return;
  sel.innerHTML = '<option value="">-- Select scenario --</option>';
  Object.entries(ui.scenariosCache)
    .sort(([, a], [, b]) => (a.name || "").localeCompare(b.name || ""))
    .forEach(([id, s]) => {
      const o = document.createElement("option");
      o.value = id;
      o.textContent = s.name;
      sel.appendChild(o);
    });
}

let _csvCountdownInterval = null;
const COUNTDOWN_TICK_MS = 1000;

/**
 * A finished run: its rows that did not pass and its summary — by verdict when
 * `tally` (shared/verdict.js tallyVerdicts) is known, else by whether a row had a failure.
 */
function _finished(total, failRows, tally) {
  if (!tally) return { failRows, summary: `${total - failRows} passed · ${failRows} failed` };
  return { failRows: total - tally.passed, summary: tallyText(tally) };
}

/** The run's progress and, once `done`, its result (see _finished). */
export function updateCsvBadges(row, total, failRows, done, tally = null) {
  const progText  = document.getElementById("pbPanelCsvProgText");
  const badgeOk   = document.getElementById("pbPanelCsvBadgeOk");
  const badgeFail = document.getElementById("pbPanelCsvBadgeFail");
  const barOk     = document.getElementById("pbPanelBarOk");
  const barFail   = document.getElementById("pbPanelBarFail");
  const statusEl  = document.getElementById("csvStatus");

  const success = row - failRows;
  const pct = total > 0 ? (v) => Math.round(v / total * 100) + "%" : () => "0%";

  if (done) {
    const fin = _finished(total, failRows, tally);
    failRows = fin.failRows;
    const summary = fin.summary;
    if (progText) progText.textContent = summary;
    if (barOk)    barOk.style.width    = pct(total - failRows);
    if (barFail)  barFail.style.width  = pct(failRows);
    if (statusEl) statusEl.textContent = summary;
  } else if (!row) {
    if (progText) progText.textContent = total > 0 ? `Row Done 0 / ${total}` : "";
    if (barOk)    barOk.style.width    = "0%";
    if (barFail)  barFail.style.width  = "0%";
  } else {
    if (progText) progText.textContent = `Row Done ${row} / ${total}`;
    if (barOk)    barOk.style.width    = pct(success);
    if (barFail)  barFail.style.width  = pct(failRows);
  }
  if (badgeOk)   badgeOk.textContent   = `✓ ${done ? total - failRows : success}`;
  if (badgeFail) {
    badgeFail.textContent = `✗ ${failRows}`;
    badgeFail.classList.toggle("has-fail", failRows > 0);
  }
}

export function startCsvCountdown(delayMs) {
  if (!delayMs || delayMs <= 0) return;
  const cdWrap = document.getElementById("pbPanelCsvCountdown");
  const cdText = document.getElementById("pbPanelCsvCdText");
  const cdBar  = document.getElementById("pbPanelCsvCdBar");
  if (!cdWrap) return;

  if (_csvCountdownInterval) clearInterval(_csvCountdownInterval);
  cdWrap.style.display = "block";

  let rem = Math.round(delayMs / 1000);
  if (cdText) cdText.textContent = `⏱ next row in ${rem}s`;
  _csvCountdownInterval = setInterval(() => {
    rem--;
    if (rem <= 0) {
      clearInterval(_csvCountdownInterval);
      if (cdText) cdText.textContent = "";
      if (cdWrap) cdWrap.style.display = "none";
    } else {
      if (cdText) cdText.textContent = `⏱ next row in ${rem}s`;
    }
  }, COUNTDOWN_TICK_MS);

  if (cdBar) {
    // Reset to full-width with no transition first, then apply the transition on the
    // next two rAF ticks so the browser has committed the reset paint before the
    // shrink animation begins. A single rAF is not always enough on Chrome.
    cdBar.style.transition = "none";
    cdBar.style.width = "100%";
    requestAnimationFrame(() => requestAnimationFrame(() => {
      cdBar.style.transition = `width ${delayMs}ms linear`;
      cdBar.style.width = "0%";
    }));
  }
}

export function stopCsvCountdown() {
  if (_csvCountdownInterval) { clearInterval(_csvCountdownInterval); _csvCountdownInterval = null; }
  const cdWrap = document.getElementById("pbPanelCsvCountdown");
  const cdBar  = document.getElementById("pbPanelCsvCdBar");
  if (cdWrap) cdWrap.style.display = "none";
  if (cdBar)  { cdBar.style.transition = "none"; cdBar.style.width = "100%"; }
}

export function initCsvRun() {
  attachVarSuggest(document.getElementById("csvZipFolderName"), { mode: "ref", getEntries: folderNameVars });
  document.getElementById("csvFile")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    const previewEl = document.getElementById("csvPreview");
    if (!file) { ui.csvParsed = null; if (previewEl) previewEl.textContent = ""; return; }

    const reader = new FileReader();
    reader.onload = () => {
      ui.csvParsed = parseCSV(reader.result);
      if (ui.csvParsed) ui.csvParsed.fileName = file.name;
      if (!ui.csvParsed) {
        if (previewEl) previewEl.textContent = "Invalid CSV (need at least 1 header row + 1 data row)";
        chrome.storage.local.remove("csvSessionData");
        return;
      }
      if (previewEl) {
        previewEl.textContent = `${ui.csvParsed.rows.length} rows, columns: ${ui.csvParsed.headers.join(", ")}`;
      }
      chrome.storage.local.set({ csvSessionData: { headers: ui.csvParsed.headers, rows: ui.csvParsed.rows, fileName: file.name } });
    };
    reader.readAsText(file);
  });
  document.getElementById("csvDownloadResult")?.addEventListener("click", () => {
    const format = document.getElementById("csvExportFormat")?.value || "csv";
    if (!ui.csvParsed) { showToast("Reload the original CSV file first", "error"); return; }

    const ts = formatStamp(new Date());

    const fetchResults = cb => chrome.runtime.sendMessage({ type: "GET_CSV_RUN_RESULTS" }, cb);
    const fetchSS      = cb => chrome.runtime.sendMessage({ type: "GET_CSV_SCREENSHOTS" }, cb);

    fetchResults(res => {
      const results = res?.results;
      if (!results?.length) { showToast("No results to download yet", "error"); return; }

      if (format === "csv") {
        const text = generateResultCsv(ui.csvParsed.headers, ui.csvParsed.rows, results);
        downloadCsvText(text, `csv_result_${ts}.csv`);
        showToast("Downloaded — results still available for re-download", "success");
      } else {
        fetchSS(ssRes => {
          const ss         = ssRes?.screenshots || {};
          const ssVarOrder = ssRes?.ssVarOrder  || [];
          if (format === "html") {
            // The scenario chosen last stands in for the one that ran, as for the ZIP's names.
            const sel = document.getElementById("csvScenarioSelect");
            const meta = {
              scenario: sel?.value ? sel.selectedOptions[0]?.textContent || "" : "",
              file: ui.csvParsed.fileName || "",
              version: chrome.runtime.getManifest().version,
              time: new Date().toLocaleString(),
            };
            const html = generateResultHtml(ui.csvParsed.headers, ui.csvParsed.rows, results, ss, ssVarOrder, meta);
            downloadBlob(new Blob([html], { type: "text/html;charset=utf-8;" }), `csv_result_${ts}.html`);
          } else if (format === "xlsx") {
            const blob = generateResultXlsx(ui.csvParsed.headers, ui.csvParsed.rows, results, ss, ssVarOrder);
            downloadBlob(blob, `csv_result_${ts}.xlsx`);
          } else if (format === "zip") {
            const naming = {
              folderName: document.getElementById("csvZipFolderName")?.value || "",
              rowNumber: !!document.getElementById("csvZipRowNumber")?.checked,
            };
            const blob = generateResultZip(ui.csvParsed.headers, ui.csvParsed.rows, results, ss, naming);
            downloadBlob(blob, `csv_screenshots_${ts}.zip`);
          }
          showToast("Downloaded — results still available for re-download", "success");
        });
      }
    });
  });
}
