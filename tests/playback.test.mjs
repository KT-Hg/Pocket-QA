// Characterization test of playback: playActionsOnTab and the four entry points
// (single run, resume from a checkpoint, sequence, CSV).
//
// background.js is loaded against tests/helpers/chrome-fake.mjs (+ bg-fakes.mjs)
// and every action type is played through its success path and its failure paths
// — the in-page prompt answering retry / skip / stop, or not answering at all —
// with Condition skips, Switch jumps, nested scenarios and Switch blocks. For each
// run the transcript keeps the value returned, the failed actions, every chrome.*
// call, console output, and the worker state and storage when they changed.
// tests/golden/playback.json holds the expected transcript; splitting the
// playback engine must reproduce it exactly.
//
// Run:    node --test "tests/*.test.mjs"
// Update: node tests/playback.test.mjs --update   (only for an intended change)

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { installChromeFake } from './helpers/chrome-fake.mjs';
import {
  installImageFakes, installTabMessages, installDebugger, installCaptureVisibleTab,
  installNavigation, installIndexedDb, showLogLine, showPictures, png, listenerShapes,
} from './helpers/bg-fakes.mjs';

const GOLDEN = new URL('./golden/playback.json', import.meta.url);
const UPDATE = process.argv.includes('--update');

process.env.TZ = 'UTC';
const START_TABS = () => [
  { id: 1, windowId: 1, active: true, url: 'https://example.com/start', title: 'Start', status: 'complete' },
  { id: 2, windowId: 1, active: false, url: 'https://example.com/other', title: 'Other', status: 'complete' },
];
const tabs = START_TABS();
const fake = installChromeFake({ tabs });
installImageFakes(fake);
const nav = installNavigation(fake, tabs);
const idb = installIndexedDb(fake);

const raw = (w, h, tag) => png(w, h, tag).split(',')[1];

// ── the page ────────────────────────────────────────────────────────────────
// PLAY_ACTION answers by selector: a list is consumed one reply per call (the
// last one repeats), a function is called with the message.
let page = {};
let conditions = {};
let choices = [];
let promptHook = null;
// 🎯 Pick it: what the page does when asked to pick for a run (playback/run-pick.js).
let pickHook = null;
const take = (list) => (list.length > 1 ? list.shift() : list[0]);
installTabMessages(fake, {
  PLAY_ACTION: (msg, tabId) => {
    const r = page[msg.action?.selector];
    if (Array.isArray(r)) return take(r);
    if (typeof r === 'function') return r(msg, tabId);
    return r ?? {};
  },
  PING: { type: 'PONG', ready: true },
  // true / false, the page's whole reply ({ result, error, found, actual }), a
  // list of replies (one per call, the last one repeats) or a function of the message.
  CHECK_CONDITION: (msg) => {
    let c = conditions[msg.selector];
    if (Array.isArray(c)) c = take(c);
    if (typeof c === 'function') c = c(msg);
    return c && typeof c === 'object' ? c : { result: !!c };
  },
  START_PICK_MODE: (msg) => { pickHook?.(msg); },
  ACTION_FAILED_PROMPT: (msg) => {
    promptHook?.(msg);
    const c = choices.shift();
    return c ? { choice: c } : {};
  },
  GET_PAGE_DIMENSIONS: { viewportWidth: 800, viewportHeight: 600, fullWidth: 800, fullHeight: 1500, scrollX: 0, scrollY: 0, devicePixelRatio: 1 },
  GET_ELEMENT_RECT: (msg) => (msg.selector === '#missing' ? { error: 'Element not found' }
    : { x: 10, y: 20, width: 300, height: 200, css: `[data-pqa-target="${msg.selector}"]` }),
  // The element a CDP step acts on, found and tagged by the page (#missing: not
  // found). With "Click through" off, #covered is covered and #disabledFile disabled.
  MARK_ELEMENT: (msg) => {
    if (msg.selector === '#missing') return { error: 'Timeout: Element not found with any selector strategy' };
    if (msg.strict && msg.selector === '#covered') return { blocked: 'Element is covered by div#cover' };
    if (msg.strict && msg.disabledOnly && msg.selector === '#disabledFile') return { blocked: 'Element is disabled' };
    return { css: `[data-pqa-target="${msg.selector}"]` };
  },
  UNMARK_ELEMENT: { ok: true },
});
installDebugger(fake, {
  command(method, params, tabId, n) {
    const expr = params.expression || '';
    if (method === 'Runtime.evaluate') {
      // Opening a dropdown (cdp/dropdown.js): an element the page tagged is found
      // (#framed sits in a frame of another origin: not), else #native and #dd only.
      if (expr.includes('isSelect')) {
        if (expr.includes('#native')) return { result: { value: JSON.stringify({ x: 40.4, y: 60.6, isSelect: true }) } };
        if (expr.includes('#framed')) return { result: { value: null } };
        if (expr.includes('#dd') || expr.includes('data-pqa-target')) return { result: { value: JSON.stringify({ x: 10.5, y: 20.2, isSelect: false }) } };
        return { result: { value: null } };
      }
      // The file input of Upload File (cdp/upload.js), looked for as an object; #nofile is not there,
      // and the second file set on #cv-typo is not on disk.
      if (params.returnByValue === false && expr.includes('function find(doc, sel)')) {
        if (expr.includes('#cv-typo')) return { result: { type: 'object', objectId: 'node-typo' } };
        return expr.includes('#nofile') ? { result: { type: 'object', subtype: 'null' } } : { result: { type: 'object', objectId: 'node-7' } };
      }
      if (expr.includes("inp.type = 'file'")) return { result: { value: 'ok' } };
      if (expr.includes('throw new Error')) {
        return { result: { type: 'object', subtype: 'error' }, exceptionDetails: { text: 'Uncaught', exception: { description: 'Error: boom\n    at <anonymous>:1:7' } } };
      }
      if (expr.includes('dragenter') && expr.includes('#dz-typo')) return { result: { value: [0] } };
      if (expr.includes('dragenter')) return { result: { value: expr.includes('#dz-missing') ? 'dropzone element not found for selector: "#dz-missing"' : 'ok' } };
      if (expr.includes('vpW: window.innerWidth')) return { result: { value: { x: 10, y: 900, width: 300, height: 200, dpr: 1, vpW: 800, vpH: 600 } } };
      return {};
    }
    if (method === 'Runtime.callFunctionOn') return { result: { value: params.objectId === 'node-typo' ? [1] : [] } };
    if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
    if (method === 'DOM.querySelector') return params.selector === '#nofile' ? {} : { nodeId: 7 };
    if (method === 'Page.getLayoutMetrics') return { cssVisualViewport: { clientWidth: 800, clientHeight: 560 }, cssContentSize: { width: 800, height: 1500 } };
    if (method === 'Page.captureScreenshot') return { data: raw(params.clip.width, params.clip.height, `cdp${n}`) };
    return {};
  },
});
installCaptureVisibleTab(fake, (windowId, n) => png(800, 600, `visible${n}`));

// ── stored data ─────────────────────────────────────────────────────────────
const hover = (sel, extra) => ({ type: 'hover', selector: sel, ...extra });
const blk = (value, startAt, endAt) => ({ value, scenarioId: '__self__', startAt, endAt });
Object.assign(fake.data.local, {
  scenarios: {
    tgt: { name: 'Target', actions: [hover('#t1'), hover('#t2'), hover('#t3')] },
    empty: { name: 'Empty', actions: [] },
    sBasic: { name: 'Basic', actions: [hover('#a'), { type: 'readdom', selector: '#loop', varName: '${n}' }, { type: 'wait', delay: 100 }] },
    sFail: { name: 'Fails', actions: [{ type: 'click', selector: '#fail' }, hover('#ok')] },
    sBlocks: { name: 'Blocks', actions: [
      { type: 'switch', switchVar: '${a}', cases: [blk('1', 2, 3), blk('2', 4, 5)] },
      hover('#A'), hover('#B'), hover('#C'), hover('#D'), hover('#E'),
    ] },
    sCsv: { name: 'Csv', actions: [
      { type: 'input', selector: '#name', value: '${user}' },
      { type: 'readdom', selector: '#total', varName: 'total' },
      { type: 'screenshot_tovar', varName: 'shot' },
      { type: 'switch', switchVar: '${user}', cases: [{ value: 'bob', scenarioId: 'csvNested' }] },
    ] },
    csvNested: { name: 'Nested', actions: [{ type: 'screenshot_tovar', varName: '${inner}', target: 'element', selector: '#el' }] },
    sLoop: { name: 'Loop', actions: [{ type: 'switch', switchVar: 'x', cases: [{ value: '1', scenarioId: '__self__', startAt: 1 }] }] },
    sDeep: { name: 'Deep', actions: [{ type: 'switch', switchVar: 'x', cases: [{ value: '1', scenarioId: 'sDeep' }] }] },
  },
  variables: { user: 'alice', x: '1', a: '1' },
});
Object.assign(fake.data.sync, { screenshotSaveMode: 'ask', screenshotPrefix: 'pb', notifyOnComplete: true });

const transcript = [];
let logMark = 0, consoleMark = 0;
let lastStorage = '', lastState = '';
const { state } = await import('../bg/state.js');

function stateView() {
  const { playback, sequencePlayback, csvPlayback, csvInterrupted, recording } = state;
  return { playback, sequencePlayback, csvPlayback, csvInterrupted, recording };
}

function snapshot(entry, { summary = false } = {}) {
  const calls = fake.log.slice(logMark);
  if (summary) {
    const counts = {};
    for (const line of calls) { const p = line.split(' ')[0]; counts[p] = (counts[p] || 0) + 1; }
    entry.callCounts = counts;
    entry.firstCalls = calls.slice(0, 40).map(showLogLine);
    entry.lastCalls = calls.slice(-40).map(showLogLine);
  } else {
    entry.calls = calls.map(showLogLine);
  }
  entry.console = fake.consoleLog.slice(consoleMark);
  logMark = fake.log.length;
  consoleMark = fake.consoleLog.length;
  const storage = JSON.stringify(showPictures(fake.data));
  if (storage !== lastStorage) { entry.storage = JSON.parse(storage); lastStorage = storage; }
  const st = JSON.stringify(stateView());
  if (st !== lastState) { entry.state = JSON.parse(st); lastState = st; }
  entry.pendingTimers = fake.pendingTimers();
  transcript.push(JSON.parse(JSON.stringify(entry)));
}

// ── start-up ────────────────────────────────────────────────────────────────
await import('../background.js');
await fake.settle(5_000);
snapshot({
  step: 'startup',
  listeners: listenerShapes(fake, ['runtime.onMessage', 'tabs.onRemoved', 'tabs.onUpdated', 'debugger.onDetach', 'windows.onRemoved', 'alarms.onAlarm']),
});

const { playActionsOnTab, startPlayback, startPlaybackFromCheckpoint, startSequence, startCsvPlayback, startPlayRange } = await import('../bg/playback.js');

function idle() {
  state.playback = { active: false };
  state.sequencePlayback = { active: false };
  state.csvPlayback = { active: false };
  state.recording = false;
  state.runVerdict = null; // an earlier case's verdict would show on this one's badge
}

/** Run one case to completion (or until the virtual-time budget runs out). */
async function run(step, fn, { setup, teardown, summary = false, budget = 600_000 } = {}) {
  idle();
  tabs.splice(0, tabs.length, ...START_TABS());
  page = {}; conditions = {}; choices = []; promptHook = null; pickHook = null;
  if (setup) setup();
  const box = { done: false };
  fn().then((v) => { box.done = true; box.value = v; }, (e) => { box.done = true; box.error = e?.message || String(e); });
  await fake.settle(budget);
  if (teardown) teardown();
  snapshot({ step, done: box.done, result: showPictures(box.value ?? null), error: box.error }, { summary });
}

const saved = {};

/** playActionsOnTab on tab 1 with playback marked active, as the entry points do. */
const play = (actions, vars, opts = {}) => async () => {
  state.playback = {
    active: true, tabId: 1, scenarioId: opts.scenarioId ?? null, scenarioName: 'Direct',
    originalScenarioName: 'Direct', actionIndex: 0, totalActions: actions.length,
  };
  const failed = [];
  const shots = opts.shots ? {} : null;
  const vars2 = await playActionsOnTab(
    1, actions, { vars, screenshotsResult: shots, forceAutoSave: !!opts.forceAutoSave, skipDownload: !!opts.skipDownload, startFromIndex: opts.start ?? 0, failedActions: failed, depth: 0, endAtIndex: opts.end ?? null },
  );
  return { vars: vars2, failed, shots };
};

// ── content-script actions, waits, CDP actions ──────────────────────────────
await run('content actions and waits', play([
  { type: 'click', selector: '#a' },
  { type: 'input', selector: '${sel}', value: '${u}', selectors: { css: '${sel}', xpath: '//*[@id="${u}"]' } },
  { type: 'wait', delay: 250 },
  { type: 'wait', value: '700' },
  { type: 'wait', value: 'abc' },
  { type: 'wait' },
  { type: 'wait', delay: '40', value: '900' },
  { type: 'script', code: 'console.log("${u}")', delay: 100 },
  { type: 'script', code: 'javascript: void 0' },
  { type: 'hover', selector: '#h', delay: 30, disabled: true },
  { type: 'input', selector: '#fb', value: '${fb}' },
  { type: 'input', selector: '#fb2', value: '${fb}' },
  { type: 'hover', selector: '#frame', frameId: 3, timeout: 15_000, delay: 10 },
], { u: 'alice', sel: '#b', fb: '{fallback:x|y}' }), {
  setup: () => { page['#fb'] = { resolvedFallbacks: { '{fallback:x|y}': 'y' } }; },
});

