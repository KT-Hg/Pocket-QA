/**
 * screenshot/full-page.js — Full page, vertical / horizontal scroll and segment capture
 * through the debugger, tiled past the 4 000 px limit.
 *
 * _takeFullPageScreenshot runs the capture as named steps, in this order:
 *   resetZoomTo100       full / scroll captures are measured and taken at 100 %
 *   clearLeftoverTiling  undo what an interrupted capture may have left
 *   attachDebugger       (cdp.js) detach a stale session, attach
 *   prepareForCapture    let the session settle, lay the page out at a size (📱 All sizes),
 *                        hide the scrollbar and our overlays, pin sticky elements in
 *                        the flow, load lazy images and frames, keep an open modal
 *                        in the picture (a Full capture: with all it scrolls)
 *   measureViewport      (cdp.js) the real viewport and page size
 *   captureOnce          regions within the limit and with no frame in them: one CDP shot
 *   captureTiles         larger ones, or ones with a frame (a YouTube embed): tile by tile …
 *   stitchBands          … stitched in 4 000 px bands
 *   restoreAfterCapture  give the page back and detach
 *   restoreAfterError    the same from the catch, when anything above threw
 */

import { markSessionClosed } from '../cdp/session.js';
import { tabMsg } from '../tabs.js';
import { uint8ToBase64 } from './base64.js';
import { CaptureCancelled, cancelledCaptures } from './cancel.js';
import { attachDebugger, cdpRaf, measureViewport, DETACH_SETTLE_MS, RAF_TIMEOUT_MS, TILE_SETTLE_MS } from './cdp.js';
import { applyDevice, detachUnlessHeld } from '../cdp/run-session.js';
import { openCropUI } from './crop.js';
import { downloadDataUrl } from './download.js';
import { buildDateFolder, buildScreenshotFilename, typeTagEnabled } from './filename.js';
import {
  CDP_FRAME_RECTS, CDP_HIDE_EXT_OVERLAYS, CDP_HIDE_SCROLLBAR, CDP_OVERFLOW, CDP_PIN_STICKY, CDP_RESTORE_LAZY, CDP_RESTORE_MODAL, CDP_SHOW_EXT_OVERLAYS,
  CDP_SHOW_FIXED, CDP_SHOW_SCROLLBAR, CDP_UNPIN_STICKY, cdpEval, cdpLayOutModal, cdpLoadLazy, cdpShiftPage, cdpValue, restorePageDom, scriptingExec,
} from './page-scripts.js';
import { queueScreenshot } from './queue.js';
import { applyWatermark } from './watermark.js';

// Zoom reset: poll this often, this many times, then let the layout reflow.
const ZOOM_POLL_MS = 100;
const ZOOM_POLL_TRIES = 25;
const ZOOM_REFLOW_MS = 250;
// After clearing a leftover tiling transform, before measuring the page.
const UNTILE_SETTLE_MS = 100;
// A new debugger session is acknowledged within this, on slow machines too.
const ATTACH_ACK_MS = 1200;
// Once the scrollbar and overlays are hidden: frames, then a settle.
const REPAINT_TIMEOUT_MS = 3000;
const PREPARE_SETTLE_MS = 300;
// Tiles never exceed the capture limit described at needsStitch, in CSS px.
const MAX_TILE_PX = 4000;
// Lazy images and frames loaded for the capture are waited for this long at most,
// then given a moment to paint what they loaded (a player draws its poster after load).
const LAZY_LOAD_MAX_MS = 4000;
const LAZY_PAINT_MS = 600;
// A tile with a frame in it: the frame paints in its own renderer only once it is
// on screen, a few frames after the shift brings it there.
const FRAME_TILE_SETTLE_MS = 300;

/* ── Full Page / Segment Screenshot ─────────────────────────────────────────── */

