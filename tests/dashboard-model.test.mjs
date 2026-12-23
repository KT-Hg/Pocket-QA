/**
 * dashboard-model.test.mjs — dashboard/model.js: storage as the extension keeps it
 * (the shapes a real run left in chrome.storage.local) turned into what the
 * dashboard shows.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, likelyCauses, nextFire, scenarioVerdict, windowStats } from '../dashboard/model.js';

const NOW = new Date(2026, 11, 11, 14, 20).getTime();
const DAY = 864e5;
const at = (daysAgo, h = 9, m = 0) => { const d = new Date(NOW - daysAgo * DAY); d.setHours(h, m, 0, 0); return d.getTime(); };
const entry = (status, startedAt, extra = {}) => ({ how: 'play', startedAt, endedAt: startedAt + 14_000, status, fp: 'a', checks: 1, ...extra });

const RAW = {
  folders: { f1: { name: 'Checkout', createdAt: 1 }, f2: { name: 'Auth', createdAt: 2 } },
  scenarios: {
    coupon: { name: 'Checkout with coupon', folderId: 'f1', actions: [{ type: 'click' }, { type: 'assert' }], updatedAt: 5 },
    login: { name: 'Login', folderId: 'f2', actions: [{ type: 'input' }], runAs: { device: 'nope' } },
    lost: { name: 'Orphan', folderId: 'gone', actions: [] },
  },
  runHistory: {
    coupon: [
      entry('passed', at(4), { how: 'schedule' }), entry('passed', at(3), { how: 'schedule' }),
      entry('failed', at(2), { how: 'schedule', first: { index: 2, kind: 'assert', label: 'Toast', reason: 'Expected Saved' } }),
      entry('failed', at(1), { how: 'schedule', first: { index: 2, kind: 'assert', label: 'Toast', reason: 'Expected Saved' } }),
      entry('failed', at(0), { how: 'schedule', first: { index: 2, kind: 'assert', label: 'Toast', reason: 'Expected Saved' } }),
    ],
    login: [entry('passed', at(9)), entry('stopped', at(8, 10))],
  },
  schedules: [
    { id: 's1', scenarioId: 'coupon', time: '09:00', label: 'Morning', repeat: true, enabled: true },
    { id: 's2', scenarioId: 'login', time: '18:30', label: 'Evening', repeat: true, enabled: true },
    { id: 's3', scenarioId: 'login', time: '07:00', label: 'Off one', repeat: true, enabled: false },
  ],
  dbSessions: {
    ts1: { id: 'ts1', name: 'Coupon edge cases', startedAt: new Date(at(3)).toISOString(),
      changes: [{ id: 'c1', at: new Date(at(2, 8)).toISOString(), table: 'coupons', undone: false }] },
    ts2: { id: 'ts2', name: 'Rolled back', startedAt: new Date(at(3)).toISOString(),
      changes: [{ id: 'c2', at: new Date(at(2, 8)).toISOString(), table: 'users', undone: true }] },
  },
  api: { folders: [{ id: 'af', name: 'Coupons' }], cases: [
    { id: 'r1', folderId: 'af', method: 'POST', url: '/coupons/apply', last: { at: at(1), verdict: 'failed', status: 422 } },
    { id: 'r2', folderId: 'af', method: 'GET', url: '/ok', last: { at: at(1), verdict: 'passed', status: 200 } },
  ] },
  captures: [{ id: 1, at: at(0), kind: 'Page', size: 1000 }, { id: 2, at: at(1), kind: 'Full', size: 2500 }],
};

test('scenarios: folders that exist, actions, runs oldest first, a run-as that is not known left out', () => {
  const m = buildModel(RAW, NOW);
  assert.deepEqual(m.folders.map((f) => f.name), ['Auth', 'Checkout']);
  assert.deepEqual(m.scenarios.map((s) => s.name), ['Checkout with coupon', 'Login', 'Orphan']);
  assert.equal(m.byId.lost.folder, null, 'a folder that is gone reads as No folder');
  assert.equal(m.byId.coupon.hist, 'PPFFF');
  assert.equal(m.byId.login.runAs, '');
  assert.equal(m.byId.coupon.runs[2].step, 2);
  assert.equal(m.byId.coupon.runs[2].howLabel, 'Schedule · Morning');
  assert.equal(m.byId.coupon.runs[0].dur, 14);
  assert.equal(m.runs.length, 7);
  assert.ok(m.runs.every((r, i) => !i || m.runs[i - 1].at >= r.at), 'every run newest first');
});

test('verdicts: failing since the first run of the streak, stopped, never run', () => {
  const m = buildModel(RAW, NOW);
  assert.equal(m.byId.coupon.v.cls, 'F');
  assert.equal(m.byId.coupon.v.streak, 3);
  assert.equal(m.byId.coupon.v.since, at(2));
  assert.equal(m.byId.login.v.cls, 'S');
  assert.equal(m.byId.lost.v.text, 'Never run');
  assert.deepEqual(m.failing.map((s) => s.id), ['coupon']);
});

test('verdicts leave CSV and stopped runs out, as the popup does: they neither start nor end a failing streak', () => {
  const csv = (status, t) => entry(status, t, { how: 'csv', rows: { passed: 9, failed: status === 'failed' ? 1 : 0 } });
  const verdictOf = (list) => buildModel({ scenarios: { x: { name: 'X' } }, runHistory: { x: list } }, NOW).byId.x.v;
  const failing = (list) => buildModel({ scenarios: { x: { name: 'X' } }, runHistory: { x: list } }, NOW).failing.length;
  assert.equal(failing([entry('passed', at(2)), csv('failed', at(1))]), 0, 'a CSV run with a failed row is not a failing scenario');
  assert.equal(verdictOf([entry('passed', at(2)), csv('failed', at(1))]).cls, 'P');
  assert.deepEqual(verdictOf([csv('failed', at(1))]), { cls: '', text: 'CSV runs only' });
  const f = verdictOf([entry('failed', at(3)), entry('failed', at(2)), csv('passed', at(1)), entry('stopped', at(0))]);
  assert.deepEqual([f.cls, f.streak, f.since, f.end], ['F', 2, at(3), at(2) + 14_000], 'a CSV pass and a Stop after it leave it failing, since and until its own runs');
});

test('flaky: a fail between passes with the same steps reads as the popup reads it', () => {
  const runs = 'PFPFP'.split('').map((c, i) => ({ status: c, at: i }));
  const entries = runs.map((r) => entry(r.status === 'P' ? 'passed' : 'failed', r.at));
  assert.equal(scenarioVerdict(runs, entries).cls, 'flaky');
});

test('the week: parts add up, the pass rate leaves stopped runs out', () => {
  const m = buildModel(RAW, NOW);
  const w = m.week;
  assert.equal(w.P + w.F + w.B + w.S, w.all);
  assert.equal(w.all, 5, 'the login runs 8 and 9 days ago are the week before');
  assert.equal(w.rate, 2 / 5);
  assert.equal(m.prevWeek.all, 2);
  assert.equal(m.prevWeek.rate, 1, 'one passed, one stopped');
  assert.equal(windowStats([], 0, 1).rate, 0);
});

test('today: a schedule that ran shows its verdict, one still to come is next, off is off', () => {
  const m = buildModel(RAW, NOW);
  assert.deepEqual(m.today.map((s) => [s.label, s.state]), [['Off one', 'off'], ['Morning', 'F'], ['Evening', 'next']]);
  assert.equal(m.nextSched.label, 'Evening');
  assert.equal(nextFire({ enabled: true, time: '08:00' }, NOW), at(-1, 8));
  assert.equal(nextFire({ enabled: false, time: '08:00' }, NOW), null);
  assert.equal(nextFire({ enabled: true, time: 'soon' }, NOW), null);
});

test('likely causes: a DB session left changed and a failing API request, from the day before the streak', () => {
  const m = buildModel(RAW, NOW);
  const c = likelyCauses(m.byId.coupon, m.dbSessions, m.apiCases);
  assert.deepEqual(c.db.map((s) => s.name), ['Coupon edge cases'], 'the rolled-back session is not a cause');
  assert.deepEqual(c.db[0].tables, ['coupons']);
  assert.deepEqual(c.api.map((r) => r.id), ['r1']);
  assert.deepEqual(likelyCauses(m.byId.login, m.dbSessions, m.apiCases), { db: [], api: [] }, 'nothing for a scenario that is not failing');
  assert.equal(m.openDb.length, 1);
});

test('nothing stored: an empty model, no errors', () => {
  const m = buildModel({}, NOW);
  assert.equal(m.scenarios.length, 0);
  assert.equal(m.runs.length, 0);
  assert.equal(m.nextSched, null);
  assert.equal(m.capBytes, 0);
});

test('captures: their sizes add up', () => {
  assert.equal(buildModel(RAW, NOW).capBytes, 3500);
});

test('search: pages, scenarios, requests and highlights, any case, at most 12', async () => {
  const { searchIndex, searchHits } = await import('../dashboard/model.js');
  const m = buildModel(RAW, NOW);
  const raw = { ...RAW, variables: { couponCode: 'SAVE10' }, hl: { 'shop.test/docs': [{ id: 'h', text: 'Returns 422 when the coupon expired', color: 'pink' }] } };
  const idx = searchIndex(m, raw, [[null, [['overview', 'Overview']]]]);
  assert.deepEqual(searchHits(idx, 'COUPON').map((e) => e.kind), ['Scenario', 'Highlight', 'Variable', 'API request', 'Schedule', 'DB session'], 'the schedule names its scenario');
  assert.equal(searchHits(idx, 'overview')[0].href, '#/overview');
  assert.deepEqual(searchHits(idx, '  '), []);
  assert.equal(searchHits(Array.from({ length: 30 }, () => ({ text: 'x' })), 'x').length, 12);
});
