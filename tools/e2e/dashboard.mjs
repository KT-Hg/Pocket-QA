/**
 * tools/e2e/dashboard.mjs — e2e suite "dashboard". Run: node tools/e2e.mjs --suite dashboard
 *
 * The dashboard (dashboard.html): its pages, what it reads and what it changes.
 *
 *   dash-routes   every page at 1366×768, 1000×760 and 375×812 has its heading, no
 *                 page error, no sideways scroll; a work page fits the window (only its
 *                 lists scroll, not the sheet): at 1366 all of them, at 1000 those in a frame
 *   dash-data     the Overview counts the scenarios stored; Ctrl K finds a scenario and
 *                 Enter opens it; a schedule turned off on the Schedules page is off in storage
 *   dash-play     Play on a scenario's page asks for a tab, offers the web tab used
 *                 last, and plays there, not in the dashboard's own tab
 *   dash-theme    the theme button sets the popup's theme; a theme set elsewhere
 *                 reaches the dashboard and the tool pages in its frames
 *   dash-links    an old link to a tool page (dbtest.html?session=…, apitest.html#case=…)
 *                 lands on its dashboard route, ?embed=1 stays put; the popup's buttons
 *                 and the Adminer panel's View open one dashboard tab, moved to the route
 *   dash-pill     the popup's dashboard button becomes a pill "N Failed" when a run fails, with
 *                 the popup open; pressing it marks them seen and the pill goes until a new
 *                 failure, which brings it back counting only that one; passing clears it
 *   dash-runs-seen the sidebar's Runs counts the scenarios failing until the Runs page is opened; a
 *                 new failure brings the count back with only that one; the Overview still tells them
 *   dash-history  a scenario's Run history shows each run's failure, a CSV run's rows and a change
 *                 of steps, a dot tells its run; a run there opens the Runs page on its scenario
 *                 with that run opened; its verdict closes it, another row opens; the search finds
 *                 a run by its failure
 *   dash-diff     Image diff with no capture offers two drop zones; a picture dropped on A, then
 *                 one pasted, are compared; one dropped on A replaces only A; two at once fill both;
 *                 Browse file and From clipboard fill their own side; a file that is not a picture changes nothing
 */

import { sleep } from '../lib/cdp-browser.mjs';
import { PAGE_SETTLE_MS, POLL_MS, POPUP_SETTLE_MS, check, fail, openPopup } from './harness.mjs';

const ROUTES = ['overview', 'scenarios', 'runs', 'schedules', 'schedules?tab=csv', 'captures', 'editor', 'diff', 'highlights',
  'variables', 'export', 'api', 'sql', 'db', 'settings', 'data'];
// Pages in a frame load one more page before they settle.
const FRAMED = /^(export|api|sql|db|editor)/;

const open = (ctx, hash, size = { width: 1366, height: 768 }) => ctx.browser.openPage(ctx.extUrl(`dashboard.html#/${hash}`), size);
const go = async (page, hash) => { await page.evaluate(`location.hash = '#/${hash}'`); await sleep(FRAMED.test(hash) ? POPUP_SETTLE_MS : PAGE_SETTLE_MS); };
async function waitFor(page, expr, ms = 8000) {
  for (let t = 0; t < ms; t += POLL_MS) {
    if (await page.evaluate(expr).catch(() => false)) return true;
    await sleep(POLL_MS);
  }
  return false;
}

export async function checkRoutes(ctx) {
  for (const [width, height] of [[1366, 768], [1000, 760], [375, 812]]) {
    const page = await open(ctx, 'overview', { width, height });
    try {
      await sleep(POPUP_SETTLE_MS);
      const bad = [];
      for (const r of ROUTES) {
        await go(page, r);
        const s = await page.evaluate(`(() => { const sheet = document.getElementById('sheet'), view = document.getElementById('view');
          return { h1: document.querySelector('#view h1')?.textContent || '', side: document.documentElement.scrollWidth > innerWidth,
            fit: view.classList.contains('fit'), scrolls: sheet.scrollHeight > sheet.clientHeight + 1 }; })()`);
        if (!s.h1) bad.push(`${r}: no heading`);
        if (s.side) bad.push(`${r}: scrolls sideways`);
        // css/dashboard.css: a framed page fits from 901px, the others from 1181px (narrower, their columns stack).
        if (s.fit && s.scrolls && (width > 1180 || (width > 900 && FRAMED.test(r)))) bad.push(`${r}: the sheet scrolls on a page that should fit`);
      }
      check(!bad.length, `${width}×${height}: every page has its heading, none scrolls sideways, work pages fit`, bad);
      if (page.errors().length) fail(`${width}×${height} page errors: ${page.errors().join(' | ')}`);
    } finally { await page.close(); }
  }
}

