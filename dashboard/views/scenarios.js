/**
 * scenarios.js — Scenarios (by folder, one scenario as its own page) and Runs
 * (every scenario's kept runs, newest first).
 *
 * What changes a scenario goes to the worker as the popup sends it: Play and
 * Record in a tab the user picks (dashboard/tabs.js), Import, Export, folders,
 * Duplicate, Delete.
 */

import { VCLS, VERDICT } from '../model.js';
import { stepText } from '../../shared/bug-report.js';
import { importWarning, withMinVersion } from '../../shared/scenario-file.js';
import { safeFileName } from '../../popup/lib/download.js';
import { activeValue } from '../../shared/var-spec.js';
import { failCountsText, tallyText } from '../../shared/verdict.js';
import { showRunValues } from '../../shared/ui/run-values-list.js';
import { fmtDay, plural, secs, when } from '../format.js';
import { $, ask, btn, dots, download, esc, icon, setQuery, stepHtml, titleRow, toast, vPill, vText } from '../ui.js';
import { send } from '../store.js';
import { onTab } from '../tabs.js';
import { play } from './home.js';

const href = (s) => `#/scenarios/${encodeURIComponent(s.id)}`;
/** A run opened on the Runs page, among its scenario's runs. */
const runHref = (x) => `#/runs?scenario=${encodeURIComponent(x.scenario.id)}&run=${encodeURIComponent(x.id)}`;
/** What went wrong, in a line: the CSV row, the step, the reason; '' for a run without a failure. */
const wrong = (x) => (x.msg ? `${x.row ? `<b>Row ${x.row}</b> ` : ''}${x.step ? `<b>#${x.step}</b> ` : ''}${esc(x.msg)}` : '');

/** A scenario's last 20 runs as dots, each a link to the run; empty places for runs not made yet. */
function runDots(s, now) {
  return `<span class="dots">${Array.from({ length: 20 }, (_, i) => {
    const x = s.runs[s.runs.length - 20 + i];
    if (!x) return '<i></i>';
    const t = esc(`${VERDICT[x.status]} · ${x.howLabel} · ${when(x.at, now)}`);
    return `<a class="${x.status}" href="${runHref(x)}" title="${t}" aria-label="${t}"></a>`;
  }).join('')}</span>`;
}

/** One run opened under its row on the Runs page: its facts, its first failure, what to do next. */
function runMore(x, m) {
  const of = x.stepOf ? m.byId[x.stepOf] : null;
  const counts = failCountsText(x);
  const facts = [
    ['Result', [VERDICT[x.status], x.checks != null && plural(x.checks, 'check'), counts].filter(Boolean).join(' · ')],
    x.rows && ['CSV rows', tallyText(x.rows)],
    ['Started', `${when(x.at, m.now)} · ${x.howLabel}`],
    ['Took', secs(x.dur)],
    x.edited && ['Steps', 'Edited since the run before'],
  ].filter(Boolean);
  const lastCsv = x.how === 'csv' && m.runs.find((r) => r.how === 'csv') === x;
  return `<div class="run-more">
    <dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    ${x.msg ? `<p class="err">${x.row ? `<b>Row ${x.row}</b> · ` : ''}${x.step ? `<b>#${x.step}${x.label ? ` ${esc(x.label)}` : ''}</b>${of ? ` in <a href="${href(of)}">${esc(of.name)}</a>` : ''} — ` : ''}${esc(x.msg)}</p>` : ''}
    <section class="run-values" aria-label="Variables"><h3>Variables</h3><div></div></section>
    <div class="acts-row">${btn('Open scenario', { href: href(x.scenario), cls: 'sm' })}${lastCsv ? btn('Rows of this run', { href: '#/schedules?tab=csv', cls: 'sm' }) : ''}${btn('Play in browser', { act: 'play-run', cls: 'sm', ic: 'play', attrs: `data-scenario="${esc(x.scenario.id)}"` })}</div>
  </div>`;
}
const json = (data, name) => download(`${safeFileName(name)}.json`, JSON.stringify(data, null, 2), 'application/json');

function record(scenarioId, name) {
  return onTab('Record', (tab) => send('START_RECORD', { scenarioId, tabId: tab.id })
    .then((res) => toast(res?.started === false ? res.error : `Recording into “${name}”. Stop it from the page or the popup.`)));
}

async function recordNew(folderId) {
  const name = await ask({ title: 'Record a new scenario', field: { label: 'Name', placeholder: 'Checkout with coupon' }, buttons: [['Next: pick a tab', true]] });
  if (!name) return;
  const res = await send('CREATE_SCENARIO', { name, folderId: folderId || null });
  if (res?.success) await record(res.id, name);
}

async function importFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast(`${file.name} is not JSON`); return; }
  if (data && typeof data === 'object' && !Array.isArray(data) && data.scenarios && typeof data.scenarios === 'object') {
    const res = await send('IMPORT_FOLDER', { folder: data });
    if (!res?.success) { toast(`Import failed: ${res?.error || 'unreadable folder file'}`); return; }
    toast(`Imported folder “${res.folderName}”: ${plural(res.count, 'scenario')}${res.skipped ? `, ${res.skipped} skipped` : ''}`);
    warn(res, 'folder');
    return;
  }
  const items = Array.isArray(data) ? data : [data];
  const risks = { hasScriptActions: false, uploadFolders: [] };
  let ok = 0;
  for (const scenario of items) {
    const res = await send('IMPORT_SCENARIO', { scenario }).catch(() => null);
    if (!res?.success) continue;
    ok++;
    risks.hasScriptActions ||= !!res.hasScriptActions;
    for (const f of res.uploadFolders || []) if (!risks.uploadFolders.includes(f)) risks.uploadFolders.push(f);
  }
  toast(ok ? `Imported ${plural(ok, 'scenario')}${ok < items.length ? ` · ${items.length - ok} skipped` : ''}` : 'Nothing imported: the file is not a scenario export');
  warn(risks, 'file');
}
function warn(risks, what) {
  const msg = importWarning(risks, what);
  if (msg) ask({ title: '⚠ Imported actions', body: `<p>${esc(msg)}</p>`, buttons: [['OK', true]] });
}

