/**
 * captures.js — Captures (the Recent captures list, one shown large), Image
 * editor (editor.html in a frame, on one capture) and Image diff (two captures
 * compared pixel by pixel with shared/pixel-diff.js, as the popup's diff does;
 * a picture dropped, pasted or opened there joins the Recent captures first).
 */

import { addRecent, getRecent, removeRecent } from '../../shared/recent-captures.js';
import { diffPixels } from '../../shared/pixel-diff.js';
import { buildDateFolder } from '../../bg/screenshot/filename.js';
import { bytes, pct, plural, when } from '../format.js';
import { $, $$, blobUrl, btn, esc, icon, keepUrls, setQuery, titleRow, toast } from '../ui.js';
import { send } from '../store.js';
import { onTab } from '../tabs.js';

let compareFrom = null; // the capture picked first for Compare with…

const capName = (c) => c.name || `${c.kind}.png`;
const label = (c, now) => `${c.kind} · ${when(c.at, now)}`;

async function saveAgain(id) {
  const shot = await getRecent(id);
  if (!shot) { toast('That capture is no longer kept'); return; }
  const { screenshotSaveMode } = await chrome.storage.sync.get('screenshotSaveMode');
  const saveAs = screenshotSaveMode === 'ask';
  const url = URL.createObjectURL(shot.blob);
  chrome.downloads.download({ url, saveAs, filename: saveAs ? capName(shot) : `screenshots/${buildDateFolder()}/${capName(shot)}` }, (dl) => {
    URL.revokeObjectURL(url);
    toast(dl == null ? (/cancel/i.test(chrome.runtime.lastError?.message || '') ? 'Save cancelled' : 'Save failed') : `Saved again: ${capName(shot)}`);
  });
}