export async function checkData(ctx) {
  const { id } = await ctx.send({ type: 'CREATE_SCENARIO', name: 'Dashboard data' });
  const schedule = { id: 'dashE2e', scenarioId: id, time: '23:59', label: 'Dashboard e2e', repeat: true, enabled: true };
  await ctx.send({ type: 'SAVE_SCHEDULE', schedule });
  const page = await open(ctx, 'overview');
  try {
    await sleep(POPUP_SETTLE_MS);
    const stored = Object.keys(await ctx.ext.evaluate(`chrome.storage.local.get('scenarios').then((r) => r.scenarios || {})`)).length;
    const shown = await page.evaluate(`[...document.querySelectorAll('.kpi')].find((k) => /Scenarios/.test(k.textContent))?.querySelector('.value')?.firstChild?.textContent`);
    check(Number(shown) === stored, 'the Overview counts the scenarios stored', { shown, stored });
    await page.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
      const q = document.activeElement; q.value = 'dashboard data'; q.dispatchEvent(new Event('input'));
      q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); })()`);
    await sleep(PAGE_SETTLE_MS);
    const found = await page.evaluate('location.hash');
    check(found === `#/scenarios/${id}`, 'Ctrl K finds the scenario by name, Enter opens it', { found });
    await go(page, 'schedules');
    await page.evaluate(`document.querySelector('[data-sched="dashE2e"]').click()`);
    const off = await waitFor(ctx.ext, `chrome.storage.local.get('schedules').then((r) => r.schedules.find((s) => s.id === 'dashE2e')?.enabled === false)`);
    check(off, 'a schedule turned off on the Schedules page is off in storage', {});
    if (page.errors().length) fail(`page errors: ${page.errors().join(' | ')}`);
  } finally {
    await page.close();
    await ctx.send({ type: 'DELETE_SCHEDULE', id: 'dashE2e' });
    await ctx.send({ type: 'DELETE_SCENARIO', scenarioId: id });
  }
}

export async function checkPlay(ctx) {
  await ctx.web.goto(`${ctx.base}/page`);
  await sleep(PAGE_SETTLE_MS);
  const { id } = await ctx.send({ type: 'CREATE_SCENARIO', name: 'Dashboard play' });
  await ctx.send({ type: 'ADD_MANUAL_ACTION', scenarioId: id, action: { type: 'input', selector: '#formText', selectors: { css: '#formText' }, value: 'from the dashboard', delay: 0 } });
  const page = await open(ctx, `scenarios/${id}`);
  try {
    await sleep(POPUP_SETTLE_MS);
    await page.evaluate(`document.querySelector('[data-act="play"]').click()`);
    await waitFor(page, `!!document.querySelector('dialog.dlg select')`);
    const offered = await page.evaluate(`document.querySelector('dialog.dlg select').value`);
    check(Number(offered) === ctx.webTabId, 'Play offers the web tab used last', { offered, web: ctx.webTabId });
    await page.evaluate(`document.querySelector('dialog.dlg .btn.primary').click()`);
    // Pocket QA off on that tab: the dashboard asks to turn it on first.
    if (await waitFor(page, `[...document.querySelectorAll('dialog.dlg h2')].some((h) => /Off on this tab/.test(h.textContent))`, 1500)) {
      await page.evaluate(`document.querySelector('dialog.dlg .btn.primary').click()`);
    }
    const typed = await waitFor(ctx.web, `document.getElementById('formText').value === 'from the dashboard'`, 15000);
    check(typed, 'the run plays in the web tab picked, not in the dashboard', {});
    if (page.errors().length) fail(`page errors: ${page.errors().join(' | ')}`);
  } finally {
    await page.close();
    await ctx.send({ type: 'STOP_PLAYBACK' });
    await ctx.send({ type: 'DELETE_SCENARIO', scenarioId: id });
  }
}

