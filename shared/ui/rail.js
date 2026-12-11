/**
 * rail.js — the left column of the full-tab pages (sqltest.html, apitest.html,
 * dbtest.html), shut and reopened the same way on all three.
 *
 * ☰ in the top bar (#btnRail) and ⟨ in the column's head (#btnRailClose) shut
 * it; a shut column leaves #railReopen at the window's left edge, and ☰ opens
 * it again. The look is css/tool-base.css's (.app.rail-off). Each page keeps its
 * own choice under `key` — a view preference of this browser, like the Adminer
 * panel's dock side (dbtools/panel.js), so localStorage rather than
 * chrome.storage: read synchronously, a column remembered shut never flashes
 * open first. Below 900px the column is an overlay and starts shut whatever was
 * kept, or it would open on top of the page.
 *
 * `onToggle` runs after every change, for a page whose layout follows the main
 * column's width.
 *
 * `?embed=1`: the page sits in the dashboard (dashboard.html), whose own button
 * picks the theme. The page hides its button (css/tool-base.css, html.embedded)
 * and follows the choice as it changes. Without it the page goes to the dashboard.
 */

import { THEME_KEY } from '../storage-keys.js';

const NARROW = '(max-width: 900px)';

export const EMBEDDED = new URLSearchParams(location.search).has('embed');

/** The dashboard route for this page opened on its own (an old link, a bookmark), its target kept. */
export function dashboardRoute({ pathname, search, hash }) {
  const q = new URLSearchParams(search), h = new URLSearchParams(hash.slice(1));
  const keep = (pairs) => { const p = new URLSearchParams(pairs.filter(([, v]) => v)); return p.size ? `?${p}` : ''; };
  const page = pathname.split('/').pop();
  if (page === 'apitest.html') return `/api${keep([['r', h.get('case')]])}`;
  if (page === 'dbtest.html') {
    return `/db${keep([['s', h.get('session') || q.get('session')], ['change', h.get('change') || q.get('change')], ['settings', q.has('settings') ? '1' : '']])}`;
  }
  return '/sql';
}

// Opened on its own, the page is the dashboard's now: go there (dashboard.html shows it in a frame, ?embed=1).
if (!EMBEDDED && globalThis.location?.protocol === 'chrome-extension:') {
  location.replace(`dashboard.html#${dashboardRoute(location)}`);
}

if (EMBEDDED) {
  document.documentElement.classList.add('embedded');
  globalThis.chrome?.storage?.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[THEME_KEY]) {
      document.documentElement.setAttribute('data-theme', changes[THEME_KEY].newValue === 'dark' ? 'dark' : 'light');
    }
  });
}

export function initRail(key, onToggle = () => {}) {
  const app = document.getElementById('app');
  const reopen = document.getElementById('railReopen');
  let kept = null;
  try { kept = localStorage.getItem(key); } catch { /* private mode */ }
  let open = kept !== '0' && !matchMedia(NARROW).matches;

  const apply = () => {
    app.classList.toggle('rail-off', !open);
    // The top bar sits above .app, and takes the same gutter.
    document.body.classList.toggle('rail-off', !open);
    reopen.hidden = open;
    onToggle();
  };
  const set = (next) => {
    open = next;
    try { localStorage.setItem(key, open ? '1' : '0'); } catch { /* private mode */ }
    apply();
  };

  document.getElementById('btnRail').addEventListener('click', () => set(!open));
  document.getElementById('btnRailClose').addEventListener('click', () => set(false));
  reopen.addEventListener('click', () => set(true));
  apply();
}
