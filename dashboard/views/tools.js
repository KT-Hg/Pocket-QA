/**
 * tools.js — Tools: Variables (the global table, as the popup's Variables card
 * keeps it) and the tool pages shown in a frame: Export code (export.html), API
 * tests, SQL test cases and DB sessions (?embed=1, shared/ui/rail.js).
 */

import { VARIABLE_SORTS, sortVariableNames, variableType } from '../../shared/var-order.js';
import { parseRandomSpec, randomSpecString, randomValue, RANDOM_CHARSETS } from '../../shared/var-spec.js';
import { DATA_KINDS, DATE_FORMATS, dataDescription } from '../../shared/test-data.js';
import { normalizeVarName } from '../../shared/var-name.js';
import { plural } from '../format.js';
import { $, ask, btn, esc, icon, setQuery, titleRow, toast } from '../ui.js';
import { send } from '../store.js';

const KIND = { s: 'Static', r: 'Random', p: 'Pick', f: 'Fallback' };
const RKINDS = [['alpha', 'Letters only (a-z, A-Z)'], ['numeric', 'Numbers only (0-9)'], ['alphanumeric', 'Letters + numbers'], ['datetime', 'Datetime (YYYY-MM-DD_HH-MM-SS)'],
  ['email', 'Email'], ['phone', 'Phone number (Vietnam)'], ['name', 'Full name'], ['int', 'Number between…'], ['date', 'Date (today ± days)'], ['uuid', 'UUID']];
const SORT_LABEL = { custom: 'Custom (as dragged in the popup)', createdDesc: 'Newest', createdAsc: 'Oldest', updatedDesc: 'Recently edited', nameAsc: 'Name A→Z', nameDesc: 'Name Z→A', type: 'Type' };
const SECRET = /pass|secret|token|key|pwd/i;
const VX = (n) => `\${${n}}`;
const listed = (a) => (Array.isArray(a) ? a.filter((x) => x !== '') : []);

/** A stored variable as a config: one kept as a bare string before configs existed reads as its kind. */
function config(v) {
  const base = { activeType: 's', s: '', r: { type: 'alphanumeric', length: '8' }, p: ['', ''], f: ['', ''] };
  if (v && typeof v === 'object') return { ...base, ...v, r: { ...base.r, ...v.r } };
  const t = variableType(v);
  if (t === 'r') { const sp = parseRandomSpec(v); return { ...base, activeType: 'r', r: { ...sp, length: String(sp.length ?? 8) } }; }
  return { ...base, s: String(v ?? '') };
}

function describe(c) {
  if (c.activeType === 'p') return `One of ${listed(c.p).length}: ${listed(c.p).join(' · ')}`;
  if (c.activeType === 'f') return listed(c.f).map((x, i) => `${String.fromCharCode(65 + i)} ${x}`).join(' → ');
  if (c.activeType === 'r') {
    const sp = parseRandomSpec(randomSpecString(c.r));
    return DATA_KINDS.includes(c.r.type) ? dataDescription(sp) : c.r.type === 'datetime' ? 'Datetime · YYYY-MM-DD_HH-MM-SS' : `${RKINDS.find((k) => k[0] === c.r.type)?.[1] || c.r.type} · ${c.r.length}`;
  }
  return c.s;
}

/** A value it gives on a run: drawn again each time for Random and Pick. */
function sample(c) {
  if (c.activeType === 'p') { const l = listed(c.p); return l[Math.floor(Math.random() * l.length)] ?? ''; }
  if (c.activeType === 'f') return listed(c.f)[0] ?? '';
  if (c.activeType === 'r') return randomValue(parseRandomSpec(randomSpecString(c.r)));
  return c.s;
}

function problem(c) {
  if (c.activeType === 'r' && RANDOM_CHARSETS[c.r.type] && !(Number.isInteger(+c.r.length) && +c.r.length >= 1 && +c.r.length <= 512)) return 'Length: a whole number from 1 to 512';
  if (c.activeType === 'p' && listed(c.p).length < 2) return 'Pick: write at least two values to draw from';
  if (c.activeType === 'f' && listed(c.f).length < 1) return 'Fallback: write at least one value';
  return '';
}

