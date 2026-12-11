/**
 * ui.js — the small builders every dashboard view draws with: escaping, icons,
 * the title row, buttons, verdict pills and dots, the toast, downloads, and the
 * hash query of the page being shown.
 */

import { VCLS, VERDICT } from './model.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const icon = (id) => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;

/** The page's heading, its one-line summary and its buttons; `crumb` only on a page below another. */
export const titleRow = ({ crumb, h1, sub, acts = '' }) => `
  ${crumb ? `<div class="crumb">${crumb}</div>` : ''}
  <div class="title-row"><div><h1>${h1}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div><div class="acts">${acts}</div></div>`;

/** A link styled as a button with `href`, else a button whose click the view handles by `act`. */
export const btn = (label, { href, act, cls = '', ic, attrs = '' } = {}) => (href
  ? `<a class="btn ${cls}" href="${href}" ${attrs}>${ic ? icon(ic) : ''}${label}</a>`
  : `<button class="btn ${cls}" type="button" ${act ? `data-act="${act}"` : ''} ${attrs}>${ic ? icon(ic) : ''}${label}</button>`);

/** shared/bug-report.js stepText() is Markdown: its `code` spans as <code>, the rest escaped. */
export const stepHtml = (text) => esc(text).replace(/`([^`]+)`/g, '<code>$1</code>');

export const vPill = (st) => `<span class="pill ${VCLS[st]}">${VERDICT[st]}</span>`;

/** The last `n` runs as coloured dots, oldest on the left; empty places for runs not made yet. */
export const dots = (hist, n = 20) => `<span class="dots" aria-hidden="true">${Array.from({ length: n }, (_, i) => {
  const c = hist[hist.length - n + i];
  return `<i class="${c || ''}"></i>`;
}).join('')}</span>`;

export const vText = (s) => `<span class="${s.v.cls === 'F' ? 'bad' : s.v.cls === 'B' || s.v.cls === 'flaky' ? 'warnc' : 'muted'}">${esc(s.v.text)}</span>`;

let toastTimer;
export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

export function download(name, data, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const copyText = (text, what) => navigator.clipboard?.writeText(text)
  .then(() => toast(`${what} copied`), () => toast('The browser did not allow copying here'));

/** The route in the hash: `#/<name>/<id>?<qs>`. */
export function parse() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs = ''] = h.split('?');
  const [name, id] = path.split('/');
  return { name, id: id ? decodeURIComponent(id) : undefined, qs: new URLSearchParams(qs) };
}

/** The same page with some of its query changed (null drops a key). */
export function setQuery(patch) {
  const r = parse();
  const p = new URLSearchParams(r.qs);
  Object.entries(patch).forEach(([k, v]) => (v == null ? p.delete(k) : p.set(k, v)));
  location.hash = `#/${r.name}${r.id ? `/${encodeURIComponent(r.id)}` : ''}${[...p].length ? `?${p}` : ''}`;
}

/**
 * A question with buttons, as a <dialog>; resolves with the value of the button
 * pressed, or null when it is dismissed. `danger` paints the first button red.
 * With `field` ({ label, value, placeholder } or { label, value, options:
 * [[value, text]] }) it resolves with what the field holds instead; with
 * `read(form, value)`, with what that returns (a body of fields of its own).
 */
export function ask({ title, body = '', buttons = [['OK', true]], danger = false, field = null, read = null }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dlg';
    d.innerHTML = `<form method="dialog"><div class="dlg-head"><h2>${esc(title)}</h2></div>
      <div class="dlg-body">${body}${field ? `<label class="field"><span>${esc(field.label)}</span>${field.options
        ? `<select name="v">${field.options.map(([v, t]) => `<option value="${esc(v)}" ${v === field.value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
        : `<input name="v" type="text" value="${esc(field.value || '')}" placeholder="${esc(field.placeholder || '')}" required>`}</label>` : ''}</div>
      <div class="dlg-foot"><button class="btn" value="" formnovalidate>Cancel</button>${buttons.map(([label], i) => `<button class="btn ${i === 0 ? (danger ? 'danger' : 'primary') : ''}" value="${i}">${esc(label)}</button>`).join('')}</div></form>`;
    document.body.append(d);
    d.addEventListener('close', () => {
      const i = d.returnValue;
      const v = i === '' || i == null ? null : buttons[Number(i)][1];
      resolve(v === null ? null : read ? read(d.querySelector('form'), v) : field ? d.querySelector('[name="v"]').value.trim() : v);
      d.remove();
    });
    d.showModal();
    (d.querySelector('[name="v"]') || d.querySelector('.dlg-foot .btn:last-child'))?.focus();
  });
}

// One object URL per capture picture, kept while the capture is listed.
const urls = new Map();
/** An <img>-ready URL for a capture's thumbnail (or its picture, with `key` 'big'). */
export function blobUrl(id, blob, key = 'thumb') {
  const k = `${key}:${id}`;
  if (!urls.has(k) && blob) urls.set(k, URL.createObjectURL(blob));
  return urls.get(k) || '';
}
/** Let go of the pictures of captures no longer listed. */
export function keepUrls(ids) {
  const keep = new Set(ids.map(String));
  for (const [k, u] of urls) if (!keep.has(k.split(':')[1])) { URL.revokeObjectURL(u); urls.delete(k); }
}

export const HL_COLORS = ['yellow', 'green', 'pink', 'blue', 'orange'];
export const cap1 = (s) => s[0].toUpperCase() + s.slice(1);
