/**
 * model.js — what the dashboard shows, worked out from what the extension stores.
 *
 * buildModel() takes the storage as read (scenarios, folders, runHistory,
 * schedules, the dbtools sessions, the API requests, the recent captures) and
 * returns lists the views draw from: each scenario with its runs and verdict,
 * every run newest first, the scenarios failing now, today's schedules. Every
 * count on a page is counted here from those rows; nothing is kept as a total.
 *
 * Pure — no chrome.*, no DOM. tests/dashboard-model.test.mjs holds it to its word.
 */

import { historyVerdict } from '../shared/run-history.js';
import { runAsText } from '../shared/run-as.js';
import { DAY, MIN, fmtDay } from './format.js';

/** A run's status as one letter, the way the views colour it. */
export const LETTER = { passed: 'P', failed: 'F', broken: 'B', stopped: 'S' };
export const VERDICT = { P: 'Passed', F: 'Failed', B: 'Test broken', S: 'Stopped' };
export const VCLS = { P: 'pass', F: 'fail', B: 'broken', S: '' };

/** How long a scheduled run may start from its time and still count as that schedule's. */
const SCHEDULE_SLACK_MS = 5 * MIN;

const HOW = { play: 'Play', resume: 'Resume', sequence: 'Sequence', schedule: 'Schedule', csv: 'CSV run' };

const tally = (rows) => (rows ? Object.values(rows).reduce((a, n) => a + (Number(n) || 0), 0) : 0);

function howLabel(entry, schedules) {
  if (entry.how === 'schedule') return schedules.length === 1 ? `Schedule · ${schedules[0].label || schedules[0].time}` : 'Schedule';
  if (entry.how === 'csv') return `CSV · ${tally(entry.rows)} rows`;
  return HOW[entry.how] || 'Play';
}

/**
 * What a scenario's runs say: never run, failing or broken since a day (the
 * streak of the same verdict at the end; `end`: when its last run ended), flaky
 * (shared/run-history.js reads it as the popup does), stopped, or passing.
 * Stopped and CSV runs are left out, as the popup leaves them out: a Stop says
 * nothing of the page and a CSV run fails on its data too. They stay in the runs.
 */
export function scenarioVerdict(runs, entries) {
  if (!runs.length) return { cls: '', text: 'Never run' };
  const judged = runs.filter((r) => r.status !== 'S' && r.how !== 'csv');
  const last = judged.at(-1)?.status;
  if (last === 'F' || last === 'B') {
    let i = judged.length - 1;
    while (i > 0 && judged[i - 1].status === last) i--;
    return { cls: last, text: `${last === 'F' ? 'Failing' : 'Broken'} since ${fmtDay(judged[i].at)}`, streak: judged.length - i, since: judged[i].at, end: judged.at(-1).end };
  }
  const read = historyVerdict(entries);
  if (read.kind === 'flaky') return { cls: 'flaky', text: `Flaky? ${read.failed} of ${read.runs} failed${read.step ? `, most at #${read.step.index}` : ''}` };
  if (runs.at(-1).status === 'S') return { cls: 'S', text: 'Stopped by you' };
  if (!last) return { cls: '', text: 'CSV runs only' };
  return { cls: 'P', text: 'Passing' };
}

/** Runs between `from` and `to` (ms), counted by verdict; `rate`: passed of those not stopped. */
export function windowStats(runs, from, to) {
  const c = { all: 0, P: 0, F: 0, B: 0, S: 0 };
  for (const r of runs) {
    if (r.at < from || r.at >= to) continue;
    c.all++;
    c[r.status]++;
  }
  c.rate = c.all - c.S ? c.P / (c.all - c.S) : 0;
  return c;
}

/** When a schedule fires next after `now`, as ms; null when it is off or its time is not HH:MM. */
export function nextFire(schedule, now) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(schedule?.time || '');
  if (!schedule?.enabled || !m) return null;
  const d = new Date(now);
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(m[1]), Number(m[2])).getTime();
  return t > now ? t : t + DAY;
}

/**
 * Every schedule as it falls today: `state` is 'off', 'next' (still to come),
 * the verdict letter of the run it started, or 'missed'.
 */