const usedIn = (name, m) => m.scenarios.filter((s) => JSON.stringify(s.actions).includes(VX(name)));

async function editVar(name, raw, m) {
  const vars = raw.variables || {};
  const c = config(name == null ? null : vars[name]);
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${esc(k)}" ${String(v) === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const list = (k) => `<ol class="vlist">${(c[k].length ? c[k] : ['']).map((x, i) => `<li><span class="lt">${k === 'f' ? String.fromCharCode(65 + i) : '•'}</span><input type="text" data-li="${k}" data-i="${i}" value="${esc(x)}" aria-label="Value ${i + 1}"><button type="button" class="btn sm quiet" data-rm="${k}" data-i="${i}" aria-label="Remove value ${i + 1}">${icon('x')}</button></li>`).join('')}</ol><button type="button" class="btn sm" data-add="${k}">${icon('plus')}Add value</button>`;
  const r = c.r;
  let vn = name ?? '';
  const body = () => `
    <label class="field"><span>Name</span><input type="text" id="vn" value="${esc(vn)}" placeholder="couponCode" autocomplete="off" spellcheck="false"></label>
    <div class="seg" role="group" aria-label="Kind">${Object.entries(KIND).map(([k, l]) => `<button type="button" aria-pressed="${c.activeType === k}" data-k="${k}">${l}</button>`).join('')}</div>
    ${c.activeType === 's' ? `<label class="field"><span>Value</span><input type="text" id="vs" value="${esc(c.s)}" spellcheck="false"></label>` : ''}
    ${c.activeType === 'r' ? `<label class="field"><span>Kind</span>${sel('vr-type', RKINDS, r.type)}</label><div class="two-col">
      ${RANDOM_CHARSETS[r.type] ? `<label class="field"><span>Length</span><input type="number" id="vr-length" min="1" max="512" value="${esc(r.length)}"></label>` : ''}
      ${r.type === 'email' ? `<label class="field"><span>Domain</span><input type="text" id="vr-domain" value="${esc(r.domain || 'example.test')}"></label>` : ''}
      ${r.type === 'name' ? `<label class="field"><span>Names</span>${sel('vr-lang', [['vi', 'Vietnamese'], ['en', 'English']], r.lang || 'vi')}</label>` : ''}
      ${r.type === 'int' ? `<label class="field"><span>From</span><input type="number" id="vr-min" value="${esc(r.min ?? 1)}"></label><label class="field"><span>To</span><input type="number" id="vr-max" value="${esc(r.max ?? 100)}"></label>` : ''}
      ${r.type === 'date' ? `<label class="field"><span>Days from today</span><input type="number" id="vr-days" value="${esc(r.days ?? 1)}"></label><label class="field"><span>Format</span>${sel('vr-format', DATE_FORMATS.map((f) => [f, f]), r.format || DATE_FORMATS[0])}</label>` : ''}</div>` : ''}
    ${c.activeType === 'p' ? `<p class="muted" style="margin:0">One value is drawn at random on every run.</p>${list('p')}` : ''}
    ${c.activeType === 'f' ? `<p class="muted" style="margin:0">Tried A → B → C in a Child Condition; it stops on the first that matches.</p>${list('f')}` : ''}
    <p style="margin:0"><span class="muted">A value it gives:</span> <b class="mono" id="vsm"></b></p>
    ${name != null && usedIn(name, m).length ? `<p class="muted" style="margin:0">Used in ${plural(usedIn(name, m).length, 'scenario')}: a new name is written into them too.</p>` : ''}`;
  const dlg = ask({ title: name == null ? 'Add variable' : `Edit ${VX(name)}`, body: '<div id="vbody" style="display:grid;gap:12px"></div>', buttons: [[name == null ? 'Add' : 'Save', true]], read: (f) => f.querySelector('#vn').value.trim() });
  const box = document.querySelector('#vbody');
  const draw = () => {
    box.innerHTML = body();
    const err = problem(c);
    $('#vsm', box).textContent = err || sample(c) || '—';
  };
  draw();
  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'vn') { vn = t.value; return; }
    if (t.id === 'vs') c.s = t.value;
    else if (t.id.startsWith('vr-')) r[t.id.slice(3)] = t.value;
    else if (t.dataset.li) c[t.dataset.li][+t.dataset.i] = t.value;
    $('#vsm', box).textContent = problem(c) || sample(c) || '—';
  });
  box.addEventListener('change', (e) => { if (e.target.id === 'vr-type') { r.type = e.target.value; draw(); } });
  box.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]'); if (k) { c.activeType = k.dataset.k; draw(); }
    const add = e.target.closest('[data-add]'); if (add) { c[add.dataset.add].push(''); draw(); }
    const rm = e.target.closest('[data-rm]'); if (rm) { c[rm.dataset.rm].splice(+rm.dataset.i, 1); draw(); }
  });
  const next = await dlg;
  if (next === null) return;
  if (!next || normalizeVarName(next) !== next) { toast('A name cannot be empty, start with "${" or hold "}"'); return; }
  if (problem(c)) { toast(problem(c)); return; }
  if (next !== name && Object.hasOwn(vars, next)) { toast(`${VX(next)} already exists`); return; }
  if (name != null && next !== name) {
    const res = await send('RENAME_VARIABLE', { from: name, to: next });
    if (!res?.success) { toast(res?.error || 'Not renamed'); return; }
  }
  const { variables = {}, variableOrder = [] } = await chrome.storage.local.get(['variables', 'variableOrder']);
  const now = Date.now();
  const prev = variables[next] && typeof variables[next] === 'object' ? variables[next] : {};
  variables[next] = { ...c, createdAt: prev.createdAt || now, updatedAt: now };
  const order = variableOrder.includes(next) ? variableOrder : [...variableOrder, next];
  await send('SAVE_VARIABLES', { variables, order });
  toast(name == null ? `${VX(next)} added` : 'Saved');
}