/**
 * Capture a full-page or partial-scroll screenshot using the CDP Debugger API.
 *
 * Uses `Emulation.setDeviceMetricsOverride` to expand the virtual viewport to
 * the full page size, then `Page.captureScreenshot` with `captureBeyondViewport`.
 * For regions exceeding 4 000 px per side (the practical CDP capture limit),
 * the page is tiled via CSS `transform: translate()` and the tiles are stitched.
 *
 * @param {number}  tabId           - Target tab.
 * @param {object}  options
 * @param {string}  options.saveMode        - "auto" | "ask".
 * @param {string}  options.prefix          - Auto-name prefix.
 * @param {string|null} options.requestedFilename - Override filename.
 * @param {boolean} options.crop            - Open crop UI.
 * @param {string}  options.scrollDir       - "full" | "vertical" | "horizontal".
 * @param {boolean} options.returnBase64    - Embed base64 in result.
 * @param {boolean} options.skipDownload    - Capture without saving.
 * @param {object|null} options.segmentClip - {x,y,width,height} clip rect for segment capture.
 * @param {string|null} options.segmentDir  - "vertical" | "horizontal" | "elem" for segment suffix.
 * @param {object|null} options.device      - lay the page out as this device or desktop size first,
 *                                            at 1x (📱 All sizes, screenshot/sizes.js); the result then
 *                                            says whether it is wider than the screen (`overflow`).
 * @returns {Promise<{success?: boolean, filename?: string, base64?: string, error?: string, overflow?: object|null}>}
 */
export function takeFullPageScreenshot(tabId, options = {}) {
  return queueScreenshot(tabId, () => _takeFullPageScreenshot(tabId, options));
}

