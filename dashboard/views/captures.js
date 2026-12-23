/**
 * captures.js — Captures (the Recent captures list, one shown large), Image
 * editor (editor.html in a frame, on one capture) and Image diff (two captures
 * compared pixel by pixel with shared/pixel-diff.js, as the popup's diff does).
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

export function diff(r, ctx) {
  const { m } = ctx;
  if (m.captures.length < 2) return { title: 'Image diff', html: `${titleRow({ h1: 'Image diff', sub: 'Two captures compared pixel by pixel.' })}<div class="empty">Take two captures of a page to compare them. ${plural(m.captures.length, 'capture')} kept now.</div>` };
  const find = (k) => m.captures.find((c) => String(c.id) === r.qs.get(k));
  const b = find('b') || m.captures[0], a = find('a') || m.captures.find((c) => c.id !== b.id);
  const mode = r.qs.get('mode') || 'pink';
  const opt = (sel) => m.captures.map((c) => `<option value="${c.id}" ${c.id === sel.id ? 'selected' : ''}>${esc(label(c, m.now))} · ${esc(capName(c))}</option>`).join('');
  return {
    title: 'Image diff',
    html: `${titleRow({ h1: 'Image diff', sub: '<span id="diffSum">Comparing…</span>',
      acts: `${btn('Swap', { act: 'swap', ic: 'refresh' })}${btn('Save result', { act: 'diff-save', cls: 'primary', ic: 'down' })}` })}
    <div class="pickers" style="margin-bottom:14px">
      <label class="field"><span>A · before</span><select id="pa">${opt(a)}</select></label>
      <label class="field"><span>B · after</span><select id="pb">${opt(b)}</select></label>
    </div>
    <div class="toolbar"><div class="seg" role="group" aria-label="How to look">${[['pink', 'Pink'], ['drag', 'Drag'], ['blink', 'Blink'], ['side', 'Side by side']].map(([k, l]) => `<button aria-pressed="${mode === k}" data-q="mode=${k}">${l}</button>`).join('')}</div>
      <span class="grow"></span><label class="muted" for="thr">Ignore changes under</label><input type="range" id="thr" min="0" max="120" value="10" style="width:140px"><span class="num muted" id="thrv">10</span></div>
    <div class="stage" id="diffStage"></div>
    <p class="muted" style="margin-top:10px;font-size:13px">${mode === 'drag' ? 'Drag on the picture, or use ← and →, to move the line between A and B.' : mode === 'blink' ? 'A and B take turns every 0.6 s.' : mode === 'pink' ? 'Changed pixels in pink, boxed by area; the rest dimmed.' : ''}</p>`,
    async mount(el) {
      let timer, thr = 10, split = 0.5;
      const stage = $('#diffStage', el);
      const off = () => clearInterval(timer);
      $('#pa', el).onchange = (e) => setQuery({ a: e.target.value });
      $('#pb', el).onchange = (e) => setQuery({ b: e.target.value });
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
        off();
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
