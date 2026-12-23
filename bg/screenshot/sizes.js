/**
 * screenshot/sizes.js — 📱 All sizes (TAKE_SCREENSHOT_SIZES): the page captured
 * whole at each of CAPTURE_SIZES in turn — a Full capture laid out as that device,
 * at 1x (full-page.js `device`) — into one folder, then a sheet of them side by
 * side. Each says whether the page was wider than that screen (a sideways scroll)
 * and what sticks out; the sheet frames it in red.
 *
 * Always saved to the folder, whatever the save mode: asking would be five Save As
 * dialogs. The sheet goes on to Recent captures and the clipboard (after-capture.js);
 * the four pictures do not — they would push four other captures out of the last 20.
 *
 * Not while a run plays: laying the page out as a phone would play the run's
 * steps on that layout.
 */

import { CAPTURE_SIZES, SHEET, cellLabel, sheetLayout, sizeFileName, sizesNote } from '../../shared/capture-sizes.js';
import { formatStamp } from '../../shared/time-format.js';
import { runHolds } from '../cdp/run-session.js';
import { isAnyPlaybackActive } from '../run-state.js';
import { uint8ToBase64 } from './base64.js';
import { downloadDataUrl } from './download.js';
import { buildDateFolder, safeName } from './filename.js';
import { takeFullPageScreenshot } from './full-page.js';

const RED = '#d92d20';

/**
 * @returns {Promise<object>} { success, filename (the sheet's), base64 (the sheet), sizes:
 *   [{ width, name, overflow }], note, warn } — or { error } / { cancelled }, stopping at
 *   the size that failed; what was saved before it stays.
 */
export async function takeSizeScreenshots(tabId, { prefix }) {
  if (runHolds(tabId) || isAnyPlaybackActive()) return { error: 'A run is playing — try All sizes when it ends' };
  const folder = safeName(`${prefix}_sizes_${formatStamp(new Date())}`);
  const shots = [];
  for (const size of CAPTURE_SIZES) {
    const r = await takeFullPageScreenshot(tabId, {
      saveMode: 'auto', prefix, requestedFilename: `${folder}/${sizeFileName(size)}`,
      returnBase64: true, scrollDir: 'full', device: size,
    });
    if (r.cancelled) return { cancelled: true };
    if (r.error || !r.base64) return { error: `${size.width} px: ${r.error || 'no picture'}` };
    shots.push({ size, base64: r.base64, overflow: r.overflow ?? null });
  }
  const base64 = await drawSheet(shots);
  const filename = `${folder}/sheet.png`;
  const dl = await downloadDataUrl(`data:image/png;base64,${base64}`, `screenshots/${buildDateFolder()}/${filename}`, false);
  if (dl.error) return { error: dl.error };
  const sizes = shots.map(({ size, overflow }) => ({ width: size.width, name: size.name, overflow }));
  return { success: true, filename, base64, sizes, note: sizesNote(sizes), warn: sizes.some((s) => s.overflow) };
}

/** A rectangle's outline, `t` px thick, inside x, y, w, h. */
function _frame(ctx, x, y, w, h, t) {
  ctx.fillRect(x, y, w, t);
  ctx.fillRect(x, y + h - t, w, t);
  ctx.fillRect(x, y, t, h);
  ctx.fillRect(x + w - t, y, t, h);
}

/**
 * The pictures side by side (sheetLayout), each under its label. One wider than its
 * screen: a red frame, a red line where the screen ends, a red box round what sticks out.
 */
async function drawSheet(shots) {
  const bitmaps = await Promise.all(shots.map(async (s) => createImageBitmap(await (await fetch(`data:image/png;base64,${s.base64}`)).blob())));
  const layout = sheetLayout(bitmaps.map((b) => ({ width: b.width, height: b.height })));
  const k = layout.scale;
  const canvas = new OffscreenCanvas(layout.width, layout.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f2f4f7';
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.textBaseline = 'top';
  shots.forEach((s, i) => {
    const c = layout.cells[i];
    ctx.drawImage(bitmaps[i], c.x, c.y, c.width, c.height);
    bitmaps[i].close();
    const [size, under] = cellLabel(s.size, s.overflow);
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = '#1d2330';
    ctx.fillText(size, c.x, SHEET.pad);
    ctx.font = '13px sans-serif';
    ctx.fillStyle = s.overflow ? RED : '#667085';
    ctx.fillText(under, c.x, SHEET.pad + 20);
    if (!s.overflow) return;
    _frame(ctx, c.x - 3, c.y - 3, c.width + 6, c.height + 6, 3);
    ctx.fillRect(Math.round(c.x + s.size.width * k), c.y, 2, c.height);
    const b = s.overflow.box;
    if (b) _frame(ctx, c.x + Math.round(b.x * k), c.y + Math.round(b.y * k), Math.max(6, Math.round(b.width * k)), Math.max(6, Math.round(b.height * k)), 2);
  });
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return uint8ToBase64(new Uint8Array(await blob.arrayBuffer()));
}
