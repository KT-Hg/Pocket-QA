// The result file of a CSV run: a Run Result column (shared/verdict.js) before
// Action Failed, and each failure's reason in it — in CSV, XLSX, ZIP; the HTML
// report (result-report.js) has each row's verdict and failures as its data.
// node --test "tests/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateResultCsv, generateResultHtml, generateResultXlsx, generateResultZip, reportModel } from '../popup/csv/result-export.js';
import { cfMatch, isNum, toNum } from '../popup/csv/result-report.js';

const headers = ['user'];
const rows = ['a', 'b', 'c', 'd', 'e'].map((user) => ({ user }));
const assertFail = { index: 7, type: 'assert', label: 'Check toast', reason: 'Expected text "Saved", got "Error"', kind: 'assert' };
const broken = { index: 2, type: 'click', label: '', reason: 'Element not found', kind: 'broken' };
const results = [
  { rowIndex: 0, vars: {}, failures: [] },
  { rowIndex: 1, vars: {}, failures: [assertFail] },
  { rowIndex: 2, vars: {}, failures: [broken, assertFail] },
  { rowIndex: 3, vars: {}, failures: [], completed: false },
  // Recorded before Assert: no kind, no reason, no `completed`.
  { rowIndex: 4, vars: {}, failures: [{ index: 3, type: 'click', label: 'Go' }] },
];
const VERDICTS = ['✓ Passed', '✗ Failed', '⚠ Test broken', '⏹ Stopped', '⚠ Test broken'];
const B_FAILED = '[7] assert "Check toast": Expected text "Saved", got "Error"';
const csv = generateResultCsv(headers, rows, results);
const csvLines = csv.split('\r\n');

test('CSV: Run Result before Action Failed, one verdict per row', () => {
  assert.equal(csvLines[0], '"user","Run Result","Action Failed"');
  assert.deepEqual(csvLines.slice(1).map((l) => l.split('","')[1]), VERDICTS);
});

test('Action Failed gives each failure its reason; one recorded without a reason reads as before', () => {
  assert.equal(csvLines[2], `"b","✗ Failed","${B_FAILED.replace(/"/g, '""')}"`);
  assert.equal(csvLines[3], `"c","⚠ Test broken","[2] click: Element not found; ${B_FAILED.replace(/"/g, '""')}"`);
  assert.equal(csvLines[5], '"e","⚠ Test broken","[3] click ""Go"""');
});

test('a "Run Result" or "Action Failed" column of the CSV itself keeps its own name and values', () => {
  const own = generateResultCsv(['Run Result'], [{ 'Run Result': 'mine' }], [{ ...results[1], rowIndex: 0 }]).split('\r\n');
  assert.equal(own[0], '"Run Result","Run Result","Action Failed"');
  assert.equal(own[1].split('","')[0], '"mine');
});

// The report's rows, as the page reads them back.
const reportData = (html) => JSON.parse(html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)[1]);

test('HTML: the report holds every row with its verdict and failures, the scenario on top', () => {
  const html = generateResultHtml(headers, rows, results, {}, [], { scenario: 'Sign up', file: 'users.csv' });
  const data = reportData(html);
  assert.deepEqual(data.cols, [{ k: 'user', label: 'user', g: 'input' }]);
  assert.deepEqual(data.rows.map((r) => r.v), ['passed', 'failed', 'broken', 'stopped', 'broken']);
  assert.deepEqual(data.rows[1].f, [{ index: 7, type: 'assert', label: 'Check toast', reason: 'Expected text "Saved", got "Error"', kind: 'assert', sc: '', scName: '' }]);
  assert.equal(data.rows[4].f[0].kind, 'broken', 'a failure recorded before Assert is broken');
  assert.deepEqual(data.meta, { scenario: 'Sign up', file: 'users.csv', version: '', time: '' });
  assert.match(html, /<title>CSV Run Result — Sign up<\/title>/);
});

test('HTML: CSV columns, what the run read and the screenshots each in their group; images inline', () => {
  const data = reportModel(['user', 'shot'], [{ user: 'a', shot: '' }],
    [{ rowIndex: 0, vars: { msg: 'Hi', user: 'A2' }, failures: [{ index: 4, type: 'click', kind: 'broken', reason: 'Element not found', scenarioId: 'sc1', scenarioName: 'Pay' }] }],
    { '0:shot': 'AAAA', '0:after': 'BBBB' }, ['shot']);
  assert.deepEqual(data.cols.map((c) => `${c.k}:${c.g}`), ['user:input', 'msg:read', 'shot:shot', 'after:shot']);
  assert.deepEqual(data.rows[0].d, { user: 'A2', msg: 'Hi' }, 'a value the run wrote wins over the CSV');
  assert.deepEqual(data.rows[0].s, { shot: 'data:image/png;base64,AAAA', after: 'data:image/png;base64,BBBB' });
  assert.equal(data.rows[0].f[0].scName, 'Pay');
});

test('HTML: no value can end the script it sits in, and the page code parses', () => {
  const html = generateResultHtml(['user'], [{ user: '</script><script>alert(1)</script>' }], [{ rowIndex: 0, vars: {}, failures: [] }], {}, []);
  assert.equal((html.match(/<\/script>/gi) || []).length, 2, 'only the two closing tags of the page itself');
  assert.equal(reportData(html).rows[0].d.user, '</script><script>alert(1)</script>');
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(code));
});

test('report column filter: accents and case do not count; > and < read numbers as written', () => {
  assert.ok(cfMatch('Bình', { op: 'contains', v: 'binh' }));
  assert.ok(cfMatch('Đặng Ngọc', { op: 'eq', v: 'dang ngoc' }));
  assert.ok(!cfMatch('Lan', { op: 'eq', v: 'An' }));
  assert.ok(cfMatch('Lan', { op: 'contains', v: 'AN' }));
  assert.ok(cfMatch('Error: try', { op: 'ncontains', v: 'ok' }));
  assert.ok(cfMatch('  ', { op: 'empty', v: '' }) && cfMatch('x', { op: 'nempty', v: '' }));
  assert.ok(cfMatch('1.290.000 ₫', { op: 'gt', v: '1000000' }));
  assert.ok(cfMatch('549.000', { op: 'lt', v: '1.000.000' }));
  assert.ok(!cfMatch('ORD-240313', { op: 'gt', v: '1' }), 'a code with digits is not a number');
  assert.ok(!cfMatch('', { op: 'lt', v: '5' }), 'an empty cell is no number');
  assert.deepEqual(['1.290.000', '1,234', '12.5', '0,5', '$1,234.56', '1.234,5', '-3', '12%'].map(toNum), [1290000, 1234, 12.5, 0.5, 1234.56, 1234.5, -3, 12]);
  assert.deepEqual(['549.000 ₫', '100 VND', 'abc', 'ORD-1', ''].map(isNum), [true, true, false, false, false]);
});

test('XLSX: the same columns and cells', async () => {
  const xml = Buffer.from(await generateResultXlsx(headers, rows, results, {}, []).arrayBuffer()).toString('utf8');
  for (const s of ['Run Result', 'Action Failed', ...VERDICTS, B_FAILED.replace(/"/g, '&quot;')]) assert.ok(xml.includes(s), s);
});

test('ZIP: its results.csv is the CSV', async () => {
  const bytes = Buffer.from(await generateResultZip(headers, rows, results, {}, {}).arrayBuffer()).toString('utf8');
  assert.ok(bytes.includes(csv));
});