export function scheduleDay(schedules, byId, now) {
  const d = new Date(now);
  return schedules.map((s) => {
    const [h, mm] = String(s.time || '0:0').split(':').map(Number);
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h || 0, mm || 0).getTime();
    const run = s.enabled ? byId[s.scenarioId]?.runs.find((r) => r.how === 'schedule' && Math.abs(r.at - t) < SCHEDULE_SLACK_MS) : null;
    return { ...s, t, run: run || null, state: !s.enabled ? 'off' : t > now ? 'next' : run ? run.status : 'missed' };
  }).sort((a, b) => a.t - b.t);
}

/** A dbtools session: its changes not yet rolled back count as `pending`; `lastAt` the newest change. */
function dbSession(s) {
  const changes = Array.isArray(s?.changes) ? s.changes : [];
  const pending = changes.filter((c) => !c.undone);
  const lastAt = pending.reduce((a, c) => Math.max(a, Date.parse(c.at) || 0), 0);
  return { id: s.id, name: s.name || s.id, origin: s.origin || '', startedAt: Date.parse(s.startedAt) || 0,
    closedAt: Date.parse(s.closedAt) || 0, changes, pending: pending.length, lastAt, tables: [...new Set(pending.map((c) => c.table).filter(Boolean))] };
}

/**
 * What may have made `scenario` start failing: DB sessions that changed rows and
 * were never rolled back, and API requests whose last send did not pass — the
 * ones from the day before the streak began onwards, newest first. Empty when
 * the scenario is not failing.
 */
export function likelyCauses(scenario, dbSessions, apiCases) {
  const since = scenario?.v?.since;
  if (!since) return { db: [], api: [] };
  const from = since - DAY;
  const db = dbSessions.filter((s) => s.pending && s.lastAt >= from && s.lastAt <= scenario.lastRun.end)
    .sort((a, b) => b.lastAt - a.lastAt);
  const api = apiCases.filter((c) => c.last && c.last.verdict !== 'passed' && (c.last.at || 0) >= from)
    .sort((a, b) => b.last.at - a.last.at);
  return { db, api };
}

/**
 * The dashboard's model. `raw`: { scenarios, folders, runHistory, lastRun,
 * schedules, variables, variableOrder, hl, hlPatterns, api, dbSessions, captures }
 * as stored (any may be missing); `now` in ms.
 */
