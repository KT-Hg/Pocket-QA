// The variable values of a run: what is noted while it plays (bg/playback/run-values.js)
// and which records are kept (shared/run-values.js).
// node --test "tests/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANGES_MAX, RECORD_MAX_BYTES, VALUE_MAX, hideSecretValues, isSecretName, newRunValues, noteStepValues, valuesRecord } from '../bg/playback/run-values.js';
import { csvValuesNote, staleKeys, valueLine } from '../shared/run-values.js';

const type = (value, extra = {}) => ({ type: 'input', selector: '#a', value, ...extra });
/** Notes `steps` in order: [action, vars, vars after it (same when left out)]. */
function noted(...steps) {
  const values = newRunValues();
  hideSecretValues(values, steps.map(([a]) => a));
  steps.forEach(([action, vars, after], i) => {
    const played = noteStepValues(values, action, i, vars);
    Object.assign(vars, after);
    played();
  });
  return valuesRecord(values);
}

test('a step notes what it reads and writes, a value once until it changes', () => {
  const vars = { id: '1042', unused: 'x' };
  const read = { type: 'readdom', selector: '#n', varName: 'id' };
  const r = noted([type('${id}'), vars], [type('${id}'), vars], [read, vars, { id: '1043' }], [type('${id}'), vars]);
  assert.deepEqual(r, { row: 0, vars: [{ name: 'id', changes: [{ step: 1, text: '1042' }, { step: 3, text: '1043' }], total: 2 }] });
  assert.equal(noted([type('plain'), vars]), null, 'no variable used: no record');
});

test('a variable without a value says so; an empty one is empty', () => {
  const r = noted([type('${gone} ${blank} ${toString}'), { blank: '' }]);
  assert.deepEqual(r.vars.map((v) => v.changes[0].text), [null, '', null]);
});

test('a Read DOM that failed and is tried again notes only what it read', () => {
  const vars = {};
  const read = { type: 'readdom', varName: 'id' };
  assert.deepEqual(noted([read, vars], [read, vars, { id: '7' }]).vars[0].changes, [{ step: 2, text: '7' }]);
  assert.equal(noted([read, {}]), null);
});

test('a Fallback notes the value that won', () => {
  const r = noted([type('${f}'), { f: '{fallback:a|b}' }, { f: 'b' }]);
  assert.deepEqual(r.vars[0].changes, [{ step: 1, text: 'b' }]);
});

test('a value typed into a password field is never kept, noted before or after', () => {
  const vars = { login: 'hunter2' };
  const secret = type('${login}', { secret: true });
  for (const steps of [[type('${login}'), secret], [secret, type('${login}')]]) {
    const r = noted(...steps.map((a) => [a, vars]));
    assert.deepEqual(r.vars, [{ name: 'login', hidden: true }]);
    assert.ok(!JSON.stringify(r).includes('hunter2'));
  }
  // The run ends before the password step.
  const values = newRunValues();
  hideSecretValues(values, [type('${login}'), secret]);
  noteStepValues(values, type('${login}'), 0, vars)();
  assert.deepEqual(valuesRecord(values).vars, [{ name: 'login', hidden: true }]);
});

test('a name that says secret hides its value', () => {
  for (const n of ['password', 'user_password2', 'apiKey', 'API_KEY', 'accessToken', 'otp', 'userPin', 'pwd', 'mật khẩu', 'mat_khau']) assert.ok(isSecretName(n), n);
  for (const n of ['shipping', 'email', 'passenger', 'compass', 'orderId', 'spin', 'key']) assert.ok(!isSecretName(n), n);
  assert.deepEqual(noted([type('${otp}'), { otp: '123456' }]).vars, [{ name: 'otp', hidden: true }]);
});

test('a long value is cut, a variable keeps its last changes, a run stays under its bytes', () => {
  const long = noted([type('${a}'), { a: 'x'.repeat(12_400) }]).vars[0].changes[0];
  assert.deepEqual([long.text.length, long.length], [VALUE_MAX, 12_400]);

  const vars = { n: '0' };
  const loop = noted(...Array.from({ length: 9 }, (_, i) => [{ type: 'readdom', varName: 'n' }, vars, { n: String(i + 1) }])).vars[0];
  assert.equal(loop.total, 9);
  assert.deepEqual(loop.changes.map((c) => c.text), ['5', '6', '7', '8', '9']);
  assert.equal(loop.changes.length, CHANGES_MAX);

  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`v${i}`, 'ữ'.repeat(VALUE_MAX)]));
  const r = noted([type(Object.keys(many).map((k) => `\${${k}}`).join('')), many]);
  assert.ok(Buffer.byteLength(JSON.stringify(r)) < RECORD_MAX_BYTES + 200);
  assert.equal(r.vars.length + r.dropped, 60);
});

test('the newest 20 records of a scenario are kept, the oldest go first', () => {
  const keys = (at, n, id = 's') => Array.from({ length: n }, (_, i) => [id, at, i + 1]);
  const history = { s: [{ startedAt: 1 }, { startedAt: 2 }], other: [{ startedAt: 1 }] };
  const left = (all) => { const gone = new Set(staleKeys(all, history).map(String)); return all.filter((k) => !gone.has(String(k))); };
  assert.deepEqual(left([...keys(1, 5), ...keys(2, 18)]), [['s', 1, 4], ['s', 1, 5], ...keys(2, 18)]);
  assert.deepEqual(left([...keys(1, 5), ...keys(2, 24)]), keys(2, 24).slice(4));
  assert.deepEqual(left([...keys(1, 20), ['s', 2, 0]]), [...keys(1, 20).slice(1), ['s', 2, 0]]);
  assert.deepEqual(left([...keys(1, 3, 'other'), ...keys(2, 24)]).filter((k) => k[0] === 'other').length, 3, 'another scenario keeps its own');
});

test('records of runs gone from the history, and past the total, go', () => {
  const history = { a: [{ startedAt: 5 }], b: [{ startedAt: 6 }] };
  assert.deepEqual(staleKeys([['a', 4, 0], ['a', 5, 0], ['deleted', 9, 0]], history), [['deleted', 9, 0], ['a', 4, 0]]);
  assert.deepEqual(staleKeys([['a', 5, 0], ['b', 6, 0]], history, { total: 1 }), [['a', 5, 0]]);
});

test('csvValuesNote: which rows are left', () => {
  const rows = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ row: from + i }));
  assert.equal(csvValuesNote(rows(5, 24), { passed: 20, failed: 4, broken: 0, stopped: 0 }), 'Values kept for rows 5–24, of 24 played.');
  assert.equal(csvValuesNote(rows(1, 3), { passed: 3, failed: 0 }), 'Values of rows 1–3.');
  assert.equal(csvValuesNote(rows(5, 5), { passed: 5 }), 'Values kept for row 5, of 5 played.');
});

test('valueLine: a change, a cut value, another scenario, hidden', () => {
  assert.deepEqual(valueLine({ name: 'id', total: 2, changes: [{ step: 2, text: '1' }, { step: 5, scenarioId: 'x', text: '' }] }, () => 'Login'),
    { name: 'id', value: '1 → (empty)', steps: '#2 → #5 in Login' });
  assert.equal(valueLine({ name: 'a', total: 1, changes: [{ step: 1, text: 'ab', length: 12400 }] }).value, 'ab… (12,400 characters)');
  assert.equal(valueLine({ name: 'a', total: 7, changes: [{ step: 1, text: null }] }).value, '… → (no value)');
  assert.match(valueLine({ name: 'p', hidden: true }).value, /^••• not kept/);
});
