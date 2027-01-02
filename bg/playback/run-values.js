/**
 * playback/run-values.js — the variable values a run uses, noted step by step while
 * it plays (playActionsOnTab) and kept with its history (shared/run-values.js).
 *
 * A step's variables are those it reads, as they are when it starts, and those it
 * writes, once it has played. A value is kept short and a run's together under
 * RECORD_MAX_BYTES: a Read DOM can take in a whole page.
 *
 * A variable typed into a password field is never kept, whichever other step uses
 * it, nor one whose name says it is a secret: Save Edit drops the recorder's mark.
 */

import { parseListSpec, writtenVarNames } from '../../shared/var-name.js';
import { getReadVarNames } from '../../shared/var-used.js';

export const VALUE_MAX = 500;
export const CHANGES_MAX = 5;
export const RECORD_MAX_BYTES = 16 * 1024;

// Anywhere in the name; short ones only as a word of their own ("shipping" holds "pin").
const SECRET_PART = /passw|passcode|passphrase|secret|token|apikey|matkhau/;
const SECRET_WORDS = new Set(['pass', 'pwd', 'otp', 'pin', 'cvv', 'cvc']);

/** Whether a variable's name says its value is a secret: password, API_KEY, userPin, mật khẩu… */
export function isSecretName(name) {
  const words = String(name).normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return SECRET_PART.test(words.join('')) || words.some((w) => SECRET_WORDS.has(w));
}

/** What a run's values are noted in. */
export const newRunValues = () => ({ vars: new Map(), hidden: new Set() });

/**
 * `actions` are about to play: what any of them types into a password field is
 * hidden from the start, so a run that ends before that step keeps none of it.
 */
export function hideSecretValues(values, actions) {
  for (const name of getReadVarNames(actions.filter((a) => a?.secret).map((a) => ({ value: a.value })))) {
    values.hidden.add(name);
    values.vars.delete(name);
  }
}

// A step's variables, found once: a loop plays it again and again.
const _namesOf = new WeakMap();
function _names(action) {
  let n = _namesOf.get(action);
  if (!n) {
    n = { reads: [...getReadVarNames([action])], writes: writtenVarNames(action) };
    _namesOf.set(action, n);
  }
  return n;
}

function _note(values, name, vars, at) {
  if (values.hidden.has(name)) return;
  if (isSecretName(name)) { values.hidden.add(name); values.vars.delete(name); return; }
  const raw = Object.hasOwn(vars, name) ? String(vars[name] ?? '') : null;
  let v = values.vars.get(name);
  if (!v) values.vars.set(name, v = { last: undefined, changes: [], total: 0 });
  if (v.last === raw) return;
  v.last = raw;
  v.total++;
  v.changes.push({ ...at, text: raw === null ? null : raw.slice(0, VALUE_MAX), ...(raw?.length > VALUE_MAX ? { length: raw.length } : {}) });
  if (v.changes.length > CHANGES_MAX) v.changes.shift();
}

/**
 * Step `i` (`action` as saved) is about to play with `vars`; `scenarioId`: the other
 * scenario it is of, when a Switch went into one. Returns what to call once it has
 * played: it notes what the step wrote, and which value of a Fallback won.
 */
export function noteStepValues(values, action, i, vars, scenarioId) {
  const { reads, writes } = _names(action);
  const at = { step: i + 1, ...(scenarioId ? { scenarioId } : {}) };
  const later = [...writes];
  for (const name of reads) {
    if (Object.hasOwn(vars, name) && parseListSpec('fallback', vars[name])) later.push(name);
    else _note(values, name, vars, at);
  }
  // Still not there: the step failed, and is tried again or stopped the run.
  return () => { for (const name of later) if (Object.hasOwn(vars, name)) _note(values, name, vars, at); };
}

const _bytes = (x) => new TextEncoder().encode(JSON.stringify(x)).length;

/** The noted values as one record (shared/run-values.js) for `row`, or null when no variable was used. */
export function valuesRecord(values, row = 0) {
  const all = [
    ...[...values.vars].map(([name, { changes, total }]) => ({ name, changes, total })),
    ...[...values.hidden].map((name) => ({ name, hidden: true })),
  ];
  if (!all.length) return null;
  const vars = [];
  let bytes = 0;
  for (const v of all) {
    const size = _bytes(v);
    if (bytes + size > RECORD_MAX_BYTES) continue;
    bytes += size;
    vars.push(v);
  }
  return { row, vars, ...(vars.length < all.length ? { dropped: all.length - vars.length } : {}) };
}