async function exportScenario(s) {
  const res = await send('EXPORT_SCENARIO', { scenarioId: s.id });
  if (res?.scenario) json(withMinVersion(res.scenario, [res.scenario]), s.name);
}

async function exportFolder(id, m) {
  const res = await send('EXPORT_FOLDER', { folderId: id });
  const data = res?.folder || res;
  if (!data?.scenarios) { toast('Could not export the folder'); return; }
  json(withMinVersion(data, Object.values(data.scenarios)), m.folderName(id));
}

async function newFolder() {
  const name = await ask({ title: 'New folder', field: { label: 'Name', placeholder: 'Checkout' }, buttons: [['Create', true]] });
  if (name) await send('CREATE_FOLDER', { name });
}

export function scenarios(r, ctx) {
  const { m } = ctx;
  if (r.id) return m.byId[r.id] ? detail(m.byId[r.id], ctx) : { title: 'Scenario', html: `${titleRow({ h1: 'Scenario not found', sub: 'It was deleted, or the link is old.', acts: btn('All scenarios', { href: '#/scenarios' }) })}` };
  const f = r.qs.get('folder') || 'all';
  const term = (r.qs.get('q') || '').toLowerCase();
  const inFolder = (s) => f === 'all' || (f === 'none' ? !s.folder : s.folder === f);
  const list = m.scenarios.filter((s) => inFolder(s) && s.name.toLowerCase().includes(term));
  const folder = m.folders.find((x) => x.id === f);
  const folderList = [['all', 'All scenarios', m.scenarios.length], ...m.folders.map((x) => [x.id, x.name, m.scenarios.filter((s) => s.folder === x.id).length]), ['none', 'No folder', m.scenarios.filter((s) => !s.folder).length]];
  return {
    title: 'Scenarios',
    html: `${titleRow({ h1: 'Scenarios', sub: `${plural(m.scenarios.length, 'scenario')} in ${plural(m.folders.length, 'folder')}, ${m.scenarios.reduce((a, s) => a + s.actions.length, 0)} actions in all.`,
      acts: `${btn('Import', { act: 'import', ic: 'up' })}${btn('Record new', { act: 'record-new', cls: 'primary', ic: 'plus' })}` })}
    <input type="file" id="importFile" accept="application/json,.json" hidden>
    <div class="grid">
      <nav class="c3" aria-label="Folders"><ul class="tree"><li><b>${icon('folder')}Folders</b>
        ${folderList.map(([id, name, n]) => `<a href="#/scenarios?folder=${encodeURIComponent(id)}" aria-current="${f === id}"><span>${esc(name)}</span><span class="st muted">${n}</span></a>`).join('')}
        <a href="#" data-act="new-folder" class="muted">${icon('plus')}New folder</a></li></ul>
        ${folder ? `<div class="acts-row" style="margin-top:10px">${btn('Rename', { act: 'rename-folder', cls: 'sm' })}${btn('Export', { act: 'export-folder', cls: 'sm', ic: 'down' })}${btn('Delete', { act: 'delete-folder', cls: 'sm danger', ic: 'trash' })}</div>` : ''}</nav>
      <div class="c9" style="grid-column:span 9">
        <div class="toolbar"><input type="search" id="scq" placeholder="Search scenarios" value="${esc(r.qs.get('q') || '')}" aria-label="Search scenarios"><span class="grow"></span><span class="muted">${plural(list.length, 'scenario')}</span></div>
        <div class="table-wrap"><table class="stack fixed t-scen"><thead><tr><th>Scenario</th><th>Folder</th><th class="num">Actions</th><th>Last 10 runs</th><th>Last run</th><th></th></tr></thead><tbody>
        ${list.map((s) => `<tr class="link" data-href="${href(s)}">
          <td class="two"><a class="ink" href="${href(s)}" style="font-weight:600">${esc(s.name)}</a><span class="sub">${vText(s)}</span></td>
          <td class="muted hide-sm">${esc(m.folderName(s.folder))}</td>
          <td class="num">${s.actions.length}</td>
          <td><span class="health" style="display:inline-block">${dots(s.hist, 10).replace('class="dots"', 'class="dots" style="grid-template-columns:repeat(10,10px);display:grid;gap:4px"')}</span></td>
          <td class="muted">${s.lastRun ? when(s.lastRun.at, m.now) : '—'}</td>
          <td class="num"><a class="btn sm quiet" href="#/export?scenario=${encodeURIComponent(s.id)}" title="Export code for ${esc(s.name)}">${icon('code')}<span class="sr-only">Export code</span></a></td></tr>`).join('')
          || `<tr><td colspan="6"><div class="empty">${m.scenarios.length ? `No scenario matches${term ? ` “${esc(term)}”` : ' here'}.` : 'No scenario yet. Record one, or import a file exported from Pocket QA.'}</div></td></tr>`}
        </tbody></table></div>
      </div>
    </div>`,
    mount(el) {
      const inp = $('#scq', el), file = $('#importFile', el);
      inp.addEventListener('change', () => setQuery({ q: inp.value || null }));
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') setQuery({ q: inp.value || null }); });
      file.onchange = () => { if (file.files[0]) importFile(file.files[0]); file.value = ''; };
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-act]')?.dataset.act;
        if (!a) return;
        e.preventDefault();
        if (a === 'import') file.click();
        if (a === 'record-new') recordNew(folder?.id);
        if (a === 'new-folder') newFolder();
        if (a === 'export-folder') exportFolder(folder.id, m);
        if (a === 'rename-folder') {
          const name = await ask({ title: 'Rename folder', field: { label: 'Name', value: folder.name }, buttons: [['Rename', true]] });
          if (name && name !== folder.name) send('RENAME_FOLDER', { folderId: folder.id, name });
        }
        if (a === 'delete-folder') {
          const n = m.scenarios.filter((s) => s.folder === folder.id).length;
          const yes = await ask({ title: `Delete “${folder.name}”?`, body: `<p>${n ? `Its ${plural(n, 'scenario')} stay${n === 1 ? 's' : ''}, in No folder.` : 'It is empty.'}</p>`, buttons: [['Delete folder', true]], danger: true });
          if (yes) { await send('DELETE_FOLDER', { folderId: folder.id }); location.hash = '#/scenarios'; }
        }
      });
    },
  };
}