async function _takeFullPageScreenshot(tabId, {
  saveMode, prefix, requestedFilename, crop = false, scrollDir = 'full', returnBase64 = false,
  skipDownload = false, segmentClip = null, segmentDir = null, device = null,
}) {
  const suffixMap = { full: '_full', vertical: '_scrollV', horizontal: '_scrollH', segV: '_segV', segH: '_segH', elem: '_elem' };
  const effectiveDir = segmentClip ? segmentKind(segmentDir) : scrollDir;
  const suffix   = (requestedFilename || !(await typeTagEnabled())) ? '' : suffixMap[effectiveDir] || '_full';
  const filename = buildScreenshotFilename(prefix, requestedFilename, suffix);

  // Clear any stale cancel request from a prior capture, then expose a checker the
  // capture loop calls at safe points to abort cooperatively on ESC.
  cancelledCaptures.delete(tabId);
  const _checkCancel = () => { if (cancelledCaptures.has(tabId)) throw new CaptureCancelled(); };

  // Full/scroll captures are normalised to 100% zoom before measuring so the saved
  // image is the standard desktop layout (and so the page dimensions read below are not
  // distorted by the zoom factor). The user's zoom is restored in both the success and
  // catch paths. Mirrors the element-capture path. Declared out here so catch can see it.
  //
  // Skipped for segment captures: the segmentClip rect was measured at the current zoom,
  // so resetting zoom (which reflows the layout) would make the clip point at the wrong
  // content. Segments instead keep the zoom and capture faithfully via the tile path
  // (see the needsStitch note below).
  const origZoom = await new Promise(r => chrome.tabs.getZoom(tabId, r));
  const zoomAdjusted = !segmentClip && Math.abs(origZoom - 1) > 0.01;

  // Where the user was reading, read before anything below scrolls the page: a full
  // capture starts from the top (clearLeftoverTiling, prepareForCapture), and the
  // page used to be left there afterwards. Given back once the zoom is back too.
  const isFull = !segmentClip && scrollDir === 'full';
  const startScroll = isFull ? await tabMsg(tabId, { type: 'GET_PAGE_DIMENSIONS' }) : null;
  const scrollBack = async () => {
    if (startScroll && !startScroll.failed) await scriptingExec(tabId, (x, y) => window.scrollTo(x, y), [startScroll.scrollX, startScroll.scrollY]);
  };

  if (zoomAdjusted) await resetZoomTo100(tabId);

  if (isFull) await clearLeftoverTiling(tabId);

  const dims = await tabMsg(tabId, { type: 'GET_PAGE_DIMENSIONS' });
  if (!dims || dims.failed) return { error: 'Could not get page dimensions' };

  const { viewportWidth, viewportHeight, scrollX, scrollY, devicePixelRatio: pageDpr = 1 } = dims;
  // A size is laid out at 1x; the page's own ratio, read before that, is the desktop's.
  const dpr = device ? 1 : pageDpr;
  // Mutable: the full content size from the content script is only a fallback. Once the
  // debugger is attached we replace it with CDP's own Page.getLayoutMetrics value, which
  // is authoritative and zoom-safe (see below).
  let { fullWidth, fullHeight } = dims;

  try {
    await attachDebugger(tabId);
    // A segment's clip was drawn on the page as it is: loading lazy content now
    // could move what it points at, so only full and scroll captures load it.
    const dialogExpanded = await prepareForCapture(tabId, effectiveDir, _checkCancel, { loadLazy: !segmentClip, device });

    // Authoritative full-page size, straight from CDP. The content-script
    // window.scrollHeight/innerWidth read earlier can lag the zoom reset, so a zoomed
    // page may report a smaller content box than Page.captureScreenshot actually
    // renders — the clip then cuts the page short. Page.getLayoutMetrics.cssContentSize
    // reports the exact CSS-px content box the capture will produce, so the clip can
    // never disagree with the rendered pixels. Falls back to the content-script dims if
    // the command is unavailable. Only the full-page size is taken from here; the
    // viewport (used for per-tile clips) stays the content-script value.
    // Effective capture viewport, measured AFTER attach. The content-script innerWidth/
    // innerHeight read before attaching does not account for the "...is debugging this
    // browser" info-bar Chrome shows once the debugger is attached, which shaves ~40px
    // off the top of the page. Tiling the page against that taller pre-attach height made
    // every captureBeyondViewport:false tile clip exceed the real viewport, leaving a
    // blank band at each row seam. cssVisualViewport is the true visible box.
    const view = await measureViewport(tabId, viewportWidth, viewportHeight);
    const { vpW, vpH } = view;
    // At a size: is the page wider than that screen, and what sticks out (overflowFn).
    const overflow = device ? await cdpValue(tabId, CDP_OVERFLOW, null) : null;
    // Authoritative full-page box (segment captures supply their own clip instead).
    if (!segmentClip && view.content) {
      fullWidth  = view.content.width;
      fullHeight = view.content.height;
    }

    const { clipX, clipY, clipWidth, clipHeight } = captureClip(segmentClip, scrollDir,
      { scrollX, scrollY, viewportWidth, viewportHeight, fullWidth, fullHeight });

    // The frames in the clip (iframes: a YouTube embed, a map, an ad), in page px.
    const frames = (await cdpValue(tabId, CDP_FRAME_RECTS, [])).filter((f) => overlaps(f,
      { x: clipX, y: clipY, width: clipWidth, height: clipHeight }));

    // CDP Page.captureScreenshot with captureBeyondViewport silently corrupts or
    // returns empty data for regions whose physical pixel dimension exceeds ~4 000.
    // Exceeding regions must be tiled and stitched instead.
    //
    // Segment captures additionally ALWAYS take the tile path, even for small regions.
    // The one-shot path uses captureBeyondViewport:true, which makes Chrome re-render
    // the page against its default layout viewport — on a zoomed page that reflows the
    // site into its narrow/mobile layout. The tile path uses captureBeyondViewport:false
    // and shifts the page with a CSS transform, so it captures exactly what is rendered
    // on screen at the current zoom — the "keep zoom, capture faithfully" behaviour.
    //
    // So does a clip with a frame in it. captureBeyondViewport draws only what the
    // page's own renderer paints; a frame of another origin paints in its own, and
    // only while it is on screen — below the fold it came out as a white box, even
    // after it had been scrolled past. The tiles bring each part on screen in turn.
    const MAX_CAPTURE_DIM = 4000;
    // And an expanded <dialog>: its backdrop covers one viewport, so each tile but not a longer page.
    const needsStitch = !!segmentClip || frames.length > 0 || dialogExpanded
      || (clipWidth * dpr > MAX_CAPTURE_DIM) || (clipHeight * dpr > MAX_CAPTURE_DIM);

    let result;
    // Set when a tiled capture is cancelled partway: we keep the rows captured so
    // far and save that partial image instead of discarding the whole capture.
    let partialCapture = false;

    if (!needsStitch) {
      _checkCancel();
      result = await captureOnce(tabId, { clipX, clipY, clipWidth, clipHeight });
    } else {
      const tiled = await captureTiles(tabId, { clipX, clipY, clipWidth, clipHeight }, { vpW, vpH }, { scrollX, scrollY }, frames);
      partialCapture = tiled.partial;
      result = await stitchBands(tiled.tiles, clipWidth, tiled.captHeight, dpr);
    }

    await restoreAfterCapture(tabId);

    // Restore the user's browser zoom now that the CDP capture (which required 100%)
    // is done. Detach has run, so this can no longer affect the screenshot.
    if (zoomAdjusted) {
      await new Promise(r => chrome.tabs.setZoom(tabId, origZoom, r));
    }
    await scrollBack();

    if (!result?.data) return { error: 'CDP capture returned no data' };

    let dataUrl = `data:image/png;base64,${result.data}`;
    dataUrl = await applyWatermark(dataUrl, tabId);
    const downloadPath = saveMode === 'auto' ? `screenshots/${buildDateFolder()}/${filename}` : filename;
    if (crop) return openCropUI(dataUrl, downloadPath, saveMode === 'ask');
    if (!skipDownload) {
      const dl = await downloadDataUrl(dataUrl, downloadPath, saveMode === 'ask');
      if (dl.cancelled) return { cancelled: true };
      if (dl.error) return { error: dl.error };
    }
    const r = { success: true, filename };
    if (partialCapture) r.partial = true;
    if (device) r.overflow = overflow;
    if (returnBase64) r.base64 = dataUrl.replace(/^data:image\/[^;]+;base64,/, '');
    return r;

  } catch (e) {
    // Cancelled either cooperatively (ESC on page → CaptureCancelled) or by an
    // external debugger detach (banner Cancel → onDetach marks cancelledCaptures,
    // and the in-flight CDP call rejects into here). Both resolve as a clean cancel.
    const cancelled = e instanceof CaptureCancelled || cancelledCaptures.has(tabId);
    await restoreAfterError(tabId, scrollX, scrollY);
    if (zoomAdjusted) {
      await new Promise(r => chrome.tabs.setZoom(tabId, origZoom, r)).catch(() => {});
    }
    await scrollBack();
    return cancelled ? { cancelled: true } : { error: e.message || 'Screenshot failed' };
  }
}

