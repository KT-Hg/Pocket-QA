/**
 * tabs.js — the web tab the dashboard plays, records or captures in.
 *
 * The dashboard is a tab of its own, so "the active tab" would be itself: the
 * user picks one of the open web tabs (the one used last is offered first), it
 * is turned on as the popup turns a tab on (popup/tab-activation.js), brought
 * to the front, and its id goes with the message (bg/router.js targetTab).
 */

import { CONTENT_SCRIPT_FILES, isEligibleTab } from '../popup/utils.js';
import { ask, esc, toast } from './ui.js';

const host = (url) => { try { return new URL(url).host || url; } catch { return url; } };

/** Pick a web tab, turn Pocket QA on there, bring it to the front; then `then(tab)`. Nothing when there is none or the user cancels. */
export async function onTab(verb, then) {
  const tabs = (await chrome.tabs.query({})).filter(isEligibleTab)
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  if (!tabs.length) { toast('Open the page to test in a tab first'); return; }
  const picked = await ask({
    title: `${verb} in which tab?`,
    field: { label: 'Tab', value: String(tabs[0].id), options: tabs.map((t) => [String(t.id), `${t.title || t.url} — ${host(t.url)}`]) },
    buttons: [[verb, true]],
  });
  const tab = tabs.find((t) => String(t.id) === picked);
  if (!tab) return;
  const { allowAllTabs, activatedTabs = [] } = await chrome.storage.local.get(['allowAllTabs', 'activatedTabs']);
  if (!allowAllTabs && !activatedTabs.includes(tab.id)) {
    const on = await ask({
      title: 'Off on this tab',
      body: `<p>Pocket QA is off on <b>${esc(tab.title || host(tab.url))}</b>. Turn it on to record, play or capture there. It stays on for this tab until you turn it off or close the tab.</p>`,
      buttons: [['Turn on', true]],
    });
    if (!on) return;
    await chrome.storage.local.set({ activatedTabs: [...activatedTabs, tab.id] });
  }
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_SCRIPT_FILES }).catch(() => {});
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  return then(tab);
}
