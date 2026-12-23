/**
 * format.js — how the dashboard writes times, sizes and counts.
 *
 * `now` is passed in where a word depends on it ("Today 09:00", "in 12 min"), so
 * dashboard/model.js and its tests read the same clock.
 *
 * Pure — no chrome.*, no DOM.
 */

export const MIN = 6e4;
export const HOUR = 36e5;
export const DAY = 864e5;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const pad = (n) => String(n).padStart(2, '0');
export const toDate = (v) => (v instanceof Date ? v : new Date(v));
export const dayStart = (d) => { const x = toDate(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate()); };
export const fmtDay = (v) => { const d = toDate(v); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
export const hm = (v) => { const d = toDate(v); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** "Today 09:00", "Yesterday 18:31", "Dec 9, 14:02". */
export function when(v, now = Date.now()) {
  const d = toDate(v);
  const days = Math.round((dayStart(now) - dayStart(d)) / DAY);
  return days === 0 ? `Today ${hm(d)}` : days === 1 ? `Yesterday ${hm(d)}` : `${fmtDay(d)}, ${hm(d)}`;
}

/** "in 12 min", "in 3 h 05 min". */
export function inTime(ms) {
  const m = Math.max(0, Math.round(ms / MIN));
  return m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} h ${pad(m % 60)} min`;
}

export const bytes = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`);

/** Seconds as "14.2 s" or "2 m 05 s"; '—' when unknown. */
export function secs(s) {
  if (!Number.isFinite(s) || s < 0) return '—';
  return s >= 60 ? `${Math.floor(s / 60)} m ${pad(Math.round(s % 60))} s` : `${s.toFixed(1)} s`;
}

export const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