export function variables(r, { m, raw }) {
  const vars = raw.variables || {};
  const sort = VARIABLE_SORTS.includes(r.qs.get('sort')) ? r.qs.get('sort') : (raw.variableSort || 'custom');
  const term = (r.qs.get('q') || '').toLowerCase();
  const names = sortVariableNames(vars, raw.variableOrder || [], sort).filter((n) => `${n} ${describe(config(vars[n]))}`.toLowerCase().includes(term));
  return {
    title: 'Variables',
    html: `${titleRow({ h1: 'Variables', sub: `${plural(Object.keys(vars).length, 'global variable')}. Write <span class="mono">${VX('name')}</span> in any action; a variable a scenario sets itself wins over these.`,
      acts: btn('Add variable', { act: 'add', cls: 'primary', ic: 'plus' }) })}
    <div class="toolbar"><input type="search" id="vq" placeholder="Search variables" value="${esc(r.qs.get('q') || '')}" aria-label="Search variables">
      <span class="grow"></span><label class="muted" for="vsort">Sort</label><select id="vsort">${VARIABLE_SORTS.map((k) => `<option value="${k}" ${sort === k ? 'selected' : ''}>${SORT_LABEL[k] || k}</option>`).join('')}</select></div>
    <div class="table-wrap"><table class="stack fixed t-gvars"><thead><tr><th>Name</th><th>Kind</th><th>Value</th><th class="num">Used in</th><th></th></tr></thead><tbody>
    ${names.map((n) => { const c = config(vars[n]); const u = usedIn(n, m).length; return `<tr>
      <td class="mono" style="font-weight:600">${esc(VX(n))}</td><td>${KIND[c.activeType] || 'Static'}</td>
      <td class="ellipsis">${c.activeType === 's' && SECRET.test(n) ? `<span class="mono">••••••••</span> <button class="btn sm quiet" type="button" data-show="${esc(n)}">Show</button>` : `<span class="${c.activeType === 's' ? 'mono' : 'muted'}">${esc(describe(c) || '—')}</span>`}</td>
      <td class="num muted">${u ? plural(u, 'scenario') : '—'}</td>
      <td class="num"><button class="btn sm quiet" type="button" data-edit="${esc(n)}" aria-label="Edit ${esc(VX(n))}">${icon('pen')}</button><button class="icon-btn" type="button" data-del="${esc(n)}" aria-label="Delete ${esc(VX(n))}">${icon('trash')}</button></td></tr>`; }).join('')
      || `<tr><td colspan="5"><div class="empty">${Object.keys(vars).length ? `No variable matches “${esc(term)}”.` : 'No global variable yet.'}</div></td></tr>`}
    </tbody></table></div>`,
    mount(el) {
      const q = $('#vq', el);
      q.onchange = () => setQuery({ q: q.value || null });
      q.onkeydown = (e) => { if (e.key === 'Enter') setQuery({ q: q.value || null }); };
      $('#vsort', el).onchange = (e) => { chrome.storage.local.set({ variableSort: e.target.value }); setQuery({ sort: null }); };
      el.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-act="add"], [data-edit], [data-del], [data-show]');
        if (!t) return;
        if (t.dataset.act) editVar(null, raw, m);
        if (t.dataset.edit) editVar(t.dataset.edit, raw, m);
        if (t.dataset.show) t.parentElement.innerHTML = `<span class="mono">${esc(config(vars[t.dataset.show]).s)}</span>`;
        if (t.dataset.del) {
          const n = t.dataset.del, u = usedIn(n, m);
          if (!await ask({ title: `Delete ${VX(n)}?`, body: `<p>${u.length ? `${plural(u.length, 'scenario')} still use${u.length === 1 ? 's' : ''} it: ${u.slice(0, 5).map((s) => esc(s.name)).join(', ')}. They will play it as written.` : 'No scenario uses it.'}</p>`, buttons: [['Delete variable', true]], danger: true })) return;
          const { variables: all = {}, variableOrder = [] } = await chrome.storage.local.get(['variables', 'variableOrder']);
          const { [n]: _gone, ...rest } = all;
          send('SAVE_VARIABLES', { variables: rest, order: variableOrder.filter((x) => x !== n) });
        }
      });
    },
  };
}

