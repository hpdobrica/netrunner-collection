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

/** Copies text, or shows it where the browser blocks that (plain http on a phone). */
export async function copy(ctx, title, text) {
  try { await navigator.clipboard.writeText(text); ctx.toast('Copied.'); } catch { ctx.showText(title, text); }
}

export const plural = (n, what = 'card') => `${n} ${what}${n === 1 ? '' : 's'}`;
