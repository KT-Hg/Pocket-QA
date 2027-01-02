/**
 * ui/run-values-list.js — the variable values one run used, as a list: under its row
 * of the popup's All runs and of the dashboard's Runs page. Styles: css/run-values.css.
 *
 * Built with textContent throughout: a value can be text read from any page.
 */

import { NO_VALUES, csvValuesNote, readRunValues, valueLine } from '../run-values.js';
import { verdictLabel } from '../verdict.js';

function _el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** One record's variables: name, value, the steps it was used at. */
function _list(record, nameOf) {
  const list = _el('ul', 'rv-list');
  for (const v of record.vars) {
    const { name, value, steps } = valueLine(v, nameOf);
    const li = _el('li');
    li.append(_el('span', 'rv-name', name), _el('span', 'rv-value', value));
    if (steps) li.append(_el('span', 'rv-steps', steps));
    list.append(li);
  }
  if (record.dropped) list.append(_el('li', 'rv-note', `${record.dropped} more not kept: the values were too long together.`));
  return list;
}

/**
 * Fill `box` with the values of the run of `scenarioId` started at `startedAt`; for a
 * CSV run (`rows`: its tally) row by row, saying which rows are left. `nameOf(id)`: a
 * scenario's name.
 */
export async function showRunValues(box, { scenarioId, startedAt, rows = null, nameOf }) {
  let records;
  try {
    records = await readRunValues(scenarioId, startedAt);
  } catch (e) {
    box.replaceChildren(_el('p', 'rv-note', `Could not read the values: ${e?.message || e}`));
    return;
  }
  if (!records.length) { box.replaceChildren(_el('p', 'rv-note', NO_VALUES)); return; }
  if (!rows) { box.replaceChildren(...records.map((r) => _list(r, nameOf))); return; }
  box.replaceChildren(
    _el('p', 'rv-note', csvValuesNote(records, rows)),
    ...records.flatMap((r) => [_el('p', `rv-row rv-${r.status}`, `Row ${r.row} · ${verdictLabel(r.status)}`), _list(r, nameOf)]),
  );
}
