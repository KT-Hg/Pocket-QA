// ⏸ The steps a run pauses before follow their steps when steps are added, removed
// or dragged (bg/playback/breakpoints.js shiftPauses; bg/handlers/actions.js calls it).
// node --test "tests/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { installChromeFake } from './helpers/chrome-fake.mjs';

installChromeFake(); // breakpoints.js reads the pauses when it loads
const { shiftPauses } = await import('../bg/playback/breakpoints.js');

test('added steps push the pauses at and after them down', () => {
  assert.deepEqual(shiftPauses([1, 3], { insertAt: 2, count: 1 }), [1, 4]);
  assert.deepEqual(shiftPauses([1, 3], { insertAt: 1, count: 3 }), [4, 6]);
  assert.deepEqual(shiftPauses([1, 3], { insertAt: 4, count: 1 }), [1, 3]); // added at the end
});

test('a removed step takes its pause along; the ones after move up', () => {
  assert.deepEqual(shiftPauses([1, 3, 5], { removeAt: 3 }), [1, 4]);
  assert.deepEqual(shiftPauses([1, 3, 5], { removeAt: 0 }), [0, 2, 4]);
});

test('a dragged step keeps its pause where it lands (newOrder: new place → old index)', () => {
  // #2 dragged to the end of four: [0, 2, 3, 1].
  assert.deepEqual(shiftPauses([1, 2], { newOrder: [0, 2, 3, 1] }), [1, 3]);
  assert.deepEqual(shiftPauses([0], { newOrder: [3, 0, 1, 2] }), [1]);
});