/**
 * The region to capture, in CSS px: the segment as given, the whole page, or for
 * a scroll capture one viewport across, from the scroll position on.
 */
function captureClip(segmentClip, scrollDir, { scrollX, scrollY, viewportWidth, viewportHeight, fullWidth, fullHeight }) {
  if (segmentClip) {
    const { x: clipX, y: clipY, width: clipWidth, height: clipHeight } = segmentClip;
    return { clipX, clipY, clipWidth, clipHeight };
  }
  const clipX = scrollDir === 'full' ? 0 : scrollX;
  const clipY = scrollDir === 'full' ? 0 : scrollY;
  if (scrollDir === 'vertical') return { clipX, clipY, clipWidth: viewportWidth, clipHeight: fullHeight - scrollY };
  if (scrollDir === 'horizontal') return { clipX, clipY, clipWidth: fullWidth - scrollX, clipHeight: viewportHeight };
  return { clipX, clipY, clipWidth: fullWidth, clipHeight: fullHeight };
}

/** Whether two {x, y, width, height} boxes share any area. */
function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The file-name kind of a segment capture: segH, elem or segV. */
function segmentKind(segmentDir) {
  if (segmentDir === 'horizontal') return 'segH';
  if (segmentDir === 'elem') return 'elem';
  return 'segV';
}