export async function checkTheme(ctx) {
  await ctx.ext.evaluate(`chrome.storage.local.set({ popupTheme: 'light' })`);
  const page = await open(ctx, 'api');
  try {
    await sleep(POPUP_SETTLE_MS);
    await page.evaluate(`document.getElementById('themeBtn').click()`);
    const saved = await waitFor(ctx.ext, `chrome.storage.local.get('popupTheme').then((r) => r.popupTheme === 'dark')`);
    check(saved, 'the dashboard’s theme button sets the popup’s theme', {});
    const framed = await waitFor(page, `document.querySelector('iframe').contentDocument.documentElement.getAttribute('data-theme') === 'dark'`);
    check(framed, 'the tool page in the frame follows it', {});
    await ctx.ext.evaluate(`chrome.storage.local.set({ popupTheme: 'light' })`);
    const back = await waitFor(page, `document.documentElement.dataset.theme === 'light'`);
    check(back, 'a theme set elsewhere reaches the dashboard', {});
    if (page.errors().length) fail(`page errors: ${page.errors().join(' | ')}`);
  } finally {
    await page.close();
  }
}

export async function checkLinks(ctx) {
  const landed = async (path) => {
    const page = await ctx.browser.openPage(ctx.extUrl(path));
    await sleep(PAGE_SETTLE_MS);
    const at = await page.evaluate('location.pathname.slice(1) + location.hash');
    await page.close();
    return at;
  };
  const old = { db: await landed('dbtest.html?session=abc&change=c1'), api: await landed('apitest.html#case=r1'),
    sql: await landed('sqltest.html'), embedded: await landed('sqltest.html?embed=1') };
  check(old.db === 'dashboard.html#/db?s=abc&change=c1' && old.api === 'dashboard.html#/api?r=r1'
    && old.sql === 'dashboard.html#/sql' && old.embedded === 'sqltest.html', 'an old link lands on its dashboard route; ?embed=1 stays', old);

  const dashTabs = `chrome.tabs.query({}).then((t) => t.filter((x) => x.url.startsWith(${JSON.stringify(ctx.extUrl('dashboard.html'))})).map((x) => x.url.split('#')[1]))`;
  try {
    await ctx.ext.evaluate(`import('./shared/open-dashboard.js').then(async ({ openDashboard }) => { await openDashboard('/api'); await openDashboard('/sql'); })`);
    await sleep(PAGE_SETTLE_MS);
    const twice = await ctx.ext.evaluate(dashTabs);
    check(twice.length === 1 && twice[0] === '/sql', 'opened twice, the dashboard is one tab, on the route asked last', twice);
    await ctx.send({ type: 'dbtools-open-manager', sessionId: 's1', changeId: 'c9' });
    await sleep(PAGE_SETTLE_MS);
    const view = await ctx.ext.evaluate(dashTabs);
    check(view.length === 1 && /^\/db\?s=s1&change=c9&at=\d+$/.test(view[0]), 'the Adminer panel’s View moves that tab to the session', view);

    // ✂ Edit with nothing chosen in Settings → Open ✂ Edit in: Maximized window, the default — editor.html alone, not the dashboard.
    const id = await ctx.ext.evaluate(`(async () => { const c = new OffscreenCanvas(40, 30); c.getContext('2d').fillRect(0, 0, 40, 30);
      const { addRecent } = await import('./shared/recent-captures.js');
      return addRecent({ blob: await c.convertToBlob({ type: 'image/png' }), kind: 'Opened', name: 'edit-window.png' }); })()`);
    // From the popup, as its ✂ Edit and 🖼 Image Editor ask: the worker makes the window.
    await ctx.ext.evaluate(`chrome.storage.sync.remove('editorOpenIn')`);
    const popup = await openPopup(ctx);
    const radio = await popup.evaluate(`document.querySelector('input[name="editorOpenIn"]:checked')?.value`);
    await popup.evaluate(`import('./shared/open-dashboard.js').then(({ openImageEditor }) => openImageEditor(${id}))`);
    await popup.evaluate(`document.getElementById('editorOpenInDashboard').click(); document.getElementById('saveScreenshotSettings').click()`);
    const saved = await waitFor(ctx.ext, `chrome.storage.sync.get('editorOpenIn').then((r) => r.editorOpenIn === 'dashboard')`);
    check(radio === 'window' && saved, 'Settings → Open ✂ Edit in shows Maximized window when nothing is stored; Save Settings stores a new one', { radio, saved });
    await popup.close();
    const ed = await ctx.browser.pageOpenedAt(ctx.extUrl(`editor.html?capture=${id}`), PAGE_SETTLE_MS);
    try {
      const shown = ed && await waitFor(ed, `document.getElementById('cvs')?.width > 0`);
      const wins = `chrome.windows.getAll({ populate: true }).then((ws) => ws.filter((w) => w.tabs.some((t) => t.url.includes('editor.html?capture=${id}'))).map((w) => w.type + ' ' + w.state))`;
      await waitFor(ctx.ext, `${wins}.then((w) => w[0] === 'popup maximized')`);
      const win = await ctx.ext.evaluate(wins);
      const dash = await ctx.ext.evaluate(dashTabs);
      check(win.length === 1 && win[0] === 'popup maximized' && shown && dash.length === 1 && dash[0].startsWith('/db?s=s1'),
        '✂ Edit by default opens the editor in a maximized window, on the capture, and leaves the dashboard as it was', { win, shown, dash });
    } finally {
      await ed?.close();
      await ctx.ext.evaluate(`chrome.storage.sync.remove('editorOpenIn')`);
    }
  } finally {
    await ctx.ext.evaluate(`chrome.tabs.query({}).then((t) => chrome.tabs.remove(t.filter((x) => x.url.startsWith(${JSON.stringify(ctx.extUrl('dashboard.html'))})).map((x) => x.id)))`);
  }
}

