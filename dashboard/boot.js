/**
 * boot.js — the dashboard's theme and sidebar before its first paint.
 *
 * The theme is the popup's (THEME_KEY in chrome.storage.local), which can only be
 * read later: dashboard/app.js keeps a copy here in localStorage so the page does
 * not flash light before going dark, and puts the stored one in place once read.
 * A classic script loaded in <head>: an extension page allows no inline script.
 */
(() => {
  const root = document.documentElement;
  root.dataset.theme = localStorage.getItem('popupTheme') === 'dark' ? 'dark' : 'light';
  // The sidebar as it was left: full, or folded to its icons.
  if (localStorage.getItem('pqaDashSide') === 'collapsed') root.classList.add('side-collapsed');
})();
