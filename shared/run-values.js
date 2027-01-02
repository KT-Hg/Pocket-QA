/**
 * run-values.js — the variable values the last runs used, kept in IndexedDB for the
 * run history (shared/ui/run-values-list.js: the popup's All runs, the dashboard's Runs).
 *
 * The worker writes them when a run ends (bg/playback.js _addHistory), as
 * bg/playback/run-values.js noted them; the pages read one run's when it is opened.
 * Not in chrome.storage: its 10 MB are the scenarios' too, and every write there
 * rewrites the whole history. Nor are they in a backup file.
 *
 * A record is one play of a scenario — a run, or one row of a CSV run — under
 * [scenarioId, the run's startedAt, row], `row` 0 for a run that is not a CSV's
 * (`status`, its verdict, for one that is):
 *   { row, status?, vars: [{ name, changes: [{ step, scenarioId?, text, length? }], total }
 *                 | { name, hidden: true }], dropped? }
 *
 * Where there is no indexedDB (the worker's unit tests run on a chrome fake) every
 * call resolves to nothing.
 */

/** The records kept per scenario, the newest; and of all scenarios together. */
export const VALUES_KEEP = 20;
export const VALUES_TOTAL = 2000;

const DB_NAME = 'PocketQA_RunValues';
const STORE = 'values';

const _newestFirst = (a, b) => b[1] - a[1] || b[2] - a[2];

/**
 * The keys to delete of `keys` ([scenarioId, startedAt, row]): all but the newest
 * `keep` of each scenario and `total` overall, and those of runs no longer in
 * `history` ({ [scenarioId]: [entry, …] }) — a deleted scenario's among them. Pure.
 */
export function staleKeys(keys, history, { keep = VALUES_KEEP, total = VALUES_TOTAL } = {}) {
  const runs = new Set(Object.entries(history || {}).flatMap(([id, list]) => list.map((e) => JSON.stringify([id, e.startedAt]))));
  const perScenario = new Map();
  const stale = [];
  let kept = 0;
  for (const key of [...keys].sort(_newestFirst)) {
    const n = perScenario.get(key[0]) || 0;
    if (n >= keep || kept >= total || !runs.has(JSON.stringify([key[0], key[1]]))) { stale.push(key); continue; }
    perScenario.set(key[0], n + 1);
    kept++;
  }
  return stale;
}

let _db = null;
function _openDb() {
  if (typeof indexedDB === 'undefined') return null;
  _db ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      // Closed by the browser (its data cleared): the next call opens it again.
      req.result.onclose = () => { _db = null; };
      resolve(req.result);
    };
    req.onerror = () => { _db = null; reject(req.error); };
  });
  return _db;
}

/** Run `fn(store)` in one transaction; resolves with the result of the request it returns. */
async function _inStore(mode, fn) {
  const db = await _openDb();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Keep `records` of the run of `scenarioId` started at `startedAt`; what `history` and the limits leave out goes, in the same transaction. */
export async function saveRunValues(scenarioId, startedAt, records, history) {
  await _inStore('readwrite', (store) => {
    for (const r of records) store.put(r, [scenarioId, startedAt, r.row]);
    const keys = store.getAllKeys();
    keys.onsuccess = () => { for (const k of staleKeys(keys.result, history)) store.delete(k); };
  });
}

/** Forget every value; the runs themselves stay in the history. */
export async function clearRunValues() {
  await _inStore('readwrite', (store) => store.clear());
}

/** { records, bytes }: how many are kept, and about how much they take. */
export async function runValuesSize() {
  const all = (await _inStore('readonly', (store) => store.getAll())) || [];
  return { records: all.length, bytes: new TextEncoder().encode(JSON.stringify(all)).length };
}

/** The records kept of one run, by row; [] when there are none. */
export async function readRunValues(scenarioId, startedAt) {
  const run = [scenarioId, startedAt];
  return (await _inStore('readonly', (store) => store.getAll(IDBKeyRange.bound([...run, 0], [...run, Infinity])))) || [];
}

/** Said of a run with no record left. */
export const NO_VALUES = `No variable values kept for this run: it used none, it is from before they were kept, or they were cleared or made room for newer ones (the last ${VALUES_KEEP} of a scenario are kept, each CSV row counting as one).`;

/** Which rows of a CSV run (`tally`: how many ended how) its `records` are of. */
export function csvValuesNote(records, tally) {
  const total = Object.values(tally).reduce((a, n) => a + n, 0);
  const [first, last] = [records[0].row, records.at(-1).row];
  const which = first === last ? `row ${first}` : `rows ${first}–${last}`;
  return records.length < total ? `Values kept for ${which}, of ${total} played.` : `Values of ${which}.`;
}

/**
 * One variable of a record in words: { name, value, steps }. `value` "1042 → 1043"
 * for one that changed, `steps` the step each was first used at: "#2 → #5".
 * `nameOf(scenarioId)`: the name of another scenario a Switch went into.
 */
export function valueLine(v, nameOf = (id) => id) {
  if (v.hidden) return { name: v.name, value: '••• not kept: it may be a password', steps: '' };
  const text = (c) => {
    if (c.text === null) return '(no value)';
    if (c.text === '') return '(empty)';
    return c.length ? `${c.text}… (${c.length.toLocaleString('en-US')} characters)` : c.text;
  };
  const earlier = v.total > v.changes.length ? '… → ' : '';
  return {
    name: v.name,
    value: earlier + v.changes.map(text).join(' → '),
    steps: earlier + v.changes.map((c) => `#${c.step}${c.scenarioId ? ` in ${nameOf(c.scenarioId)}` : ''}`).join(' → '),
  };
}
