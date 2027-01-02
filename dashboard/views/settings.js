/**
 * settings.js — Settings (the popup's Settings tab: the same keys, saved as it
 * saves them) and Data & backup (what is stored, the full backup and restore of
 * the popup's Import / Export card, and starting over).
 */

import { DEFAULT_HOTKEYS, formatKeyEvent } from '../../popup/settings.js';
import { clearRecent } from '../../shared/recent-captures.js';
import { clearRunValues, runValuesSize } from '../../shared/run-values.js';
import { bytes, plural, when } from '../format.js';
import { $, $$, ask, btn, download, esc, titleRow, toast } from '../ui.js';
import { send } from '../store.js';

const HOTKEY_NAMES = {
  startRecord: 'Start recording', stopRecord: 'Stop recording', screenshot: 'Screenshot', screenshotFull: 'Full-page screenshot',
  screenshotScrollV: 'Scroll capture · down', screenshotScrollH: 'Scroll capture · across', segV: 'Segment capture · down',
  segH: 'Segment capture · across', segStop: 'Segment capture · stop and save', screenshotElement: 'Element screenshot',
};
// bg/notify.js NOTIFY_DEFAULT: an absent key is on.
const NOTIFY = [['notifyOnComplete', 'A run ended', 'Its verdict: passed, failed, test broken or stopped.'], ['notifyOnError', 'Errors', 'A run could not start, a page could not be captured.'],
  ['notifyOnCapture', 'Captures', 'Saved and copied, or not copied.'], ['notifyOnSchedule', 'Scheduled runs', 'A schedule started a run.']];

const sw = (id, area, on, title, desc) => `<div class="sw-row"><div class="what"><b>${title}</b><span>${desc}</span></div><label class="switch"><input type="checkbox" data-key="${id}" data-area="${area}" ${on ? 'checked' : ''} aria-label="${title}"><span></span></label></div>`;