export function buildModel(raw = {}, now = Date.now()) {
  const folders = Object.entries(raw.folders || {})
    .map(([id, f]) => ({ id, name: String(f?.name || 'Folder'), createdAt: f?.createdAt || 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const folderIds = new Set(folders.map((f) => f.id));
  const schedules = (Array.isArray(raw.schedules) ? raw.schedules : []).filter((s) => s && s.id);
  const history = raw.runHistory || {};

  const scenarios = Object.entries(raw.scenarios || {}).map(([id, s]) => ({
    id,
    name: String(s?.name || 'Untitled'),
    folder: folderIds.has(s?.folderId) ? s.folderId : null,
    actions: Array.isArray(s?.actions) ? s.actions : [],
    updated: s?.updatedAt || s?.createdAt || 0,
    runAs: runAsText(s?.runAs),
    clickThrough: s?.clickThrough,
    raw: s,
  })).sort((a, b) => a.name.localeCompare(b.name));
  const byId = Object.fromEntries(scenarios.map((s) => [s.id, s]));

  const runs = [];
  for (const s of scenarios) {
    const entries = Array.isArray(history[s.id]) ? history[s.id] : [];
    const own = schedules.filter((x) => x.scenarioId === s.id);
    s.runs = entries.map((e, i) => {
      const prev = entries[i - 1];
      const r = {
        // By its start, not its place: the oldest runs drop out as new ones come.
        id: `${s.id}-${e.startedAt || i}`, scenario: s, status: LETTER[e.status] || 'S',
        at: e.startedAt || 0, end: e.endedAt || e.startedAt || 0,
        dur: e.endedAt && e.startedAt ? (e.endedAt - e.startedAt) / 1000 : NaN,
        how: e.how || 'play', howLabel: howLabel(e, own),
        step: e.first?.index ?? null, label: e.first?.label || '', msg: e.first?.reason || '',
        row: e.first?.row ?? null, rows: e.rows || null,
        // The failing step is in another scenario (one a step of this one played).
        stepOf: e.first?.scenarioId && e.first.scenarioId !== s.id ? e.first.scenarioId : null,
        checks: typeof e.checks === 'number' ? e.checks : null, asserts: e.asserts || 0, broken: e.broken || 0,
        // Its steps were not those of the run before: the scenario was edited in between.
        edited: !!(e.fp && prev?.fp && e.fp !== prev.fp),
      };
      runs.push(r);
      return r;
    });
    s.hist = s.runs.map((r) => r.status).join('');
    s.lastRun = s.runs.at(-1) || null;
    s.v = scenarioVerdict(s.runs, entries);
  }
  runs.sort((a, b) => b.at - a.at);

  const failing = scenarios.filter((s) => s.v.cls === 'F' || s.v.cls === 'B')
    .sort((a, b) => b.v.streak - a.v.streak || b.lastRun.at - a.lastRun.at);

  const dbSessions = Object.values(raw.dbSessions || {}).filter((s) => s && s.id).map(dbSession)
    .sort((a, b) => b.startedAt - a.startedAt);
  const apiCases = Array.isArray(raw.api?.cases) ? raw.api.cases : [];
  const today = scheduleDay(schedules, byId, now);
  const nextSched = schedules.map((s) => ({ ...s, at: nextFire(s, now) })).filter((s) => s.at).sort((a, b) => a.at - b.at)[0] || null;
  const captures = Array.isArray(raw.captures) ? raw.captures : [];

  return {
    now, folders, scenarios, byId, runs, failing, schedules, today, nextSched,
    week: windowStats(runs, now - 7 * DAY, now + 1),
    prevWeek: windowStats(runs, now - 14 * DAY, now - 7 * DAY),
    dbSessions, openDb: dbSessions.filter((s) => s.pending),
    apiCases, apiFolders: Array.isArray(raw.api?.folders) ? raw.api.folders : [],
    captures, capBytes: captures.reduce((a, c) => a + (c.size || 0), 0),
    lastRun: raw.lastRun || null,
    folderName: (id) => folders.find((f) => f.id === id)?.name || 'No folder',
    schedFor: (id) => schedules.filter((s) => s.scenarioId === id),
  };
}

/**
 * What the top bar's search looks through: the pages, scenarios, captures,
 * highlights, variables, API requests, schedules and DB sessions, each with the
 * page that shows it. `nav`: the sidebar's groups ([group, [[id, label], …]]).
 */
export function searchIndex(m, raw, nav) {
  const hl = Object.entries(raw?.hl || {}).flatMap(([key, list]) => (Array.isArray(list) ? list : []).map((h) => ({ ...h, key })));
  return [
    ...nav.flatMap(([, items]) => items.map(([id, label]) => ({ kind: 'Page', text: label, href: `#/${id}` }))),
    ...m.scenarios.map((s) => ({ kind: 'Scenario', text: s.name, sub: m.folderName(s.folder), href: `#/scenarios/${encodeURIComponent(s.id)}` })),
    ...m.captures.map((c) => ({ kind: 'Capture', text: c.name || c.kind, sub: c.kind, href: `#/captures?c=${c.id}` })),
    ...hl.map((h) => ({ kind: 'Highlight', text: h.text || '', sub: h.note || h.key, href: `#/highlights?q=${encodeURIComponent(String(h.text || '').slice(0, 60))}` })),
    ...Object.keys(raw?.variables || {}).map((name) => ({ kind: 'Variable', text: `\${${name}}`, href: `#/variables?q=${encodeURIComponent(name)}` })),
    ...m.apiCases.map((r) => ({ kind: 'API request', text: `${r.method} ${r.url}`, sub: r.name, href: `#/api?r=${encodeURIComponent(r.id)}` })),
    ...m.schedules.map((s) => ({ kind: 'Schedule', text: s.label || s.time, sub: `${s.time} · ${m.byId[s.scenarioId]?.name || '—'}`, href: '#/schedules' })),
    ...m.dbSessions.map((s) => ({ kind: 'DB session', text: s.name, sub: s.origin, href: `#/db?s=${encodeURIComponent(s.id)}` })),
  ];
}

/** The entries of `index` holding `term` (any case), the first `max`. */
export function searchHits(index, term, max = 12) {
  const t = String(term || '').trim().toLowerCase();
  if (!t) return [];
  return index.filter((e) => `${e.text} ${e.sub || ''}`.toLowerCase().includes(t)).slice(0, max);
}