await run('dropdowns', play([
  { type: 'dropdown', selectors: { css: '#dd' }, delay: 50 },
  { type: 'dropdown', selector: '#native' },
  { type: 'dropdown', selector: '#unknown' },
  { type: 'dropdown' },
  { type: 'dropdown', selectors: { id: 'dd2' } },
], {}), { setup: () => { choices = ['skip']; } });

await run('dropdown on an attached session', play([
  { type: 'dropdown', selector: '#dd' },
  { type: 'script', code: '1' },
], {}), {
  setup: () => {
    saved.attach = chrome.debugger.attach;
    chrome.debugger.attach = (target, ver, cb) => saved.attach(target, ver, () => {
      fake.setLastError({ message: 'Another debugger is already attached' });
      try { cb(); } finally { fake.setLastError(undefined); }
    });
  },
  teardown: () => { chrome.debugger.attach = saved.attach; },
});

await run('dropdown: opened by the page', play([
  { type: 'dropdown', selector: '//div[@id="x"]', selectors: { xpath: '//div[@id="x"]' } },
  { type: 'dropdown', selector: '#framed', frameId: 2 },
  { type: 'dropdown', selector: '(//ul)[2]', selectors: { xpath: '(//ul)[2]' } },
  hover('#end'),
], {}), { setup: () => { page['(//ul)[2]'] = { failed: true }; } });

await run('clicks that navigate, fail, retry', play([
  { type: 'select', selector: '#s', delay: 20 },
  { type: 'click', selector: '#navaway', delay: 15 },
  { type: 'click', selector: '#gone' },
  { type: 'input', selector: '#bad' },
  { type: 'click', selector: '#err' },
  { type: 'hover', selector: '#last' },
], {}), {
  setup: () => {
    page['#s'] = () => { tabs[0].url = 'https://example.com/after-select'; return {}; };
    page['#navaway'] = () => { tabs[0].url = 'https://example.com/after-click'; return { __lastError: 'Could not establish connection. Receiving end does not exist.' }; };
    page['#gone'] = { __lastError: 'Could not establish connection. Receiving end does not exist.' };
    page['#bad'] = [{ failed: true, error: 'Element not found' }, {}];
    page['#err'] = { failed: true };
    choices = ['skip', 'retry', 'skip'];
  },
});

await run('a page that never answers', play([
  { type: 'click', selector: '#slow', timeout: 20_000 },
  { type: 'hover', selector: '#after' },
], {}), {
  setup: () => {
    choices = ['skip'];
    saved.send = chrome.tabs.sendMessage;
    chrome.tabs.sendMessage = (...args) => {
      if (args[1]?.action?.selector === '#slow') { fake.log.push(`tabs.sendMessage (no reply) ${JSON.stringify(args[1])}`); return undefined; }
      return saved.send(...args);
    };
  },
  teardown: () => { chrome.tabs.sendMessage = saved.send; },
});

await run('prompt not shown: notify and move on', play([
  { type: 'click', selector: '#x1', label: 'First' },
  { type: 'hover', selector: '#x2' },
], {}), {
  setup: () => {
    page['#x1'] = { failed: true, error: 'Nope' };
    tabs[0].status = 'loading';
  },
});

await run('prompt answered stop', play([
  { type: 'click', selector: '#x1' },
  { type: 'hover', selector: '#never' },
], {}), { setup: () => { page['#x1'] = { failed: true, error: 'Nope' }; choices = ['stop']; } });

await run('stopped while the prompt is up', play([
  { type: 'click', selector: '#x1' },
  { type: 'hover', selector: '#never' },
], {}), {
  setup: () => {
    page['#x1'] = { failed: true, error: 'Nope' };
    // The prompt never answers; the user presses Stop in the popup after 2 s.
    saved.send = chrome.tabs.sendMessage;
    chrome.tabs.sendMessage = (...args) => {
      if (args[1]?.type === 'ACTION_FAILED_PROMPT') { fake.log.push(`tabs.sendMessage (held) ${JSON.stringify(args[1])}`); return undefined; }
      return saved.send(...args);
    };
    setTimeout(() => { state.playback.active = false; }, 2_000);
  },
  teardown: () => { chrome.tabs.sendMessage = saved.send; },
});

// ── navigate ────────────────────────────────────────────────────────────────
await run('navigate', play([
  { type: 'navigate', url: 'https://example.com/ok', delay: 100 },
  { type: 'navigate', value: 'https://spa.example.com/spa/page', url: 'https://ignored.example.com/' },
  { type: 'navigate', url: 'https://example.com/never' },
  { type: 'navigate', url: 'https://example.com/never-again' },
  { type: 'hover', selector: '#after-nav' },
], {}), { setup: () => { choices = ['retry', 'skip', undefined, undefined, undefined]; } });

await run('navigate: tab closes', play([
  { type: 'navigate', url: 'https://example.com/closes' },
  { type: 'hover', selector: '#unreached' },
], {}));

await run('navigate: stopped while loading', play([
  { type: 'navigate', url: 'https://example.com/never' },
  { type: 'hover', selector: '#unreached' },
], {}), {
  setup: () => {
    setTimeout(() => { state.playback.active = false; nav.fire('tabs.onUpdated', 2, { status: 'loading' }, {}); }, 1_000);
  },
});

await run('tab closed during a wait', play([
  { type: 'wait', delay: 5_000 },
  { type: 'hover', selector: '#unreached' },
], {}), { setup: () => { setTimeout(() => nav.closeTab(1), 1_000); } });

// ── screenshots ─────────────────────────────────────────────────────────────
await run('screenshots', play([
  { type: 'screenshot', value: 'named' },
  { type: 'screenshot', delay: 25 },
  { type: 'screenshot_full' },
  { type: 'screenshot_full', value: 'whole.png' },
  { type: 'screenshot_element', selector: '#el', selectors: { css: '#el', id: 'el' }, delay: 5 },
  { type: 'screenshot_tovar', target: 'element', selector: '#el', varName: '${shotA}' },
  { type: 'screenshot_tovar', target: 'full', varName: 'shotB' },
  { type: 'screenshot_tovar', varName: 'shotC', delay: 7 },
  { type: 'screenshot_tovar', target: 'element', varName: 'noSelector' },
  { type: 'screenshot_tovar', target: 'element', selector: '#missing', varName: 'shotD' },
  { type: 'screenshot_element', selector: '#missing' },
  { type: 'hover', selector: '#unreached' },
], {}, { shots: true }), { setup: () => { choices = ['skip', 'retry', 'stop']; } });

await run('screenshots: CSV mode (auto save, no download)', play([
  { type: 'screenshot' },
  { type: 'screenshot_tovar', varName: 'v' },
  { type: 'screenshot_full' },
], {}, { shots: true, forceAutoSave: true, skipDownload: true }));

await run('screenshots: background tab', play([
  { type: 'screenshot' },
  { type: 'screenshot_tovar', varName: 'bg' },
], {}, { shots: true }), { setup: () => { tabs[0].active = false; choices = ['skip', 'skip']; } });

// ── readdom ─────────────────────────────────────────────────────────────────
await run('readdom', play([
  { type: 'readdom', selector: '#r', varName: '${name}' },
  { type: 'readdom', selector: '#code', varName: 'code', pattern: 'ID-${num} (${tag})' },
  { type: 'readdom', selector: '#code2', pattern: 'X-${n}', varName: 'whole', matchCase: true },
  { type: 'readdom', selector: '#flaky', varName: 'f' },
  { type: 'readdom', selector: '#frame', varName: 'fr', frameId: 3, timeout: 15_000, delay: 12 },
  { type: 'readdom', selector: '#nopattern', pattern: 'P-${p}' },
  { type: 'readdom', selector: '#fbv', varName: 'fbv' },
  { type: 'readdom', selector: '#rf', varName: 'rf' },
  { type: 'hover', selector: '#unreached' },
], { whole: 'old', n: 'old', fb: '{fallback:a|b}' }), {
  setup: () => {
    page['#r'] = { value: 'Alice' };
    page['#code'] = { value: 'id-42 (x)' };
    page['#code2'] = { value: 'nope' };
    page['#flaky'] = [{ failed: true, error: 'Element not found' }, { value: 'ok' }];
    page['#frame'] = { value: 'in frame' };
    page['#nopattern'] = { value: 'P-7' };
    page['#fbv'] = { value: 'b', resolvedFallbacks: { '{fallback:a|b}': 'b' } };
    page['#rf'] = { failed: true, error: 'gone' };
    choices = ['skip', 'retry', 'stop'];
  },
});

// ── condition ───────────────────────────────────────────────────────────────
await run('condition', play([
  { type: 'condition', conditionType: 'elementExists', selector: '#yes', skipCount: 2 },
  hover('#a'),
  { type: 'condition', selector: '#no', skipCount: 2, delay: 40 },
  hover('#skipped1'), hover('#skipped2'),
  { type: 'condition', selector: '#no', empty: true },
  hover('#after-empty'),
  { type: 'condition', selector: '#no', skipCount: 0 },
  hover('#skipped3'),
  { type: 'condition', conditionType: 'textEquals', selector: '#t', selectors: { css: '#t' }, expectedValue: '${v}', frameId: 2 },
  hover('#skipped4'),
  { type: 'condition', selector: '#no', skipCount: 9 },
  hover('#skipped5'),
], { v: 'val' }), { setup: () => { conditions['#yes'] = true; } });

await run('condition over a Switch block', play([
  { type: 'condition', conditionType: 'elementExists', selector: '#none', skipCount: 1 },
  { type: 'switch', switchVar: '${a}', cases: [blk('1', 3, 3)] },
  hover('#A'),
  hover('#E'),
], { a: '1' }));

// ── switch ──────────────────────────────────────────────────────────────────
await run('switch: jumps and nested scenarios', play([
  { type: 'switch', switchVar: 'role', cases: [{ value: 'admin', scenarioId: 'tgt', startAt: 2, endAt: 3 }, { value: '__default__', scenarioId: 'tgt' }] },
  { type: 'switch', switchVar: '${mode}', cases: [{ value: 'y', scenarioId: 'tgt' }] },
  { type: 'switch', switchVar: 'role', cases: [{ value: 'admin', scenarioId: 'tgt', startAt: 9 }] },
  { type: 'switch', switchVar: 'role', cases: [{ value: 'admin', scenarioId: 'tgt', startAt: 2, endAt: 1 }] },
  { type: 'switch', switchVar: 'role', cases: [{ value: 'admin', scenarioId: 'tgt', startAt: 1, endAt: 7 }] },
  { type: 'switch', switchVar: 'role', cases: [{ value: 'admin', scenarioId: 'nope', scenarioName: 'Gone' }] },
  { type: 'switch', switchVar: 'role', cases: [{ value: 'admin', scenarioId: 'empty' }] },
  { type: 'switch', switchVar: 'role', delay: 9, cases: [{ value: 'admin', scenarioId: '__self__', startAt: 10 }] },
  hover('#skippedBySelfJump'),
  hover('#landed'),
  { type: 'switch', switchVar: 'role', cases: [{ value: 'admin', scenarioId: '__self__', startAt: 99 }] },
  { type: 'switch', switchVar: 'role', delay: 20, cases: [{ value: 'other', scenarioId: 'tgt' }, { value: '__default__', scenarioId: 'tgt', startAt: 3 }] },
  { type: 'switch', switchVar: '${missing}', cases: [{ value: 'admin', scenarioId: 'tgt' }] },
], { role: 'admin', mode: 'x' }), { setup: () => { choices = ['skip', 'skip', 'skip', 'retry', 'skip', 'skip', 'skip', 'skip', 'skip']; } });

await run('switch: nested run stopped', play([
  { type: 'switch', switchVar: 'role', cases: [{ value: 'admin', scenarioId: 'sFail' }] },
  hover('#unreached'),
], { role: 'admin' }), { setup: () => { page['#fail'] = { failed: true, error: 'x' }; choices = ['stop']; } });

await run('switch blocks', play([
  { type: 'switch', switchVar: '${a}', label: 'S', cases: [blk('1', 2, 3), blk('2', 4, 5)], delay: 3 },
  hover('#A'), hover('#B'), hover('#C'), hover('#D'),
  { type: 'switch', switchVar: '${b}', cases: [blk('p', 7, 7), blk('q', 8, 8)] },
  hover('#P'), hover('#Q'),
  { type: 'switch', switchVar: '${a}', disabled: true, cases: [blk('1', 10, 10)] },
  hover('#disabledBlock'),
  { type: 'switch', switchVar: '${a}', disabled: true, cases: [{ value: '1', scenarioId: '__self__', startAt: 13 }] },
  hover('#afterDisabledOld'),
  { type: 'switch', switchVar: '${zz}', cases: [blk('1', 14, 14)] },
  hover('#noCaseMatched'),
  hover('#end'),
], { a: '1', b: 'q' }));