/**
 * setZoom resolves as soon as the change is QUEUED, not when the renderer has
 * reflowed at the new zoom. If we measure too early the viewport is still the zoomed
 * (narrow) one. Poll getZoom until the reset has actually taken effect before measuring.
 */
async function resetZoomTo100(tabId) {
  await new Promise(r => chrome.tabs.setZoom(tabId, 1, r));
  for (let i = 0; i < ZOOM_POLL_TRIES; i++) {
    const z = await new Promise(r => chrome.tabs.getZoom(tabId, r));
    if (Math.abs(z - 1) < 0.01) break;
    await new Promise(r => setTimeout(r, ZOOM_POLL_MS));
  }
  // A little extra settle time for the post-reset layout reflow.
  await new Promise(r => setTimeout(r, ZOOM_REFLOW_MS));
}

/**
 * Clear any leftover transforms from a previous interrupted tile-stitch pass.
 * A non-zero scroll position or a residual translateX/Y would offset the
 * coordinates reported by GET_PAGE_DIMENSIONS, causing the capture clip to
 * be calculated against a shifted layout.
 */
async function clearLeftoverTiling(tabId) {
  await scriptingExec(tabId, () => {
    document.documentElement.style.transform = '';
    document.documentElement.style.transformOrigin = '';
    document.body.style.transform = '';
    document.body.style.transformOrigin = '';
    window.scrollTo(0, 0);
    document.documentElement.scrollTop  = 0;
    document.documentElement.scrollLeft = 0;
  });
  await new Promise(r => setTimeout(r, UNTILE_SETTLE_MS));
}

/**
 * Wait for the browser to acknowledge the new debugger session before sending
 * commands. Sending commands immediately after attach can silently fail on
 * slow machines or when the tab is mid-navigation.
 * Then lay the page out as `device` (at 1x; restoreAfterCapture clears it and the
 * detach drops its user agent and touch), hide the scrollbar and our own overlays;
 * a full capture also starts from the top, untransformed, and expands an open modal.
 * Resolves with whether it expanded a <dialog>.
 */
async function prepareForCapture(tabId, effectiveDir, _checkCancel, { loadLazy = true, device = null } = {}) {
  await new Promise(r => setTimeout(r, ATTACH_ACK_MS));
  _checkCancel();
  if (device) {
    // The scrollbar goes first: one still there when the page becomes a phone's leaves
    // its width (17 px) in the page's, and a page too wide reads, and is shot, wider still.
    await cdpEval(tabId, CDP_HIDE_SCROLLBAR);
    await cdpRaf(tabId);
    await applyDevice(tabId, device, 1);
  }

  // NOTE: we deliberately do NOT call Emulation.setDeviceMetricsOverride here.
  // The override establishes its own emulated viewport, but it does NOT cancel the
  // tab's browser zoom — the two compound, so on a zoomed page the emulated layout
  // viewport shrank (width ÷ zoom), flipping the site into its narrow/mobile
  // responsive layout and throwing the tile coordinates off (overlapping strips).
  // captureBeyondViewport already renders the full page beyond the visible area on
  // its own, so the override was never needed. Capturing at the page's natural
  // devicePixelRatio keeps the clip math and the rendered pixels in agreement at any
  // zoom — the same approach the element-capture path uses successfully.
  // 📱 All sizes does set one (applyDevice above) — on purpose, and after the zoom
  // was reset to 100 %, so nothing compounds.

  await new Promise((resolve, reject) => {
    chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
      expression: 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))',
      awaitPromise: true, timeout: RAF_TIMEOUT_MS,
    }, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  });

  await cdpEval(tabId, CDP_HIDE_SCROLLBAR);
  await cdpEval(tabId, CDP_HIDE_EXT_OVERLAYS);
  // Both paths render the page from scroll 0, where a sticky footer further down
  // sticks to the first viewport and leaves a white band in its own place: lay the
  // page's sticky elements out in the flow for the capture (see pinStickyFn).
  await cdpEval(tabId, CDP_PIN_STICKY);

  if (effectiveDir === 'full') {
    await cdpEval(tabId, `document.documentElement.style.transform='';document.body.style.transform='';window.scrollTo(0,0);`);
  }

  // Lazy images and frames below the fold have never been asked for (see loadLazyFn).
  if (loadLazy && await cdpValue(tabId, cdpLoadLazy(LAZY_LOAD_MAX_MS), 0, LAZY_LOAD_MAX_MS + 1000) > 0) {
    _checkCancel();
    await new Promise(r => setTimeout(r, LAZY_PAINT_MS));
  }

  const dialogExpanded = await cdpValue(tabId, cdpLayOutModal(effectiveDir === 'full'), false) === true;

  await cdpRaf(tabId, REPAINT_TIMEOUT_MS);
  await new Promise(r => setTimeout(r, PREPARE_SETTLE_MS));
  return dialogExpanded;
}

