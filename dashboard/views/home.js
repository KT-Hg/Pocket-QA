/**
 * home.js — Overview: the scenario failing longest and what may have caused it,
 * the week in numbers, every scenario's last 20 runs, today's schedules, runs
 * per day, the latest captures and highlights.
 */

import { likelyCauses, VERDICT, windowStats } from '../model.js';
import { stepText, buildBugReport } from '../../shared/bug-report.js';
import { DAY, bytes, dayStart, fmtDay, hm, inTime, pad, pct, plural, secs, when } from '../format.js';
import { $, HL_COLORS, blobUrl, btn, copyText, dots, esc, icon, stepHtml, titleRow, toast, vText } from '../ui.js';
import { lastRunShot, send } from '../store.js';
import { onTab } from '../tabs.js';

export const play = (s) => onTab('Play', (tab) => send('START_PLAYBACK_SCENARIO', { scenarioId: s.id, tabId: tab.id })
  .then(() => toast(`Playing “${s.name}”`), (e) => toast(e.message)));

/** Today's schedules on a 24-hour line, with a mark for now. */
export function dayStrip(m) {
  const p = (t) => { const d = new Date(t); return ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100; };
  return `<div class="day" role="img" aria-label="Today's schedule from 00:00 to 24:00; now ${hm(m.now)}">
    <div class="track"></div>
    ${[0, 6, 12, 18].map((h) => `<span class="tick" style="left:${(h / 24) * 100}%">${pad(h)}:00</span>`).join('')}
    ${m.today.map((t) => `<span class="mark ${t.state === 'missed' ? '' : t.state}" style="left:${p(t.t)}%" title="${t.time} ${esc(t.label || '')}"></span>`).join('')}
    <div class="now" style="left:${p(m.now)}%"><span>Now ${hm(m.now)}</span></div>
  </div>`;
}

const STATE_TEXT = { next: null, off: 'Off', missed: 'Missed' };
export const todayRows = (m) => m.today.map((t) => `
  <li class="row ${t.state === 'off' ? 'off' : t.run ? t.run.status : ''}"><span class="num" style="font-weight:600">${t.time}</span>
    <span class="what ellipsis"><b>${esc(t.label || t.time)}</b><span class="sub ellipsis">${esc(m.byId[t.scenarioId]?.name || 'Scenario deleted')}</span></span>
    <span class="${t.state === 'F' ? 'bad' : t.state === 'P' ? 'good' : 'muted'}" style="font-size:13px;white-space:nowrap">${t.state === 'next' ? inTime(t.t - m.now) : STATE_TEXT[t.state] || VERDICT[t.state]}</span></li>`).join('');

// Stacked columns, one per day: passed, failed, broken, stopped.
function drawPerDay(el) {
  const days = JSON.parse(el.dataset.days);
  const draw = () => {
    const w = Math.max(240, el.clientWidth), h = 150, L = 22, B = 20, T = 6;
    const max = Math.max(1, ...days.map((d) => d[1] + d[2] + d[3] + d[4]));
    const step = max <= 4 ? 1 : max <= 8 ? 2 : max <= 20 ? 5 : 10;
    const top = Math.floor(max / step) * step + step;
    const y = (v) => T + (h - T - B) * (1 - v / top);
    const slot = (w - L) / days.length, bw = Math.max(4, slot * 0.6);
    const fills = ['var(--ok-fill)', 'var(--bad-fill)', 'var(--warn-fill)', 'var(--idle)'];
    let svg = '';
    for (let v = 0; v <= top; v += step) svg += `<line x1="${L}" x2="${w}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)" stroke-width="${v ? 1 : 1.5}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    days.forEach((d, i) => {
      let acc = 0;
      const x0 = L + i * slot + (slot - bw) / 2;
      [1, 2, 3, 4].forEach((k, j) => { if (!d[k]) return; svg += `<rect x="${x0}" y="${y(acc + d[k])}" width="${bw}" height="${y(acc) - y(acc + d[k]) - (acc ? 1 : 0)}" style="fill:${fills[j]}"><title>${d[0]}: ${d[k]} ${['passed', 'failed', 'broken', 'stopped'][j]}</title></rect>`; acc += d[k]; });
      if ((days.length - 1 - i) % 3 === 0) { const last = i === days.length - 1; svg += `<text x="${last ? w : L + i * slot + slot / 2}" y="${h - 4}" text-anchor="${last ? 'end' : 'middle'}">${d[0]}</text>`; }
    });
    const total = days.reduce((a, d) => a + d[1] + d[2] + d[3] + d[4], 0);
    el.innerHTML = `<svg class="bars" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Runs per day over the last 14 days, ${total} in all">${svg}</svg>`;
  };
  draw();
  const ro = new ResizeObserver(draw);
  ro.observe(el);
  return () => ro.disconnect();
}