export function captures(r, { m }) {
  keepUrls(m.captures.map((c) => c.id));
  const kinds = ['All', ...new Set(m.captures.map((c) => c.kind))];
  const k = r.qs.get('kind') || 'All';
  const list = m.captures.filter((c) => k === 'All' || c.kind === k);
  const cur = list.find((c) => String(c.id) === r.qs.get('c')) || list[0];
  const from = m.captures.find((c) => c.id === compareFrom);
  return {
    title: 'Captures',
    html: `${titleRow({ h1: 'Captures', sub: `The last 20 captures or 50 MB, kept on this computer. ${plural(m.captures.length, 'capture')}, ${bytes(m.capBytes)}.`,
      acts: `${btn('Open an image', { act: 'open', ic: 'up' })}${btn('Capture a tab', { act: 'capture', cls: 'primary', ic: 'camera' })}` })}
    <input type="file" id="openImage" accept="image/*" hidden>
    <div style="max-width:520px;margin-bottom:18px"><div class="meter" role="img" aria-label="${bytes(m.capBytes)} of 50 MB used"><i style="width:${(m.capBytes / (50 * 1048576)) * 100}%"></i></div><div class="meter-legend"><span>${bytes(m.capBytes)} used</span><span>${m.captures.length} of 20 · 50 MB</span></div></div>
    <div class="toolbar">${kinds.map((x) => `<button class="chip" aria-pressed="${k === x}" data-q="kind=${encodeURIComponent(x)}">${esc(x)}<span class="n">${x === 'All' ? m.captures.length : m.captures.filter((c) => c.kind === x).length}</span></button>`).join('')}</div>
    ${from ? `<p class="cause" style="margin:0 0 14px">${icon('diff')}<span>Comparing with <b>${esc(label(from, m.now))}</b>. Pick the second capture. <a href="#" data-act="cancel-compare">Cancel</a></span></p>` : ''}
    ${list.length ? `<div class="cap-layout">
      <div class="thumbs">${list.map((c) => `<button class="thumb" data-cap="${c.id}" aria-pressed="${c.id === cur.id}"><span class="img" style="background-image:url(${blobUrl(c.id, c.thumb)})"></span><b>${esc(c.kind)}</b><span class="ellipsis">${esc(capName(c))}</span><span>${when(c.at, m.now)} · ${bytes(c.size || 0)}</span></button>`).join('')}</div>
      <aside class="card cap-panel" aria-labelledby="h-cap">
        <div class="card-head"><h2 id="h-cap">${esc(cur.kind)}</h2><div class="meta">${when(cur.at, m.now)}</div></div>
        <img class="big" id="capBig" src="${blobUrl(cur.id, cur.thumb)}" alt="${esc(cur.kind)} capture ${esc(capName(cur))}">
        <dl class="kv"><dt>File</dt><dd class="ellipsis">${esc(capName(cur))}</dd><dt>Size</dt><dd>${cur.w && cur.h ? `${cur.w.toLocaleString('en')} × ${cur.h.toLocaleString('en')} px` : '—'}</dd><dt>Kept</dt><dd>${bytes(cur.size || 0)}</dd></dl>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          ${btn('Edit', { href: `#/editor?capture=${cur.id}`, ic: 'pen' })}${btn('Compare with…', { act: 'compare', ic: 'diff' })}
          ${btn('Copy', { act: 'copy', ic: 'copy' })}${btn('Save again', { act: 'save', ic: 'down' })}
        </div>
        <div style="margin-top:8px">${btn('Remove from the list', { act: 'remove', cls: 'danger', ic: 'trash', attrs: 'style="width:100%"' })}</div>
      </aside>
    </div>` : `<div class="empty">${m.captures.length ? 'No capture of this kind.' : 'No capture yet. Capture a tab, or take a screenshot from the popup or with a hotkey.'}</div>`}`,
    mount(el) {
      const file = $('#openImage', el);
      if (cur) getRecent(cur.id).then((shot) => { const img = $('#capBig', el); if (shot?.blob && img) img.src = blobUrl(cur.id, shot.blob, 'big'); });
      $$('[data-cap]', el).forEach((b) => (b.onclick = () => {
        const id = Number(b.dataset.cap);
        if (compareFrom != null && compareFrom !== id) { const a = compareFrom; compareFrom = null; location.hash = `#/diff?a=${a}&b=${id}`; return; }
        setQuery({ c: id });
      }));
      file.onchange = async () => {
        const f = file.files[0];
        file.value = '';
        if (!f) return;
        const id = await addRecent({ blob: f, kind: 'Opened', name: f.name });
        location.hash = `#/editor?capture=${id}`;
      };
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-act]')?.dataset.act;
        if (!a) return;
        e.preventDefault();
        if (a === 'open') file.click();
        if (a === 'capture') onTab('Capture', (tab) => send('TAKE_SCREENSHOT', { tabId: tab.id }).then((res) => { if (res?.error) toast(res.error); }));
        if (a === 'cancel-compare') { compareFrom = null; setQuery({}); }
        if (a === 'compare') { compareFrom = cur.id; toast('Now pick the capture to compare it with'); setQuery({}); }
        if (a === 'copy') {
          const shot = await getRecent(cur.id);
          navigator.clipboard.write([new ClipboardItem({ [shot.blob.type || 'image/png']: shot.blob })]).then(() => toast('Copied to clipboard'), (err) => toast(`Not copied: ${err.message}`));
        }
        if (a === 'save') saveAgain(cur.id);
        if (a === 'remove') removeRecent(cur.id).then(() => setQuery({ c: null }));
      });
    },
  };
}

/** The Image editor on one capture, in a frame: editor.html saves through the worker like the popup's ✂ Edit. */
export function editor(r, { m }) {
  const id = Number(r.qs.get('capture'));
  const cap = m.captures.find((c) => c.id === id) || (r.qs.get('capture') ? null : m.captures[0]);
  if (!cap) {
    return { title: 'Image editor', html: `${titleRow({ h1: 'Image editor', sub: m.captures.length ? 'That capture is no longer kept.' : 'Crop, draw on and blur a capture, then save it.' })}<div class="empty">${m.captures.length ? btn('Pick a capture', { href: '#/captures' }) : 'No capture yet. Take one first, or open an image from Captures.'}</div>` };
  }
  const src = `editor.html?embed=1&capture=${cap.id}`;
  return {
    title: 'Image editor',
    frame: src,
    html: `${titleRow({ h1: 'Image editor', sub: `${esc(label(cap, m.now))} · ${esc(capName(cap))}. Save writes a new file; the capture stays as it was.`,
      acts: `<label class="muted" for="edPick">Capture</label><select id="edPick">${m.captures.map((c) => `<option value="${c.id}" ${c.id === cap.id ? 'selected' : ''}>${esc(label(c, m.now))}</option>`).join('')}</select>` })}
    <iframe class="tool-frame" src="${src}" title="Image editor"></iframe>`,
    mount(el) { $('#edPick', el).onchange = (e) => setQuery({ capture: e.target.value }); },
  };
}