export async function checkPill(ctx) {
  const { id } = await ctx.send({ type: 'CREATE_SCENARIO', name: 'Dashboard pill' });
  const popup = await openPopup(ctx);
  const shown = `(() => { const b = document.getElementById('openDashboard'); return b.classList.contains('failing') ? b.querySelector('.dash-n').textContent : ''; })()`;
  const lastRun = (status) => ctx.ext.evaluate(`chrome.storage.local.get('runHistory').then(({ runHistory = {} }) =>
    chrome.storage.local.set({ runHistory: { ...runHistory, ${JSON.stringify(id)}: [{ status: '${status}', startedAt: Date.now() }] } }))`);
  let again;
  try {
    const before = await popup.evaluate(shown);
    const n = Number(before.match(/^\d+/)?.[0] || 0);
    await lastRun('failed');
    check(await waitFor(popup, `${shown} === '${n + 1} Failed'`), 'a run that fails turns the dashboard button into a pill with the count, in the open popup', { before });
    if (popup.errors().length) fail(`popup errors: ${popup.errors().join(' | ')}`);
    await popup.evaluate(`document.getElementById('openDashboard').click()`);
    check(await waitFor(ctx.ext, `chrome.storage.local.get('dashFailSeenAt').then((r) => r.dashFailSeenAt > 0)`), 'pressing the button marks the failures seen', {});
    again = await openPopup(ctx);
    check(await waitFor(again, `${shown} === ''`), 'once seen, the pill is gone: the icon alone', {});
    await lastRun('failed');
    check(await waitFor(again, `${shown} === '1 Failed'`), 'a new failure after that brings the pill back, counting only it', {});
    await lastRun('passed');
    check(await waitFor(again, `${shown} === ''`), 'passing again, the pill goes', {});
    if (again.errors().length) fail(`popup errors: ${again.errors().join(' | ')}`);
  } finally {
    await popup.close().catch(() => { /* closed by its button */ });
    await again?.close();
    await ctx.ext.evaluate(`chrome.storage.local.remove('dashFailSeenAt').then(() => chrome.tabs.query({})).then((t) => chrome.tabs.remove(t.filter((x) => x.url.startsWith(${JSON.stringify(ctx.extUrl('dashboard.html'))})).map((x) => x.id)))`);
    await ctx.send({ type: 'DELETE_SCENARIO', scenarioId: id });
  }
}

