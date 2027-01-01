/**
 * tools/e2e/capture.mjs — e2e suite "capture". Run: node tools/e2e.mjs --suite capture
 *
 * What follows a capture the user takes: the clipboard, Recent captures, Image Diff.
 * Headless Edge has a clipboard of its own, so these never touch the real one.
 *
 *   capture-copy  a Visible and a Full capture land on the clipboard as PNGs of their own
 *                 size (the page copies them: no popup is open), and in Recent captures,
 *                 the Full one leaving the page scrolled where it was,
 *                 newest first; a result the popup copies (copyBy) reaches the clipboard too
 *   recent        the Capture tab lists them; scrolled to the bottom, a capture's menu opens
 *                 in view; 📋 Copy from the strip puts that capture on the clipboard;
 *                 🗑 Remove drops one
 *   image-diff    Compare with… on two Recent captures of two sizes opens Image Diff on
 *                 them: it says the sizes differ and compares the shared part; ↔ Drag moves
 *                 its line with →; a box left out lowers the count and is remembered for
 *                 that pair of sizes
 *   image-editor  ① places numbered circles and Undo takes the last one back, number and
 *                 all; ▮ Redact fills a box solid black; ◎ Spotlight dims what is outside
 *                 its box; saving copies the edited picture and keeps it in Recent
 *   sizes         📱 All sizes on a page for phones whose #wide sticks out at 360 px: four
 *                 pictures and a sheet in one folder, without asking where (Ask is on); only
 *                 360 scrolls sideways, #wide named, a box that clips its content not counted;
 *                 the sheet in Recent and on the clipboard; the page given back as it was
 *                 (width, scroll, user agent); the popup's button toasts the width
 *   modal         an open modal, in each way pages build one: Full, Down, Segment and Element
 *                 keep it in the picture, Full with all of its scrolling text, from first line
 *                 to last, once; the page is given back (inline styles, modal scrolled where it
 *                 was); a page that is one fixed layer of its own is no modal
 */

import { join } from 'node:path';
import { sleep } from '../lib/cdp-browser.mjs';
import { POLL_MS, POPUP_SETTLE_MS, SETTLE_MS, check, openPopup, pngSize, reloadTestPage } from './harness.mjs';

const RECENT = `import('/shared/recent-captures.js')`;