export function settings(r, ctx) {
  const { raw } = ctx;
  const S = raw.sync || {};
  const t = document.documentElement.dataset.theme;
  const hk = { ...DEFAULT_HOTKEYS, ...(S.hotkeys || {}) };
  const st = raw.updateStatus;
  const version = chrome.runtime.getManifest().version;
  const latest = st?.state === 'unavailable' ? 'unknown (not installed from the Web Store)' : st?.latestVersion || '—';
  return {
    title: 'Settings',
    html: `${titleRow({ h1: 'Settings', sub: 'The popup’s Settings tab. Every change saves itself and reaches the popup at once.' })}
    <div style="max-width:1100px">
      <section class="set"><div><h2>Appearance</h2><p>Light or dark, here, in the popup and in every Pocket QA page.</p></div><div class="panel">
        <div class="field"><span>Theme</span><div class="seg" role="group" aria-label="Theme"><button type="button" data-theme-pick="light" aria-pressed="${t === 'light'}">Light</button><button type="button" data-theme-pick="dark" aria-pressed="${t === 'dark'}">Dark</button></div></div>
      </div></section>
      <section class="set"><div><h2>Tabs</h2><p>Where Pocket QA records, picks and listens to hotkeys.</p></div><div class="panel">
        ${sw('allowAllTabs', 'local', raw.allowAllTabs, 'Allow on all tabs', 'Every web page counts as turned on. Off: each tab is turned on by hand.')}
      </div></section>
      <section class="set"><div><h2>Hotkeys</h2><p>Synced across your devices. Recording hotkeys work only on tabs Pocket QA is on.</p></div><div class="panel" style="gap:0">
        ${Object.entries(HOTKEY_NAMES).map(([k, name], i) => `<div style="display:flex;align-items:center;gap:10px;min-height:40px;${i ? 'border-top:1px solid var(--border)' : ''}"><span style="flex:1">${name}</span><span class="kbd">${esc(hk[k] || '—')}</span><button class="btn sm quiet" type="button" data-hotkey="${k}">Set</button></div>`).join('')}
        <div style="padding-top:12px">${btn('Reset to defaults', { act: 'reset-hotkeys', cls: 'sm' })}</div>
      </div></section>
      <section class="set"><div><h2>Screenshot</h2><p>How captures are named and saved. Every capture is also copied to the clipboard.</p></div><div class="panel">
        <div class="two-col">
          <div class="field"><span>Save</span><div class="seg" role="group" aria-label="Save mode"><button type="button" aria-pressed="${S.screenshotSaveMode !== 'ask'}" data-save="auto">To Downloads</button><button type="button" aria-pressed="${S.screenshotSaveMode === 'ask'}" data-save="ask">Ask where</button></div></div>
          <label class="field"><span>File name prefix</span><input type="text" value="${esc(S.screenshotPrefix || 'screenshot')}" data-text="screenshotPrefix" data-area="sync"></label>
        </div>
        <div class="field"><span>Open ✂ Edit in</span><div class="seg" role="group" aria-label="Open Edit in"><button type="button" aria-pressed="${S.editorOpenIn === 'dashboard'}" data-edit-in="dashboard">Dashboard page</button><button type="button" aria-pressed="${S.editorOpenIn !== 'dashboard'}" data-edit-in="window">Maximized window</button></div></div>
        ${sw('screenshotTypeInName', 'sync', S.screenshotTypeInName, 'Capture type in the name', 'Adds _visible, _full, _element… after the prefix.')}
        ${sw('watermarkEnabled', 'local', raw.watermarkEnabled, 'Watermark', 'Writes the text below in the corner of every capture.')}
        <div class="two-col">
          <label class="field"><span>Watermark text</span><input type="text" value="${esc(raw.watermarkFormat || '')}" data-text="watermarkFormat" data-area="local" placeholder="{url} · {date}"></label>
          <label class="field"><span>Watermark size (px)</span><input type="number" min="8" max="48" value="${esc(raw.watermarkFontSize ?? 13)}" data-num="watermarkFontSize" data-area="local" data-min="8" data-max="48"></label>
        </div>
        <div class="two-col">
          <label class="field"><span>Segment speed · down</span><input type="number" min="0.1" max="10" step="0.1" value="${esc(S.segScrollSpeedV ?? 2)}" data-num="segScrollSpeedV" data-area="sync" data-min="0.1" data-max="10"></label>
          <label class="field"><span>Segment speed · across</span><input type="number" min="0.1" max="10" step="0.1" value="${esc(S.segScrollSpeedH ?? 2)}" data-num="segScrollSpeedH" data-area="sync" data-min="0.1" data-max="10"></label>
        </div>
        ${sw('screenshotCountdownEnabled', 'local', raw.countdownEnabled, 'Countdown before a capture', 'Time to open a menu or hover before the picture is taken.')}
        <label class="field"><span>Countdown (s)</span><input type="number" min="1" max="10" value="${esc(raw.countdownSeconds ?? 3)}" data-num="screenshotCountdownSeconds" data-area="local" data-min="1" data-max="10" style="width:120px"></label>
      </div></section>
      <section class="set"><div><h2>Notifications</h2><p>What the extension tells you about while you work elsewhere.</p></div><div class="panel">
        ${NOTIFY.map(([k, title, desc]) => sw(k, 'sync', S[k] === undefined ? true : !!S[k], title, desc)).join('')}
      </div></section>
      <section class="set"><div><h2>Version</h2><p>Updates come from the Chrome Web Store. Install one from the popup.</p></div><div class="panel">
        <div class="sw-row"><div class="what"><b>Pocket QA ${esc(version)}</b><span>Latest: ${esc(latest)} · checked ${st?.checkedAt ? esc(when(st.checkedAt, Date.now())) : 'never'}</span></div>${btn('Check now', { act: 'check', cls: 'sm', ic: 'refresh' })}</div>
      </div></section>
    </div>`,
    mount(el) {
      const save = (area, obj) => chrome.storage[area].set(obj).then(() => toast('Saved'), (e) => toast(`Not saved: ${e.message}`));
      $$('[data-theme-pick]', el).forEach((b) => (b.onclick = () => ctx.setTheme(b.dataset.themePick)));
      $$('[data-key]', el).forEach((c) => (c.onchange = () => save(c.dataset.area, { [c.dataset.key]: c.checked })));
      $$('[data-save]', el).forEach((b) => (b.onclick = () => save('sync', { screenshotSaveMode: b.dataset.save })));
      $$('[data-edit-in]', el).forEach((b) => (b.onclick = () => save('sync', { editorOpenIn: b.dataset.editIn })));
      $$('[data-text]', el).forEach((i) => (i.onchange = () => save(i.dataset.area, { [i.dataset.text]: i.value.trim() || (i.dataset.text === 'screenshotPrefix' ? 'screenshot' : '') })));
      $$('[data-num]', el).forEach((i) => (i.onchange = () => {
        const v = Math.min(+i.dataset.max, Math.max(+i.dataset.min, parseFloat(i.value) || +i.dataset.min));
        save(i.dataset.area, { [i.dataset.num]: i.dataset.num === 'segScrollSpeedV' || i.dataset.num === 'segScrollSpeedH' ? v : Math.round(v) });
      }));
      let capturing = null;
      const onKey = (e) => {
        if (!capturing) return;
        e.preventDefault();
        e.stopPropagation();
        const b = capturing;
        if (e.key === 'Escape') { capturing = null; b.textContent = 'Set'; return; }
        const combo = formatKeyEvent(e);
        if (!combo || ['Ctrl', 'Alt', 'Shift', 'Meta'].includes(combo)) return;
        capturing = null;
        save('sync', { hotkeys: { ...hk, [b.dataset.hotkey]: combo } });
      };
      document.addEventListener('keydown', onKey, true);
      el.addEventListener('click', (e) => {
        const h = e.target.closest('[data-hotkey]');
        if (h) { if (capturing) capturing.textContent = 'Set'; capturing = h; h.textContent = 'Press keys…'; return; }
        const a = e.target.closest('[data-act]')?.dataset.act;
        if (a === 'reset-hotkeys') save('sync', { hotkeys: DEFAULT_HOTKEYS });
        if (a === 'check') { toast('Checking…'); send('CHECK_FOR_UPDATE').then((res) => toast(res?.updateStatus?.latestVersion ? `Latest: ${res.updateStatus.latestVersion}` : 'Checked')); }
      });
      return () => document.removeEventListener('keydown', onKey, true);
    },
  };
}