/**
 * One CDP shot of the whole clip, for regions within the 4 000 px limit and with
 * no frame in them.
 *
 * Shot with the root shifted by nothing — `translate(0, 0)` — as the tiles are
 * shifted: a transformed root is the containing block of the page's fixed
 * elements, so a fixed bottom bar is drawn once at the bottom of the page, as the
 * tile path draws it, instead of across the content at the bottom of the first
 * viewport.
 */
async function captureOnce(tabId, { clipX, clipY, clipWidth, clipHeight }) {
  await cdpEval(tabId, `document.documentElement.style.transform='translate(0px,0px)'`);
  await cdpRaf(tabId);
  try {
    return await new Promise((resolve, reject) => {
      chrome.debugger.sendCommand({ tabId }, 'Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: true,
        clip: { x: clipX, y: clipY, width: clipWidth, height: clipHeight, scale: 1 },
      }, (res) => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(res);
      });
    });
  } finally {
    await cdpEval(tabId, `document.documentElement.style.transform=''`);
  }
}

/**
 * Larger regions: shift the page tile by tile and capture each, then put the page
 * back to `scrollX`, `scrollY`. Resolves { tiles (rows of tiles), captHeight,
 * partial }; a cancel keeps the rows taken so far (partial), or throws when there
 * are none. A tile over one of `frames` (page px) waits for the frame to paint.
 */