export async function checkRunsSeen(ctx) {
  const { id: a } = await ctx.send({ type: 'CREATE_SCENARIO', name: 'Runs seen A' });
  const { id: b } = await ctx.send({ type: 'CREATE_SCENARIO', name: 'Runs seen B' });
  const failed = (id) => ctx.ext.evaluate(`chrome.storage.local.get('runHistory').then(({ runHistory = {} }) =>
    chrome.storage.local.set({ runHistory: { ...runHistory, [${JSON.stringify(id)}]: [{ status: 'failed', startedAt: Date.now() }] } }))`);
  const count = `(document.querySelector('[data-nav="runs"] .count')?.firstChild.textContent || '')`;
  await ctx.ext.evaluate(`chrome.storage.local.remove('runsFailSeenAt')`);
  const page = await open(ctx, 'overview');
  try {
    await sleep(PAGE_SETTLE_MS);
    const n = Number(await page.evaluate(count));
    await failed(a);
    check(await waitFor(page, `${count} === '${n + 1}'`), 'a scenario that fails is counted on the sidebar’s Runs', { n });
    await go(page, 'runs');
    check(await waitFor(page, `${count} === ''`), 'opening the Runs page clears the count', {});
    await go(page, 'overview');
    await page.evaluate('location.reload()').catch(() => { /* the page went */ });
    await sleep(POPUP_SETTLE_MS);
    check(await page.evaluate(`${count} === '' && document.querySelector('#view').innerText.includes('Runs seen A')`), 'it stays cleared after a reload, and the Overview still shows the scenario', {});
    await failed(b);
    check(await waitFor(page, `${count} === '1'`), 'a new failure brings it back, counting only it', {});
    if (page.errors().length) fail(`page errors: ${page.errors().join(' | ')}`);
  } finally {
    await page.close();
    await ctx.ext.evaluate(`chrome.storage.local.remove('runsFailSeenAt')`);
    for (const id of [a, b]) await ctx.send({ type: 'DELETE_SCENARIO', scenarioId: id });
  }
}

