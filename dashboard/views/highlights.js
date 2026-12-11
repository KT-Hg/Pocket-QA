/**
 * highlights.js — every highlight by page, filtered by colour and words; notes
 * edited and highlights removed through HL_EDIT, URL patterns through HL_REGROUP
 * (bg/handlers/highlight.js), as the popup's Highlight tab does.
 */

import { fmtDay, plural, when } from '../format.js';
import { $, HL_COLORS, ask, btn, cap1, download, esc, icon, setQuery, titleRow, toast } from '../ui.js';
import { send } from '../store.js';

const all = (raw) => Object.entries(raw.hl || {}).flatMap(([key, list]) => (Array.isArray(list) ? list : []).map((h) => ({ ...h, key })));

export function highlights(r, { m, raw }) {
  const hl = all(raw);
  const patterns = Array.isArray(raw.hlPatterns) ? raw.hlPatterns : [];
  const col = r.qs.get('color') || 'all';
  const term = (r.qs.get('q') || '').toLowerCase();
  const list = hl.filter((h) => (col === 'all' || h.color === col) && `${h.text} ${h.note || ''} ${h.key}`.toLowerCase().includes(term));
  const groups = [...new Set(list.map((h) => h.key))].map((k) => [k, list.filter((h) => h.key === k).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0))]);
  const count = (c) => hl.filter((h) => h.color === c).length;
  const most = Math.max(1, ...HL_COLORS.map(count));
  return {
    title: 'Highlights',
    html: `${titleRow({ h1: 'Highlights', sub: `${plural(hl.length, 'highlight')} on ${plural(Object.keys(raw.hl || {}).length, 'page')}, ${hl.filter((h) => h.note).length} with a note. They come back when the page is opened again.`,
      acts: btn('Export JSON', { act: 'hl-json', ic: 'down' }) })}
    <div class="grid">
      <div class="c8">
        <div class="toolbar"><input type="search" id="hlq" placeholder="Search highlights and notes" value="${esc(r.qs.get('q') || '')}" aria-label="Search highlights">
          <button class="chip" aria-pressed="${col === 'all'}" data-q="color=all">All<span class="n">${hl.length}</span></button>
          ${HL_COLORS.map((c) => `<button class="chip" aria-pressed="${col === c}" data-q="color=${c}"><i class="cdot ${c}"></i>${cap1(c)}<span class="n">${count(c)}</span></button>`).join('')}</div>
        ${groups.map(([k, hs]) => `<section class="page-group"><h3>${patterns.includes(k) ? icon('folder') : icon('ext')}<span class="mono ellipsis" style="font-size:14px">${esc(k)}</span><span class="muted">· ${plural(hs.length, 'highlight')}${patterns.includes(k) ? ' · URL pattern' : ''}</span></h3>
          <div style="display:grid;gap:6px">${hs.map((h) => `<div class="hl ${esc(h.color)}${h.disabled ? ' off' : ''}"><q>${esc(h.text)}</q><span class="when">${h.createdAt ? when(h.createdAt, m.now) : ''}</span>
            ${h.note ? `<span class="note">${esc(h.note)}</span>` : ''}${h.srcUrl && h.srcUrl !== k ? `<span class="src mono">${esc(h.srcUrl)}</span>` : ''}
            <span class="hl-acts"><button class="btn sm quiet" type="button" data-note="${esc(h.id)}" data-key="${esc(k)}">${h.note ? 'Edit note' : 'Add note'}</button><button class="icon-btn" type="button" data-rm="${esc(h.id)}" data-key="${esc(k)}" aria-label="Remove this highlight">${icon('trash')}</button></span></div>`).join('')}</div></section>`).join('')
          || `<div class="empty">${hl.length ? `No highlight matches${term ? ` “${esc(term)}”` : ''}.` : 'No highlight yet. Turn on Highlight in the popup, then select text on a page.'}</div>`}
      </div>
      <aside class="c4" style="display:grid;gap:16px;align-content:start">
        <section class="card" aria-labelledby="h-pat"><div class="card-head"><h2 id="h-pat">URL patterns</h2><div class="meta">${patterns.length}</div></div>
          <p class="muted" style="margin:0 0 12px;font-size:13px">Pages that match one pattern share one set of highlights. <span class="mono">*</span> stands for any part of the address.</p>
          <ul class="rows">${patterns.map((p) => `<li class="row" style="border-left-color:var(--primary)"><span class="what mono ellipsis">${esc(p)}</span><span class="muted num" style="font-size:13px">${hl.filter((h) => h.key === p).length}</span><button class="icon-btn" type="button" data-unpat="${esc(p)}" aria-label="Remove ${esc(p)}">${icon('trash')}</button></li>`).join('')}</ul>
          <form id="patForm" style="display:flex;gap:8px;margin-top:12px"><input type="text" name="p" placeholder="site.com/*/settings" aria-label="New URL pattern" style="flex:1" required>${btn('Add')}</form>
        </section>
        <section class="card" aria-labelledby="h-byc"><div class="card-head"><h2 id="h-byc">By colour</h2></div>
          ${HL_COLORS.map((c) => `<div style="display:grid;grid-template-columns:80px 1fr 28px;align-items:center;gap:10px;height:28px"><span style="display:flex;align-items:center;gap:8px"><i class="cdot ${c}"></i>${cap1(c)}</span><span class="meter" style="height:6px"><i style="width:${(count(c) / most) * 100}%;background:var(--hl-${c})"></i></span><span class="num" style="text-align:right">${count(c)}</span></div>`).join('')}
        </section>
      </aside>
    </div>`,
    mount(el) {
      const i = $('#hlq', el);
      i.onkeydown = (e) => { if (e.key === 'Enter') setQuery({ q: i.value || null }); };
      i.onchange = () => setQuery({ q: i.value || null });
      const regroup = (next) => send('HL_REGROUP', { patterns: next }).then((res) => toast(res?.ok ? 'Saved' : 'Not saved'));
      $('#patForm', el).onsubmit = (e) => {
        e.preventDefault();
        const p = e.target.p.value.trim();
        if (p && !patterns.includes(p)) regroup([...patterns, p]);
      };
      el.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-act="hl-json"], [data-note], [data-rm], [data-unpat]');
        if (!t) return;
        if (t.dataset.act) download(`pocket-qa-highlights-${new Date(m.now).toISOString().slice(0, 10)}.json`, JSON.stringify({ highlights: raw.hl || {}, patterns }, null, 2), 'application/json');
        if (t.dataset.unpat) regroup(patterns.filter((p) => p !== t.dataset.unpat));
        if (t.dataset.rm) send('HL_EDIT', { url: t.dataset.key, ops: [{ op: 'remove', id: t.dataset.rm }] });
        if (t.dataset.note) {
          const h = hl.find((x) => x.id === t.dataset.note && x.key === t.dataset.key);
          const note = await ask({ title: 'Note', body: `<p class="muted">“${esc(h.text.slice(0, 140))}” · ${h.createdAt ? fmtDay(h.createdAt) : ''}</p>`, field: { label: 'Note', value: h.note || '', placeholder: 'Why it matters' }, buttons: [['Save', true]] });
          if (note !== null && note !== (h.note || '')) send('HL_EDIT', { url: h.key, ops: [{ op: 'set', id: h.id, fields: { note } }] });
        }
      });
    },
  };
}
