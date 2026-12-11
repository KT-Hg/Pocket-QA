/**
 * scenario-file.js — what a scenario or folder export file says beyond its
 * scenarios: the version an export with Switch blocks needs, and the warning
 * for imported actions that reach past the page. The popup's Import / Export
 * card and the dashboard's Scenarios page both use them.
 *
 * Pure — no DOM.
 */

import { anyBlocks } from './switch-blocks.js';

/**
 * Mark an export that uses Switch blocks with the version that wrote it. An
 * older extension ignores `endAt` and would play every case of the block one
 * after the other, so the file says what it needs.
 */
export function withMinVersion(data, scenarios) {
  if (!scenarios.some(sc => anyBlocks(sc?.actions))) return data;
  let version = "";
  try { version = chrome.runtime.getManifest().version; } catch (_) { /* no manifest outside the extension: export without minVersion */ }
  return version ? { ...data, minVersion: version } : data;
}

// Upload File folders named in the import warning; the rest are counted.
const MAX_LISTED_FOLDERS = 5;

/**
 * The warning for imported actions that reach beyond the page they play on
 * (data-io.js `_risksOf`), or null when there are none. `what`: "file" / "folder".
 */
export function importWarning({ hasScriptActions, uploadFolders = [] }, what) {
  const parts = [];
  if (hasScriptActions) {
    parts.push("Run JS actions, whose code runs in the page they are played on, past its Content Security Policy");
  }
  if (uploadFolders.length) {
    const listed = uploadFolders.slice(0, MAX_LISTED_FOLDERS).join(", ");
    const more = uploadFolders.length > MAX_LISTED_FOLDERS ? ` (+${uploadFolders.length - MAX_LISTED_FOLDERS} more)` : "";
    parts.push(`Upload File actions, which give the page files from ${listed}${more}`);
  }
  if (!parts.length) return null;
  return `This ${what} contains ${parts.join(", and ")}. Review those actions before playing them.`;
}