export async function checkHistory(ctx) {
  const { id } = await ctx.send({ type: 'CREATE_SCENARIO', name: 'Dashboard history' });
  const t0 = Date.now() - 3_600_000;
  const run = (status, i, extra = {}) => ({ how: 'play', startedAt: t0 + i * 60_000, endedAt: t0 + i * 60_000 + 5000, status, fp: 'a', checks: 2, ...extra });
  const runs = [
    run('passed', 0),
    run('failed', 1, { asserts: 1, first: { index: 2, kind: 'assert', label: 'Toast', reason: 'Expected Saved' } }),
    run('failed', 2, { how: 'csv', rows: { passed: 9, failed: 1, broken: 0, stopped: 0 }, first: { index: 2, kind: 'assert', label: 'Toast', reason: 'Row reason', row: 7 } }),
    run('passed', 3, { fp: 'b' }),
  ];
  const setHistory = (list) => ctx.ext.evaluate(`chrome.storage.local.get('runHistory').then(({ runHistory = {} }) => {
    ${list ? `runHistory[${JSON.stringify(id)}] = ${JSON.stringify(list)};` : `delete runHistory[${JSON.stringify(id)}];`}
    return chrome.storage.local.set({ runHistory }); })`);
  await setHistory(runs);
  // What the failed Play and the CSV run used, as a run keeps it (shared/run-values.js); the first Play kept none.
  const one = (name, text) => ({ name, changes: [{ step: 1, text }], total: 1 });
  const keepValues = (page) => page.evaluate(`import(chrome.runtime.getURL('shared/run-values.js')).then(async (v) => {
    const history = { ${JSON.stringify(id)}: ${JSON.stringify(runs)} };
    await v.saveRunValues(${JSON.stringify(id)}, ${runs[1].startedAt}, [{ row: 0, vars: ${JSON.stringify([one('mail', '<img src=x>'), { name: 'password', hidden: true }])} }], history);
    await v.saveRunValues(${JSON.stringify(id)}, ${runs[2].startedAt}, [6, 7].map((row) => ({ row, status: row === 7 ? 'failed' : 'passed', vars: [{ name: 'code', changes: [{ step: 1, text: 'c' + row }], total: 1 }] })), history); })`);
  const page = await open(ctx, `scenarios/${encodeURIComponent(id)}`);
  try {
    await sleep(PAGE_SETTLE_MS);
    await keepValues(page);
    const card = await page.evaluate(`(() => { const c = document.getElementById('h-rh').closest('.card');
      return { dots: [...c.querySelectorAll('.dots a')].map((a) => a.title), rows: [...c.querySelectorAll('.rows a')].map((a) => a.textContent.replace(/\\s+/g, ' ')) }; })()`);
    check(card.dots.length === 4 && /^Failed · CSV/.test(card.dots[2]) && card.rows.length === 4 && /steps edited/.test(card.rows[0])
      && /9 passed · 1 failed/.test(card.rows[1]) && /Row 7 #2 Row reason/.test(card.rows[1]) && /#2 Expected Saved/.test(card.rows[2]),
    'the Run history shows each run’s failure, a CSV run’s rows and a change of steps; a dot tells its run', card);
    await page.evaluate(`document.getElementById('h-rh').closest('.card').querySelectorAll('.rows a')[2].click()`);
    await sleep(PAGE_SETTLE_MS);
    const opened = await page.evaluate(`({ rows: document.querySelectorAll('tr[data-run]').length, scenario: document.querySelector('[data-filter="scenario"]')?.value,
      more: document.querySelector('.run-more')?.textContent.replace(/\\s+/g, ' ') || '' })`);
    check(opened.rows === 4 && opened.scenario === id && /2 checks · 1 check failed/.test(opened.more) && /#2 Toast — Expected Saved/.test(opened.more),
      'a run there opens the Runs page on its scenario, with that run opened: its checks and its failure', opened);
    const values = () => page.evaluate(`document.querySelector('.run-values')?.innerText.replace(/\\s+/g, ' ') || ''`);
    const used = await values();
    const img = await page.evaluate(`!!document.querySelector('.run-values img')`);
    check(used === 'Variables mail <img src=x> #1 password ••• not kept: it may be a password' && !img, 'with the variable values it used, page text as text', { used, img });
    await page.evaluate(`document.querySelector('tr.sel .pill-btn').click()`);
    await sleep(PAGE_SETTLE_MS);
    const closed = await page.evaluate(`!document.querySelector('.run-more') && !/[?&]run=/.test(location.hash)`);
    await page.evaluate(`document.querySelector('tr[data-run] td:nth-child(4)').click()`);
    await sleep(PAGE_SETTLE_MS);
    const other = await page.evaluate(`document.querySelectorAll('.run-more').length === 1 && document.querySelector('tr.sel') === document.querySelector('tr[data-run]')`);
    check(closed && other, 'its verdict closes the run again; a click on another row opens that one', { closed, other });
    await page.evaluate(`(() => { const q = document.getElementById('rq'); q.value = 'row reason'; q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); })()`);
    await sleep(PAGE_SETTLE_MS);
    const found = await page.evaluate(`document.querySelectorAll('tr[data-run]').length`);
    check(found === 1, 'the search finds a run by its failure', { found });
    await page.evaluate(`document.querySelector('tr[data-run] td:nth-child(4)').click()`);
    await sleep(PAGE_SETTLE_MS);
    const csv = await values();
    check(csv === 'Variables Values kept for rows 6–7, of 10 played. Row 6 · ✓ Passed code c6 #1 Row 7 · ✗ Failed code c7 #1', 'a CSV run tells the values of the rows kept', csv);

    // Data & backup → Clear values: the values go, the runs stay.
    const rowText = `document.getElementById('runValuesRow')?.textContent || ''`;
    await go(page, 'data');
    const listed = await waitFor(page, `/last runs · [1-9]/.test(${rowText})`);
    await page.evaluate(`document.querySelector('[data-act="clear-values"]').click()`);
    await waitFor(page, `document.querySelector('dialog.dlg')`);
    await page.evaluate(`document.querySelector('dialog.dlg .dlg-foot .btn.danger').click()`);
    const cleared = await waitFor(page, `/last runs · 0/.test(${rowText})`);
    await go(page, `runs?scenario=${encodeURIComponent(id)}`);
    await page.evaluate(`document.querySelectorAll('tr[data-run] td:nth-child(4)')[1].click()`);
    await sleep(PAGE_SETTLE_MS);
    const after = { runs: await page.evaluate(`document.querySelectorAll('tr[data-run]').length`), text: await values() };
    check(listed && cleared && after.runs === 4 && /No variable values kept/.test(after.text), 'Clear values forgets them and keeps the runs', { listed, cleared, after });
    if (page.errors().length) fail(`page errors: ${page.errors().join(' | ')}`);
  } finally {
    await page.close();
    await setHistory(null);
    await ctx.send({ type: 'DELETE_SCENARIO', scenarioId: id });
  }
}

