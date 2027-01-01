/**
 * app.js — the Pocket QA Dashboard: the shell (sidebar, theme, search) and a hash
 * router that draws one view at a time into #view.
 *
 * Routes:
 *   #/overview                      the suite at a glance
 *   #/scenarios, #/scenarios/<id>   scenarios by folder · one scenario, its actions and runs
 *   #/runs                          every scenario's last runs
 *   #/schedules?tab=…               Scheduled Playback · the last CSV run
 *   #/captures?c=<id>               Recent captures
 *   #/editor?capture=<id>           Image Editor (editor.html in a frame)
 *   #/diff?a=<id>&b=<id>            Image Diff
 *   #/highlights                    Highlight tab, URL patterns
 *   #/variables                     Tools → Variables
 *   #/export?scenario=<id>&lang=…   Tools → Export Code (export.html in a frame)
 *   #/api?r=<id>                    API Tests (apitest.html in a frame)
 *   #/sql                           SQL Test Case Designer (sqltest.html in a frame)
 *   #/db?s=<id>&change=<id>, ?settings=1  DB Test Session (dbtest.html in a frame)
 *   #/settings, #/data              Settings tab · Import / Export, Backup / Restore
 *
 * The data is read once and again whenever the extension changes it
 * (dashboard/store.js watch); a view drawn from it is drawn again then, keeping
 * where its lists were scrolled. A view in a frame is not: its page keeps itself.
 */

import { buildModel, searchIndex, searchHits } from './model.js';
import * as store from './store.js';
import { $, $$, esc, icon, parse, toast } from './ui.js';
import { plural } from './format.js';
import { VIEWS } from './views/index.js';
import '../shared/ui/select-fit.js';

const ctx = { m: null, raw: null, refresh: () => refresh() };

// ── Navigation ──────────────────────────────────────────────────────────────────────────
/** The scenarios failing by a run that ended after the Runs page was last looked at. */
const unseenFailing = () => ctx.m.failing.filter((s) => s.v.end > (ctx.raw.runsSeen || 0));

function navGroups(m) {
  const unseen = unseenFailing().length;
  return [
    [null, [['overview', 'Overview', 'home']]],
    ['Record & Play', [['scenarios', 'Scenarios', 'list'], ['runs', 'Runs', 'play', unseen, `${plural(unseen, 'scenario')} failed or broken, not seen yet`], ['schedules', 'Schedules', 'clock']]],
    ['Capture', [['captures', 'Captures', 'camera'], ['editor', 'Image editor', 'pen'], ['diff', 'Image diff', 'diff']]],
    ['Highlight', [['highlights', 'Highlights', 'hl']]],
    ['Tools', [['variables', 'Variables', 'braces'], ['export', 'Export code', 'code'], ['api', 'API tests', 'api'], ['sql', 'SQL test cases', 'sql'], ['db', 'DB sessions', 'db', m.openDb.length, `${plural(m.openDb.length, 'session')} not rolled back`]]],
    ['Settings', [['settings', 'Settings', 'gear'], ['data', 'Data & backup', 'box']]],
  ];
}

function drawNav() {
  const cur = parse().name;
  $('#nav').innerHTML = navGroups(ctx.m).map(([g, items]) => `<div class="nav-group">${g ? `<p>${g}</p>` : ''}${items.map(([id, label, ic, n, title]) => `<a href="#/${id}" data-nav="${id}" title="${label}" ${id === cur ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>${n ? `<span class="count" title="${esc(title)}">${n}<span class="sr-only"> ${esc(title)}</span></span>` : ''}</a>`).join('')}</div>`).join('');
}

/** The Runs page on screen has shown every failure: store.js watch() draws the sidebar again without the count. */
function markRunsSeen() {
  if (!ctx.m || parse().name !== 'runs' || document.hidden) return;
  const ends = unseenFailing().map((s) => s.v.end);
  if (ends.length) store.setRunsSeen(Math.max(...ends));
}
document.addEventListener('visibilitychange', markRunsSeen);
addEventListener('hashchange', markRunsSeen);

// ── Theme: the popup's, shared with every extension page ────────────────────────────────
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  localStorage.setItem('popupTheme', t);
  const b = $('#themeBtn');
  b.innerHTML = icon(t === 'dark' ? 'sun' : 'moon');
  b.setAttribute('aria-label', `Switch to ${t === 'dark' ? 'light' : 'dark'} theme`);
  $$('[data-theme-pick]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.themePick === t));
}
$('#themeBtn').onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(t);
  store.setTheme(t);
};
ctx.setTheme = (t) => { applyTheme(t); store.setTheme(t); };

// ── Sidebar: folded to its icons on a wide window, a drawer on a narrow one ─────────────
const side = $('#side'), menuBtn = $('#menuBtn'), sideBtn = $('#sideBtn'), root = document.documentElement;
function syncSideBtn() {
  const open = !root.classList.contains('side-collapsed'), label = open ? 'Collapse the sidebar' : 'Expand the sidebar';
  sideBtn.setAttribute('aria-expanded', open);
  sideBtn.setAttribute('aria-label', label);
  sideBtn.title = label;
}
sideBtn.onclick = () => {
  const fold = !root.classList.contains('side-collapsed');
  root.classList.toggle('side-collapsed', fold);
  localStorage.setItem('pqaDashSide', fold ? 'collapsed' : 'full');
  syncSideBtn();
};
syncSideBtn();
function closeMenu() { side.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); $('.scrim')?.remove(); }
menuBtn.onclick = () => {
  if (side.classList.contains('open')) { closeMenu(); return; }
  side.classList.add('open');
  menuBtn.setAttribute('aria-expanded', 'true');
  const s = document.createElement('div');
  s.className = 'scrim';
  s.onclick = closeMenu;
  document.body.append(s);
};
matchMedia('(min-width: 901px)').addEventListener('change', closeMenu);

