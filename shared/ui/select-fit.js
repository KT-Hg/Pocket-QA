/**
 * select-fit.js — a dropdown's list as wide as its box.
 *
 * A native list is as wide as its longest option: wider than the box, and in
 * the popup out past the window's edge. Chrome 135+ lets the page draw the list
 * instead (appearance: base-select, css/select-fit.css): as wide as the box,
 * a long option wrapped. Drawn that way, though, a select is as wide as the
 * option picked, not the widest one, so a box its options size (sqlcases.css
 * counts on that) keeps the native list, which fits it already.
 *
 * Decided on the first press or key on each select, before its list opens: a
 * box that an extra-long option does not widen is sized by the layout. One
 * with a max-width is sized by its options up to that cap, so it stays native.
 * Older Chrome: nothing changes.
 *
 * Side-effect module, like calm-focus.js: importing it installs it for the page.
 */

const PROBE = 'M'.repeat(120);

function fit(e) {
  const sel = e.target?.closest?.('select');
  if (!sel || sel.multiple || sel.size > 1 || sel.dataset.fit) return;
  const { offsetWidth: width, offsetHeight: height } = sel;
  const probe = sel.appendChild(new Option(PROBE));
  const box = sel.offsetWidth === width && getComputedStyle(sel).maxWidth === 'none';
  probe.remove();
  sel.dataset.fit = box ? 'box' : 'options';
  // Drawn by the page its text box is one line high, the native one 2px more,
  // which the pages' paddings allow for: it keeps the height it had.
  const lower = height - sel.offsetHeight;
  if (box && lower) sel.style.blockSize = `${parseFloat(getComputedStyle(sel).blockSize) + lower}px`;
}

if (CSS.supports('appearance', 'base-select')) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/select-fit.css', import.meta.url).href;
  document.head.append(link);
  document.addEventListener('pointerdown', fit, true);
  document.addEventListener('keydown', fit, true);
}