await run('switch blocks: explicit continueAt and nested block', play([
  { type: 'switch', switchVar: '${a}', continueAt: 7, cases: [blk('1', 2, 5)] },
  hover('#A'),
  { type: 'switch', switchVar: '${b}', cases: [blk('p', 4, 4), blk('q', 5, 5)] },
  hover('#P'), hover('#Q'), hover('#X'), hover('#Y'),
], { a: '1', b: 'p' }));

await run('switch blocks: invalid block', play([
  { type: 'switch', switchVar: '${a}', cases: [blk('1', 2, 3), blk('2', 3, 4)] },
  hover('#A'), hover('#B'), hover('#C'), hover('#D'),
], { a: '1' }), { setup: () => { choices = ['retry', 'skip']; } });

await run('switch blocks: invalid block, stop', play([
  { type: 'switch', switchVar: '${a}', cases: [blk('1', 2, 3), blk('2', 3, 4)] },
  hover('#A'),
], { a: '1' }), { setup: () => { choices = ['stop']; } });

await run('switch blocks: backward continueAt loops to the cap', play([
  hover('#top'),
  { type: 'switch', switchVar: '${a}', continueAt: 1, cases: [blk('1', 3, 3)] },
  hover('#inBlock'),
], { a: '1' }), { summary: true, setup: () => { choices = ['skip']; } });

await run('switch: self-jump loop hits the cap', play([
  { type: 'switch', switchVar: 'x', cases: [{ value: '1', scenarioId: '__self__', startAt: 1 }] },
  hover('#after'),
], { x: '1' }), { summary: true, setup: () => { choices = ['stop']; } });

await run('switch: nesting deeper than 10', play([
  { type: 'switch', switchVar: 'x', cases: [{ value: '1', scenarioId: 'sDeep' }] },
], { x: '1' }), { summary: true });

// ── upload ──────────────────────────────────────────────────────────────────
await run('uploadFile', play([
  { type: 'uploadFile', selector: '#f' },
  { type: 'uploadFile', selectors: { css: '#file' }, folderPath: 'C:\\data\\', fileNames: ['a.txt', '${n}.txt'], delay: 8 },
  { type: 'uploadFile', selector: '#dz', uploadMode: 'dropzone', folderPath: '/tmp/x//', fileName: 'c.png' },
  { type: 'uploadFile', selector: '#nofile', folderPath: '/tmp', fileName: 'd.png' },
  { type: 'uploadFile', selector: '#dz-missing', uploadMode: 'dropzone', folderPath: '/tmp', fileNames: [] , fileName: 'e.png' },
  { type: 'uploadFile', selectors: { id: 'file2' }, folderPath: 'x', fileName: 'y' },
  { type: 'uploadFile', selector: '#cv-typo', folderPath: 'C:\\cv', fileNames: ['a.pdf', 'typo.pdf'] },
  { type: 'uploadFile', selector: '#dz-typo', uploadMode: 'dropzone', folderPath: '/tmp', fileName: 'typo.png' },
  hover('#end'),
], { n: 'b' }), { setup: () => { choices = ['skip', 'skip', 'skip', 'skip', 'skip', 'skip']; } });

// ── run boundaries ──────────────────────────────────────────────────────────
await run('start and end index', play([hover('#0'), hover('#1'), hover('#2'), hover('#3'), hover('#4')], {}, { start: 1, end: 2 }));
await run('end index past the end', play([hover('#0'), hover('#1')], {}, { start: 1, end: 7 }));
await run('not active: nothing runs', async () => {
  state.playback = { active: false };
  return playActionsOnTab(1, [hover('#a')], { vars: { k: 'v' } });
});
await run('variables from storage, random and pick', play([
  { type: 'input', selector: '#r', value: '${user}|${rnd}|${pk}|${dt}' },
], null), {
  setup: () => {
    fake.data.local.variables = { user: 'alice', rnd: '{random:numeric:6}', pk: '{pick:a|b|c}', dt: '{random:datetime:0}', obj: { activeType: 'p', p: ['q'] } };
  },
});
await run('an action that throws', play([null, hover('#after')], {}), { setup: () => { choices = ['retry', 'skip']; } });
await run('checkpoint per action', play([hover('#a'), hover('#b')], {}, { scenarioId: 'sBasic' }));

// ── entry points ────────────────────────────────────────────────────────────
fake.data.local.variables = { user: 'alice', x: '1', a: '1' };
await run('startPlayback: refused while recording', () => startPlayback('sBasic'), { setup: () => { state.recording = true; } });
await run('startPlayback: already running', () => startPlayback('sBasic'), { setup: () => { state.csvPlayback = { active: true }; } });
await run('startPlayback: unknown scenario', () => startPlayback('zz'));
await run('startPlayback: no active tab', () => startPlayback('sBasic'), {
  setup: () => { for (const t of tabs) t.active = false; delete fake.data.session._lastActiveTabId; },
});
await run('startPlayback: two loops', () => startPlayback('sBasic', 2, 50), { setup: () => { page['#loop'] = [{ value: 'v1' }, { value: 'v2' }]; } });
await run('startPlayback: one loop, fractional count', () => startPlayback('sBasic', 0.4));
await run('startPlayback: failures counted', () => startPlayback('sFail'), { setup: () => { page['#fail'] = { failed: true, error: 'x' }; choices = ['skip']; } });
await run('startPlayback: stopped from the prompt', () => startPlayback('sFail', 3), { setup: () => { page['#fail'] = { failed: true, error: 'x' }; choices = ['stop']; } });
await run('resume: inside a block case', () => startPlaybackFromCheckpoint('sBlocks', 1, 1));
await run('resume: plain', () => startPlaybackFromCheckpoint('sBasic', 2, 1));
await run('resume: refused while running', () => startPlaybackFromCheckpoint('sBasic', 0, 1), { setup: () => { state.sequencePlayback = { active: true }; } });
await run('resume: refused while recording', () => startPlaybackFromCheckpoint('sBasic', 0, 1), { setup: () => { state.recording = true; } });
await run('resume: unknown scenario', () => startPlaybackFromCheckpoint('zz', 0, 1));
await run('sequence', () => startSequence([
  { id: 'sBasic', delay: 30 }, { id: 'missing', delay: 5 }, { id: 'sFail', disabled: true }, { id: 'sFail', delay: 0 },
]), { setup: () => { page['#fail'] = { failed: true, error: 'x' }; choices = ['skip']; } });
await run('sequence: tab closed', () => startSequence([{ id: 'sBasic', delay: 0 }, { id: 'sBasic', delay: 0 }]), {
  setup: () => { setTimeout(() => nav.closeTab(1), 150); },
});
await run('sequence: no active tab', () => startSequence([{ id: 'sBasic' }]), {
  setup: () => { for (const t of tabs) t.active = false; delete fake.data.session._lastActiveTabId; },
});
await run('sequence: refused while recording', () => startSequence([{ id: 'sBasic' }]), { setup: () => { state.recording = true; } });
await run('sequence: already running', () => startSequence([{ id: 'sBasic' }]), { setup: () => { state.playback = { active: true }; } });

const csvRows = [{ user: 'bob', inner: 'innerShot' }, { user: 'carol' }, { user: 'dave' }];
// GET_CSV_STATUS as a popup opened mid-run asks it, while row 3 reads #total.
const { csvHandlers } = await import('../bg/handlers/csv.js');
let csvMidRun = null;
await run('csv: xlsx run', () => startCsvPlayback('sCsv', csvRows, 20, 'xlsx'), {
  setup: () => {
    const totals = [{ value: '10' }, { failed: true, error: 'no total' }];
    page['#total'] = () => {
      if (totals.length) return totals.shift();
      csvHandlers.GET_CSV_STATUS({}, {}, (r) => { csvMidRun = r; });
      return { value: '30' };
    };
    choices = ['skip'];
  },
});
test('csv: a popup opened mid-run is told the rows done and failed so far', () => {
  // Row 3 plays; row 2 failed. The popup used to count the row in flight as done and no row as failed.
  assert.deepEqual(csvMidRun, { active: true, currentRow: 2, totalRows: 3, doneRows: 2, failRows: 1 });
});
await run('csv: csv run with downloads, stop after row', () => startCsvPlayback('sCsv', csvRows, 0, 'csv'), {
  setup: () => {
    page['#total'] = () => { state.csvPlayback.stopAfterRow = true; return { value: '1' }; };
  },
});
await run('csv: resume from row 2', () => startCsvPlayback('sCsv', csvRows, 0, 'zip', 2));
await run('csv: unknown scenario', () => startCsvPlayback('zz', csvRows, 0));
await run('csv: no active tab, last-known tab used', () => startCsvPlayback('sCsv', csvRows.slice(0, 1), 0), {
  setup: () => { for (const t of tabs) t.active = false; },
});
await run('csv: refused while running', () => startCsvPlayback('sCsv', csvRows, 0), { setup: () => { state.playback = { active: true }; } });
await run('csv: stopped from the prompt', () => startCsvPlayback('sCsv', csvRows, 0, 'html'), {
  setup: () => { page['#total'] = { failed: true, error: 'x' }; choices = ['stop']; },
});
await run('csv: storage fails mid-run', () => startCsvPlayback('sCsv', csvRows, 0, 'xlsx'), {
  setup: () => { idb.failWrites = 'results'; },
});
idb.failWrites = null;

// "Choose item #": the page sets a <select> itself; anything else answers
// needsOpen, is opened (CDP, or the page where CDP finds nothing: #framed, in a
// frame of another origin, or an XPath with no page to tag it), and
// the page then clicks the item.
const picked = (index, text) => ({ picked: { index, text, count: 4 } });
await run('dropdown: choose item #', play([
  { type: 'dropdown', selector: '#native', pick: { by: 'index', index: '${n}' } },
  { type: 'dropdown', selector: '#dd', selectors: { css: '#dd' }, pick: { by: 'index', index: '-1', itemSelector: '.m-${m} li' }, delay: 20 },
  { type: 'dropdown', selector: '#framed', frameId: 2, pick: { by: 'index', index: '2' } },
  { type: 'dropdown', selector: '//div[@id="x"]', selectors: { xpath: '//div[@id="x"]' }, pick: { by: 'index', index: 'random' } },
  { type: 'dropdown', selector: '#short', pick: { by: 'index', index: '9' } },
  { type: 'dropdown', selector: '#stale', pick: { by: 'index', index: '1' } },
  { type: 'dropdown', selector: '#gone', pick: { by: 'index', index: '1' } },
], { n: '3', m: 'top' }), {
  setup: () => {
    choices = ['skip', 'skip', 'skip'];
    page['#native'] = (msg) => (msg.pickStage === 'select' ? picked(3, 'C') : { failed: true, error: 'opened' });
    const custom = (msg) => {
      if (msg.pickStage === 'select') return { needsOpen: true };
      if (msg.pickStage === 'items') return picked(4, 'Last');
      return {}; // the page's own click
    };
    page['#dd'] = custom;
    page['#framed'] = custom;
    page['//div[@id="x"]'] = custom;
    page['#short'] = (msg) => (msg.pickStage === 'select'
      ? { needsOpen: true }
      : { failed: true, error: 'Dropdown: there is no item #9 (4 found); items looked for: role=option / menuitem' });
    page['#stale'] = {}; // a content script from before this action answers without choosing
    page['#gone'] = { __lastError: 'Could not establish connection. Receiving end does not exist.' };
  },
});

// Switch "Always" (the form's mode): no variable, one default case — played
// with no code of its own, the default case runs every time, then the parent
// goes on. The variables do not matter, even one equal to "" or "__default__".
await run('switch: always plays its scenario', play([
  { type: 'switch', switchVar: '', cases: [{ value: '__default__', scenarioId: 'tgt', scenarioName: 'Target' }] },
  hover('#after1'),
  { type: 'switch', switchVar: '', cases: [{ value: '__default__', scenarioId: 'tgt', scenarioName: 'Target', startAt: 2, endAt: 2 }] },
  hover('#after2'),
  { type: 'switch', switchVar: '', cases: [{ value: '__default__', scenarioId: 'nope', scenarioName: 'Deleted' }] },
  hover('#after3'),
], { blank: '', role: '__default__' }), { setup: () => { choices = ['skip']; } });

// Play pressed twice before the first run has marked itself active: one run,
// and the second press told so. Last, so nothing above changes in the golden.
await run('startPlayback: twice at once', () => Promise.all([startPlayback('sBasic'), startPlayback('sBasic')]));
await run('resume: twice at once', () => Promise.all([startPlaybackFromCheckpoint('sBasic', 0, 1), startPlaybackFromCheckpoint('sBasic', 0, 1)]));
const _countCalls = (step, text) => transcript.find((e) => e.step === step)?.calls.filter((c) => c.includes(text)).length;
test('Play twice at once plays the scenario once', () => {
  assert.equal(_countCalls('startPlayback: twice at once', '"PLAY_ACTION"'), _countCalls('startPlayback: one loop, fractional count', '"PLAY_ACTION"'));
  assert.equal(_countCalls('startPlayback: twice at once', 'PLAYBACK_ALREADY_RUNNING'), 1);
});
test('Resume twice at once resumes once', () => {
  assert.equal(_countCalls('resume: twice at once', 'PLAYBACK_ALREADY_RUNNING'), 1);
});