function detail(s, { m, raw }) {
  const lr = s.lastRun;
  const failStep = lr && lr.status !== 'P' && lr.how !== 'csv' ? lr.step : null;
  const vars = raw.variables || {};
  const text = JSON.stringify(s.actions);
  const used = Object.keys(vars).filter((n) => text.includes(`\${${n}}`));
  const scheds = m.schedFor(s.id);
  const folderOpts = [['', 'No folder'], ...m.folders.map((f) => [f.id, f.name])];
  return {
    title: s.name,
    html: `${titleRow({ crumb: `<a href="#/scenarios">Scenarios</a> › <a href="#/scenarios?folder=${encodeURIComponent(s.folder || 'none')}">${esc(m.folderName(s.folder))}</a>`,
      h1: esc(s.name), sub: `${plural(s.actions.length, 'action')} · ${vText(s)}${s.updated ? ` · edited ${fmtDay(s.updated)}` : ''}`,
      acts: `${btn('Record more', { act: 'record', ic: 'plus' })}${btn('Export code', { href: `#/export?scenario=${encodeURIComponent(s.id)}`, ic: 'code' })}${btn('Play in browser', { act: 'play', cls: 'primary', ic: 'play' })}` })}
    <div class="grid">
      <section class="card c8" aria-labelledby="h-steps">
        <div class="card-head"><h2 id="h-steps">Actions</h2><div class="meta">${failStep ? `<span class="bad">Last run ${lr.status === 'B' ? 'broke' : 'failed'} at #${failStep}</span>` : ''}</div></div>
        ${s.actions.length ? `<ol class="steps">${s.actions.map((a, i) => `<li class="${failStep === i + 1 ? 'failed' : ''}${a.disabled ? ' off' : ''}"><span class="no">${i + 1}</span><span class="type">${esc(a.type)}</span>
          <span class="lbl"><b>${stepHtml(stepText({ ...a, label: '' }))}</b>${a.label ? `<span class="sub ellipsis">${esc(a.label)}</span>` : ''}</span>
          <span>${failStep === i + 1 ? `<span class="pill ${VCLS[lr.status]}">${VERDICT[lr.status]}</span>` : a.disabled ? '<span class="muted" style="font-size:13px">Off</span>' : ''}</span></li>`).join('')}</ol>`
          : '<div class="empty">No action yet. Record some with Record more.</div>'}
        ${failStep && lr.msg ? `<p class="err" style="margin:12px 0 0;padding:10px 12px;border-radius:8px;background:var(--raised)">${esc(lr.msg)}</p>` : ''}
        <p class="muted" style="margin:12px 0 0;font-size:13px">Edit the actions in the popup’s Record &amp; Play tab.</p>
      </section>
      <div class="c4" style="display:grid;gap:16px;align-content:start">
        <section class="card" aria-labelledby="h-rh"><div class="card-head"><h2 id="h-rh">Run history</h2>${s.runs.length ? `<div class="meta"><a href="#/runs?scenario=${encodeURIComponent(s.id)}">All ${plural(s.runs.length, 'run')}</a></div>` : ''}</div>
          ${s.runs.length ? `<div class="health" style="margin-bottom:12px">${runDots(s, m.now)}</div>
          ${['F', 'B', 'flaky'].includes(s.v.cls) ? `<p style="margin:0 0 12px;font-size:13px">${vText(s)}</p>` : ''}
          <ul class="rows">${[...s.runs].reverse().slice(0, 5).map((x) => `<li><a class="row ${x.status}" href="${runHref(x)}"><span class="what"><b>${VERDICT[x.status]}</b><span class="sub">${when(x.at, m.now)} · ${esc(x.howLabel)}${x.edited ? ' · ✎ steps edited' : ''}</span>${x.rows ? `<span class="sub">${tallyText(x.rows)}</span>` : ''}${x.msg ? `<span class="why ellipsis" title="${esc(x.msg)}">${wrong(x)}</span>` : ''}</span><span class="num muted">${secs(x.dur)}</span></a></li>`).join('')}</ul>`
          : '<div class="empty">Not run yet. Play it once to start its history.</div>'}
        </section>
        <section class="card" aria-labelledby="h-ru"><div class="card-head"><h2 id="h-ru">Runs with</h2></div>
          <dl class="kv" style="margin:0"><dt>Run as</dt><dd>${esc(s.runAs || 'This browser')}</dd>
          <dt>Schedules</dt><dd>${scheds.length ? scheds.map((x) => `${esc(x.label || '')} ${x.time}${x.enabled ? '' : ' (off)'}`).join(', ') : '—'}</dd>
          <dt>Folder</dt><dd><select id="moveTo" aria-label="Folder">${folderOpts.map(([id, n]) => `<option value="${esc(id)}" ${(s.folder || '') === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></dd></dl>
        </section>
        <section class="card" aria-labelledby="h-uv"><div class="card-head"><h2 id="h-uv">Variables used</h2><div class="meta"><a href="#/variables">All variables</a></div></div>
          ${used.length ? `<dl class="kv" style="margin:0">${used.map((n) => `<dt class="mono">\${${esc(n)}}</dt><dd class="ellipsis">${esc(activeValue(vars[n]) || '—')}</dd>`).join('')}</dl>` : '<div class="empty">Uses no global variables.</div>'}
        </section>
        <section class="card" aria-labelledby="h-sx"><div class="card-head"><h2 id="h-sx">Scenario</h2></div>
          <div class="acts-row" style="margin:0">${btn('Rename', { act: 'rename', cls: 'sm' })}${btn('Duplicate', { act: 'duplicate', cls: 'sm', ic: 'copy' })}${btn('Export JSON', { act: 'export', cls: 'sm', ic: 'down' })}${btn('Delete', { act: 'delete', cls: 'sm danger', ic: 'trash' })}</div>
        </section>
      </div>
    </div>`,
    mount(el) {
      $('#moveTo', el).onchange = (e) => send('MOVE_TO_FOLDER', { scenarioId: s.id, folderId: e.target.value || null }).then(() => toast('Moved'));
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-act]')?.dataset.act;
        if (a === 'play') play(s);
        if (a === 'record') record(s.id, s.name);
        if (a === 'export') exportScenario(s);
        if (a === 'duplicate') { const res = await send('DUPLICATE_SCENARIO', { scenarioId: s.id }); if (res?.id) location.hash = `#/scenarios/${encodeURIComponent(res.id)}`; else toast('Duplicated'); }
        if (a === 'rename') {
          const name = await ask({ title: 'Rename scenario', field: { label: 'Name', value: s.name }, buttons: [['Rename', true]] });
          if (name && name !== s.name) send('RENAME_SCENARIO', { scenarioId: s.id, newName: name });
        }
        if (a === 'delete') {
          const yes = await ask({ title: `Delete “${s.name}”?`, body: `<p>Its ${plural(s.actions.length, 'action')} and run history go with it${scheds.length ? `, and ${plural(scheds.length, 'schedule')} will have nothing to play` : ''}. Export it first to keep a copy.</p>`, buttons: [['Delete scenario', true]], danger: true });
          if (yes) { await send('DELETE_SCENARIO', { scenarioId: s.id }); location.hash = '#/scenarios'; }
        }
      });
    },
  };
}

