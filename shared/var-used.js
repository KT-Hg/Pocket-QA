/**
 * var-used.js — the variables a scenario's steps read and write: what an export
 * declares, what a CSV run needs columns for and keeps of a row, and what a run's
 * values are noted for (bg/playback/run-values.js).
 *
 * Pure — no chrome.*.
 */

import { normalizeVarRef, selectorStrings, writtenVarNames } from './var-name.js';
import { pickStrings } from './dropdown-pick.js';
import { CHILD_COND_KEYS } from './child-cond.js';

/**
 * Variable names a scenario actually references.
 *
 * The field list must stay in step with interpolateAction() in bg/interpolate.js: a
 * field that gets variables substituted at playback but is not scanned here is
 * dropped from the export's variable list, so the generated code references an
 * identifier it never declared (ReferenceError in JS, NameError in Python).
 * conditions.* and fileNames used to be missed — a Child Condition matching on
 * `${label}` ran fine in the extension but exported a broken script.
 *
 * Variables a step *writes* (readdom / screenshot_tovar varName) count as used
 * too, so a scenario that seeds one statically keeps that seed on export.
 */
export function getUsedVarNames(actions) {
  const used = getReadVarNames(actions);
  for (const action of (actions || [])) {
    for (const vn of writtenVarNames(action)) used.add(vn);
  }
  return used;
}

/**
 * Variable names a scenario *reads* through `${…}` — getUsedVarNames without the
 * names steps write. This is what a CSV run needs columns for.
 */
export function getReadVarNames(actions) {
  const used = new Set();
  const re   = /\$\{([^}]+)\}/g;

  const FIELDS   = [
    'selector', 'value', 'url', 'code', 'expectedValue',
    'folderPath', 'fileName',
  ];

  const scan = (v) => {
    if (typeof v !== 'string') return;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(v)) !== null) used.add(m[1]);
  };

  for (const action of (actions || [])) {
    if (!action) continue;
    for (const f of FIELDS) scan(action[f]);
    // A bare Switch name reads `${name}` at run time — see normalizeVarRef.
    scan(normalizeVarRef(action.switchVar));
    // selectors.* / targetSelectors.* and attrName get variables substituted at
    // playback too (bg/interpolate.js interpolateAction).
    selectorStrings(action).forEach(scan);
    scan(action.attrName);
    if (Array.isArray(action.fileNames)) action.fileNames.forEach(scan);
    pickStrings(action).forEach(scan);
    if (action.conditions && typeof action.conditions === 'object') {
      for (const f of CHILD_COND_KEYS) scan(action.conditions[f]);
    }
  }
  return used;
}