// A Script that throws, or that finds no debugger session, fails its action
// (it used to pass whatever happened).
await run('script: throws', play([{ type: 'script', code: 'throw new Error("boom")' }, hover('#after')], {}), {
  setup: () => { choices = ['skip']; },
});
await run('script: no debugger session', play([{ type: 'script', code: 'document.title' }, hover('#after')], {}), {
  setup: () => {
    choices = ['skip'];
    saved.attach = chrome.debugger.attach;
    saved.sendCommand = chrome.debugger.sendCommand;
    const withError = (base, message) => (...args) => {
      const cb = args.pop();
      base(...args, (...r) => {
        fake.setLastError({ message });
        try { cb(...r); } finally { fake.setLastError(undefined); }
      });
    };
    chrome.debugger.attach = withError(saved.attach, 'Cannot attach to this target.');
    chrome.debugger.sendCommand = withError(saved.sendCommand, 'Debugger is not attached to the tab with id: 1.');
  },
  teardown: () => { chrome.debugger.attach = saved.attach; chrome.debugger.sendCommand = saved.sendCommand; },
});
// Inside another scenario a Switch went into, the checkpoint stays on the Switch
// and says where in the other scenario the run is; a resume finishes that
// scenario, then goes on after the Switch.
const toTarget = { type: 'switch', switchVar: '', cases: [{ value: '__default__', scenarioId: 'tgt', scenarioName: 'Target' }] };
await run('checkpoint inside another scenario', play([toTarget, hover('#after')], {}, { scenarioId: 'sNest' }));
await run('resume: inside another scenario', () => startPlaybackFromCheckpoint('sNest', 1, 1, [{ scenarioId: 'tgt', actionIndex: 0, endAtIndex: null }]), {
  setup: () => { fake.data.local.scenarios.sNest = { name: 'Nest', actions: [toTarget, hover('#after')] }; },
});
const _callsOf = (step) => transcript.find((e) => e.step === step)?.calls || [];
test('a checkpoint inside another scenario stays on the Switch and names that scenario', () => {
  const inTarget = _callsOf('checkpoint inside another scenario')
    .filter((c) => c.startsWith('storage.local.set') && c.includes('"nested"'))
    .map((c) => JSON.parse(c.slice(c.indexOf(' ') + 1))[0].playbackCheckpoint)
    .map((cp) => [cp.actionIndex, cp.nested[0].scenarioId, cp.nested[0].actionIndex]);
  assert.deepEqual(inTarget, [[0, 'tgt', 0], [0, 'tgt', 1], [0, 'tgt', 2]]);
});
test('a resume inside another scenario finishes it, then goes on after the Switch', () => {
  const played = _callsOf('resume: inside another scenario').filter((c) => c.includes('"PLAY_ACTION"')).map((c) => /"selector":"([^"]+)"/.exec(c)?.[1]);
  assert.deepEqual(played, ['#t2', '#t3', '#after']);
});
// A Dropdown on a native <select> keeps its CDP session open (detaching would
// close the list); the run detaches it when it ends.
await run('startPlayback: a native select left open is detached at the end', () => startPlayback('sSelect'), {
  setup: () => { fake.data.local.scenarios.sSelect = { name: 'Select', actions: [{ type: 'dropdown', selector: '#native' }, hover('#after')] }; },
});
test('a run detaches the session a native <select> Dropdown left open', () => {
  const calls = _callsOf('startPlayback: a native select left open is detached at the end');
  const pressed = calls.findIndex((c) => c.includes('mousePressed'));
  assert.ok(pressed >= 0);
  assert.equal(calls.slice(pressed).filter((c) => c.startsWith('debugger.detach')).length, 1);
});
const _failedOf = (step) => JSON.stringify(transcript.find((e) => e.step === step)?.result?.failed);
test('a Script that throws fails its action', () => assert.match(_failedOf('script: throws'), /boom/));
test('a Script with no debugger session fails its action', () => assert.match(_failedOf('script: no debugger session'), /not attached/));

// A Condition the page cannot evaluate (an unknown type) is reported, not passed;
// skipping it leaves the guarded action to run.
await run('condition: the page cannot evaluate it', play([
  { type: 'condition', conditionType: 'bogus', selector: '#bogus', skipCount: 1 }, hover('#guarded'), hover('#after'),
], {}), {
  setup: () => { conditions['#bogus'] = { result: false, error: 'Unknown condition type "bogus"' }; choices = ['skip']; },
});
// A URL Chrome refuses fails the Navigate at once, with Chrome's reason.
await run('navigate: refused URL', play([{ type: 'navigate', url: 'https://refused.example/x' }, hover('#after')], {}), {
  setup: () => { choices = ['skip']; },
});
test('a URL Chrome refuses fails the Navigate with its reason, without the 30 s wait', () => {
  assert.match(_failedOf('navigate: refused URL'), /"Navigation failed"/);
  assert.ok(_callsOf('navigate: refused URL').some((c) => c.includes('Navigation failed: Cannot navigate')), 'the prompt gives the reason');
});
test('a Condition the page cannot evaluate fails, and skip runs what it guards', () => {
  assert.match(_failedOf('condition: the page cannot evaluate it'), /Unknown condition type/);
  assert.ok(_callsOf('condition: the page cannot evaluate it').some((c) => c.includes('"selector":"#guarded"')));
});

// A resumed run reads the screenshot settings again: the ones an earlier run in
// the same worker had read were kept, and it saved with the old save mode.
await run('screenshot settings: a run with Save As', () => startPlayback('sShot'), {
  setup: () => {
    fake.data.local.scenarios.sShot = { name: 'Shot', actions: [{ type: 'screenshot', delay: 0 }] };
    fake.data.sync.screenshotSaveMode = 'ask';
  },
});
await run('screenshot settings: resumed after switching to auto save', () => startPlaybackFromCheckpoint('sShot', 0, 1), {
  setup: () => { fake.data.sync.screenshotSaveMode = 'auto'; },
});
// "Click through": the page is told `strict` for an action that may not act on
// an element a user could not — its own flag off, or its scenario's. Only the
// action types that act on an element; a scenario a Switch goes into has its own.
await run('click through: scenario off', () => startPlayback('sCtOff'), {
  setup: () => {
    fake.data.local.scenarios.sCtOff = { name: 'Off', clickThrough: false, actions: [
      { type: 'click', selector: '#a' }, { type: 'readdom', selector: '#r', varName: 'v' }, { type: 'hover', selector: '#h' },
    ] };
  },
});
await run('click through: one action off', () => startPlayback('sCtOne'), {
  setup: () => {
    fake.data.local.scenarios.sCtOne = { name: 'One', actions: [
      { type: 'click', selector: '#a', clickThrough: false }, { type: 'click', selector: '#b' },
    ] };
  },
});
await run('click through: a Switch into a scenario that is off', () => startPlayback('sCtParent'), {
  setup: () => {
    fake.data.local.scenarios.sCtParent = { name: 'Parent', actions: [
      { type: 'switch', switchVar: '', cases: [{ value: '__default__', scenarioId: 'sCtOff', scenarioName: 'Off' }] },
      { type: 'click', selector: '#after' },
    ] };
  },
});
test('the page is told strict exactly when the action or its scenario turns Click through off', () => {
  const strictOf = (step) => _callsOf(step).filter((c) => c.includes('"PLAY_ACTION"'))
    .map((c) => `${/"selector":"([^"]+)"/.exec(c)?.[1]} ${c.includes('"strict":true') ? 'strict' : 'free'}`);
  assert.deepEqual(strictOf('click through: scenario off'), ['#a strict', '#r free', '#h strict']);
  assert.deepEqual(strictOf('click through: one action off'), ['#a strict', '#b free']);
  assert.deepEqual(strictOf('click through: a Switch into a scenario that is off'), ['#a strict', '#r free', '#h strict', '#after free']);
});