async function captureTiles(tabId, { clipX, clipY, clipWidth, clipHeight }, { vpW, vpH }, { scrollX, scrollY }, frames = []) {
  const chunkW = Math.min(MAX_TILE_PX, vpW);
  const chunkH = Math.min(MAX_TILE_PX, vpH);
  const tiles  = [];

  await cdpEval(tabId, `window.scrollTo(0, 0)`);
  await cdpRaf(tabId);

  // Tile the page by shifting `documentElement` with CSS transform rather than
  // scrolling. Scrolling would reposition fixed/sticky elements on each tile; the
  // transform approach keeps the layout static so each tile aligns when stitched.
  //
  // Fixed and sticky elements are deliberately NOT hidden here. A transform on
  // documentElement makes it the containing block for its fixed descendants, so a
  // fixed header is positioned relative to (and translates with) the page — it
  // renders once at the top instead of repeating per tile. Sticky elements were
  // laid out in the flow by prepareForCapture (a sticky footer would otherwise
  // stick to the first viewport at scroll 0), so they likewise render once in flow.
  // Hiding either would simply drop them from the screenshot (e.g. a site's main
  // header losing its background bar).
  let rowY = 0;
  let aborted = false;
  while (rowY < clipHeight) {
    const tileH  = Math.min(chunkH, clipHeight - rowY);
    const rowTiles = [];
    let colX = 0;
    while (colX < clipWidth) {
      // On cancel — ESC on the page, or an external detach (banner Cancel →
      // onDetach marks the tab) — stop and keep the rows captured so far rather
      // than discarding everything. Breaking before the current (incomplete) row
      // is pushed keeps the partial image a clean rectangle.
      if (cancelledCaptures.has(tabId)) { aborted = true; break; }
      const tileW = Math.min(chunkW, clipWidth - colX);
      await cdpEval(tabId, cdpShiftPage(clipX + colX, clipY + rowY, colX, rowY));
      await cdpRaf(tabId);
      await new Promise(r => setTimeout(r, TILE_SETTLE_MS));
      // A frame in this tile was off screen until now, and so not painted (another
      // origin's frame paints in its own renderer, only while it is visible).
      if (frames.some((f) => overlaps(f, { x: clipX + colX, y: clipY + rowY, width: tileW, height: tileH }))) {
        await cdpRaf(tabId);
        await new Promise(r => setTimeout(r, FRAME_TILE_SETTLE_MS));
        await cdpRaf(tabId);
      }

      const cap = await new Promise((resolve) => {
        chrome.debugger.sendCommand({ tabId }, 'Page.captureScreenshot', {
          format: 'png', captureBeyondViewport: false,
          clip: { x: 0, y: 0, width: tileW, height: tileH, scale: 1 },
        }, (res) => resolve(res));
      });

      if (cap?.data) rowTiles.push({ dataUrl: `data:image/png;base64,${cap.data}`, dx: colX, dy: rowY, tileW, tileH });
      colX += tileW;
    }
    if (aborted) break;
    tiles.push(rowTiles);
    rowY += tileH;
  }

  // Height actually captured: the full clip, or how far we got before a cancel.
  // If nothing was captured (cancelled on the very first row), there is no partial
  // image to keep — fall back to a clean cancel via the catch.
  const captHeight = aborted ? rowY : clipHeight;
  if (aborted && captHeight === 0) throw new CaptureCancelled();

  await cdpEval(tabId, `document.documentElement.style.transform=''`);
  await cdpEval(tabId, `window.scrollTo(${scrollX}, ${scrollY})`);
  await cdpEval(tabId, CDP_SHOW_FIXED);
  return { tiles, captHeight, partial: aborted };
}

/** The tiles drawn into one image, as { data } (base64 PNG). */
async function stitchBands(tiles, clipWidth, captHeight, dpr) {
  // Stitch in 4000 px bands to keep OffscreenCanvas under GPU memory limits.
  // Process strips sequentially — release each GPU texture after drawing.
  const BAND_H    = 4000;
  const allTiles  = tiles.flat();

  // Derive the real device-pixel scale from an actual captured tile rather than
  // trusting window.devicePixelRatio. Without setDeviceMetricsOverride the CDP
  // screenshot renders at the monitor's native scale, which on a browser-zoomed
  // page differs from window.devicePixelRatio (= display scale × browser zoom).
  // Using the reported dpr would size the stitch canvas too wide (or too narrow) and
  // leave half the image blank. Measuring the captured pixels keeps canvas and tiles
  // in lockstep at any zoom — the same approach the element-capture path uses.
  let stitchDpr = dpr;
  if (allTiles.length > 0 && allTiles[0].tileW > 0) {
    const probe = await createImageBitmap(await fetch(allTiles[0].dataUrl).then(r => r.blob()));
    if (probe.width > 0) stitchDpr = probe.width / allTiles[0].tileW;
    probe.close();
  }

  const bandSections = [];
  let bandY = 0;

  while (bandY < captHeight) {
    const bandH   = Math.min(BAND_H, captHeight - bandY);
    const bandEnd = bandY + bandH;
    const bandTiles = allTiles.filter(t => t.dy < bandEnd && (t.dy + t.tileH) > bandY);

    if (bandTiles.length > 0) {
      const canvas = new OffscreenCanvas(Math.round(clipWidth * stitchDpr), Math.round(bandH * stitchDpr));
      const ctx    = canvas.getContext('2d');

      for (const tile of bandTiles) {
        const bmp = await createImageBitmap(await fetch(tile.dataUrl).then(r => r.blob()));
        const srcYStart = Math.max(0, bandY - tile.dy);
        const srcYEnd   = Math.min(tile.tileH, bandEnd - tile.dy);
        const srcH      = srcYEnd - srcYStart;
        if (srcH <= 0) { bmp.close(); continue; }
        const destY = Math.max(0, tile.dy - bandY);
        ctx.drawImage(bmp,
          0, Math.round(srcYStart * stitchDpr), Math.round(tile.tileW * stitchDpr), Math.round(srcH * stitchDpr),
          Math.round(tile.dx * stitchDpr), Math.round(destY * stitchDpr), Math.round(tile.tileW * stitchDpr), Math.round(srcH * stitchDpr));
        bmp.close();
      }

      const sectionBlob = await canvas.convertToBlob({ type: 'image/png' });
      bandSections.push({ data: uint8ToBase64(new Uint8Array(await sectionBlob.arrayBuffer())), h: bandH });
    }
    bandY += bandH;
  }

  if (bandSections.length === 1) {
    return { data: bandSections[0].data };
  } else {
    const finalCanvas = new OffscreenCanvas(Math.round(clipWidth * stitchDpr), Math.round(captHeight * stitchDpr));
    const finalCtx    = finalCanvas.getContext('2d');
    let yPos = 0;
    for (const band of bandSections) {
      const bmp = await createImageBitmap(await fetch(`data:image/png;base64,${band.data}`).then(r => r.blob()));
      finalCtx.drawImage(bmp, 0, Math.round(yPos * stitchDpr));
      bmp.close();
      yPos += band.h;
    }
    const finalBlob = await finalCanvas.convertToBlob({ type: 'image/png' });
    return { data: uint8ToBase64(new Uint8Array(await finalBlob.arrayBuffer())) };
  }
}

