/**
 * storage-keys.js — chrome.storage keys that more than one page reads.
 *
 * The value is what installed copies already have in storage: renaming it would
 * silently reset every user's setting, so only the constant's name may change.
 *
 * Classic scripts (content.js, editor.js) cannot import and keep the literal, as
 * do the modules an Adminer page loads (dbtools/content-main.js): pulling this
 * file in there would add it to web_accessible_resources for one string.
 *
 * Pure — no chrome.*.
 */

/** Light / dark choice of the popup, shared by every extension page and in-page overlay. */
export const THEME_KEY = 'popupTheme';

/** Text highlights, keyed by normalized page URL (written through the worker's HL_EDIT). */
export const HIGHLIGHTS_KEY = 'hl_v1';

/** URL patterns that group pages under one highlight key (popup Highlight tab). */
export const HIGHLIGHT_PATTERNS_KEY = 'hl_patterns_v1';

/** The last Play or Resume: its verdict, failures and actions (bg/playback.js; the popup's Last run card). */
export const LAST_RUN_KEY = 'lastRun';

/** The first failure's screenshot of that run, a JPEG data URL; absent when it had none. */
export const LAST_RUN_SHOT_KEY = 'lastRunShot';

/** The last runs of each scenario, { [scenarioId]: [entry, …] } oldest first (shared/run-history.js; the Last run card's dots). */
export const RUN_HISTORY_KEY = 'runHistory';

/**
 * ⏸ The steps a run pauses before, { [scenarioId]: [0-based index, …] } (popup/run/play-range.js
 * writes, bg/playback/breakpoints.js reads). This machine's only: not in a scenario, a backup or an export.
 */
export const BREAKPOINTS_KEY = 'breakpoints';
