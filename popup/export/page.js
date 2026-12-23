/**
 * export/page.js — export.html: the Export Code card and the export dialog of
 * popup.html, taken from it as they are and wired by the same modules, so the
 * dashboard's Export code page cannot drift from the popup's.
 *
 * ?scenario=<id> picks the scenario, ?lang=js|py|pw|rf|java opens that format.
 */

import { ui } from '../ui-state.js';
import { initExportBookmarklet } from '../export-bookmarklet.js';
import { initExportSelenium } from '../export-selenium.js';
import { initExportPlaywright } from '../export-playwright.js';
import { initExportRobot } from '../export-robot.js';
import { initExportJava } from '../export-java.js';
import { initExportCodeCard, renderExportCodeSelect } from './code-card.js';
import { THEME_KEY } from '../../shared/storage-keys.js';
import '../../shared/ui/select-fit.js';

const BUTTON = { js: 'exportBookmarklet', py: 'exportSelenium', pw: 'exportPlaywright', rf: 'exportRobot', java: 'exportJava' };

const theme = (t) => document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');

async function start() {
  const html = await (await fetch(chrome.runtime.getURL('popup.html'))).text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.getElementById('exportSide').append(document.adoptNode(doc.getElementById('exportCodeSelect').closest('.card')));
  document.getElementById('exportMain').append(document.adoptNode(doc.getElementById('exportModal')));

  const { scenarios = {}, folders = {}, [THEME_KEY]: t } = await chrome.storage.local.get(['scenarios', 'folders', THEME_KEY]);
  theme(t);
  ui.scenariosCache = scenarios;
  ui.foldersCache = folders;
  [initExportBookmarklet, initExportSelenium, initExportPlaywright, initExportRobot, initExportJava, initExportCodeCard].forEach((f) => f());

  const q = new URLSearchParams(location.search);
  const sel = document.getElementById('exportCodeSelect');
  renderExportCodeSelect();
  if (scenarios[q.get('scenario')]) { sel.value = q.get('scenario'); sel.dispatchEvent(new Event('change')); }
  // Opening a format hides the hint; a new scenario opens the format shown again.
  const shown = () => document.getElementById('exportModal').classList.contains('show');
  for (const id of Object.values(BUTTON)) document.getElementById(id)?.addEventListener('click', () => { document.getElementById('exportHint').hidden = true; });
  sel.addEventListener('change', () => {
    const open = document.getElementById('exportModal').dataset.format;
    if (sel.value && shown() && BUTTON[open]) document.getElementById(BUTTON[open]).click();
  });
  const lang = BUTTON[q.get('lang')] || (sel.value ? BUTTON.js : null);
  if (lang && sel.value) document.getElementById(lang).click();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[THEME_KEY]) theme(changes[THEME_KEY].newValue);
    if (changes.scenarios || changes.folders) {
      if (changes.scenarios) ui.scenariosCache = changes.scenarios.newValue || {};
      if (changes.folders) ui.foldersCache = changes.folders.newValue || {};
      renderExportCodeSelect();
    }
  });
}

start().catch((e) => { console.error('[EXPORT]', e); document.getElementById('exportHint').textContent = 'Could not load Export Code.'; });
