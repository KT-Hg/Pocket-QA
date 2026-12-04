// 📱 All sizes (shared/capture-sizes.js): the sizes, file names, the sheet's layout and its words.
// node --test "tests/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAPTURE_SIZES, SHEET, cellLabel, sheetLayout, sizeFileName, sizesNote } from '../shared/capture-sizes.js';

test('four sizes, narrow to wide; only the desktop one is not a device', () => {
  assert.deepEqual(CAPTURE_SIZES.map((s) => s.width), [360, 390, 820, 1280]);
  assert.deepEqual(CAPTURE_SIZES.map((s) => !!s.desktop), [false, false, false, true]);
  assert.ok(CAPTURE_SIZES.slice(0, 3).every((s) => s.ua), 'a phone or tablet has its user agent');
});

test('file names start with the width, so they sort narrow to wide', () => {
  assert.deepEqual(CAPTURE_SIZES.map(sizeFileName), ['360-galaxy-s20.png', '390-iphone-14.png', '820-ipad.png', '1280-desktop.png']);
});

test('pictures that fit are laid side by side at full size, tops aligned under the labels', () => {
  const { pad, gap, label } = SHEET;
  const l = sheetLayout([{ width: 360, height: 1400 }, { width: 390, height: 1300 }, { width: 1280, height: 900 }]);
  assert.equal(l.scale, 1);
  assert.deepEqual(l.cells, [
    { x: pad, y: pad + label, width: 360, height: 1400 },
    { x: pad + 360 + gap, y: pad + label, width: 390, height: 1300 },
    { x: pad + 360 + gap + 390 + gap, y: pad + label, width: 1280, height: 900 },
  ]);
  assert.equal(l.width, pad * 2 + 360 + 390 + 1280 + gap * 2);
  assert.equal(l.height, pad * 2 + label + 1400);
});

test('a long page or many wide pictures scale the sheet down to 8 000 px, the cells never overlapping', () => {
  for (const pictures of [
    [{ width: 360, height: 20000 }, { width: 390, height: 16000 }, { width: 820, height: 9000 }, { width: 1280, height: 5000 }],
    [{ width: 5000, height: 800 }, { width: 5000, height: 800 }],
  ]) {
    const l = sheetLayout(pictures);
    assert.ok(l.scale < 1);
    assert.ok(l.width <= SHEET.max && l.height <= SHEET.max, JSON.stringify(l));
    for (let i = 1; i < l.cells.length; i++) assert.ok(l.cells[i - 1].x + l.cells[i - 1].width <= l.cells[i].x, JSON.stringify(l.cells));
  }
});

test('no pictures: an empty sheet, not NaN', () => {
  assert.deepEqual(sheetLayout([]), { width: SHEET.pad * 2, height: SHEET.pad * 2 + SHEET.label, scale: 1, cells: [] });
});

test('the label: the width, then the device — or how wide the page was', () => {
  assert.deepEqual(cellLabel(CAPTURE_SIZES[1], null), ['390 px', 'iPhone 14']);
  assert.deepEqual(cellLabel(CAPTURE_SIZES[0], { scrollWidth: 388 }), ['360 px', '⚠ 388 px wide']);
});

test('the note: each width the page scrolls sideways at and what sticks out, or that it never does', () => {
  const at = (width, overflow = null) => ({ width, overflow });
  assert.equal(sizesNote([at(360), at(390), at(820), at(1280)]), 'no sideways scroll at 360, 390, 820, 1280 px');
  assert.equal(sizesNote([at(360, { scrollWidth: 388, culprit: 'div#wide' }), at(390), at(820, { scrollWidth: 900, culprit: '' })]),
    '⚠ 360 px: the page is 388 px wide (div#wide); ⚠ 820 px: the page is 900 px wide');
});
