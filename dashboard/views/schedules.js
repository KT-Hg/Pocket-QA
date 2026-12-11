/**
 * schedules.js — Schedules: today on a line, every schedule (on/off, edit,
 * delete, add), and the last CSV run row by row (GET_CSV_RUN_RESULTS).
 *
 * Sequences are not kept anywhere: the popup builds one and plays it.
 */

import { VERDICT, LETTER } from '../model.js';
import { rowVerdict, tallyVerdicts } from '../../shared/verdict.js';
import { inTime, pct, plural, when } from '../format.js';
import { $$, ask, btn, esc, icon, titleRow, toast, vPill } from '../ui.js';
import { send } from '../store.js';
import { dayStrip } from './home.js';

let csv = null; // the last CSV run's rows, read when its tab is shown

async function editSchedule(m, s = null) {
  if (!m.scenarios.length) { toast('Record a scenario first'); return; }
  const v = (k, d = '') => esc(s?.[k] ?? d);
  const got = await ask({
    title: s ? 'Edit schedule' : 'Add schedule',
    body: `<label class="field"><span>Scenario</span><select name="scenarioId">${m.scenarios.map((x) => `<option value="${esc(x.id)}" ${s?.scenarioId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <div class="two-col"><label class="field"><span>Time</span><input name="time" type="time" value="${v('time', '09:00')}" required></label>
      <label class="field"><span>Label</span><input name="label" type="text" value="${v('label')}" placeholder="Morning check"></label></div>
      <label class="field"><span>Start URL (optional)</span><input name="url" type="url" value="${v('url')}" placeholder="https://"></label>
      <label style="display:flex;gap:8px;align-items:center"><input name="repeat" type="checkbox" ${!s || s.repeat ? 'checked' : ''}> Every day</label>
      <p class="muted" style="margin:0;font-size:13px">A schedule runs only while the browser is open.</p>`,
    buttons: [[s ? 'Save' : 'Add', true]],
    read: (f) => ({ scenarioId: f.scenarioId.value, time: f.time.value, label: f.label.value.trim(), url: f.url.value.trim(), repeat: f.repeat.checked }),
  });
  if (!got) return;
  if (got.url && !/^https?:\/\//i.test(got.url)) { toast('The start URL must begin with http:// or https://'); return; }
  const { url, ...rest } = got;
  const { url: _old, ...kept } = s || {};
  const schedule = { ...kept, id: s?.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ...rest, enabled: s ? s.enabled : true, ...(url ? { url } : {}) };
  await send('SAVE_SCHEDULE', { schedule });
  toast(s ? 'Saved' : 'Schedule added');
}

function csvTab(m) {
  if (!csv) return '<div class="empty">Reading the last CSV run…</div>';
  if (!csv.length) return '<div class="empty">No CSV run yet. Start one from the popup’s CSV tab: its rows show here.</div>';
  const t = tallyVerdicts(csv);
  const cols = [...new Set(csv.flatMap((r) => Object.keys(r.vars || {})))].slice(0, 4);
  const lastCsv = m.runs.find((x) => x.how === 'csv');
  return `<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:16px">
      <div class="kpi"><div class="label">Scenario</div><div class="value" style="font-size:16px;line-height:36px">${lastCsv ? `<a class="ink" href="#/scenarios/${encodeURIComponent(lastCsv.scenario.id)}">${esc(lastCsv.scenario.name)}</a>` : '—'}</div><div class="delta">${lastCsv ? when(lastCsv.at, m.now) : '&nbsp;'}</div></div>
      <div class="kpi"><div class="label">Rows</div><div class="value">${csv.length}</div><div class="delta">${cols.map((x) => `\${${esc(x)}}`).join(' · ') || '&nbsp;'}</div></div>
      <div class="kpi"><div class="label">Passed</div><div class="value">${t.passed}</div><div class="delta">${pct(t.passed / csv.length)} of rows</div></div>
      <div class="kpi"><div class="label">Failed or broken</div><div class="value ${t.failed + t.broken ? 'bad' : ''}">${t.failed + t.broken}</div><div class="delta">${t.stopped ? `${t.stopped} stopped` : '&nbsp;'}</div></div></div>
    <p class="muted" style="margin:0 0 12px;font-size:13px">Export the rows as XLSX, HTML or ZIP from the popup’s CSV tab.</p>
    <div class="table-wrap"><table class="stack fixed t-csvrows"><thead><tr><th class="num">Row</th>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}<th>Result</th><th>What went wrong</th></tr></thead><tbody>
    ${csv.map((r) => { const f = r.failures?.[0]; return `<tr><td class="num muted">${r.rowIndex + 1}</td>${cols.map((c) => `<td class="ellipsis">${esc(r.vars?.[c])}</td>`).join('')}<td>${vPill(LETTER[rowVerdict(r)])}</td><td class="ellipsis" title="${esc(f?.reason)}">${f ? `${f.index ? `<b>#${f.index}</b> ` : ''}${esc(f.reason)}` : '<span class="muted">—</span>'}</td></tr>`; }).join('')}
    </tbody></table></div>`;
}

export function schedules(r, ctx) {
  const { m } = ctx;
  const tab = r.qs.get('tab') === 'csv' ? 'csv' : 'schedules';
  if (tab !== 'csv') csv = null;
  else if (!csv) {
    csv = undefined;
    send('GET_CSV_RUN_RESULTS').then((res) => (res?.results || []).sort((a, b) => a.rowIndex - b.rowIndex), () => [])
      .then((rows) => { csv = rows; ctx.refresh(); });
  }
  const next = (s) => {
    const t = m.today.find((x) => x.id === s.id);
    if (!s.enabled) return 'Off';
    if (t?.state === 'next') return `Today ${s.time} · ${inTime(t.t - m.now)}`;
    if (!s.repeat) return t?.run ? `Ran today · ${VERDICT[t.run.status]}` : `Next ${s.time}`;
    return `Tomorrow ${s.time}`;
  };
  const name = (s) => esc(s.label || s.time);
  const body = tab === 'csv' ? csvTab(m) : `<div class="grid">
      <section class="card c12"><div class="card-head"><h2>Today</h2><div class="meta">Runs only while the browser is open</div></div>${dayStrip(m)}</section>
      <section class="c12">${m.schedules.length ? `<ul class="rows">${m.schedules.map((s) => `<li class="row ${s.enabled ? '' : 'off'}" style="border-left-color:${s.enabled ? 'var(--warn-fill)' : 'var(--control)'}">
        <span class="num" style="font-weight:700;font-size:16px;width:52px">${esc(s.time)}</span>
        <span class="what"><b>${esc(s.label || 'Schedule')}</b> <span class="muted">· ${m.byId[s.scenarioId] ? `<a href="#/scenarios/${encodeURIComponent(s.scenarioId)}">${esc(m.byId[s.scenarioId].name)}</a>` : 'scenario deleted'}</span>
          <span class="sub ellipsis">${s.repeat ? 'Every day' : 'Once'}${s.url ? ` · <span class="mono">${esc(s.url)}</span>` : ''}</span></span>
        <span class="muted" style="font-size:13px;white-space:nowrap">${next(s)}</span>
        <label class="switch" title="${s.enabled ? 'Turn off' : 'Turn on'} ${name(s)}"><input type="checkbox" data-sched="${esc(s.id)}" ${s.enabled ? 'checked' : ''} aria-label="${name(s)} on"><span></span></label>
        ${btn('Edit', { cls: 'sm', attrs: `data-edit="${esc(s.id)}" aria-label="Edit ${name(s)}"` })}<button class="icon-btn" type="button" data-del="${esc(s.id)}" aria-label="Delete ${name(s)}">${icon('trash')}</button></li>`).join('')}</ul>`
        : '<div class="empty">No schedule yet. Add one to play a scenario every day at a set time.</div>'}</section></div>`;
  const on = m.schedules.filter((s) => s.enabled).length;
  return {
    title: 'Schedules',
    html: `${titleRow({ h1: 'Schedules', sub: `${on} of ${plural(m.schedules.length, 'schedule')} on. Next: ${m.nextSched ? `${esc(m.nextSched.label || m.byId[m.nextSched.scenarioId]?.name || '')} at ${m.nextSched.time}, ${inTime(m.nextSched.at - m.now)}` : 'nothing'}.`,
      acts: tab === 'csv' ? '' : btn('Add schedule', { act: 'add', cls: 'primary', ic: 'plus' }) })}
    <div class="tabs" role="tablist">${[['schedules', 'Schedules', m.schedules.length], ['csv', 'Last CSV run', csv ? csv.length : '']].map(([k, l, n]) => `<button role="tab" aria-selected="${tab === k}" data-q="tab=${k}">${l}${n !== '' ? `<span class="n">${n}</span>` : ''}</button>`).join('')}</div>${body}`,
    mount(el) {
      $$('[data-sched]', el).forEach((c) => (c.onchange = () => {
        const s = m.schedules.find((x) => x.id === c.dataset.sched);
        send('SAVE_SCHEDULE', { schedule: { ...s, enabled: c.checked } }).then(() => toast(`${c.checked ? 'Turned on' : 'Turned off'} · saved`));
      }));
      el.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-act="add"], [data-edit], [data-del]');
        if (!t) return;
        if (t.dataset.act === 'add') editSchedule(m);
        if (t.dataset.edit) editSchedule(m, m.schedules.find((x) => x.id === t.dataset.edit));
        if (t.dataset.del) {
          const s = m.schedules.find((x) => x.id === t.dataset.del);
          if (await ask({ title: `Delete “${s.label || s.time}”?`, body: '<p>The scenario stays; only this schedule goes.</p>', buttons: [['Delete schedule', true]], danger: true })) send('DELETE_SCHEDULE', { id: s.id });
        }
      });
    },
  };
}