/** The card about the run that matters most: the scenario failing longest, else the last run. */
function lastRunCard(m, raw) {
  const s = m.failing[0] || m.runs[0]?.scenario;
  if (!s) return `<section class="card c12"><div class="empty">No run yet. Record a scenario in the popup or with ${btn('Record new', { href: '#/scenarios', cls: 'sm' })}, then play it: its verdict shows here.</div></section>`;
  const run = s.lastRun, act = run.step ? s.actions[run.step - 1] : null;
  const own = raw.lastRun?.scenarioId === s.id;
  const { db, api } = likelyCauses(s, m.dbSessions, m.apiCases);
  const cause = db.length || api.length ? `<p class="cause">${icon('alert')}<span>Likely cause: ${[
    ...db.slice(0, 2).map((x) => `DB session <a href="#/db?s=${encodeURIComponent(x.id)}">${esc(x.name)}</a> changed ${x.tables.map((t) => `<span class="mono">${esc(t)}</span>`).join(', ')} on ${when(x.lastAt, m.now)} and was never rolled back`),
    ...api.slice(0, 2).map((r) => `the API request <a href="#/api?r=${encodeURIComponent(r.id)}">${esc(r.method)} ${esc(r.url)}</a> ${r.last.status ? `returned ${r.last.status}` : 'failed'} on ${when(r.last.at, m.now)}`),
  ].join('; ')}.</span></p>` : '';
  const next = m.schedFor(s.id).filter((x) => x.enabled).map((x) => m.today.find((t) => t.id === x.id)).filter((t) => t?.state === 'next')[0];
  return `<section class="card lastrun no-shot ${run.status} c12" aria-labelledby="lr-h">
    ${own ? '<img class="shot" id="lrShot" alt="The page when the run ended" hidden>' : ''}
    <div>
      <h2 id="lr-h"><span class="pill ${{ P: 'pass', F: 'fail', B: 'broken', S: '' }[run.status]}">${VERDICT[run.status]}</span> <a class="ink" href="#/scenarios/${encodeURIComponent(s.id)}">${esc(s.name)}</a> <span class="muted" style="font-weight:400;font-size:14px">${when(run.at, m.now)} · ${esc(run.howLabel)}</span></h2>
      ${run.msg ? `<p class="err">${act ? `<b>#${run.step} ${stepHtml(stepText(act))}</b> — ` : ''}${esc(run.msg)}</p>` : ''}
      ${cause}
      <div class="acts-row">${db[0] ? btn('Review rollback', { href: `#/db?s=${encodeURIComponent(db[0].id)}`, cls: 'sm' }) : ''}${btn('Open scenario', { href: `#/scenarios/${encodeURIComponent(s.id)}`, cls: 'sm' })}${m.captures.length > 1 ? btn('Compare captures', { href: '#/diff', cls: 'sm' }) : ''}</div>
    </div>
    <div class="facts-wrap"><div class="facts">
      <div><span>${run.step ? 'Stopped at' : 'Actions'}</span><b>${run.step ? `Step ${run.step} of ${s.actions.length}` : s.actions.length}</b></div>
      <div><span>Took</span><b>${secs(run.dur)}</b></div>
      <div><span>Run as</span><b>${esc(s.runAs || 'This browser')}</b></div>
      <div><span>Next run</span><b>${next ? `Today ${next.time}` : '—'}</b></div>
    </div></div>
  </section>`;
}

export function overview(r, { m, raw }) {
  const focus = m.failing[0];
  const rateDelta = (m.week.rate - m.prevWeek.rate) * 100;
  const days = Array.from({ length: 14 }, (_, i) => {
    const d0 = dayStart(m.now).getTime() - (13 - i) * DAY;
    const c = windowStats(m.runs, d0, d0 + DAY);
    return [fmtDay(d0), c.P, c.F, c.B, c.S];
  });
  const hl = Object.entries(raw.hl || {}).flatMap(([key, list]) => (Array.isArray(list) ? list : []).map((h) => ({ ...h, key })));
  const hlLatest = [...hl].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 3);
  const folderRows = [...m.folders.map((f) => [f.name, m.scenarios.filter((x) => x.folder === f.id)]), ['No folder', m.scenarios.filter((x) => !x.folder)]];
  const lastRunOwn = focus ? raw.lastRun?.scenarioId === focus.id : raw.lastRun?.scenarioId === m.runs[0]?.scenario.id;
  const sub = focus
    ? `<b>${esc(focus.name)}</b> has ${focus.v.cls === 'B' ? 'broken' : 'failed'} every run since ${fmtDay(focus.v.since)} (${plural(focus.v.streak, 'run')}).${m.failing.length > 1 ? ` ${plural(m.failing.length - 1, 'other scenario')} ${m.failing.length === 2 ? 'is' : 'are'} failing too.` : ''}`
    : m.runs.length ? `No scenario is failing. ${plural(m.week.all, 'run')} in the last 7 days.` : 'Nothing has run yet.';
  return {
    title: 'Overview',
    html: `${titleRow({
      h1: 'Overview', sub,
      acts: `<span class="stamp">Updated ${hm(m.now)}</span>${lastRunOwn && raw.lastRun?.failures?.length ? btn('Copy bug report', { act: 'bug', ic: 'bug' }) : ''}${focus ? btn('Re-run in browser', { act: 'play', cls: 'primary', ic: 'play' }) : ''}`,
    })}
    <div class="grid">
      ${lastRunCard(m, raw)}
      <section class="kpis c12" aria-label="The last 7 days">
        <div class="kpi"><div class="label">Runs · last 7 days</div><div class="value">${m.week.all}</div><div class="delta">${m.week.P} passed · ${m.week.F} failed · ${m.week.B} broken · ${m.week.S} stopped</div></div>
        <div class="kpi"><div class="label">Pass rate · last 7 days</div><div class="value">${m.week.all ? pct(m.week.rate) : '—'}</div><div class="delta">${m.prevWeek.all ? `<b class="${rateDelta < 0 ? 'bad' : rateDelta > 0 ? 'good' : ''}">${rateDelta > 0 ? '+' : rateDelta < 0 ? '−' : ''}${Math.abs(rateDelta).toFixed(1)} pts</b> vs the 7 days before (${pct(m.prevWeek.rate)})` : 'No runs the 7 days before'}</div></div>
        <div class="kpi"><div class="label">Scenarios</div><div class="value">${m.scenarios.length}<small>in ${plural(m.folders.length, 'folder')}</small></div><div class="delta">${m.failing.length} failing or broken · ${m.scenarios.filter((x) => !x.hist).length} never run</div></div>
        <div class="kpi"><div class="label">Next scheduled run</div><div class="value">${m.nextSched ? m.nextSched.time : '—'}</div><div class="delta">${m.nextSched ? `${esc(m.nextSched.label || m.byId[m.nextSched.scenarioId]?.name || '')} · ${inTime(m.nextSched.at - m.now)}` : 'No schedule on'}</div></div>
      </section>
      <section class="card c8 stretch" aria-labelledby="h-health">
        <div class="card-head"><h2 id="h-health">Suite health · last 20 runs each</h2>
          <div class="meta legend"><span><i style="background:var(--ok-fill)"></i>Passed</span><span><i style="background:var(--bad-fill)"></i>Failed</span><span><i style="background:var(--warn-fill)"></i>Broken</span><span><i style="box-shadow:inset 0 0 0 2px var(--idle)"></i>Stopped</span></div></div>
        ${m.scenarios.length ? `<table class="health"><tbody>
          ${folderRows.filter(([, list]) => list.length).map(([name, list]) => `<tr class="folder"><td colspan="3">${esc(name)}</td></tr>${list.map((x) => `
            <tr><td class="ellipsis"><a href="#/scenarios/${encodeURIComponent(x.id)}" title="${esc(x.name)}">${esc(x.name)}</a></td><td>${dots(x.hist)}</td><td>${vText(x)}</td></tr>`).join('')}`).join('')}
        </tbody></table>` : '<div class="empty">No scenario yet.</div>'}
      </section>
      <div class="c4 stretch" style="display:grid;gap:16px;align-content:start">
        <section class="card" aria-labelledby="h-today">
          <div class="card-head"><h2 id="h-today">Today’s schedule</h2><div class="meta"><a href="#/schedules">All schedules</a></div></div>
          ${m.today.length ? `${dayStrip(m)}<ul class="rows">${todayRows(m)}</ul>` : '<div class="empty">No schedule. Add one in the popup’s Schedule tab.</div>'}
        </section>
        <section class="card" aria-labelledby="h-perday">
          <div class="card-head"><h2 id="h-perday">Runs per day</h2><div class="meta">Last 14 days</div></div>
          <div id="perDay" data-days='${esc(JSON.stringify(days))}'></div>
        </section>
      </div>
      <section class="card c8 stretch" aria-labelledby="h-caps">
        <div class="card-head"><h2 id="h-caps">Recent captures</h2><div class="meta"><span class="num">${m.captures.length} of 20 · ${bytes(m.capBytes)} of 50 MB</span><a href="#/captures">View all</a></div></div>
        ${m.captures.length ? `<div class="thumbs strip">${m.captures.slice(0, 6).map((c) => `<a class="thumb" href="#/captures?c=${c.id}"><span class="img" style="background-image:url(${blobUrl(c.id, c.thumb)})"></span><b>${esc(c.kind)}</b><span class="ellipsis">${when(c.at, m.now)}</span></a>`).join('')}</div>` : '<div class="empty">No capture yet.</div>'}
      </section>
      <section class="card c4 stretch" aria-labelledby="h-hl">
        <div class="card-head"><h2 id="h-hl">Highlights</h2><div class="meta"><span>${hl.length} on ${plural(Object.keys(raw.hl || {}).length, 'page')}</span><a href="#/highlights">View all</a></div></div>
        <div class="legend" style="margin-bottom:12px">${HL_COLORS.map((c) => `<span><i class="cdot ${c}"></i><span class="num">${hl.filter((h) => h.color === c).length}</span></span>`).join('')}</div>
        <div style="display:grid;gap:6px">${hlLatest.map((h) => `<div class="hl ${esc(h.color)}"><q class="ellipsis">${esc(h.text)}</q><span class="when">${h.createdAt ? fmtDay(h.createdAt) : ''}</span>${h.note ? `<span class="note ellipsis">${esc(h.note)}</span>` : ''}</div>`).join('') || '<div class="empty">No highlight yet.</div>'}</div>
      </section>
    </div>`,
    mount(el) {
      const off = drawPerDay($('#perDay', el));
      const img = $('#lrShot', el);
      if (img) lastRunShot().then((src) => { if (src) { img.src = src; img.hidden = false; img.parentElement.classList.remove('no-shot'); } });
      el.addEventListener('click', (e) => {
        const a = e.target.closest('[data-act]')?.dataset.act;
        if (a === 'play' && focus) play(focus);
        if (a === 'bug') copyText(buildBugReport(raw.lastRun), 'Bug report');
      });
      return off;
    },
  };
}
