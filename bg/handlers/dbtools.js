import { openDashboard } from "../../shared/open-dashboard.js";

/* === DB tools ═══════════════════════════════════════════════════════════════
 * The Adminer integration lives entirely in its own content script and its own
 * page; the only thing it needs from here is a tab. Kept as a separate listener
 * so it stays out of the playback router's lock handling — none of its locks
 * apply to it.
 * ═══════════════════════════════════════════════════════════════════════════ */

// "View" on the panel, or a recorded line clicked in its log: the dashboard's DB page
// on that session (and change), in the one dashboard tab (shared/open-dashboard.js).
export function openDbtoolsManager(request, _sender, sendResponse) {
  if (request?.type !== "dbtools-open-manager") return;
  const target = [
    request.sessionId ? `s=${encodeURIComponent(request.sessionId)}` : "",
    request.changeId ? `change=${encodeURIComponent(request.changeId)}` : "",
  ].filter(Boolean).join("&");
  openDashboard(target ? `/db?${target}` : "/db").then(() => sendResponse({ ok: true }));
  return true;
}