// ponytail: big full-page captures are compared at most this many pixels, scaled down past it; compare at full size in a worker if that ever hides a change.
const MAX_PIXELS = 4e6;

/** Changed pixels as boxes, by 16-pixel cells that touch. */
function areas(out, W, H, C = 16) {
  const cells = new Set();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (out[i] === 255 && out[i + 1] === 0 && out[i + 2] === 220) cells.add(`${Math.floor(x / C)},${Math.floor(y / C)}`); }
  const seen = new Set(), boxes = [];
  for (const key of cells) {
    if (seen.has(key)) continue;
    const stack = [key]; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; seen.add(key);
    while (stack.length) {
      const [cx, cy] = stack.pop().split(',').map(Number);
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const k = `${cx + dx},${cy + dy}`; if (cells.has(k) && !seen.has(k)) { seen.add(k); stack.push(k); } }
    }
    boxes.push([x0 * C, y0 * C, (x1 - x0 + 1) * C, (y1 - y0 + 1) * C]);
  }
  return boxes;
}

const SLOTS = [['a', 'A · before'], ['b', 'B · after']];

/**
 * Keep the pictures in `files` and show them: one in `slot`, two as A and B.
 * `shown` is the pair on the page ({ a, b } ids), so the other side stays as it is.
 */
async function addPictures(files, slot, shown) {
  const pics = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 2);
  if (!pics.length) { toast('Only image files are supported'); return; }
  const next = { ...shown };
  try {
    for (const [i, f] of pics.entries()) next[pics.length === 2 ? SLOTS[i][0] : slot] = await addRecent({ blob: f, kind: 'Opened', name: f.name });
  } catch { toast('Could not read that image'); return; }
  // Adding one drops the oldest captures past 20 or 50 MB, maybe the other side of this pair.
  for (const k of ['a', 'b']) if (next[k] != null && !(await getRecent(next[k]))) { next[k] = null; toast(`${k.toUpperCase()} is no longer kept: the list holds 20 captures or 50 MB`); }
  document.activeElement?.blur(); // a focused list would hold back the redraw (refresh() in app.js)
  setQuery(next);
}

/** Drop, Ctrl V, Browse file and From clipboard on the two pickers. Returns its cleanup. */
function wirePictures(el, shown) {
  const file = $('#diffFile', el);
  const picks = $$('[data-slot]', el);
  let slot = 'a';
  const free = () => (shown.a == null ? 'a' : 'b');
  const add = (files, to) => addPictures(files, to, shown);
  file.onchange = () => { const files = [...file.files]; file.value = ''; if (files.length) add(files, slot); };
  el.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-slot]');
    if (!pick) return;
    slot = pick.dataset.slot;
    if (e.target.closest('[data-act="clip"]')) {
      let blob;
      try {
        for (const it of await navigator.clipboard.read()) { const type = it.types.find((t) => t.startsWith('image/')); if (type) { blob = await it.getType(type); break; } }
      } catch { toast('Press Ctrl+V to paste an image from the clipboard'); return; }
      if (blob) add([new File([blob], 'clipboard.png', { type: blob.type })], pick.dataset.slot);
      else toast('No image on the clipboard: copy an image first');
    } else if (e.target.closest('.drop')) file.click();
  });
  // The whole page takes a drop: a file let go beside a picker would replace the dashboard.
  const mark = (on) => picks.forEach((p) => p.classList.toggle('over', on.includes(p.dataset.slot)));
  const at = (e) => e.target.closest?.('[data-slot]')?.dataset.slot || free();
  const isFile = (e) => e.dataTransfer?.types.includes('Files');
  el.addEventListener('dragover', (e) => { if (!isFile(e)) return; e.preventDefault(); mark(e.dataTransfer.items.length > 1 ? 'ab' : at(e)); });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) mark(''); });
  el.addEventListener('drop', (e) => { if (!isFile(e)) return; e.preventDefault(); mark(''); add(e.dataTransfer.files, at(e)); });
  // Ctrl V goes to the picker under the pointer or holding the focus, else to the empty one, else B.
  const onPaste = (e) => {
    if (!el.isConnected || e.target.closest?.('input:not([type="range"]), textarea')) return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) { toast('No image on the clipboard: copy an image first'); return; }
    e.preventDefault();
    add(files.slice(0, 1), (picks.find((p) => p.matches(':hover')) || picks.find((p) => p.matches(':focus-within')))?.dataset.slot || free());
  };
  document.addEventListener('paste', onPaste);
  return () => document.removeEventListener('paste', onPaste);
}

