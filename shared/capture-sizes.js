/**
 * capture-sizes.js — 📱 All sizes: the widths a page is captured at, the names of
 * the files, where each picture goes on the sheet that shows them side by side,
 * and the words the toast, the notification and the sheet use. The worker captures
 * and draws (bg/screenshot/sizes.js).
 *
 * The phone and tablet are Run as devices (shared/run-as.js); a desktop size has
 * `desktop: true` and gets no user agent or touch.
 *
 * Pure — no chrome.*.
 */

import { DEVICES } from './run-as.js';

export const CAPTURE_SIZES = Object.freeze([
  DEVICES.galaxyS20,
  DEVICES.iphone14,
  DEVICES.ipad,
  Object.freeze({ name: 'Desktop', width: 1280, height: 800, dpr: 1, desktop: true }),
]);

/** "360-galaxy-s20.png": the width first, so the files sort narrow to wide. */
export function sizeFileName(size) {
  const slug = String(size.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${size.width}-${slug}.png`;
}

// The sheet, in px: a margin, the space between two pictures, the band for a
// picture's two label lines above it, and the longest its sides may be.
export const SHEET = Object.freeze({ pad: 16, gap: 24, label: 40, max: 8000 });

/**
 * Where each of `pictures` ([{ width, height }], px) goes on the sheet: side by
 * side, tops aligned under the label band, all at one scale — 1, or less so that
 * neither side of the sheet is longer than `max`.
 *
 * @returns {{ width: number, height: number, scale: number, cells: {x: number, y: number, width: number, height: number}[] }}
 */
export function sheetLayout(pictures, { pad, gap, label, max } = SHEET) {
  const sumW = pictures.reduce((s, p) => s + p.width, 0);
  const maxH = Math.max(0, ...pictures.map((p) => p.height));
  const fixedW = pad * 2 + gap * Math.max(0, pictures.length - 1);
  const fixedH = pad * 2 + label;
  const scale = Math.min(1, sumW ? (max - fixedW) / sumW : 1, maxH ? (max - fixedH) / maxH : 1);
  let x = pad;
  const cells = pictures.map((p) => {
    const cell = { x: Math.round(x), y: pad + label, width: Math.round(p.width * scale), height: Math.round(p.height * scale) };
    x += p.width * scale + gap;
    return cell;
  });
  return {
    width: Math.round(pictures.length ? x - gap + pad : pad * 2),
    height: Math.round(fixedH + maxH * scale),
    scale, cells,
  };
}

/** A picture's two label lines on the sheet: "360 px", then its device, or how wide the page was. */
export function cellLabel(size, overflow) {
  return [`${size.width} px`, overflow ? `⚠ ${overflow.scrollWidth} px wide` : size.name];
}

/**
 * What the toast and the notification add after "Saved: …", for
 * `sizes` ([{ width, overflow }]): each width the page scrolls sideways at, and
 * what sticks out; or that it never does.
 */
export function sizesNote(sizes) {
  const wide = sizes.filter((s) => s.overflow);
  if (!wide.length) return `no sideways scroll at ${sizes.map((s) => s.width).join(', ')} px`;
  return wide.map((s) => {
    const { scrollWidth, culprit } = s.overflow;
    return `⚠ ${s.width} px: the page is ${scrollWidth} px wide${culprit ? ` (${culprit})` : ''}`;
  }).join('; ');
}
