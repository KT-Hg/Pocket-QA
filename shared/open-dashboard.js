/**
 * open-dashboard.js — open the dashboard (dashboard.html) on a route: '/api',
 * '/db?s=<session>&change=<id>', '/editor?capture=<id>' (dashboard/app.js lists them).
 *
 * One tab: an open dashboard is brought forward and moved to the route. The pages it
 * shows keep their state in storage (the unsaved query, the changeset being reviewed),
 * and a second copy would compete with the first over the same key. A route that names
 * something carries the time on a reused tab, so pressing it again still lands after
 * the page was moved on by hand.
 *
 * Used by the popup and the service worker. Resolves once the tab is shown.
 */

export function openDashboard(route = '/overview') {
  const base = chrome.runtime.getURL('dashboard.html');
  return new Promise((resolve) => {
    const done = () => { void chrome.runtime.lastError; resolve(); };
    chrome.tabs.query({}, (tabs) => {
      void chrome.runtime.lastError;
      // A tab still loading has only its pendingUrl.
      const open = (tabs || []).find((t) => [t.url, t.pendingUrl].some((u) => u?.split(/[?#]/)[0] === base));
      if (!open) { chrome.tabs.create({ url: `${base}#${route}` }, done); return; }
      const url = `${base}#${route}${route.includes('?') ? `&at=${Date.now()}` : ''}`;
      chrome.tabs.update(open.id, { active: true, url }, () => {
        void chrome.runtime.lastError;
        chrome.windows.update(open.windowId, { focused: true }, done);
      });
    });
  });
}

/**
 * ✂ Edit on a capture of Recent captures, where Settings → Screenshot → Open ✂ Edit in
 * says (storage.sync editorOpenIn): editor.html alone in a maximized window (absent or
 * 'window'), which closes once saved, or the dashboard's editor ('dashboard').
 */
export async function openImageEditor(id) {
  const { editorOpenIn } = await chrome.storage.sync.get('editorOpenIn');
  if (editorOpenIn === 'dashboard') return openDashboard(`/editor?capture=${id}`);
  await chrome.runtime.sendMessage({ type: 'OPEN_EDITOR_WINDOW', id });
}