/** The A and B boxes: a list of the captures kept, and where a picture is dropped, pasted or opened. */
function pickers(m, a, b) {
  const opt = (sel) => (sel ? '' : '<option value="" selected>No picture yet</option>') + m.captures.map((c) => `<option value="${c.id}" ${c.id === sel?.id ? 'selected' : ''}>${esc(label(c, m.now))} · ${esc(capName(c))}</option>`).join('');
  return `<div class="pickers ${a && b ? '' : 'wait'}" style="margin-bottom:14px">${SLOTS.map(([k, name]) => `
      <div class="field" data-slot="${k}"><label for="p${k}">${name}</label><select id="p${k}" ${m.captures.length ? '' : 'disabled'}>${opt(k === 'a' ? a : b)}</select>
        <div class="drop"><span class="drop-text"><b>Drag &amp; drop an image here</b><span class="muted">or press <kbd>Ctrl+V</kbd> to paste</span></span>
          <span class="drop-acts">${btn('Browse file', { act: 'browse', cls: 'sm', ic: 'folder', attrs: `aria-label="Browse file for ${k.toUpperCase()}"` })}${btn('From clipboard', { act: 'clip', cls: 'sm', ic: 'copy', attrs: `aria-label="From clipboard to ${k.toUpperCase()}"` })}</span></div></div>`).join('')}
    </div>`;
}

