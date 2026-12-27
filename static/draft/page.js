// Small helpers for the Draft page.

/** An element from its HTML. */
export function build(html) {
  const box = document.createElement('template');
  box.innerHTML = html.trim();
  return document.importNode(box.content.firstElementChild, true);
}

// What each element was last filled with, to leave it alone if nothing changed.
const filled = new WeakMap();
export function setHtml(el, html) {
  if (filled.get(el) === html) return;
  filled.set(el, html);
  el.innerHTML = html;
}
/** After changing something inside el without setHtml: the next setHtml fills it again, even with the same HTML as last time. */
export const forgetHtml = el => { filled.delete(el); };

/** Copies text, or shows it where the browser blocks that (plain http on a phone). */
export async function copy(ctx, title, text) {
  try { await navigator.clipboard.writeText(text); ctx.toast('Copied.'); } catch { ctx.showText(title, text); }
}

/**
 * Opens and closes a dialog on the page (class modal): with Escape, beside its box, with its [data-do="close"] buttons, or by going
 * to another page. -> { open }: open(from) gives the focus back to from when it's closed.
 */
export function modalOf(dialog) {
  let from = null;
  // Escape closes only what's on top: an enlarged card, or the text to copy.
  const onKey = e => { if (e.key === 'Escape' && !document.querySelector('dialog[open], #modal:not([hidden])')) close(); };
  function close() {
    dialog.hidden = true;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('hashchange', close);
    from?.focus();
  }
  dialog.addEventListener('click', e => { if (e.target === dialog || e.target.closest('[data-do="close"]')) close(); });
  return { open(button) {
    from = button;
    dialog.hidden = false;
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('hashchange', close);
    dialog.querySelector('.close').focus();
  } };
}

export const GEAR = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5M5.3 5.3l2.5 2.5M16.2 16.2l2.5 2.5M5.3 18.7l2.5-2.5M16.2 7.8l2.5-2.5"/></svg>';

export const plural = (n, what = 'card') => `${n} ${what}${n === 1 ? '' : 's'}`;