// ── Search everything the extension stores (Ctrl K) ─────────────────────────────────────
const q = $('#q'), results = $('#results');
let hits = [], hitAt = 0;
function showHits() {
  const term = q.value.trim();
  if (!term) { results.hidden = true; return; }
  hits = searchHits(searchIndex(ctx.m, ctx.raw, navGroups(ctx.m)), term);
  hitAt = 0;
  results.innerHTML = hits.length
    ? hits.map((e, i) => `<a href="${e.href}" class="${i === 0 ? 'on' : ''}"><em>${e.kind}</em><span class="ellipsis">${esc(e.text)}${e.sub ? ` <em>· ${esc(e.sub)}</em>` : ''}</span></a>`).join('')
    : `<p>Nothing matches “${esc(term)}”.</p>`;
  results.hidden = false;
}
q.addEventListener('input', showHits);
q.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { q.value = ''; results.hidden = true; return; }
  if (!hits.length || results.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    hitAt = (hitAt + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
    $$('a', results).forEach((a, i) => a.classList.toggle('on', i === hitAt));
    $$('a', results)[hitAt].scrollIntoView({ block: 'nearest' });
  }
  if (e.key === 'Enter') { location.hash = hits[hitAt].href; q.value = ''; results.hidden = true; q.blur(); }
});
results.addEventListener('click', () => { q.value = ''; results.hidden = true; });
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) results.hidden = true; });
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); } });

// ── Router ──────────────────────────────────────────────────────────────────────────────
// Work pages fit the window: only their list, code or columns scroll (.view.fit in the CSS).
const FIT = new Set(['scenarios', 'runs', 'variables', 'export', 'captures', 'editor', 'diff', 'highlights', 'api', 'sql', 'db']);
const SCROLLERS = '.table-wrap, pre.code, .grid > *, .thumbs, .cap-panel';
let view = $('#view');
const sheet = $('#sheet');
let cleanup = null, lastName = null, lastFrame = null, dirty = false;

function render() {
  const r = parse();
  if (!VIEWS[r.name]) { location.replace('#/overview'); return; }
  const out = VIEWS[r.name](r, ctx);
  // A page in a frame keeps itself: drawn again, it would load again and lose what is being typed.
  if (out.frame && out.frame === lastFrame && lastName === r.name) return;
  cleanup?.();
  cleanup = null;
  const kept = lastName === r.name ? $$(SCROLLERS, view).map((e) => e.scrollTop) : [];
  // A fresh element each time, so the listeners a view's mount() added do not pile up.
  const fresh = view.cloneNode(false);
  fresh.addEventListener('click', onViewClick);
  view.replaceWith(fresh);
  view = fresh;
  view.classList.toggle('fit', (FIT.has(r.name) && !r.id) || (r.name === 'schedules' && r.qs.get('tab') === 'csv'));
  view.innerHTML = out.html;
  // mount() may return its cleanup, or a promise of it (a view that reads before it draws).
  const mounted = out.mount?.(view), own = view;
  if (typeof mounted === 'function') cleanup = mounted;
  else mounted?.then?.((f) => { if (typeof f !== 'function') return; if (view === own) cleanup = f; else f(); });
  $$(SCROLLERS, view).forEach((e, i) => { if (kept[i]) e.scrollTop = kept[i]; });
  $$('[data-nav]').forEach((a) => (a.dataset.nav === r.name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = `${out.title} · Pocket QA`;
  if (lastName !== r.name) { sheet.scrollTop = 0; if (lastName) sheet.focus({ preventScroll: true }); }
  lastName = r.name;
  lastFrame = out.frame || null;
  closeMenu();
}

// Clicks every view shares: a [data-q] changes the page's query, a row with data-href opens its page.
function onViewClick(e) {
  const qEl = e.target.closest('[data-q]');
  if (qEl) {
    const [k, v] = qEl.dataset.q.split('=');
    const p = new URLSearchParams(parse().qs);
    p.set(k, decodeURIComponent(v));
    if (k !== 'limit') p.delete('limit');
    const r = parse();
    location.hash = `#/${r.name}${r.id ? `/${encodeURIComponent(r.id)}` : ''}?${p}`;
    return;
  }
  const row = e.target.closest('tr[data-href]');
  if (row && !e.target.closest('a, button, input, select, label')) location.hash = row.dataset.href;
}

/** Read the data again and draw what shows it; held while a field in the view is being typed in. */
async function refresh() {
  ctx.raw = await store.loadAll();
  ctx.m = buildModel(ctx.raw, Date.now());
  drawNav();
  markRunsSeen();
  if (view.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) { dirty = true; return; }
  dirty = false;
  render();
}
document.addEventListener('focusout', () => { if (dirty) setTimeout(() => { if (dirty && !view.contains(document.activeElement)) refresh(); }, 0); });

addEventListener('hashchange', render);
$('#ver').textContent = chrome.runtime.getManifest().version;
store.getTheme().then(applyTheme);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.popupTheme) applyTheme(changes.popupTheme.newValue === 'dark' ? 'dark' : 'light');
});
store.watch(refresh);
refresh().catch((e) => { console.error('[DASHBOARD]', e); toast('Could not read the extension’s data'); });