export function runs(r, { m }) {
  const tab = r.qs.get('tab') || 'all';
  const how = r.qs.get('how') || 'all';
  const folder = r.qs.get('folder') || '';
  const scen = m.byId[r.qs.get('scenario')] || null;
  const term = (r.qs.get('q') || '').trim().toLowerCase();
  const open = r.qs.get('run');
  const inFolder = (s) => !folder || (folder === 'none' ? !s.folder : s.folder === folder);
  // Every filter but the verdict: the tabs count what each verdict would leave.
  const base = m.runs.filter((x) => (how === 'all' || x.how === how) && (scen ? x.scenario === scen : inFolder(x.scenario))
    && (!term || `${x.scenario.name}\n${x.label}\n${x.msg}`.toLowerCase().includes(term)));
  const list = base.filter((x) => tab === 'all' || x.status === tab);
  const limit = +(r.qs.get('limit') || 30);
  const select = (key, label, opts, val) => `<span class="filter"><label class="muted" for="rf-${key}">${label}</label><select id="rf-${key}" data-filter="${key}">${opts.map(([k, l]) => `<option value="${esc(k)}" ${val === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></span>`;
  return {
    title: 'Runs',
    html: `${titleRow({ h1: 'Runs', sub: scen
      ? `The runs of <a href="${href(scen)}">${esc(scen.name)}</a>: ${vText(scen)}. Every scenario keeps its last 20 runs.`
      : `Every scenario keeps its last 20 runs. ${m.failing.length ? `${plural(m.failing.length, 'scenario')} ${m.failing.length === 1 ? 'is' : 'are'} failing or broken now: ${m.failing.map((s) => `<a href="${href(s)}">${esc(s.name)}</a>`).join(', ')}.` : 'None is failing now.'}`,
      acts: btn('Export CSV', { act: 'runs-csv', ic: 'down' }) })}
    <div class="tabs" role="tablist">${[['all', 'All'], ['P', 'Passed'], ['F', 'Failed'], ['B', 'Test broken'], ['S', 'Stopped']].map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-q="tab=${k}">${l}<span class="n">${base.filter((x) => k === 'all' || x.status === k).length}</span></button>`).join('')}</div>
    <div class="toolbar">
      ${select('folder', 'Folder', [['', 'All folders'], ...m.folders.map((f) => [f.id, f.name]), ['none', 'No folder']], folder)}
      ${select('scenario', 'Scenario', [['', 'All scenarios'], ...m.scenarios.filter(inFolder).map((s) => [s.id, s.name])], scen?.id || '')}
      ${select('how', 'Started by', [['all', 'Anything'], ['play', 'Play'], ['schedule', 'Schedule'], ['sequence', 'Sequence'], ['csv', 'CSV run'], ['resume', 'Resume']], how)}
      <input type="search" id="rq" placeholder="Search scenario or failure" value="${esc(r.qs.get('q') || '')}" aria-label="Search the runs by scenario or failure">
      <span class="grow"></span><span class="muted num">${plural(list.length, 'run')}</span></div>
    <div class="table-wrap"><table class="stack fixed t-runs"><thead><tr><th>Result</th><th>Scenario</th><th>Started by</th><th class="num">Started</th><th class="num">Took</th><th>What went wrong</th></tr></thead><tbody>
    ${list.slice(0, limit).map((x) => { const on = x.id === open; return `<tr class="link${on ? ' sel' : ''}" data-run="${esc(x.id)}"><td><button type="button" class="pill-btn" aria-expanded="${on}" title="${on ? 'Close' : 'Open'} this run">${vPill(x.status)}</button></td>
      <td class="two"><a class="ink" href="${href(x.scenario)}" style="font-weight:600">${esc(x.scenario.name)}</a><span class="sub">${esc(m.folderName(x.scenario.folder))}</span></td>
      <td class="muted">${esc(x.howLabel)}</td><td class="num muted">${when(x.at, m.now)}</td><td class="num">${secs(x.dur)}</td>
      <td class="ellipsis" title="${esc(x.msg)}">${wrong(x) || '<span class="muted">—</span>'}</td></tr>${on ? `<tr class="run-more-row"><td colspan="6">${runMore(x, m)}</td></tr>` : ''}`; }).join('') || `<tr><td colspan="6"><div class="empty">${m.runs.length ? 'No runs here.' : 'Nothing has run yet.'}</div></td></tr>`}
    </tbody></table></div>
    ${list.length > limit ? `<p style="margin-top:14px">${btn(`Show ${Math.min(30, list.length - limit)} more`, { attrs: `data-q="limit=${limit + 30}"` })} <span class="muted">1–${limit} of ${list.length}</span></p>` : ''}`,
    mount(el) {
      // A folder chosen drops the scenario chosen: it may not be in it.
      el.addEventListener('change', (e) => {
        const k = e.target.dataset.filter;
        if (k) setQuery({ [k]: e.target.value && e.target.value !== 'all' ? e.target.value : null, ...(k === 'folder' ? { scenario: null } : {}), limit: null, run: null });
      });
      const rq = $('#rq', el);
      const search = () => setQuery({ q: rq.value.trim() || null, limit: null, run: null });
      rq.addEventListener('change', search);
      rq.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
      const values = $('.run-values > div', el);
      const shown = m.runs.find((x) => x.id === open);
      if (values && shown) {
        showRunValues(values, { scenarioId: shown.scenario.id, startedAt: shown.at, rows: shown.rows, nameOf: (id) => m.byId[id]?.name || id });
      }
      // After the router has put back where the lists were, and the page's own scroll at the top.
      requestAnimationFrame(() => $('tr.sel', el)?.scrollIntoView({ block: 'nearest' }));
      el.addEventListener('click', (e) => {
        const p = e.target.closest('[data-act="play-run"]');
        if (p) { play(m.byId[p.dataset.scenario]); return; }
        const tr = e.target.closest('tr[data-run]');
        if (tr && (e.target.closest('.pill-btn') || !e.target.closest('a, button, input, select, label'))) { setQuery({ run: tr.dataset.run === open ? null : tr.dataset.run }); return; }
        if (!e.target.closest('[data-act="runs-csv"]')) return;
        const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const rows = [['Result', 'Scenario', 'Folder', 'Started by', 'Started', 'Took (s)', 'Step', 'What went wrong'],
          ...list.map((x) => [VERDICT[x.status], x.scenario.name, m.folderName(x.scenario.folder), x.howLabel, new Date(x.at).toISOString(), Number.isFinite(x.dur) ? x.dur.toFixed(1) : '', x.step ?? '', x.msg])];
        download(`pocket-qa-runs-${new Date(m.now).toISOString().slice(0, 10)}.csv`, rows.map((r) => r.map(cell).join(',')).join('\r\n'), 'text/csv');
      });
    },
  };
}