/** The web page may read and write the clipboard, and counts as focused. */
async function clipboardReady(ctx) {
  await ctx.browser.send('Browser.grantPermissions', { origin: ctx.base, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  await ctx.web.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await ctx.web.bringToFront();
  await sleep(SETTLE_MS);
}

/** The picture on the clipboard, as "image/png 1000x700", read on the web page. */
const clipboardImage = (ctx) => ctx.web.evaluate(`(async () => {
  const [item] = await navigator.clipboard.read();
  const bmp = await createImageBitmap(await item.getType('image/png'));
  return 'image/png ' + bmp.width + 'x' + bmp.height;
})().catch((e) => 'none: ' + e.message)`);

const recentList = (ctx) => ctx.ext.evaluate(`${RECENT}.then((m) => m.listRecent()).then((l) => l.map((s) => ({ id: s.id, kind: s.kind, w: s.w, h: s.h })))`);
const clearAll = (ctx) => ctx.ext.evaluate(`${RECENT}.then((m) => m.clearRecent()).then(() => chrome.storage.local.remove('diffIgnore_v1'))`);
const capture = (ctx, type) => ctx.ext.evaluate(`new Promise((res) => chrome.runtime.sendMessage({ type: '${type}', tabId: ${ctx.webTabId} }, (r) => res(r ?? null)))`, 30_000);

/** Two captures in Recent: a Page and a Full one, taller (the test page grows for it). */
async function twoCaptures(ctx) {
  await clearAll(ctx);
  await clipboardReady(ctx);
  await ctx.web.evaluate(`document.body.style.minHeight = '1600px'`);
  const page = await capture(ctx, 'TAKE_SCREENSHOT');
  const clipPage = await clipboardImage(ctx);
  await ctx.web.evaluate(`window.scrollTo(0, 400)`);
  const full = await capture(ctx, 'TAKE_SCREENSHOT_FULL');
  const clipFull = await clipboardImage(ctx);
  const scrollAfter = await ctx.web.evaluate(`scrollY`);
  await ctx.web.evaluate(`document.body.style.minHeight = ''; window.scrollTo(0, 0)`);
  return { page, full, clipPage, clipFull, scrollAfter, recent: await recentList(ctx) };
}

export async function checkCaptureCopy(ctx) {
  await ctx.ext.evaluate(`chrome.storage.sync.set({ screenshotSaveMode: 'auto', screenshotPrefix: 'e2e' })`);
  const r = await twoCaptures(ctx);
  const [full, page] = r.recent;
  check(r.page?.copied && page && r.clipPage === `image/png ${page.w}x${page.h}`, 'a Visible capture is saved and copied by the page, at its own size', { page: r.page, clip: r.clipPage, recent: r.recent });
  check(r.full?.copied && full && r.clipFull === `image/png ${full.w}x${full.h}` && full.h >= 1600,
    'a Full capture is copied whole', { full: r.full, clip: r.clipFull, recent: r.recent });
  check(r.scrollAfter === 400, 'a Full capture leaves the page scrolled where it was', r.scrollAfter);
  check(r.recent.length === 2 && full.kind === 'Full' && page.kind === 'Page' && r.full.recentId === full.id,
    'both are in Recent captures, newest first', r.recent);
  // A result the popup copies: the open popup reads the capture from Recent.
  const popup = await openPopup(ctx);
  try {
    await popup.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await ctx.send({ type: 'SCREENSHOT_RESULT', result: { success: true, filename: 'p.png', recentId: page.id, copyBy: 'popup' } });
    await sleep(POPUP_SETTLE_MS);
    const toast = await popup.evaluate(`document.getElementById('toast').textContent`);
    check(/copied to clipboard/.test(toast) && (await clipboardImage(ctx)) === `image/png ${page.w}x${page.h}`,
      'with the popup open, the popup copies the capture from Recent', { toast });
  } finally {
    await popup.close();
  }
}

/** The popup on its Capture tab, focused so it may write the clipboard; `size` other than POPUP_VIEWPORT. */
async function captureTab(ctx, size) {
  const popup = await openPopup(ctx, size);
  await popup.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await popup.evaluate(`document.querySelector('.tab-btn[data-tab="tabCapture"]').click()`);
  await sleep(POPUP_SETTLE_MS);
  return popup;
}

const menuItem = (popup, text) => popup.evaluate(`[...document.querySelectorAll('.recent-menu button')].find((b) => b.textContent.includes(${JSON.stringify(text)}))?.click()`);
const shot = (popup, i) => popup.evaluate(`document.querySelectorAll('#recentGrid .recent-shot')[${i}].click()`);

export async function checkRecent(ctx) {
  const { recent } = await twoCaptures(ctx);
  await ctx.web.evaluate(`navigator.clipboard.writeText('other')`);
  // 600 high, the tallest a real popup gets: the Capture tab scrolls, and its last row has no room for a menu under it.
  const popup = await captureTab(ctx, { width: 480, height: 600 });
  try {
    const strip = await popup.evaluate(`({ shown: !document.getElementById('recentCaptures').hidden,
      captions: [...document.querySelectorAll('#recentGrid .recent-shot span')].map((s) => s.textContent.split(' · ')[0]),
      stats: document.getElementById('recentStats').textContent })`);
    check(strip.shown && strip.captions.join() === 'Full,Page' && /^2 · /.test(strip.stats), 'the Capture tab lists the captures, newest first', strip);
    await popup.evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`);
    await shot(popup, 1);
    await sleep(SETTLE_MS);
    const placed = await popup.evaluate(`(() => {
      const m = document.querySelector('.recent-menu').getBoundingClientRect(), s = document.querySelectorAll('#recentGrid .recent-shot')[1].getBoundingClientRect();
      return { top: Math.round(m.top), bottom: Math.round(m.bottom), vh: document.documentElement.clientHeight, over: m.bottom <= s.top };
    })()`);
    check(placed.top >= 0 && placed.bottom <= placed.vh, 'scrolled to the bottom, a capture\'s menu opens in view (over it, with no room under it), no second scroll', placed);
    const starts = await popup.evaluate(`[...document.querySelectorAll('.recent-menu button')].map((b) => {
      const r = document.createRange(); r.selectNodeContents(b.lastChild); return Math.round(r.getBoundingClientRect().left); })`);
    check(starts.length === 5 && new Set(starts).size === 1, 'the menu\'s words line up, whatever the width of their icons', starts);
    await menuItem(popup, 'Copy');
    await sleep(POPUP_SETTLE_MS);
    check((await clipboardImage(ctx)) === `image/png ${recent[1].w}x${recent[1].h}`, '📋 Copy puts that capture on the clipboard', await clipboardImage(ctx));
    await shot(popup, 0);
    await sleep(SETTLE_MS);
    await menuItem(popup, 'Remove');
    await sleep(POPUP_SETTLE_MS);
    const left = { list: await recentList(ctx), grid: await popup.evaluate(`document.querySelectorAll('#recentGrid .recent-shot').length`) };
    check(left.list.length === 1 && left.list[0].kind === 'Page' && left.grid === 1, '🗑 Remove drops it from Recent and the strip', left);
  } finally {
    await popup.close();
  }
}

export async function checkImageDiff(ctx) {
  await twoCaptures(ctx);
  const popup = await captureTab(ctx);
  const stats = () => popup.evaluate(`document.getElementById('diffStats').textContent`);
  const compare = async () => {
    await shot(popup, 0);
    await sleep(SETTLE_MS);
    await menuItem(popup, 'Compare with');
    await sleep(SETTLE_MS);
    await shot(popup, 1);
    await sleep(POPUP_SETTLE_MS * 2);
  };
  try {
    await compare();
    const opened = await popup.evaluate(`({ open: document.getElementById('diffModal').classList.contains('show'),
      names: document.getElementById('diffNameA').textContent + ' | ' + document.getElementById('diffNameB').textContent,
      warn: document.getElementById('diffSizeWarn').hidden ? '' : document.getElementById('diffSizeWarn').textContent })`);
    check(opened.open && /^Full/.test(opened.names) && /Sizes differ.*only the shared \d+×\d+ is compared/.test(opened.warn),
      'Compare with… opens Image Diff on the two captures, and says their sizes differ', opened);
    const before = await stats();

    await popup.evaluate(`document.querySelector('#diffViews [data-view="drag"]').click()`);
    await popup.evaluate(`document.getElementById('diffStage').focus()`);
    await popup.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await popup.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    const line = await popup.evaluate(`document.querySelector('#diffStage .diff-line')?.style.left`);
    check(line === '55%', '↔ Drag: → moves the line', line);

    // A box over the top half of the picture, drawn on the Pink view.
    await popup.evaluate(`document.querySelector('#diffViews [data-view="pink"]').click(); document.getElementById('diffIgnoreBtn').click()`);
    await sleep(SETTLE_MS);
    const r = await popup.evaluate(`(() => { const p = document.querySelector('#diffStage .diff-pic').getBoundingClientRect(); return { x: p.left, y: p.top, w: p.width, h: p.height }; })()`);
    const mouse = (type, fx, fy) => popup.send('Input.dispatchMouseEvent', { type, x: r.x + r.w * fx, y: r.y + r.h * fy, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', 0.02, 0.02);
    await mouse('mouseMoved', 0.5, 0.3);
    await mouse('mouseMoved', 0.98, 0.5);
    await mouse('mouseReleased', 0.98, 0.5);
    await sleep(POPUP_SETTLE_MS);
    const after = await stats();
    const pct = (s) => Number(/\(([\d.]+)%/.exec(s)?.[1]);
    const saved = await ctx.ext.evaluate(`chrome.storage.local.get('diffIgnore_v1').then((x) => x.diffIgnore_v1 || {})`);
    check(/1 box left out/.test(after) && pct(after) <= pct(before) && Object.values(saved)[0]?.boxes?.length === 1,
      'a box left out lowers the count and is remembered', { before, after, saved });

    await popup.evaluate(`document.getElementById('diffClose').click()`);
    await compare();
    check(/1 box left out/.test(await stats()), 'Image Diff on two pictures of those sizes leaves the box out again', await stats());
  } finally {
    await popup.close();
    await clearAll(ctx);
  }
}

/** A pixel of the editor's display canvas at a fraction of it, `dy` pixels lower, as "r,g,b". */
const pixelAt = (ed, fx, fy, dy = 0) => ed.evaluate(`(() => {
  const c = document.getElementById('cvs');
  const d = c.getContext('2d').getImageData(Math.round(c.width * ${fx}), Math.round(c.height * ${fy}) + ${dy}, 1, 1).data;
  return d[0] + ',' + d[1] + ',' + d[2];
})()`);

export async function checkImageEditor(ctx) {
  await clearAll(ctx);
  await clipboardReady(ctx);
  // A white 400 × 300 picture in Recent captures, opened as the dashboard's editor opens one.
  const id = await ctx.ext.evaluate(`(async () => { const c = new OffscreenCanvas(400, 300); const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 300);
    const { addRecent } = await import('./shared/recent-captures.js');
    return addRecent({ blob: await c.convertToBlob({ type: 'image/png' }), kind: 'Opened', name: 'white.png' }); })()`);
  const ed = await ctx.browser.openPage(ctx.extUrl(`editor.html?embed=1&capture=${id}`), { width: 1200, height: 800 });
  try {
    await sleep(POPUP_SETTLE_MS);
    await ed.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const r = await ed.evaluate(`(() => { const b = document.getElementById('cvs').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()`);
    const at = (fx, fy) => ({ x: r.x + r.w * fx, y: r.y + r.h * fy });
    const key = async (k, code) => {
      await ed.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k });
      await ed.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code });
    };
    const click = async (fx, fy) => {
      const p = at(fx, fy);
      await ed.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', buttons: 1, clickCount: 1 });
      await ed.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', buttons: 0, clickCount: 1 });
    };
    const drag = async (a, b) => {
      await ed.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at(...a), button: 'left', buttons: 1, clickCount: 1 });
      await ed.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), button: 'left', buttons: 1 });
      await ed.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at(...b), button: 'left', buttons: 1 });
      await ed.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at(...b), button: 'left', buttons: 0, clickCount: 1 });
    };
    const hint = () => ed.evaluate(`document.getElementById('ctxHint')?.textContent`);

    await key('n', 'KeyN');
    await click(0.2, 0.2);
    await click(0.4, 0.2);
    // Above the digit: the circle's colour, whatever pixel the digit's stroke lands on.
    const placed = { first: await pixelAt(ed, 0.2, 0.2, -10), second: await pixelAt(ed, 0.4, 0.2, -10), hint: await hint() };
    await ed.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', modifiers: 2, windowsVirtualKeyCode: 90 });
    await ed.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', modifiers: 2, windowsVirtualKeyCode: 90 });
    const undone = { first: await pixelAt(ed, 0.2, 0.2, -10), second: await pixelAt(ed, 0.4, 0.2, -10), hint: await hint() };
    check(placed.first === '239,68,68' && placed.second === '239,68,68' && placed.hint === 'Click to place step 3'
      && undone.first === '239,68,68' && undone.second === '255,255,255' && undone.hint === 'Click to place step 2',
    '① places numbered circles; Undo takes the last one back, number and all', { placed, undone });

    await key('x', 'KeyX');
    await drag([0.6, 0.6], [0.9, 0.9]);
    const black = await pixelAt(ed, 0.75, 0.75);
    await key('s', 'KeyS');
    await drag([0.05, 0.6], [0.3, 0.9]);
    const spot = { inside: await pixelAt(ed, 0.15, 0.75), outside: await pixelAt(ed, 0.5, 0.45) };
    check(black === '0,0,0' && spot.inside === '255,255,255' && spot.outside === '115,115,115',
      '▮ Redact fills its box black; ◎ Spotlight dims what is outside its box', { black, spot });

    await ed.evaluate(`document.getElementById('btnSaveFull').click()`);
    await sleep(POPUP_SETTLE_MS);
    const saved = { clip: await clipboardImage(ctx), recent: await recentList(ctx) };
    check(saved.clip === 'image/png 400x300' && saved.recent[0]?.kind === 'Edited',
      'saving copies the edited picture and keeps it in Recent captures', saved);
  } finally {
    await ed.close();
    await clearAll(ctx);
  }
}

// 📱 All sizes: four full captures, at 1x, then a sheet. About 3 s a size.
const SIZES_TIMEOUT_MS = 90_000;
const SHEET_LANDS_MS = 10_000;
const SIZES_PAGE = `<h1>Sizes</h1>
<div id="wide" style="width:380px;height:40px;padding:0;background:#fc0">wide</div>
<div id="clipbox" style="overflow:hidden"><div id="clipped" style="width:600px;height:20px">clipped</div></div>
<div style="height:1600px">tall</div>`;

export async function checkSizes(ctx) {
  // Ask is on: All sizes saves to its folder all the same, five dialogs being no choice.
  await ctx.ext.evaluate(`chrome.storage.sync.set({ screenshotSaveMode: 'ask', screenshotPrefix: 'e2e' })`);
  await clearAll(ctx);
  await clipboardReady(ctx);
  try {
    // A page laid out for phones; #wide (8 + 380 px) sticks out at 360 and fits at 390.
    const before = await ctx.web.evaluate(`(() => {
      document.head.insertAdjacentHTML('beforeend', '<meta name="viewport" content="width=device-width">');
      document.body.innerHTML = ${JSON.stringify(SIZES_PAGE)};
      window.scrollTo(0, 200);
      return { w: innerWidth, y: scrollY, ua: navigator.userAgent };
    })()`);
    const files = ctx.browser.downloads();
    const r = await ctx.ext.evaluate(`new Promise((res) => chrome.runtime.sendMessage({ type: 'TAKE_SCREENSHOT_SIZES', tabId: ${ctx.webTabId} }, (x) => res(x ?? null)))`, SIZES_TIMEOUT_MS);
    const after = await ctx.web.evaluate(`({ w: innerWidth, y: scrollY, ua: navigator.userAgent, coarse: matchMedia('(pointer: coarse)').matches })`);
    // The answer comes once each download has started: the sheet, saved last, may still be
    // landing (a .crdownload is not listed) — wait for the five, a few seconds at most.
    let added = [];
    for (let waited = 0; waited <= SHEET_LANDS_MS; waited += POLL_MS) {
      added = ctx.browser.downloads().filter((f) => !files.includes(f)).map((f) => f.split('\\').join('/')).sort();
      if (added.length >= 5) break;
      await sleep(POLL_MS);
    }
    const folders = new Set(added.map((f) => f.slice(0, f.lastIndexOf('/'))));
    const names = added.map((f) => f.slice(f.lastIndexOf('/') + 1));
    const sizes = Object.fromEntries(added.map((f) => [f.slice(f.lastIndexOf('/') + 1), pngSize(join(ctx.browser.downloadDir, f))]));

    check(r?.success && r.sizes?.map((s) => s.width).join() === '360,390,820,1280'
      && r.sizes[0].overflow?.culprit === 'div#wide' && r.sizes[0].overflow?.scrollWidth === 388
      && r.sizes.slice(1).every((s) => s.overflow === null) && /⚠ 360 px: the page is 388 px wide \(div#wide\)/.test(r.note),
    'only 360 px scrolls sideways, and #wide is what sticks out; a box that clips its content does not count', r);
    check(folders.size === 1 && [...folders][0].includes('e2e_sizes_')
      && names.join() === ['1280-desktop.png', '360-galaxy-s20.png', '390-iphone-14.png', '820-ipad.png', 'sheet.png'].join()
      && sizes['360-galaxy-s20.png']?.width === 388 && sizes['390-iphone-14.png']?.width === 390
      && sizes['820-ipad.png']?.width === 820 && sizes['1280-desktop.png']?.width === 1280
      && sizes['360-galaxy-s20.png'].height >= 1600 && sizes['sheet.png']?.width > 388 + 390 + 820 + 1280,
    'four pictures, each as wide as its page, and a sheet of them, in one folder — Ask on, nothing asked', { added, sizes });
    const [newest] = await recentList(ctx);
    check(newest?.kind === 'Sizes' && newest.id === r?.recentId && r?.copied
      && (await clipboardImage(ctx)) === `image/png ${newest.w}x${newest.h}` && newest.w === sizes['sheet.png']?.width,
    'the sheet goes into Recent captures and onto the clipboard', { newest, r });
    // Not as wide as before: headless Edge narrows a page by a scrollbar's width once any
    // debugger session has come and gone (a Full capture does it too) — but no size's width.
    check(![360, 390, 820, 1280].includes(after.w) && after.w > 900 && after.y === before.y && after.ua === before.ua && !after.coarse,
      'the page is given back: no width of a size, where it was scrolled, its user agent, no touch', { before, after });

    // The popup's button: the result toast says the width.
    const popup = await captureTab(ctx);
    try {
      await popup.evaluate(`document.getElementById('screenshotSizes').click()`);
      // The page in front, as under a real popup: a hidden tab gets no animation frames.
      await ctx.web.bringToFront();
      let toast = '';
      for (let waited = 0; !/Saved:|failed|playing/.test(toast) && waited < SIZES_TIMEOUT_MS; waited += POLL_MS) {
        await sleep(POLL_MS);
        toast = await popup.evaluate(`document.getElementById('toast').textContent`);
      }
      check(/Saved: e2e_sizes_.*\/sheet\.png — ⚠ 360 px: the page is 388 px wide \(div#wide\)/.test(toast)
        && await popup.evaluate(`document.getElementById('toast').classList.contains('toast-warn')`),
      "the popup's 📱 All sizes toasts the width that scrolls sideways", toast);
    } finally {
      await popup.close();
    }
  } finally {
    await ctx.ext.evaluate(`chrome.storage.sync.set({ screenshotSaveMode: 'auto' })`);
    await reloadTestPage(ctx);
  }
}

/* ── An open modal ── */

// A segment capture answers before it is taken: its picture is waited for this long at most.
const SEGMENT_MS = 15_000;

// The text in the modal starts with a red line and ends with a blue one, 1 500 px further.
const TERMS = `<div id="first" style="height:20px;background:rgb(255,0,0)"></div><div style="height:1500px"></div>
  <div id="last" style="height:20px;background:rgb(0,0,255)"></div>`;
const FORM = '<div style="height:80px;border-bottom:1px solid #999">Field</div>'.repeat(25);
const SCROLLER = (css) => `<div class="scroller" style="overflow-y:auto;${css}">${TERMS}</div>`;
const LOCK = `document.body.style.cssText += ';position:fixed;width:100%;top:-' + scrollY + 'px';`;
// name → what the page holds and what opening the modal runs.
const MODALS = {
  // A <body> locked with position: fixed, under an overlay that clips: the root is 0 px high.
  'locked body': [`${FORM}<div id="modal" style="position:fixed;inset:0;overflow:auto;display:flex;background:rgba(0,0,0,.5)">
    <div style="margin:auto;width:400px;background:#fff">${SCROLLER('height:300px')}</div></div>`, LOCK],
  // A centred fixed box beside its backdrop, a flex column with a scrolling middle.
  'centred box': [`${FORM}<div style="position:fixed;inset:0;background:rgba(0,0,0,.5)"></div>
    <div id="modal" role="dialog" style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:400px;max-height:80vh;display:flex;flex-direction:column;background:#fff">
    <h3>Terms</h3>${SCROLLER('flex:1 1 auto;min-height:0')}<button>OK</button></div>`, `document.body.style.overflow = 'hidden';`],
  // The overlay itself scrolls.
  'scrolling overlay': [`${FORM}<div id="modal" class="scroller" aria-modal="true" style="position:fixed;inset:0;overflow-y:auto;background:rgba(0,0,0,.5)">
    <div style="margin:28px auto;width:400px;background:#fff">${TERMS}</div></div>`, `document.body.style.overflow = 'hidden';`],
  'dialog element': [`${FORM}<dialog id="modal" style="width:400px;padding:0;border:0">${SCROLLER('height:300px')}</dialog>`,
    `document.getElementById('modal').showModal();`],
};

/** The newest capture: its size, and the runs of rows holding pure red and pure blue. */
const readMarks = (ctx) => ctx.ext.evaluate(`${RECENT}.then(async (m) => {
  const [s] = await m.listRecent();
  if (!s) return null;
  const bmp = await createImageBitmap((await m.getRecent(s.id)).blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
  c.drawImage(bmp, 0, 0);
  const { data } = c.getImageData(0, 0, bmp.width, bmp.height);
  const runs = (r, b) => {
    const out = [];
    for (let y = 0, on = false; y < bmp.height; y++) {
      let n = 0;
      for (let x = 0; x < bmp.width; x++) { const i = (y * bmp.width + x) * 4; if (data[i] === r && data[i + 1] === 0 && data[i + 2] === b) n++; }
      const hit = n > 200;
      if (hit && !on) out.push(y);
      on = hit;
    }
    return out;
  };
  return { w: bmp.width, h: bmp.height, red: runs(255, 0), blue: runs(0, 255) };
})`, 20_000);

const pageState = (ctx) => ctx.web.evaluate(`JSON.stringify({
  html: document.documentElement.getAttribute('style') || '',
  styles: [...document.querySelectorAll('body, #modal, #modal *')].map((e) => e.style.cssText),
  tags: document.querySelectorAll('[data-pqa-modal], [data-pqa-toplayer]').length,
  scrolled: document.querySelector('.scroller').scrollTop, y: scrollY })`);

async function segmentHere(ctx) {
  await ctx.send({ type: 'START_SEGMENT_CAPTURE', tabId: ctx.webTabId, dir: 'vertical' });
  await sleep(SETTLE_MS);
  // What ⏹ Stop & Capture on the page's bar runs.
  await ctx.ext.evaluate(`chrome.scripting.executeScript({ target: { tabId: ${ctx.webTabId} }, func: () => { window.__pqaSegCapture.capture(); } }).then(() => 0)`);
  for (let waited = 0; waited < SEGMENT_MS && !(await recentList(ctx)).length; waited += POLL_MS) await sleep(POLL_MS);
}

export async function checkModal(ctx) {
  await ctx.ext.evaluate(`chrome.storage.sync.set({ screenshotSaveMode: 'auto', screenshotPrefix: 'e2e' })`);
  await ctx.web.bringToFront();
  const open = async ([html, run], scrolled) => {
    await reloadTestPage(ctx);
    await ctx.web.evaluate(`document.body.style.margin = '0'; document.body.innerHTML = ${JSON.stringify(html)};
      window.scrollTo(0, 400); ${run} document.querySelector('.scroller').scrollTop = ${scrolled}; 0`);
    await clearAll(ctx);
    return ctx.web.evaluate(`(() => { const y = (id) => document.getElementById(id).getBoundingClientRect().top; return y('last') - y('first'); })()`);
  };
  try {
    for (const [name, modal] of Object.entries(MODALS)) {
      const textH = await open(modal, 100);
      const before = await pageState(ctx);
      await capture(ctx, 'TAKE_SCREENSHOT_FULL');
      const full = await readMarks(ctx);
      const after = await pageState(ctx);
      check(full?.red.length === 1 && full.blue.length === 1 && full.blue[0] - full.red[0] === textH && textH > 1500 && full.h >= full.blue[0] + 20,
        `${name}: a Full capture holds the modal's text from first line to last, once`, { full, textH });
      check(after === before, `${name}: the page is given back as it was, the modal scrolled where it was`, { before, after });

      await open(modal, 0);
      await capture(ctx, 'TAKE_SCREENSHOT_SCROLL_V');
      const down = await readMarks(ctx);
      await clearAll(ctx);
      await segmentHere(ctx);
      const seg = await readMarks(ctx);
      check(down?.red.length === 1 && !down.blue.length && seg?.red.length === 1 && !seg.blue.length,
        `${name}: Down and Segment keep the modal, as it is on screen`, { down, seg });
    }

    await open(MODALS['locked body'], 0);
    const elem = await ctx.ext.evaluate(`new Promise((res) => chrome.runtime.sendMessage({ type: 'TAKE_SCREENSHOT_ELEMENT', tabId: ${ctx.webTabId}, selector: '#modal .scroller' }, (r) => res(r ?? null)))`, 30_000);
    const marks = await readMarks(ctx);
    check(marks?.h === 300 && marks.red[0] === 0, 'Element captures a box in a modal over a locked body', { elem: elem?.error, marks });

    await open([`<div class="scroller" id="modal" style="position:fixed;inset:0;overflow:auto">${TERMS}</div>`, ''], 0);
    await capture(ctx, 'TAKE_SCREENSHOT_FULL');
    const app = await readMarks(ctx);
    check(app?.red.length === 1 && !app.blue.length, 'a page that is one fixed layer is not taken for a modal', app);
  } finally {
    await reloadTestPage(ctx);
  }
}

export const CHECKS = [
  ['capture-copy', 'Captures go onto the clipboard and into Recent', checkCaptureCopy],
  ['recent', 'Recent captures: listed, copied, removed', checkRecent],
  ['image-diff', 'Image Diff: sizes, drag, a box left out', checkImageDiff],
  ['image-editor', 'Image editor: step numbers, redact, spotlight, copy on save', checkImageEditor],
  ['sizes', '📱 All sizes: four widths, the one that scrolls sideways, a sheet', checkSizes],
  ['modal', 'an open modal stays in Full, Down, Segment and Element; Full holds all its text', checkModal],
];