// With "Click through" off, the CDP steps ask the page whether a user could
// reach the element first, and act on nothing it says they could not.
await run('click through: a covered Dropdown trigger', play([
  { type: 'dropdown', selector: '#covered', clickThrough: false }, hover('#after'),
], {}), { setup: () => { choices = ['skip']; } });
await run('click through: Upload File into a disabled input', play([
  { type: 'uploadFile', selector: '#disabledFile', folderPath: 'C:\\data', fileNames: ['a.csv'], clickThrough: false }, hover('#after'),
], {}), { setup: () => { choices = ['skip']; } });
test('with Click through off, a CDP step fails on an element a user could not reach, and does nothing to it', () => {
  assert.match(_failedOf('click through: a covered Dropdown trigger'), /covered by div#cover/);
  assert.ok(!_callsOf('click through: a covered Dropdown trigger').some((c) => c.includes('Input.dispatchMouseEvent')));
  const upload = _callsOf('click through: Upload File into a disabled input');
  assert.match(_failedOf('click through: Upload File into a disabled input'), /Element is disabled/);
  assert.ok(upload.some((c) => c.includes('"MARK_ELEMENT"') && c.includes('"disabledOnly":true')), 'a file input is checked only for being disabled');
  assert.ok(!upload.some((c) => c.includes('DOM.setFileInputFiles')));
});

// A Screenshot → Variable's Filename, filled in per row, is kept with the row's
// result (ssNames) for the ZIP export — also in a scenario a Switch goes into.
// A screenshot without one, or a row where it comes out empty, keeps no name.
await run('csv: screenshot filename', () => startCsvPlayback('sCsvNamed', [{ user: 'bob' }, { user: 'carol' }], 0, 'zip'), {
  setup: () => {
    Object.assign(fake.data.local.scenarios, {
      sCsvNamed: { name: 'Named', actions: [
        { type: 'screenshot_tovar', varName: 'shot', value: '${user}_login' },
        { type: 'screenshot_tovar', varName: 'sub', value: 'sub/${user}' },
        { type: 'screenshot_tovar', varName: 'plain' },
        { type: 'switch', switchVar: '${user}', cases: [{ value: 'bob', scenarioId: 'csvNamedNested' }] },
      ] },
      csvNamedNested: { name: 'Named nested', actions: [{ type: 'screenshot_tovar', varName: 'inner', value: '${user}_inner' }] },
    });
  },
});
const namedResults = [...idb.stores.results.values()].map((r) => ({ rowIndex: r.rowIndex, ssNames: r.ssNames }));
test('a CSV row keeps the Filename of each Screenshot → Variable, filled in, nested ones too', () => {
  assert.deepEqual(namedResults, [
    { rowIndex: 0, ssNames: { shot: 'bob_login', sub: 'sub/bob', inner: 'bob_inner' } },
    { rowIndex: 1, ssNames: { shot: 'carol_login', sub: 'sub/carol' } },
  ]);
});

test('a resumed run saves screenshots with the save mode set now', () => {
  const saveAs = (step) => _callsOf(step).filter((c) => c.startsWith('downloads.download')).map((c) => /"saveAs":(true|false)/.exec(c)?.[1]);
  assert.deepEqual(saveAs('screenshot settings: a run with Save As'), ['true']);
  assert.deepEqual(saveAs('screenshot settings: resumed after switching to auto save'), ['false']);
});

// ── assert ──────────────────────────────────────────────────────────────────
// A false Assert is recorded and the run goes on, with no prompt; it is checked
// again until it holds, for up to 5 s.
const assertOf = (selector, conditionType, expectedValue, extra) => ({ type: 'assert', conditionType, selector, expectedValue, ...extra });
await run('assert', play([
  assertOf('#yes', 'elementExists'),
  assertOf('#late', 'textEquals', '${v}'),
  assertOf('#msg', 'textEquals', 'Saved', { label: 'Toast' }),
  assertOf('#gone', 'textEquals', 'x'),
  assertOf('#never', 'elementExists'),
  assertOf(undefined, 'urlContains', '/done'),
  assertOf('#pw', 'valueEquals', 'hunter2'),
  assertOf('#off', 'elementExists', '', { disabled: true }),
  assertOf('#t', 'textEquals', 'val', { selectors: { css: '#t' }, frameId: 2 }),
  hover('#after'),
], { v: 'val' }), {
  setup: () => {
    conditions['#yes'] = true;
    conditions['#late'] = [{ result: false, found: true, actual: '' }, { result: false, found: true, actual: 'Loading' }, { result: true }];
    conditions['#msg'] = { result: false, found: true, actual: 'Error' };
    conditions['#gone'] = { result: false, found: false };
    conditions['#never'] = { result: false, found: false };
    conditions['#pw'] = { result: false, found: true, secret: true };
    conditions['#t'] = true;
  },
});
await run('assert: the page cannot evaluate it', play([assertOf('#bogus', 'bogus'), hover('#after')], {}), {
  setup: () => { conditions['#bogus'] = { result: false, error: 'Unknown condition type "bogus"' }; choices = ['skip']; },
});
await run('assert: the page does not answer', play([assertOf('#away', 'elementExists'), hover('#after')], {}), {
  setup: () => { conditions['#away'] = { failed: true, _noContentScript: true, error: 'tabMsg timeout' }; choices = ['skip']; },
});
await run('assert: stopped while it waits', play([assertOf('#stop', 'elementExists'), hover('#after')], {}), {
  setup: () => { conditions['#stop'] = () => { state.playback.active = false; return { result: false, found: false }; }; },
});

const _checksOf = (step, selector) => _callsOf(step)
  .filter((c) => c.includes('"type":"CHECK_CONDITION"') && c.includes(`"selector":${JSON.stringify(selector)}`));
const _resultOf = (step) => transcript.find((e) => e.step === step)?.result;

test('a false Assert is recorded with no prompt, and the run goes on', () => {
  const calls = _callsOf('assert');
  assert.ok(!calls.some((c) => c.includes('ACTION_FAILED_PROMPT')), 'no prompt');
  assert.ok(calls.some((c) => c.includes('"type":"PLAY_ACTION"') && c.includes('"selector":"#after"')), 'the step after runs');
  assert.deepEqual(_resultOf('assert').failed, [
    { index: 3, type: 'assert', label: 'Toast', reason: 'Expected text "Saved", got "Error"', kind: 'assert', expected: 'Saved', actual: 'Error' },
    { index: 4, type: 'assert', label: '', reason: 'Element not found — could not check', kind: 'broken' },
    { index: 5, type: 'assert', label: '', reason: 'Expected element to exist', kind: 'assert', expected: '' },
    { index: 6, type: 'assert', label: '', reason: 'Expected URL containing "/done"', kind: 'assert', expected: '/done' },
    { index: 7, type: 'assert', label: '', reason: 'Expected the value of a password field to match', kind: 'assert' },
  ]);
});
test('an Assert is checked again until it holds, for up to 5 s', () => {
  assert.equal(_checksOf('assert', '#yes').length, 1);
  assert.equal(_checksOf('assert', '#late').length, 3);
  assert.equal(_checksOf('assert', '#never').length, 21, 'every 250 ms from 0 to 5 s');
});
test('an Assert in a frame asks that frame, a disabled one is not checked', () => {
  assert.ok(_checksOf('assert', '#t').every((c) => c.endsWith(',{"frameId":2}]')));
  assert.equal(_checksOf('assert', '#off').length, 0);
});
test('an Assert never puts a password field\'s value in its failure', () => {
  assert.doesNotMatch(JSON.stringify(_resultOf('assert')), /hunter2/);
});
test('an Assert the page cannot evaluate or does not answer fails with the prompt', () => {
  for (const step of ['assert: the page cannot evaluate it', 'assert: the page does not answer']) {
    assert.ok(_callsOf(step).some((c) => c.includes('ACTION_FAILED_PROMPT')), step);
    assert.ok(_callsOf(step).some((c) => c.includes('"selector":"#after"')), `${step}: skip goes on`);
  }
  assert.match(_failedOf('assert: the page cannot evaluate it'), /Unknown condition type/);
  assert.equal(_checksOf('assert: the page cannot evaluate it', '#bogus').length, 1, 'an error is not waited out');
  assert.ok(_checksOf('assert: the page does not answer', '#away').length > 1, 'an unreachable page is waited for');
});
test('an Assert stops waiting when the run is stopped, and records nothing', () => {
  assert.equal(_checksOf('assert: stopped while it waits', '#stop').length, 1);
  assert.deepEqual(_resultOf('assert: stopped while it waits').failed, []);
  assert.ok(!_callsOf('assert: stopped while it waits').some((c) => c.includes('"selector":"#after"')));
});

// ── verdict ─────────────────────────────────────────────────────────────────
// A run ends with its verdict (shared/verdict.js): in the notification title, on
// the badge while nothing else runs, and — for Play and Resume — in `lastRun`.
Object.assign(fake.data.local.scenarios, {
  vPass:   { name: 'VPass', actions: [hover('#v1')] },
  vFail:   { name: 'VFail', actions: [hover('#v1'), assertOf('#vNo', 'elementExists'), hover('#v2')] },
  vBroken: { name: 'VBroken', actions: [{ type: 'click', selector: '#vGone' }, assertOf('#vNo', 'elementExists')] },
  vStop:   { name: 'VStop', actions: [hover('#vStop'), hover('#v2')] },
  vLoop:   { name: 'VLoop', actions: [hover('#vTick'), assertOf('#vLoop', 'elementExists')] },
});
const ended = {};
// What the run left behind: lastRun, and the badge text it set last.
const endOf = (step) => () => {
  const badges = fake.log.slice(logMark).filter((c) => c.startsWith('action.setBadgeText'));
  ended[step] = {
    lastRun: JSON.parse(JSON.stringify(fake.data.local.lastRun ?? null)),
    badge: JSON.parse(badges.at(-1)?.slice('action.setBadgeText '.length) ?? '[{}]')[0].text,
  };
};
const titlesOf = (step) => _callsOf(step).filter((c) => c.startsWith('notifications.create'))
  .map((c) => JSON.parse(c.slice('notifications.create '.length))[1]).filter((n) => !/^⚠ Action/.test(n.title));
const SENTINEL = { scenarioId: 'earlier' };

await run('verdict: failed', () => startPlayback('vFail'), { teardown: endOf('verdict: failed') });
await run('verdict: passed', () => startPlayback('vPass'), { teardown: endOf('verdict: passed') });
await run('verdict: broken', () => startPlayback('vBroken'), {
  setup: () => { page['#vGone'] = { failed: true, error: 'Element not found' }; choices = ['skip']; },
  teardown: endOf('verdict: broken'),
});
await run('verdict: stopped', () => startPlayback('vStop'), {
  setup: () => { page['#vStop'] = () => { state.playback.active = false; return {}; }; },
  teardown: endOf('verdict: stopped'),
});
let tick = 0;
await run('verdict: three loops, the second fails', () => startPlayback('vLoop', 3), {
  setup: () => {
    tick = 0;
    page['#vTick'] = () => { tick++; return {}; };
    conditions['#vLoop'] = () => (tick === 2 ? { result: false, found: false } : { result: true });
  },
  teardown: endOf('verdict: three loops, the second fails'),
});
await run('verdict: resumed', () => startPlaybackFromCheckpoint('vFail', 1, 1), { teardown: endOf('verdict: resumed') });
await run('verdict: sequence', () => startSequence([{ id: 'vPass', delay: 0 }, { id: 'vFail', delay: 0 }]), {
  setup: () => { fake.data.local.lastRun = SENTINEL; },
  teardown: endOf('verdict: sequence'),
});
await run('verdict: csv', () => startCsvPlayback('vFail', [{}], 0, 'csv'), {
  setup: () => { fake.data.local.lastRun = SENTINEL; },
  teardown: endOf('verdict: csv'),
});

// A CSV row stopped before its end is recorded as such (`completed: false`); a
// row that ran to its end is recorded as before, without the field.
let csvRowsSeen = [];
await run('verdict: csv row stopped', () => startCsvPlayback('vStop', [{}, {}], 0, 'csv'), {
  setup: () => {
    let n = 0;
    page['#vStop'] = () => {
      if (++n === 2) { state.playback.active = false; state.csvPlayback.active = false; }
      return {};
    };
  },
  teardown: () => { csvRowsSeen = [...idb.stores.results.values()].map((r) => ({ rowIndex: r.rowIndex, completed: r.completed })); },
});
// ── evidence ────────────────────────────────────────────────────────────────
// The first failure of a Play or Resume keeps what a bug report needs: the
// tab's URL, when, which loop, the steps run so far (`trace`), and a screenshot
// (lastRunShot) taken before any prompt shows.
const evid = {};
const evidOf = (step) => () => {
  evid[step] = {
    lastRun: JSON.parse(JSON.stringify(fake.data.local.lastRun ?? null)),
    shot: fake.data.local.lastRunShot,
    calls: fake.log.slice(logMark).map(showLogLine),
  };
};
Object.assign(fake.data.local.scenarios, {
  eTrace: { name: 'ETrace', actions: [
    hover('#e0'),
    { type: 'condition', conditionType: 'elementExists', selector: '#eNo', skipCount: 1 },
    hover('#eSkipped'),
    { type: 'switch', switchVar: '${a}', cases: [blk('1', 5, 5)] },
    hover('#eInCase'),
    assertOf('#eFail', 'elementExists'),
    { type: 'click', selector: '#eGone' },
  ] },
  ePrompt: { name: 'EPrompt', actions: [hover('#p0'), { type: 'click', selector: '#pGone' }] },
  eRetry:  { name: 'ERetry', actions: [{ type: 'click', selector: '#rFlaky' }, assertOf('#rNo', 'elementExists')] },
});
await run('evidence: trace and the first failure', () => startPlayback('eTrace'), {
  setup: () => { page['#eGone'] = { failed: true, error: 'Element not found' }; choices = ['skip']; },
  teardown: evidOf('evidence: trace and the first failure'),
});
await run('evidence: screenshot before the prompt', () => startPlayback('ePrompt'), {
  setup: () => { page['#pGone'] = { failed: true, error: 'Element not found' }; choices = ['skip']; },
  teardown: evidOf('evidence: screenshot before the prompt'),
});
await run('evidence: a retried step is in the trace once', () => startPlayback('eRetry'), {
  setup: () => { page['#rFlaky'] = [{ failed: true, error: 'Element not found' }, {}]; choices = ['retry']; },
  teardown: evidOf('evidence: a retried step is in the trace once'),
});
await run('evidence: the loop it failed in', () => startPlayback('vLoop', 2), {
  setup: () => {
    tick = 0;
    page['#vTick'] = () => { tick++; return {}; };
    conditions['#vLoop'] = () => (tick === 2 ? { result: false, found: false } : { result: true });
  },
  teardown: evidOf('evidence: the loop it failed in'),
});
await run('evidence: a run in a background tab has no screenshot', () => startPlayback('vFail', 1, 0, 2), {
  teardown: evidOf('evidence: a run in a background tab has no screenshot'),
});
await run('evidence: a passed run leaves no screenshot', () => startPlayback('vPass'), {
  teardown: evidOf('evidence: a passed run leaves no screenshot'),
});
// Its Switch is step 2 of this scenario, and the false Assert step 2 of vFail: only
// a flag tells the failure is not this scenario's own step 2.
await run('evidence: a failure inside another scenario says so', () => startPlayback('eNested'), {
  setup: () => {
    fake.data.local.scenarios.eNested = { name: 'ENested', actions: [
      hover('#n0'), { type: 'switch', switchVar: '', cases: [{ value: '__default__', scenarioId: 'vFail', scenarioName: 'VFail' }] },
    ] };
  },
  teardown: evidOf('evidence: a failure inside another scenario says so'),
});

// ■ Stop 1 s into an 8 s Wait (or a step's 8 s delay), then Play at once: the
// pause ends soon after the Stop and the new run plays. It was refused, the
// stopped run holding its claim until the pause would have ended.
const { playbackHandlers } = await import('../bg/handlers/playback.js');
const stopThenPlay = (first) => async () => {
  let second;
  setTimeout(() => { playbackHandlers.STOP_PLAYBACK({}, {}, () => {}); second = startPlayback('sBasic'); }, 1_000);
  const t0 = fake.now;
  await startPlayback(first);
  const stoppedAfter = fake.now - t0;
  await second;
  return { stoppedAfter };
};
const longPauses = () => {
  fake.data.local.scenarios.sLongWait = { name: 'LongWait', actions: [{ type: 'wait', delay: 8_000 }, hover('#late')] };
  fake.data.local.scenarios.sLongDelay = { name: 'LongDelay', actions: [hover('#d', { delay: 8_000 }), hover('#late')] };
};
await run('stop in a long wait, then play at once', stopThenPlay('sLongWait'), { setup: longPauses });
await run('stop in a long delay, then play at once', stopThenPlay('sLongDelay'), { setup: longPauses });
test('Play right after ■ Stop in a long Wait or delay plays', () => {
  for (const step of ['stop in a long wait, then play at once', 'stop in a long delay, then play at once']) {
    const { result } = transcript.find((e) => e.step === step);
    assert.ok(result.stoppedAfter < 1_500, `${step}: the pause ends soon after the Stop (${result.stoppedAfter} ms)`);
    assert.equal(_countCalls(step, 'PLAYBACK_ALREADY_RUNNING'), 0, step);
    assert.equal(_countCalls(step, '"PLAY_ACTION","action":{"type":"hover","selector":"#late"'), 0, `${step}: the stopped run goes no further`);
    assert.equal(_countCalls(step, '"PLAY_ACTION","action":{"type":"hover","selector":"#a"'), 1, `${step}: the new run plays`);
  }
});

const _shots =(step) => evid[step].calls.filter((c) => c.startsWith('tabs.captureVisibleTab'));
test('the first failure keeps the URL, the time, the loop and the steps run so far; later ones do not', () => {
  const [first, second] = evid['evidence: trace and the first failure'].lastRun.failures;
  assert.deepEqual({ ...first, at: 0 }, {
    index: 6, type: 'assert', label: '', reason: 'Expected element to exist', kind: 'assert', expected: '',
    url: 'https://example.com/start', at: 0, loop: 1, trace: [0, 1, 3, 4, 5],
  });
  assert.ok(first.at > 0);
  assert.deepEqual(Object.keys(second).sort(), ['index', 'label', 'reason', 'type']);
});
test('a step a Condition skips is not in the trace; a step of a Switch case of the same scenario is', () => {
  const { trace } = evid['evidence: trace and the first failure'].lastRun.failures[0];
  assert.ok(!trace.includes(2) && trace.includes(4));
});
test('a first failure inside another scenario is marked nested; one of the scenario itself is not', () => {
  const { lastRun } = evid['evidence: a failure inside another scenario says so'];
  const f = lastRun.failures[0];
  // The steps of the other scenario are in the trace, and its actions in the run, for the report.
  const inV = (i) => ({ scenarioId: 'vFail', i, depth: 1 });
  assert.deepEqual([f.index, f.nested, f.trace], [2, true, [0, 1, inV(0), inV(1)]]);
  assert.deepEqual(Object.keys(lastRun.otherActions), ['vFail']);
  assert.equal(lastRun.otherActions.vFail.length, 3);
  assert.equal(evid['evidence: trace and the first failure'].lastRun.otherActions, undefined);
  assert.equal(evid['evidence: trace and the first failure'].lastRun.failures[0].nested, undefined);
  // Which scenario its #2 is of: without it the popup showed step #2 of ENested.
  assert.deepEqual([f.scenarioId, f.scenarioName], ['vFail', 'VFail']);
  assert.equal(evid['evidence: trace and the first failure'].lastRun.failures[0].scenarioId, undefined);
});
test('a retried step is in the trace once; the trace is the loop the failure is in', () => {
  assert.deepEqual(evid['evidence: a retried step is in the trace once'].lastRun.failures[0].trace, [0, 1]);
  const loop = evid['evidence: the loop it failed in'].lastRun.failures[0];
  assert.deepEqual([loop.loop, loop.trace], [2, [0, 1]]);
});
test('the screenshot: one JPEG of the run\'s tab, taken before the prompt, kept as lastRunShot', () => {
  const e = evid['evidence: screenshot before the prompt'];
  const calls = e.calls;
  const shot = calls.findIndex((c) => c.startsWith('tabs.captureVisibleTab'));
  const prompt = calls.findIndex((c) => c.includes('ACTION_FAILED_PROMPT'));
  assert.ok(shot >= 0 && prompt > shot, 'captured, then the prompt');
  assert.match(calls[shot], /\[1,\{"format":"jpeg","quality":70\}\]/);
  assert.equal(typeof e.shot, 'string');
  assert.equal(_shots('evidence: trace and the first failure').length, 1, 'only the first failure is photographed');
});
test('no screenshot for a tab in the background, a passed run, a Sequence or a CSV run', () => {
  assert.equal(_shots('evidence: a run in a background tab has no screenshot').length, 0);
  assert.equal(evid['evidence: a run in a background tab has no screenshot'].shot, undefined);
  assert.equal(evid['evidence: a passed run leaves no screenshot'].shot, undefined);
  for (const step of ['verdict: sequence', 'verdict: csv']) {
    assert.ok(!_callsOf(step).some((c) => c.startsWith('tabs.captureVisibleTab')), step);
  }
});

test('a CSV run ends with its rows counted by verdict, in the notification and for the popup', () => {
  assert.deepEqual(titlesOf('verdict: csv').map((n) => `${n.title} | ${n.message}`), ['CSV Run complete | 0 passed · 1 failed of 1 row(s) — "VFail"']);
  const done = _callsOf('verdict: csv').find((c) => c.includes('"CSV_RUN_DONE"'));
  assert.match(done, /"tally":\{"passed":0,"failed":1,"broken":0,"stopped":0\}/);
  const stopped = _callsOf('verdict: csv row stopped').find((c) => c.includes('"CSV_RUN_DONE"'));
  assert.match(stopped, /"tally":\{"passed":1,"failed":0,"broken":0,"stopped":1\}/);
});
test('a CSV row stopped before its end is recorded as not completed', () => {
  assert.deepEqual(csvRowsSeen, [{ rowIndex: 0, completed: undefined }, { rowIndex: 1, completed: false }]);
});

test('a run\'s verdict is in its notification title, and the counts in its text', () => {
  const t = (step) => titlesOf(step).map((n) => `${n.title} | ${n.message}`);
  // VPass has no Assert: it ran to its end, and checked nothing.
  assert.deepEqual(t('verdict: passed'), ['✓ Finished · no checks — "VPass" | "VPass" finished — no Assert ran, so nothing was checked']);
  assert.deepEqual(t('verdict: failed'), ['✗ Failed — "VFail" | "VFail" finished — 1 check failed']);
  assert.deepEqual(t('verdict: broken'), ['⚠ Test broken — "VBroken" | "VBroken" finished — 1 check failed · 1 step broken']);
  assert.deepEqual(t('verdict: stopped'), ['⏹ Stopped — "VStop" | "VStop" stopped before its end']);
  assert.deepEqual(t('verdict: three loops, the second fails'), ['✗ Failed — "VLoop" | "VLoop" finished (3 loops) — 1 check failed']);
  assert.deepEqual(t('verdict: resumed'), ['✗ Failed — "VFail" | "VFail" resumed & finished — 1 check failed']);
  assert.deepEqual(t('verdict: sequence'), ['✗ Failed — sequence of 2 | 2 scenario(s) done — 1 check failed']);
});
test('a run that did not reach its end is never Passed', () => {
  assert.equal(ended['verdict: stopped'].lastRun.verdict.status, 'stopped');
  assert.equal(ended['verdict: stopped'].lastRun.completed, false);
});
test('the badge shows a failed, broken or stopped run until the next one; a passed run leaves none', () => {
  assert.equal(ended['verdict: failed'].badge, '✗');
  assert.equal(ended['verdict: passed'].badge, '');
  assert.equal(ended['verdict: broken'].badge, '!');
  assert.equal(ended['verdict: stopped'].badge, '■');
  assert.equal(ended['verdict: sequence'].badge, '✗');
});
test('Play and Resume keep their last run; a Sequence or a CSV run does not', () => {
  const lr = ended['verdict: failed'].lastRun;
  assert.deepEqual(Object.keys(lr).sort(), ['actions', 'completed', 'endedAt', 'failures', 'loops', 'scenarioId', 'scenarioName', 'startedAt', 'verdict']);
  assert.deepEqual({ ...lr, startedAt: 0, endedAt: 0, failures: lr.failures.map((f) => ({ ...f, at: 0 })) }, {
    scenarioId: 'vFail', scenarioName: 'VFail', startedAt: 0, endedAt: 0, loops: 1, completed: true,
    verdict: { status: 'failed', asserts: 1, broken: 0, checks: 1 },
    failures: [{ index: 2, type: 'assert', label: '', reason: 'Expected element to exist', kind: 'assert', expected: '',
      url: 'https://example.com/start', at: 0, loop: 1, trace: [0, 1] }],
    actions: JSON.parse(JSON.stringify(fake.data.local.scenarios.vFail.actions)), // as storage keeps them
  });
  assert.ok(lr.endedAt >= lr.startedAt);
  const loop = ended['verdict: three loops, the second fails'].lastRun;
  assert.deepEqual([loop.loops, loop.failures.length, loop.verdict.status], [3, 1, 'failed']);
  assert.equal(ended['verdict: resumed'].lastRun.resumed, true);
  // The Asserts before the checkpoint ran in the run that was cut off: a resumed run counts none.
  assert.equal('checks' in ended['verdict: resumed'].lastRun.verdict, false);
  assert.deepEqual(ended['verdict: sequence'].lastRun, SENTINEL);
  assert.deepEqual(ended['verdict: csv'].lastRun, SENTINEL);
});

// ── 🩹 locator notes ────────────────────────────────────────────────────────
// A step whose other locators do not agree on its element comes back with a
// `locator` note (content.js _locatorNote); a Play or Resume keeps one note a
// step in lastRun.notes, for the Last run card. A Sequence or a CSV run keeps none.
const NOTE = { kind: 'fragile', used: { label: { tag: 'button', name: 'Go', id: '' }, by: ['text'], selectors: { css: '#go2' } }, missed: ['id', 'css'] };
const notesOf = {};
const notesEnd = (step) => () => { notesOf[step] = JSON.parse(JSON.stringify(fake.data.local.lastRun ?? null)); };
Object.assign(fake.data.local.scenarios, {
  nInner: { name: 'NInner', actions: [hover('#nIn')] },
  nNotes: { name: 'NNotes', actions: [
    hover('#nA', { label: 'A' }),
    hover('#nFail'),
    assertOf('#nCheck', 'elementVisible'),
    { type: 'condition', conditionType: 'elementExists', selector: '#nCond', skipCount: 1 },
    hover('#nB'),
    { type: 'switch', switchVar: '', cases: [{ value: '__default__', scenarioId: 'nInner', scenarioName: 'NInner' }] },
  ] },
});
const noteReplies = () => {
  page['#nA'] = { locator: NOTE };
  page['#nFail'] = { failed: true, error: 'Element not found', locator: NOTE };
  page['#nB'] = {};
  page['#nIn'] = { locator: NOTE };
  conditions['#nCheck'] = { result: true, locator: NOTE };
  conditions['#nCond'] = { result: true, locator: NOTE };
  choices = ['skip', 'skip'];
};
await run('notes: a Play keeps one note a step', () => startPlayback('nNotes', 2), { setup: noteReplies, teardown: notesEnd('notes: a Play keeps one note a step') });
await run('notes: a Sequence keeps none', () => startSequence([{ id: 'nNotes', delay: 0 }]), {
  setup: () => { noteReplies(); fake.data.local.lastRun = SENTINEL; },
  teardown: notesEnd('notes: a Sequence keeps none'),
});

test('a Play keeps one 🩹 note a step, from actions, Asserts and Conditions, none for a failed step', () => {
  const { notes } = notesOf['notes: a Play keeps one note a step'];
  assert.deepEqual(notes.map((n) => [n.index, n.type, n.scenarioId ?? null]),
    [[1, 'hover', null], [3, 'assert', null], [4, 'condition', null], [1, 'hover', 'nInner']]);
  assert.equal(notes[0].label, 'A');
  assert.deepEqual(notes[0].locator, NOTE);
});
// ── 📈 run history ──────────────────────────────────────────────────────────
// Every run that ends adds an entry to its scenario's runHistory (shared/run-history.js).
test('a Play, a Resume, each scenario of a Sequence and a CSV run each add to their scenario\'s history', () => {
  const h = fake.data.local.runHistory;
  const of = (id) => (h[id] || []).map((e) => `${e.how} ${e.status}${e.rows ? ` ${e.rows.failed}/${e.rows.passed}` : ''}`);
  assert.deepEqual(of('vFail').slice(0, 4), ['play failed', 'resume failed', 'sequence failed', 'csv failed 1/0']);
  assert.deepEqual(of('vPass').slice(0, 2), ['play passed', 'sequence passed']);
  assert.deepEqual(of('vStop')[0], 'play stopped');
  assert.equal(of('vLoop')[0], 'play failed', 'three loops are one run');
  const first = h.vFail[0];
  assert.deepEqual({ ...first.first, reason: undefined }, { index: 2, kind: 'assert', label: 'assert', reason: undefined });
  assert.equal(typeof first.fp, 'string');
  assert.ok(first.endedAt >= first.startedAt);
  assert.equal(h.vFail.find((e) => e.how === 'csv').first.row, 1);
});

test('a Sequence keeps no notes (it has no Last run card)', () => {
  assert.deepEqual(notesOf['notes: a Sequence keeps none'], SENTINEL);
});

// ── 🎯 Pick it on a failed step's prompt ─────────────────────────────────────
// The prompt answers "pick"; the page is asked to pick (START_PICK_MODE forRun) and
// picks #picked in frame 0; the prompt then answers Save & go on (or This run only):
// the step is played again on #picked, and saved or not.
const { canPick, runPicked } = await import('../bg/playback/run-pick.js');
const pickedOf = {};
Object.assign(fake.data.local.scenarios, {
  pkSave: { name: 'PkSave', actions: [{ type: 'click', selector: '#pkGone', selectors: { css: '#pkGone' }, label: 'Go', selectorType: 'css' }, hover('#pkNext')] },
  pkOnce: { name: 'PkOnce', actions: [{ type: 'click', selector: '#pkGone', selectors: { css: '#pkGone' }, label: 'Go' }, hover('#pkNext')] },
});
const pickSetup = (answer) => () => {
  page['#pkGone'] = { failed: true, error: 'Element not found' };
  const prompts = [];
  promptHook = (msg) => prompts.push({ canPick: msg.canPick, confirm: msg.confirmPick || null });
  pickedOf.prompts = prompts;
  choices = ['pick', answer];
  pickHook = (msg) => { pickedOf.pickMsg = msg; setTimeout(() => runPicked({ selectors: { css: '#picked', text: 'Go!' }, label: { tag: 'button', name: 'Go!' } }, 0), 10); };
};
const pickEnd = (step) => () => {
  pickedOf[step] = { stored: JSON.parse(JSON.stringify(fake.data.local.scenarios[step === 'pick: save' ? 'pkSave' : 'pkOnce'].actions[0])),
    lastRun: JSON.parse(JSON.stringify(fake.data.local.lastRun)), prompts: pickedOf.prompts, pickMsg: pickedOf.pickMsg };
};
await run('pick: save', () => startPlayback('pkSave'), { setup: pickSetup('pickSave'), teardown: pickEnd('pick: save') });
await run('pick: this run only', () => startPlayback('pkOnce'), { setup: pickSetup('pickOnce'), teardown: pickEnd('pick: this run only') });

test('🎯 a failed step with an element offers Pick it; a picked one is confirmed by its name', () => {
  const { prompts, pickMsg } = pickedOf['pick: save'];
  assert.equal(prompts[0].canPick, true);
  assert.deepEqual(prompts[1].confirm, { picked: 'button “Go!”', canSave: true, note: '' });
  assert.equal(pickMsg.forRun, true);
  assert.match(pickMsg.label, /action 1 should use/);
});
test('🎯 Save & go on: the step keeps the picked locators (its selector type dropped) and the run passes', () => {
  const { stored, lastRun } = pickedOf['pick: save'];
  assert.deepEqual(stored, { type: 'click', selector: '#picked', selectors: { css: '#picked', text: 'Go!' }, label: 'Go' });
  assert.equal(lastRun.verdict.status, 'passed');
  assert.deepEqual(lastRun.picks, [{ index: 1, type: 'click', label: 'Go', picked: 'button “Go!”', saved: true }]);
});
test('🎯 This run only: the run goes on, the scenario keeps its step', () => {
  const { stored, lastRun } = pickedOf['pick: this run only'];
  assert.equal(stored.selector, '#pkGone');
  assert.equal(lastRun.verdict.status, 'passed');
  assert.equal(lastRun.picks[0].saved, false);
});
test('🎯 Pick it: steps of one element only — not a Drag & drop, a Child Condition, a step with no element', () => {
  assert.equal(canPick({ type: 'click', selector: '#a' }), true);
  assert.equal(canPick({ type: 'screenshot_tovar', target: 'element', selector: '#a' }), true);
  assert.equal(canPick({ type: 'screenshot_tovar', target: 'page' }), false);
  assert.equal(canPick({ type: 'dragdrop', selector: '#a', targetSelector: '#b' }), false);
  assert.equal(canPick({ type: 'click', selector: '#list', conditions: { textContains: 'John' } }), false);
  assert.equal(canPick({ type: 'navigate', url: 'x' }), false);
  assert.equal(canPick({ type: 'assert', selector: '#a' }), false);
});

// ── 📱 Run as ───────────────────────────────────────────────────────────────
// A scenario with runAs: the run attaches once, sets the device and the network,
// plays (a Script step uses that session and leaves it attached), then detaches.
Object.assign(fake.data.local.scenarios, {
  raPhone: { name: 'RaPhone', runAs: { device: 'iphone14', network: 'slow3g' }, actions: [{ type: 'script', code: '1' }, hover('#raAfter')] },
});
const raLog = {};
await run('run as: a phone on Slow 3G', () => startPlayback('raPhone'), {
  setup: () => { raLog.mark = fake.log.length; },
  teardown: () => { raLog.calls = fake.log.slice(raLog.mark).filter((l) => l.startsWith('debugger.')).map((l) => l.replace(/ \[\{"tabId":1\}/, ' [').slice(0, 90)); raLog.lastRun = JSON.parse(JSON.stringify(fake.data.local.lastRun)); },
});
test('📱 Run as: attached once for the run, device and network set, a Script step keeps the session, detached at the end', () => {
  const c = raLog.calls;
  const at = (s) => c.findIndex((l) => l.includes(s));
  assert.ok(at('debugger.attach') >= 0 && at('Emulation.setDeviceMetricsOverride') > at('debugger.attach'), c.join('\n'));
  assert.ok(at('"width":390') > 0 && at('Network.emulateNetworkConditions') > 0 && at('"latency":2000') > 0, c.join('\n'));
  const script = at('Runtime.evaluate');
  const detaches = c.map((l, i) => (l.startsWith('debugger.detach') ? i : -1)).filter((i) => i >= 0);
  assert.ok(script > at('Network.emulateNetworkConditions'), 'the Script runs after the device is set');
  assert.ok(detaches.length && detaches.every((i) => i < at('debugger.attach') || i > script), 'nothing detaches between the device and the Script');
  assert.deepEqual(raLog.lastRun.runAs, { device: 'iphone14', network: 'slow3g' });
});
test('📱 runAsOf / runAsText: known keys only', async () => {
  const { runAsOf, runAsText } = await import('../shared/run-as.js');
  assert.equal(runAsOf({ device: 'nope', network: '' }), null);
  assert.deepEqual(runAsOf({ device: 'pixel7', network: 'zzz' }), { device: 'pixel7' });
  assert.equal(runAsText({ device: 'iphone14', network: 'slow3g' }), '📱 iPhone 14 · Slow 3G');
  assert.equal(runAsText({ network: 'offline' }), 'Offline');
  assert.equal(runAsText(null), '');
});

// ── ↗ Switch tab ─────────────────────────────────────────────────────────────
// #opener opens tab 3 (tabs.onCreated, opener 1); ↗ new plays on there; ↩ back
// closes it and plays on in tab 1. A page that closes its own tab (#closer) sends
// the run back by itself, and the ↩ step after it does nothing.
const tabHits = {};
const tabPage = (step) => () => {
  const hits = tabHits[step] = [];
  tabHits[`${step} mark`] = fake.log.length;
  const hit = (sel) => (msg, tabId) => { hits.push(`${sel}@${tabId}`); return {}; };
  for (const sel of ['#child', '#home']) page[sel] = hit(sel);
  page['#opener'] = (msg, tabId) => {
    hits.push(`#opener@${tabId}`);
    tabs.push({ id: 3, windowId: 1, active: false, url: 'https://example.com/child', title: 'Child', status: 'complete' });
    fake.events['tabs.onCreated'].forEach((fn) => fn({ id: 3, openerTabId: tabId }));
    return {};
  };
  page['#closer'] = (msg, tabId) => {
    hits.push(`#closer@${tabId}`);
    setTimeout(() => fake.events['tabs.onRemoved'].forEach((fn) => fn(3, {})), 5);
    return {};
  };
  choices = ['skip'];
};
const tabEnd = (step) => () => {
  const log = fake.log.slice(tabHits[`${step} mark`]);
  tabHits[step] = { hits: tabHits[step], failed: JSON.parse(JSON.stringify(fake.data.local.lastRun?.failures || [])),
    removed: log.filter((l) => l.startsWith('tabs.remove ')), active: log.filter((l) => l.startsWith('tabs.update') && l.includes('"active":true')) };
};
const sw = (tabTarget, extra) => ({ type: 'switchTab', tabTarget, ...extra });
Object.assign(fake.data.local.scenarios, {
  stNew: { name: 'StNew', actions: [{ type: 'click', selector: '#opener' }, sw('new'), hover('#child'), sw('back', { closeTab: true }), hover('#home')] },
  stNone: { name: 'StNone', actions: [sw('new', { timeout: 500 }), hover('#home')] },
  stClosed: { name: 'StClosed', actions: [{ type: 'click', selector: '#opener' }, sw('new'), { type: 'click', selector: '#closer', delay: 50 }, sw('back', { closeTab: true }), hover('#home')] },
});
for (const [step, id] of [['tab: new, then back', 'stNew'], ['tab: none opens', 'stNone'], ['tab: the page closes it', 'stClosed']]) {
  await run(step, () => startPlayback(id), { setup: tabPage(step), teardown: () => { tabEnd(step)(); tabs.splice(0, tabs.length, ...START_TABS()); } });
}
test('↗ a new tab the page opened: the run plays on there, then ↩ closes it and plays on where it was', () => {
  const t = tabHits['tab: new, then back'];
  assert.deepEqual(t.hits, ['#opener@1', '#child@3', '#home@1']);
  assert.deepEqual(t.failed, []);
  assert.equal(t.removed.length, 1);
  assert.match(t.removed[0], /^tabs\.remove \[3/);
  assert.ok(t.active.some((l) => l.includes('[3,')) && t.active.some((l) => l.includes('[1,')), t.active.join('\n'));
});
test('↗ no tab opened within the time: the step fails, and Skip goes on in the same tab', () => {
  const t = tabHits['tab: none opens'];
  assert.match(t.failed[0]?.reason || '', /No new tab opened by this one within 0\.5 s/);
  assert.deepEqual(t.hits, ['#home@1']);
});
test('↗ a tab the page closes itself: the run goes back by itself, and the ↩ after it does nothing', () => {
  const t = tabHits['tab: the page closes it'];
  assert.deepEqual(t.hits, ['#opener@1', '#closer@3', '#home@1']);
  assert.deepEqual(t.failed, []);
  assert.equal(t.removed.length, 0);
});

// ── ▶ part of a scenario (PLAY_RANGE) ───────────────────────────────────────
// The popup's row numbers play #from…#to on the active tab; `prelude` plays the
// steps that set variables first. Kept as the Last run with `part`, never in the history.
const partHits = {};
const partEnd = (step) => () => { partHits[step].lastRun = JSON.parse(JSON.stringify(fake.data.local.lastRun ?? null)); };
const partPage = (step) => () => {
  const hits = partHits[step] = { order: [], history: (fake.data.local.runHistory?.pRange || []).length };
  for (const sel of ['#p1', '#p2', '#p3', '#p5', '#A', '#B', '#C', '#D', '#E']) page[sel] = () => { hits.order.push(sel); return {}; };
  page['#p4'] = (msg) => { hits.order.push(`#p4=${msg.action.value}`); return {}; };
  page['#got'] = () => { hits.order.push('#got'); return { value: 'X-9' }; };
};
Object.assign(fake.data.local.scenarios, {
  pRange: { name: 'PRange', actions: [
    hover('#p1'), { type: 'readdom', selector: '#got', varName: 'got' }, hover('#p3'),
    { type: 'input', selector: '#p4', value: '${got}' }, hover('#p5'),
  ] },
});
await run('part: #3–#4', () => startPlayRange('pRange', 3, 4), { setup: partPage('part: #3–#4'), teardown: partEnd('part: #3–#4') });
await run('part: #4 after the Read DOM it needs', () => startPlayRange('pRange', 4, 4, [1, 0, 9, 3]), { setup: partPage('part: #4 after the Read DOM it needs'), teardown: partEnd('part: #4 after the Read DOM it needs') });
await run('part: inside a Switch block case', () => startPlayRange('sBlocks', 3, 6), { setup: partPage('part: inside a Switch block case'), teardown: partEnd('part: inside a Switch block case') });

test('▶ a part plays only its steps, on the active tab, and is kept as the Last run with `part`', () => {
  const p = partHits['part: #3–#4'];
  assert.deepEqual(p.order, ['#p3', '#p4=${got}']);
  assert.deepEqual(p.lastRun.part, { from: 3, to: 4 });
  assert.equal(p.lastRun.scenarioId, 'pRange');
});
test('▶ a part never goes into the run history', () => {
  assert.equal((fake.data.local.runHistory?.pRange || []).length, 0);
});
test('▶ the prelude plays only the steps before the part, once each, in order', () => {
  assert.deepEqual(partHits['part: #4 after the Read DOM it needs'].order, ['#p1', '#got', '#p4=X-9']);
});
test('▶ a part starting inside a Switch block case finishes that case, then goes on after the block', () => {
  // a = 1: case "1" is #2–#3; from #3 that is #B, then the block is left for #6 (#E).
  assert.deepEqual(partHits['part: inside a Switch block case'].order, ['#B', '#E']);
});

// ── ⏸ pause before a step (bg/playback/breakpoints.js) ──────────────────────
// The popup's row-number menu keeps pauses in storage.local.breakpoints
// ({ scenarioId: [0-based index, …] }). Play, Resume and a part wait before such
// a step for ▶ Go on (RUN_GO_ON), ⤼ Step (RUN_STEP: one step, then wait again) or
// ■ Stop — and stay one run. A sequence, a CSV run and a scheduled run never wait.
const bpHits = {};
const setBreaks = (all) => new Promise((r) => chrome.storage.local.set({ breakpoints: all }, r));
const POPUP_SENDER = { url: 'chrome-extension://testextensionid/popup.html' };
const OTHER_PAGE = { tab: { id: 2 }, url: 'https://example.com/other' };
const bpPage = (step) => {
  const hits = bpHits[step] = { order: [], pauses: [], history: (fake.data.local.runHistory?.bp || []).length };
  for (const sel of ['#b1', '#b2', '#b3', '#b4', '#b5', '#n1', '#n2', '#n3']) page[sel] = () => { hits.order.push(sel); return {}; };
  return hits;
};
// Answers the pauses in turn: each time the run waits, notes before which step,
// what has played and the checkpoint, then sends the next answer. None left: noted only.
const answerPauses = (hits, answers) => {
  let ticks = 0;
  const tick = () => {
    if (++ticks > 120) return;
    if (state.playback.halted) {
      hits.pauses.push({
        before: state.playback.actionIndex + 1, scenario: state.playback.scenarioName,
        played: hits.order.join(' '), checkpoint: fake.data.local.playbackCheckpoint?.actionIndex ?? null,
      });
      // Another tab's page cannot make it go on (the run panel's buttons are on the run's tab).
      if (hits.pauses.length === 1) playbackHandlers.RUN_GO_ON({}, OTHER_PAGE, (r) => { hits.otherTab = r; });
      let a = answers.shift();
      if (typeof a === 'function') a = a(); // something done while it waits, then the answer
      if (!a) return;
      if (a === 'go') playbackHandlers.RUN_GO_ON({}, POPUP_SENDER, () => {});
      else if (a === 'step') playbackHandlers.RUN_STEP({}, POPUP_SENDER, () => {});
      else playbackHandlers.STOP_RUN({}, { tab: { id: 1 }, url: 'https://example.com/start' }, () => {});
    }
    setTimeout(tick, 1_000);
  };
  setTimeout(tick, 1_000);
};
const bpRun = (step, breaks, answers, start) => async () => {
  await setBreaks(breaks);
  const hits = bpPage(step);
  answerPauses(hits, answers);
  await start();
  hits.lastRun = JSON.parse(JSON.stringify(fake.data.local.lastRun ?? null));
  hits.historyAfter = (fake.data.local.runHistory?.bp || []).length;
  return hits;
};
Object.assign(fake.data.local.scenarios, {
  bp: { name: 'Bp', actions: [hover('#b1'), hover('#b2'), hover('#b3'), hover('#b4'), hover('#b5')] },
  bpFail: { name: 'BpFail', actions: [hover('#b1'), { type: 'click', selector: '#bfail' }, hover('#b3')] },
  bpDis: { name: 'BpDis', actions: [hover('#b1'), hover('#b2', { disabled: true }), hover('#b3')] },
  bpOuter: { name: 'BpOuter', actions: [
    hover('#b1'), { type: 'switch', switchVar: '', cases: [{ value: '__default__', scenarioId: 'bpInner', scenarioName: 'BpInner' }] }, hover('#b5'),
  ] },
  bpInner: { name: 'BpInner', actions: [hover('#n1'), hover('#n2'), hover('#n3')] },
  bpEdit: { name: 'BpEdit', actions: [hover('#b1'), hover('#b2'), hover('#b3'), hover('#b4')] },
  bpGrow: { name: 'BpGrow', actions: [hover('#b1'), hover('#b2'), hover('#b3'), hover('#b4')] },
  bpDrag: { name: 'BpDrag', actions: [hover('#b1'), hover('#b2'), hover('#b3'), hover('#b4')] },
});
await run('pause: before #3, Step, Go on', bpRun('pause: before #3, Step, Go on', { bp: [2] }, ['step', 'go'], () => startPlayback('bp')));
await run('pause: ■ Stop on the page while paused', bpRun('pause: ■ Stop on the page while paused', { bp: [1] }, ['stop'], () => startPlayback('bp')));
await run('pause: Retry plays the step again without pausing', bpRun('pause: Retry plays the step again without pausing', { bpFail: [1] }, ['go'], () => {
  page['#bfail'] = [{ failed: true, error: 'Nope' }, {}];
  choices = ['retry'];
  return startPlayback('bpFail');
}));
await run('pause: Step over a step switched off', bpRun('pause: Step over a step switched off', { bpDis: [0, 1] }, ['step', 'go'], () => startPlayback('bpDis')));
await run('pause: in another scenario a Switch plays, at its number', bpRun('pause: in another scenario a Switch plays, at its number', { bpInner: [1] }, ['go'], () => startPlayback('bpOuter')));
await run('pause: Resume waits at the step it resumes from', bpRun('pause: Resume waits at the step it resumes from', { bp: [2] }, ['go'], () => startPlaybackFromCheckpoint('bp', 2, 1)));
await run('pause: a part waits too', bpRun('pause: a part waits too', { bp: [2] }, ['go'], () => startPlayRange('bp', 2, 4)));
// While it waits, #3 is edited in the popup: ▶ Go on plays it edited. A step added
// meanwhile: the run plays the steps as they were, and says so.
const editSaved = (id, change) => () => { change(fake.data.local.scenarios[id].actions); return 'go'; };
await run('pause: a step edited while paused plays edited', bpRun('pause: a step edited while paused plays edited', { bpEdit: [2] },
  [editSaved('bpEdit', (a) => { a[2] = hover('#n3'); })], () => startPlayback('bpEdit')));
await run('pause: steps added while paused: played as they were', bpRun('pause: steps added while paused: played as they were', { bpGrow: [2] },
  [editSaved('bpGrow', (a) => { a.splice(2, 1, hover('#n2'), hover('#n3')); })], () => startPlayback('bpGrow')));
await run('pause: never in a sequence', bpRun('pause: never in a sequence', { bp: [0, 2] }, [], () => startSequence([{ id: 'bp', delay: 0 }])));
await run('pause: never in a CSV run', bpRun('pause: never in a CSV run', { bp: [0, 2] }, [], () => startCsvPlayback('bp', [{ user: 'a' }], 0)));
await run('pause: never in a scheduled run', bpRun('pause: never in a scheduled run', { bp: [0, 2] }, [], () => startPlayback('bp', 1, 0, null, 'schedule')));
// ⏸ Pause (RUN_PAUSE: the run panel's, Now Playing's) clicked while #2 plays — from
// another tab's page first, then twice from the popup.
const PAUSE_STEP = 'pause: ⏸ Pause while a step plays';
const PAUSE_SEQ = 'pause: ⏸ Pause is not taken in a sequence';
const pauseOn = (step, sel) => {
  const hits = bpHits[step];
  page[sel] = () => {
    hits.order.push(sel);
    playbackHandlers.RUN_PAUSE({}, OTHER_PAGE, (r) => { hits.otherPause = r; });
    playbackHandlers.RUN_PAUSE({}, POPUP_SENDER, (r) => { hits.pause = { ...r, pausing: !!state.playback.pausing }; });
    playbackHandlers.RUN_PAUSE({}, POPUP_SENDER, (r) => { hits.again = r; });
    return {};
  };
};
await run(PAUSE_STEP, bpRun(PAUSE_STEP, {}, ['go'], () => { pauseOn(PAUSE_STEP, '#b2'); return startPlayback('bp'); }));
await run(PAUSE_SEQ, bpRun(PAUSE_SEQ, {}, [], () => { pauseOn(PAUSE_SEQ, '#b2'); return startSequence([{ id: 'bp', delay: 0 }]); }));
// Last, so the steps above keep their times in the golden. A step dragged while it waits (as many steps as before, in another order): played as they were.
await run('pause: a step dragged while paused: played as they were', bpRun('pause: a step dragged while paused: played as they were', { bpDrag: [2] },
  [editSaved('bpDrag', (a) => { a.unshift(a.pop()); })], () => startPlayback('bpDrag')));
await setBreaks({});

const ALL_BP = '#b1 #b2 #b3 #b4 #b5';
test('⏸ Play waits before the step, ⤼ Step plays one and waits again, ▶ Go on plays to the end — one run', () => {
  const h = bpHits['pause: before #3, Step, Go on'];
  assert.deepEqual(h.pauses.map((p) => [p.before, p.played]), [[3, '#b1 #b2'], [4, '#b1 #b2 #b3']]);
  assert.equal(h.order.join(' '), ALL_BP);
  assert.equal(h.lastRun.completed, true);
  assert.equal(h.lastRun.verdict.status, 'passed');
  assert.equal(h.historyAfter - h.history, 1);
});
test('⏸ ▶ Go on from the page of another tab is not taken: the run still waits', () => {
  const h = bpHits['pause: before #3, Step, Go on'];
  assert.deepEqual(h.otherTab, { ok: false });
  assert.equal(h.pauses[1].played, '#b1 #b2 #b3', 'it went on only with the ⤼ Step from the popup');
});
test('⏸ while paused, the checkpoint is the step before: a Resume starts at the paused step', () => {
  assert.equal(bpHits['pause: before #3, Step, Go on'].pauses[0].checkpoint, 1);
});
test('⏸ ■ Stop on the page while paused ends the run there', () => {
  const h = bpHits['pause: ■ Stop on the page while paused'];
  assert.deepEqual(h.pauses.map((p) => p.before), [2]);
  assert.equal(h.order.join(' '), '#b1');
  assert.equal(h.lastRun.completed, false);
});
test('⏸ a failed step Retried is played again at once, not paused at again', () => {
  const h = bpHits['pause: Retry plays the step again without pausing'];
  assert.deepEqual(h.pauses.map((p) => p.before), [2]);
  assert.equal(h.order.join(' '), '#b1 #b3');
  assert.equal(h.lastRun.completed, true);
});
test('⏸ a step switched off never pauses; ⤼ Step goes over it to the next one', () => {
  const h = bpHits['pause: Step over a step switched off'];
  assert.deepEqual(h.pauses.map((p) => p.before), [1, 3]);
  assert.equal(h.order.join(' '), '#b1 #b3');
});
test('⏸ a pause in another scenario a Switch plays waits at that scenario\'s number', () => {
  const h = bpHits['pause: in another scenario a Switch plays, at its number'];
  assert.deepEqual(h.pauses.map((p) => [p.before, p.played]), [[2, '#b1 #n1']]);
  assert.equal(h.order.join(' '), '#b1 #n1 #n2 #n3 #b5');
});
test('⏸ Resume and a part wait at their pauses too', () => {
  assert.deepEqual(bpHits['pause: Resume waits at the step it resumes from'].pauses.map((p) => [p.before, p.played]), [[3, '']]);
  assert.equal(bpHits['pause: Resume waits at the step it resumes from'].order.join(' '), '#b3 #b4 #b5');
  assert.deepEqual(bpHits['pause: a part waits too'].pauses.map((p) => [p.before, p.played]), [[3, '#b2']]);
  assert.equal(bpHits['pause: a part waits too'].order.join(' '), '#b2 #b3 #b4');
});
test('⏸ a step edited while the run waits before it plays edited', () => {
  assert.equal(bpHits['pause: a step edited while paused plays edited'].order.join(' '), '#b1 #b2 #n3 #b4');
});
test('⏸ steps added while it waits: the run plays them as they were, and says so', () => {
  const step = 'pause: steps added while paused: played as they were';
  assert.equal(bpHits[step].order.join(' '), ALL_BP.replace(' #b5', ''));
  assert.equal(_countCalls(step, 'Step 3 played as it was'), 1);
});
test('⏸ a step dragged while it waits: the run plays the steps as they were, not the one now at that number', () => {
  const step = 'pause: a step dragged while paused: played as they were';
  assert.equal(bpHits[step].order.join(' '), '#b1 #b2 #b3 #b4');
  assert.equal(_countCalls(step, 'Step 3 played as it was'), 1);
});
test('⏸ Pause while a step plays: that step ends, the run waits before the next, ▶ Go on plays on — one run', () => {
  const h = bpHits[PAUSE_STEP];
  assert.deepEqual(h.pause, { ok: true, pausing: true });
  assert.deepEqual(h.again, { ok: false }, 'already pausing');
  assert.deepEqual(h.otherPause, { ok: false }, "another tab's page cannot pause it");
  assert.deepEqual(h.pauses.map((p) => [p.before, p.played]), [[3, '#b1 #b2']]);
  assert.equal(h.order.join(' '), ALL_BP);
  assert.equal(h.lastRun.completed, true);
  assert.equal(h.historyAfter - h.history, 1);
});
test('⏸ Pause in a sequence is not taken: it never waits', () => {
  const h = bpHits[PAUSE_SEQ];
  assert.deepEqual(h.pause, { ok: false, pausing: false });
  assert.deepEqual(h.pauses, []);
  assert.equal(h.order.join(' '), ALL_BP);
});
test('⏸ a sequence, a CSV run and a scheduled run never wait: nobody is there to click', () => {
  for (const step of ['pause: never in a sequence', 'pause: never in a CSV run', 'pause: never in a scheduled run']) {
    assert.deepEqual(bpHits[step].pauses, [], step);
    assert.equal(bpHits[step].order.join(' '), ALL_BP, step);
  }
});

// ── compare ─────────────────────────────────────────────────────────────────
function stringify(v, depth = 3, pad = '') {
  if (depth === 0 || v === null || typeof v !== 'object' || !Object.keys(v).length) return JSON.stringify(v);
  const inner = pad + ' ';
  if (Array.isArray(v)) return '[\n' + v.map((x) => inner + stringify(x, depth - 1, inner)).join(',\n') + '\n' + pad + ']';
  return '{\n' + Object.keys(v).map((k) => inner + JSON.stringify(k) + ': ' + stringify(v[k], depth - 1, inner)).join(',\n') + '\n' + pad + '}';
}

if (UPDATE) {
  writeFileSync(GOLDEN, stringify(transcript) + '\n');
  process.stdout.write(`wrote tests/golden/playback.json (${transcript.length} steps)
`);
} else {
  const expected = existsSync(GOLDEN) ? JSON.parse(readFileSync(GOLDEN, 'utf8')) : [];
  test('playback transcript: same steps', () => {
    assert.deepStrictEqual(transcript.map((e) => e.step), expected.map((e) => e.step));
  });
  test('playback transcript', async (t) => {
    for (let i = 0; i < Math.max(transcript.length, expected.length); i++) {
      await t.test(`${i} ${transcript[i]?.step ?? expected[i]?.step}`, () => assert.deepStrictEqual(transcript[i], expected[i]));
    }
  });
}