export function diff(r, ctx) {
  const { m } = ctx;
  const find = (k) => m.captures.find((c) => String(c.id) === r.qs.get(k));
  let a = find('a'), b = find('b');
  b ||= m.captures.find((c) => c !== a);
  a ||= m.captures.find((c) => c !== b);
  const ready = a && b;
  const mode = r.qs.get('mode') || 'pink';
  return {
    title: 'Image diff',
    html: `${titleRow({ h1: 'Image diff', sub: `<span id="diffSum">${ready ? 'Comparing…' : 'Two pictures compared pixel by pixel. Add them here, or take captures of a page.'}</span>`,
      acts: ready ? `${btn('Swap', { act: 'swap', ic: 'refresh' })}${btn('Save result', { act: 'diff-save', cls: 'primary', ic: 'down' })}` : '' })}
    <input type="file" id="diffFile" accept="image/*" multiple hidden>
    ${pickers(m, a, b)}
    ${ready ? `    <div class="toolbar"><div class="seg" role="group" aria-label="How to look">${[['pink', 'Pink'], ['drag', 'Drag'], ['blink', 'Blink'], ['side', 'Side by side']].map(([k, l]) => `<button aria-pressed="${mode === k}" data-q="mode=${k}">${l}</button>`).join('')}</div>
      <span class="grow"></span><label class="muted" for="thr">Ignore changes under</label><input type="range" id="thr" min="0" max="120" value="10" style="width:140px"><span class="num muted" id="thrv">10</span></div>
    <div class="stage" id="diffStage"></div>
    <p class="muted" style="margin-top:10px;font-size:13px">${mode === 'drag' ? 'Drag on the picture, or use ← and →, to move the line between A and B.' : mode === 'blink' ? 'A and B take turns every 0.6 s.' : mode === 'pink' ? 'Changed pixels in pink, boxed by area; the rest dimmed.' : ''}</p>` : ''}`,
    async mount(el) {
      let timer, thr = 10, split = 0.5;
      const stage = $('#diffStage', el);
      const unwire = wirePictures(el, { a: a?.id, b: b?.id });
      const stop = () => clearInterval(timer);
      const off = () => { stop(); unwire(); };
      $('#pa', el).onchange = (e) => setQuery({ a: e.target.value });
      $('#pb', el).onchange = (e) => setQuery({ b: e.target.value });
      if (!ready) return off;
      el.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'swap') setQuery({ a: b.id, b: a.id });
        if (act === 'diff-save') {
          const c = $('canvas', stage);
          if (!c) return;
          const l = document.createElement('a');
          l.href = c.toDataURL('image/png');
          l.download = `pqa_diff_${a.id}_${b.id}.png`;
          l.click();
        }
      });
      const [sa, sb] = await Promise.all([getRecent(a.id), getRecent(b.id)]);
      if (!sa?.blob || !sb?.blob) { $('#diffSum', el).textContent = 'One of the two captures is no longer kept.'; return off; }
      const [ba, bb] = await Promise.all([createImageBitmap(sa.blob), createImageBitmap(sb.blob)]);
      const fullW = Math.max(ba.width, bb.width), fullH = Math.max(ba.height, bb.height);
      const k = Math.min(1, Math.sqrt(MAX_PIXELS / (fullW * fullH)));
      const W = Math.round(fullW * k), H = Math.round(fullH * k);
      const draw = (bmp) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(bmp, 0, 0, bmp.width * k, bmp.height * k); return c; };
      const A = draw(ba), B = draw(bb);
      const da = A.getContext('2d').getImageData(0, 0, W, H).data, db = B.getContext('2d').getImageData(0, 0, W, H).data;
      const show = () => {
        stop();
        const res = diffPixels(da, db, W, H, { threshold: thr });
        const boxes = res.changed ? areas(res.out, W, H) : [];
        $('#diffSum', el).innerHTML = res.changed ? `<b>${pct(res.changed / res.total, 2)}</b> of the pixels changed (${res.changed.toLocaleString('en')} of ${res.total.toLocaleString('en')}), in ${plural(boxes.length, 'area')}. A is ${esc(when(a.at, m.now))}, B is ${esc(when(b.at, m.now))}.${k < 1 ? ' Compared at a smaller size.' : ''}` : 'No pixel changed: A and B are the same picture.';
        if (mode === 'side') {
          stage.innerHTML = '<div class="split"><figure></figure><figure></figure></div>';
          $$('figure', stage).forEach((f, i) => { f.append(i ? B : A); f.insertAdjacentHTML('beforeend', `<figcaption>${i ? 'B' : 'A'} · ${esc(label(i ? b : a, m.now))}</figcaption>`); });
          return;
        }
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const x = cv.getContext('2d');
        stage.replaceChildren(cv);
        if (mode === 'pink') { x.putImageData(new ImageData(res.out, W, H), 0, 0); x.strokeStyle = '#ff2d95'; x.lineWidth = 2; boxes.forEach(([ax, ay, aw, ah]) => x.strokeRect(ax - 3, ay - 3, aw + 6, ah + 6)); }
        if (mode === 'blink') { let on = false; const f = () => { x.drawImage(on ? B : A, 0, 0); x.fillStyle = 'rgba(17,24,39,.8)'; x.fillRect(8, 8, 28, 24); x.fillStyle = '#fff'; x.font = '700 14px system-ui'; x.fillText(on ? 'B' : 'A', 16, 25); on = !on; }; f(); timer = setInterval(f, 600); }
        if (mode === 'drag') {
          const f = () => { const sx = Math.round(W * split); x.drawImage(B, 0, 0); x.drawImage(A, 0, 0, sx, H, 0, 0, sx, H); x.fillStyle = '#ff2d95'; x.fillRect(sx - 1, 0, 2, H); };
          f(); cv.tabIndex = 0; cv.setAttribute('aria-label', 'A left of the line, B right of it');
          const move = (e) => { const bb2 = cv.getBoundingClientRect(); split = Math.min(1, Math.max(0, (e.clientX - bb2.left) / bb2.width)); f(); };
          cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); move(e); cv.onpointermove = move; };
          cv.onpointerup = () => (cv.onpointermove = null);
          cv.onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { split = Math.min(1, Math.max(0, split + (e.key === 'ArrowLeft' ? -0.02 : 0.02))); f(); e.preventDefault(); } };
        }
      };
      show();
      const t = $('#thr', el);
      t.oninput = () => { thr = +t.value; $('#thrv', el).textContent = t.value; show(); };
      return off;
    },
  };
}