export async function checkDiffPictures(ctx) {
  const clear = () => ctx.ext.evaluate(`import('./shared/recent-captures.js').then((m) => m.clearRecent())`);
  await clear();
  const page = await open(ctx, 'diff');
  // give(how, target, [[name, colour]]): PNGs of one colour (no colour: a text file) dropped or pasted on `target`.
  const give = (how, target, files) => page.evaluate(`(async () => {
    const dt = new DataTransfer();
    for (const [name, colour] of ${JSON.stringify(files)}) {
      if (!colour) { dt.items.add(new File(['x'], name, { type: 'text/plain' })); continue; }
      const c = new OffscreenCanvas(60, 40), x = c.getContext('2d'); x.fillStyle = colour; x.fillRect(0, 0, 60, 40);
      dt.items.add(new File([await c.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' }));
    }
    const o = { bubbles: true, cancelable: true }, t = document.querySelector(${JSON.stringify(target)});
    t.dispatchEvent(${how === 'paste' ? `new ClipboardEvent('paste', { ...o, clipboardData: dt })` : `new DragEvent('drop', { ...o, dataTransfer: dt })`});
  })()`);
  const picked = `['pa', 'pb'].map((i) => document.getElementById(i)?.selectedOptions[0]?.textContent.split(' · ').pop()).join(' | ')`;
  const sum = `document.getElementById('diffSum')?.textContent || ''`;
  const shows = async (names, text, what) => check(await waitFor(page, `${picked} === ${JSON.stringify(names)} && ${text}.test(${sum})`), what, { picked: await page.evaluate(picked), sum: await page.evaluate(sum) });
  try {
    await shows('No picture yet | No picture yet', /Add them here/, 'with no capture, Image diff offers two drop zones');
    await give('drop', '[data-slot="a"] .drop', [['red.png', '#f00']]);
    await shows('red.png | No picture yet', /Add them here/, 'a picture dropped on A is A, and B still waits');
    await give('paste', 'body', [['blue.png', '#00f']]);
    await shows('red.png | blue.png', /^100/, 'a pasted picture fills the empty side and the two are compared');
    await give('drop', '[data-slot="a"] .drop', [['blue2.png', '#00f']]);
    await shows('blue2.png | blue.png', /No pixel changed/, 'a picture dropped on A replaces only A');
    await give('drop', '#diffStage', [['one.png', '#0f0'], ['two.png', '#fff']]);
    await shows('one.png | two.png', /^100/, 'two pictures dropped at once are A and B');
    // Browse file on B, its file chosen as the file window would; then From clipboard on A, with a clipboard of the test's own.
    await page.evaluate(`(async () => {
      const png = (colour) => { const c = new OffscreenCanvas(60, 40), x = c.getContext('2d'); x.fillStyle = colour; x.fillRect(0, 0, 60, 40); return c.convertToBlob({ type: 'image/png' }); };
      const input = document.getElementById('diffFile'), dt = new DataTransfer();
      dt.items.add(new File([await png('#0f0')], 'browsed.png', { type: 'image/png' }));
      input.click = () => { input.files = dt.files; input.dispatchEvent(new Event('change')); };
      const blob = await png('#000');
      navigator.clipboard.read = async () => [new ClipboardItem({ 'image/png': blob })];
      document.querySelector('[data-slot="b"] [data-act="browse"]').click();
    })()`);
    await shows('one.png | browsed.png', /No pixel changed/, 'Browse file on B replaces only B');
    await page.evaluate(`document.querySelector('[data-slot="a"] [data-act="clip"]').click()`);
    await shows('clipboard.png | browsed.png', /^100/, 'From clipboard on A replaces only A');
    await give('drop', '[data-slot="b"] .drop', [['notes.txt', null]]);
    await sleep(PAGE_SETTLE_MS);
    await shows('clipboard.png | browsed.png', /^100/, 'a file that is not a picture changes nothing');
    if (page.errors().length) fail(`page errors: ${page.errors().join(' | ')}`);
  } finally {
    await page.close();
    await clear();
  }
}

export const CHECKS = [
  ['dash-routes', 'Every dashboard page at three sizes', checkRoutes],
  ['dash-data', 'The dashboard reads the storage and writes through the worker', checkData],
  ['dash-play', 'Play from the dashboard runs in the web tab picked', checkPlay],
  ['dash-theme', 'One theme for the dashboard, the popup and the framed pages', checkTheme],
  ['dash-links', 'Old links, the popup’s buttons and the Adminer panel open the dashboard', checkLinks],
  ['dash-pill', 'The popup’s dashboard button shows how many scenarios fail', checkPill],
  ['dash-runs-seen', 'The sidebar’s Runs count goes once the Runs page is opened', checkRunsSeen],
  ['dash-history', 'A scenario’s run history opens its runs, each with what went wrong', checkHistory],
  ['dash-diff', 'Image diff takes pictures dropped and pasted', checkDiffPictures],
];