/** Give the page back after a capture — scrollbar, overlays, sticky, lazy, modal, metrics — and detach. */
async function restoreAfterCapture(tabId) {
  await cdpEval(tabId, CDP_SHOW_SCROLLBAR);
  await cdpEval(tabId, CDP_SHOW_EXT_OVERLAYS);
  await cdpEval(tabId, CDP_UNPIN_STICKY);
  await cdpEval(tabId, CDP_RESTORE_LAZY);
  await cdpEval(tabId, CDP_RESTORE_MODAL);
  await new Promise((resolve) => {
    chrome.debugger.sendCommand({ tabId }, 'Emulation.clearDeviceMetricsOverride', {}, resolve);
  });
  // A run playing as a device keeps its session, and gets its device back (cdp/run-session.js).
  await detachUnlessHeld(tabId);
  await new Promise(r => setTimeout(r, DETACH_SETTLE_MS));
}

/**
 * On a cooperative cancel the debugger is still attached, so undo the page
 * mutations via CDP first (clean path). These cdpEval/sendCommand calls are
 * best-effort no-ops if the debugger already went away (e.g. ESC dismissed
 * Chrome's banner); restorePageDom via chrome.scripting is then the guaranteed
 * path that resets transform / scrollbar / hidden fixed elements without it.
 */
async function restoreAfterError(tabId, scrollX, scrollY) {
  await cdpEval(tabId, `document.documentElement.style.transform='';document.body.style.transform='';`).catch(() => {});
  await cdpEval(tabId, CDP_SHOW_FIXED).catch(() => {});
  await cdpEval(tabId, CDP_SHOW_EXT_OVERLAYS).catch(() => {});
  await cdpEval(tabId, CDP_SHOW_SCROLLBAR).catch(() => {});
  await cdpEval(tabId, CDP_UNPIN_STICKY).catch(() => {});
  await cdpEval(tabId, CDP_RESTORE_LAZY).catch(() => {});
  await cdpEval(tabId, CDP_RESTORE_MODAL).catch(() => {});
  await cdpEval(tabId, `window.scrollTo(${scrollX}, ${scrollY})`).catch(() => {});
  await new Promise((resolve) => {
    chrome.debugger.sendCommand({ tabId }, 'Emulation.clearDeviceMetricsOverride', {}, () => { void chrome.runtime.lastError; resolve(); });
  });
  await detachUnlessHeld(tabId);
  markSessionClosed(tabId);
  await restorePageDom(tabId);
}