// ── Pages in a frame ──────────────────────────────────────────────────────────────────
/** A tool page in a frame, opened on what the route names; the page keeps itself until the route changes page. */
function framed({ title, sub, src }) {
  return { title, frame: src, html: `${titleRow({ h1: title, sub })}<iframe class="tool-frame" src="${esc(src)}" title="${esc(title)}"></iframe>` };
}

export const exportCode = (r) => {
  const p = new URLSearchParams({ embed: '1' });
  if (r.qs.get('scenario')) p.set('scenario', r.qs.get('scenario'));
  if (r.qs.get('lang')) p.set('lang', r.qs.get('lang'));
  return framed({ title: 'Export code', sub: 'A scenario as a bookmarklet, Selenium, Playwright, Robot Framework or Java test.', src: `export.html?${p}` });
};
export const api = (r) => framed({ title: 'API tests', sub: 'Requests with checks, run here; environments fill the ${…} in them.', src: `apitest.html?embed=1${r.qs.get('r') ? `#case=${encodeURIComponent(r.qs.get('r'))}` : ''}` });
export const sql = () => framed({ title: 'SQL test cases', sub: 'Test cases designed from a table’s columns, exported as SQL or a sheet.', src: 'sqltest.html?embed=1' });
/** ?s=<session>&change=<id> point the page at them (its hash); ?settings=1 opens its settings; ?at= makes a second press land. */
export const db = (r) => {
  const hash = new URLSearchParams([['session', r.qs.get('s')], ['change', r.qs.get('change')], ['at', r.qs.get('at')]].filter(([, v]) => v));
  const src = `dbtest.html?embed=1${r.qs.has('settings') ? '&settings=1' : ''}${hash.size ? `#${hash}` : ''}`;
  return framed({ title: 'DB sessions', sub: 'Every row a test changed in a database, and the way back.', src });
};