// What each key holds, for the table of what is stored; keys not named here are listed as they are.
const HOLDS = {
  scenarios: 'Scenarios and their actions', folders: 'Folders', variables: 'Global variables', variableOrder: 'Order of the variables', schedules: 'Scheduled runs',
  runHistory: 'Last 20 runs per scenario', lastRun: 'The last run, step by step', lastRunShot: 'Picture of the page when the last run ended',
  hl_v1: 'Highlights', hl_patterns_v1: 'URL patterns for highlights', apiCasesState: 'API requests and environments', dbtoolsSessions: 'DB sessions',
  activatedTabs: 'Tabs Pocket QA is on', exportCodeSettings: 'Export Code settings per format', hotkeys: 'Hotkeys',
};

export function data(r, ctx) {
  const { m } = ctx;
  return {
    title: 'Data & backup',
    html: `${titleRow({ h1: 'Data & backup', sub: '<span id="dataSum">Everything Pocket QA keeps in this browser.</span>',
      acts: `${btn('Restore from file', { act: 'restore', ic: 'up' })}${btn('Download backup', { act: 'backup', cls: 'primary', ic: 'down' })}` })}
    <input type="file" id="restoreFile" accept="application/json,.json" hidden>
    <div class="grid">
      <section class="card c5 stretch"><div class="card-head"><h2>Storage</h2></div><div id="meters"></div>
        <p class="muted" style="margin:0;font-size:13px">Recent captures keeps 20 pictures or 50 MB, whichever comes first.</p></section>
      <section class="card c7 stretch"><div class="card-head"><h2>Import and export</h2></div>
        <div style="display:grid;gap:10px">
          <div class="sw-row"><div class="what"><b>Scenarios and folders</b><span>One scenario, a folder or a file of them, as JSON.</span></div><div class="row-acts">${btn('Open', { href: '#/scenarios', cls: 'sm' })}</div></div>
          <div class="sw-row"><div class="what"><b>Highlights</b><span>Every highlight with its page, colour and note.</span></div><div class="row-acts">${btn('Export', { href: '#/highlights', cls: 'sm' })}</div></div>
          <div class="sw-row"><div class="what"><b>API requests</b><span>Postman Collection v2.1, from the API tests page.</span></div><div class="row-acts">${btn('Open', { href: '#/api', cls: 'sm' })}</div></div>
          <div class="sw-row"><div class="what"><b>Full backup</b><span title="Everything in chrome.storage.local and sync. Pictures and the variable values of runs stay on this computer.">All settings and records, without pictures or run values.</span></div><div class="row-acts">${btn('Download', { act: 'backup', cls: 'sm', ic: 'down' })}</div></div>
        </div></section>
      <section class="card c12"><div class="card-head"><h2>What is stored</h2><div class="meta" id="keyCount"></div></div>
        <div class="table-wrap"><table class="stack fixed t-keys"><thead><tr><th>Key</th><th>Holds</th><th>Where</th><th class="num">Size</th></tr></thead><tbody id="keys"><tr><td colspan="4" class="muted">Reading…</td></tr></tbody></table></div></section>
      <section class="card c12" style="border-color:color-mix(in srgb,var(--bad) 40%,var(--border))"><div class="card-head"><h2>Start over</h2></div>
        <div class="sw-row"><div class="what"><b>Clear recent captures</b><span>Forgets the ${plural(m.captures.length, 'picture')} in the list. Files already saved stay.</span></div>${btn('Clear captures', { act: 'clear-caps', cls: 'danger sm' })}</div>
        <div class="sw-row" style="margin-top:12px"><div class="what"><b>Clear run values</b><span>Forgets the variable values the last runs used. The runs stay in the history.</span></div>${btn('Clear values', { act: 'clear-values', cls: 'danger sm' })}</div>
        <div class="sw-row" style="margin-top:12px"><div class="what"><b>Delete all Pocket QA data</b><span>Scenarios, runs, schedules, highlights, variables, requests and settings. Download a backup first: this cannot be undone.</span></div>${btn('Delete everything', { act: 'wipe', cls: 'danger sm' })}</div></section>
    </div>`,
    async mount(el) {
      const file = $('#restoreFile', el);
      const paintValues = async () => {
        const { records, bytes: size } = await runValuesSize();
        const row = $('#runValuesRow', el);
        if (row) row.innerHTML = `<td class="mono">PocketQA_RunValues</td><td>Variable values of the last runs · ${records}</td><td class="muted">IndexedDB</td><td class="num">${bytes(size)}</td>`;
      };
      file.onchange = async () => {
        const f = file.files[0];
        file.value = '';
        if (!f) return;
        let backup;
        try { backup = JSON.parse(await f.text()); } catch { toast(`${f.name} is not a Pocket QA backup`); return; }
        const yes = await ask({ title: 'Restore all data?', body: '<p>This overwrites your scenarios, folders, variables, schedules, highlights and settings with the file’s. It cannot be undone: download a backup first if you want to keep what is here.</p>', buttons: [['Restore', true]], danger: true });
        if (!yes) return;
        const res = await send('RESTORE_ALL_DATA', { data: backup });
        toast(res?.success ? res.warning || 'Data restored' : `Restore failed: ${res?.error || 'unknown'}`);
      };
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-act]')?.dataset.act;
        if (a === 'restore') file.click();
        if (a === 'backup') {
          const res = await send('GET_ALL_DATA');
          if (!res?.data) { toast('Backup failed'); return; }
          download(`pocket-qa-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ ...res.data, __sync: res.sync || {} }, null, 2), 'application/json');
        }
        if (a === 'clear-caps' && await ask({ title: 'Clear recent captures?', body: `<p>Forgets the ${plural(m.captures.length, 'picture')} in the list. Files already saved stay where they are.</p>`, buttons: [['Clear captures', true]], danger: true })) {
          await clearRecent();
          toast('Recent captures cleared');
        }
        if (a === 'clear-values' && await ask({ title: 'Clear run values?', body: '<p>Forgets the variable values the last runs used. The runs, their results and your variables stay.</p>', buttons: [['Clear values', true]], danger: true })) {
          await clearRunValues();
          await paintValues();
          toast('Run values cleared');
        }
        if (a === 'wipe') {
          const typed = await ask({ title: 'Delete all Pocket QA data?', body: '<p>Every scenario, run, schedule, highlight, variable, API request, DB session and setting in this browser goes, and the recent captures and run values with them. This cannot be undone.</p>', field: { label: 'Type DELETE to confirm', placeholder: 'DELETE' }, buttons: [['Delete everything', true]], danger: true });
          if (typed === null) return;
          if (typed !== 'DELETE') { toast('Nothing deleted: type DELETE to confirm'); return; }
          await Promise.all([chrome.storage.local.clear(), chrome.storage.sync.clear(), clearRecent(), clearRunValues()]);
          toast('All Pocket QA data deleted');
        }
      });
      // Sizes as the browser counts them.
      const [local, sync] = await Promise.all([chrome.storage.local.get(null), chrome.storage.sync.get(null)]);
      const sized = async (area, all) => Promise.all(Object.keys(all).map(async (k) => [k, area, await chrome.storage[area].getBytesInUse(k)]));
      const rows = [...await sized('local', local), ...await sized('sync', sync)].sort((x, y) => y[2] - x[2]);
      const [lb, sb] = await Promise.all([chrome.storage.local.getBytesInUse(null), chrome.storage.sync.getBytesInUse(null)]);
      if (!el.isConnected) return;
      const meter = (used, cap, label) => `<div style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;margin-bottom:6px"><b style="font-weight:600">${label}</b><span class="num muted">${bytes(used)} of ${bytes(cap)}</span></div><div class="meter" role="img" aria-label="${label}: ${bytes(used)} of ${bytes(cap)}"><i style="width:${Math.max(0.6, Math.min(100, (used / cap) * 100))}%"></i></div></div>`;
      $('#meters', el).innerHTML = meter(lb, chrome.storage.local.QUOTA_BYTES || 10485760, 'chrome.storage.local') + meter(sb, chrome.storage.sync.QUOTA_BYTES || 102400, 'chrome.storage.sync') + meter(m.capBytes, 50 * 1048576, 'Recent captures');
      $('#dataSum', el).textContent = `Everything Pocket QA keeps in this browser: ${bytes(lb + sb)} of settings and records, ${bytes(m.capBytes)} of recent captures.`;
      $('#keyCount', el).textContent = plural(rows.length + 2, 'place');
      $('#keys', el).innerHTML = rows.map(([k, area, b]) => `<tr><td class="mono ellipsis">${esc(k)}</td><td class="ellipsis">${esc(HOLDS[k] || '—')}</td><td class="muted">storage.${area}</td><td class="num">${bytes(b)}</td></tr>`).join('')
        + `<tr><td class="mono">PocketQA_Recent</td><td>Recent captures · ${m.captures.length}</td><td class="muted">IndexedDB</td><td class="num">${bytes(m.capBytes)}</td></tr><tr id="runValuesRow"></tr>`;
      await paintValues();
    },
  };
}
