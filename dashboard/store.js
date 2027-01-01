/**
 * store.js — the dashboard's way to the extension's data.
 *
 * Reads go straight to chrome.storage.local and the Recent captures database;
 * writes to scenarios, folders, variables, schedules and highlights go to the
 * service worker as messages, the way the popup sends them, so its queue keeps
 * the two from writing over each other (bg/storage.js). The dashboard is an
 * extension page: bg/router.js takes every message type from it.
 */

import {
  HIGHLIGHTS_KEY, HIGHLIGHT_PATTERNS_KEY, LAST_RUN_KEY, LAST_RUN_SHOT_KEY, RUN_HISTORY_KEY, THEME_KEY,
} from '../shared/storage-keys.js';
import { STATE_KEY as API_KEY } from '../apicases/model.js';
import { RECENT_CHANNEL, listRecent } from '../shared/recent-captures.js';

/** What the views read, by storage key; the name each has in the raw data buildModel() takes. */
const KEYS = {
  scenarios: 'scenarios', folders: 'folders', runHistory: RUN_HISTORY_KEY, runsSeen: 'runsFailSeenAt', lastRun: LAST_RUN_KEY,
  schedules: 'schedules', variables: 'variables', variableOrder: 'variableOrder', variableSort: 'variableSort',
  hl: HIGHLIGHTS_KEY, hlPatterns: HIGHLIGHT_PATTERNS_KEY, api: API_KEY, dbSessions: 'dbtoolsSessions',
  updateStatus: 'updateStatus', activatedTabs: 'activatedTabs', allowAllTabs: 'allowAllTabs',
  watermarkEnabled: 'watermarkEnabled', watermarkFormat: 'watermarkFormat', watermarkFontSize: 'watermarkFontSize',
  countdownEnabled: 'screenshotCountdownEnabled', countdownSeconds: 'screenshotCountdownSeconds',
};

/** Everything the views need, as stored, plus the Recent captures without their pictures and the synced settings (`sync`). */
export async function loadAll() {
  const local = await chrome.storage.local.get(Object.values(KEYS));
  const raw = Object.fromEntries(Object.entries(KEYS).map(([name, key]) => [name, local[key]]));
  raw.captures = await listRecent().catch(() => []);
  raw.sync = await chrome.storage.sync.get(null);
  return raw;
}

/** The failure picture of the last run (a JPEG data URL), or ''. Read on its own: it can be large. */
export async function lastRunShot() {
  const res = await chrome.storage.local.get(LAST_RUN_SHOT_KEY);
  return res[LAST_RUN_SHOT_KEY] || '';
}

/**
 * `fn()` after any change the views show: a storage key they read, a synced setting, or a capture
 * kept or dropped (the worker says so on RECENT_CHANNEL). Changes that come
 * together are drawn once.
 */
export function watch(fn) {
  const watched = new Set([...Object.values(KEYS), THEME_KEY]);
  let timer = null;
  const soon = () => { clearTimeout(timer); timer = setTimeout(fn, 60); };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' || (area === 'local' && Object.keys(changes).some((k) => watched.has(k)))) soon();
  });
  if (typeof BroadcastChannel !== 'undefined') new BroadcastChannel(RECENT_CHANNEL).onmessage = soon;
}

/** A message to the service worker; resolves with its answer (null for none), rejects on a send error. */
export function send(type, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, (res) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(res ?? null);
    });
  });
}

/** The failures that ended up to `at` (ms) have been seen on the Runs page: its count in the sidebar leaves them out. */
export const setRunsSeen = (at) => chrome.storage.local.set({ [KEYS.runsSeen]: at });

export const getTheme = async () => ((await chrome.storage.local.get(THEME_KEY))[THEME_KEY] === 'dark' ? 'dark' : 'light');
export const setTheme = (t) => chrome.storage.local.set({ [THEME_KEY]: t });
