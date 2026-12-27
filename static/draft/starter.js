// The starter pack editor: a dialog to change what every player starts with. Every change counts and is saved at once.
import { DEFAULTS } from './config.js';
import { build, modalOf, setHtml } from './page.js';
import { zoom } from './pick.js';

const MOST_FOUND = 8;
const SIDES = { corp: 'Corp', runner: 'Runner' };

/**
 * data: see view.js. starter(): the starter pack now, as in the config. change(list): saves another one.
 * -> { dialog, open, update }: the dialog, to put on the page.
 */
export function starterDialog(ctx, data, { starter, change }) {
  const { esc } = ctx;
  const dialog = build(`<div class="modal" hidden><div class="modal-box narrow dr-starter" role="dialog" aria-modal="true" aria-label="Starter pack">
    <button type="button" class="close" data-do="close" aria-label="Close">×</button>
    <h2>Starter pack</h2>
    <p class="muted">Every player starts with these cards. If a player gets as many copies as a deck can hold, usually 3, the card isn't in the packs.</p>
    <ul data-part="cards"></ul>
    <label class="dr-add"><b>Add a card</b><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="Search Null Signal cards"></label>
    <div data-part="found" role="status"></div>
    <div class="dr-bar"><button type="button" data-do="reset">Reset to default</button><button type="button" class="primary" data-do="close">Done</button></div>
  </div></div>`);
  const part = name => dialog.querySelector(`[data-part="${name}"]`), search = dialog.querySelector('input'), modal = modalOf(dialog);

  /** The cards that match the search, those that start with it first. */
  function matches() {
    const q = ctx.searchKey(search.value);
    if (!q) return [];
    const found = data().facts.filter(c => !c.ffg).map(c => ({ c, at: ctx.searchKey(c.title).indexOf(q) })).filter(x => x.at >= 0);
    return found.sort((a, b) => (a.at > 0) - (b.at > 0) || a.c.title.localeCompare(b.c.title)).map(x => x.c);
  }

  function foundHtml() {
    if (!ctx.searchKey(search.value)) return '';
    const found = matches(), inPack = new Set(starter().map(s => s.code)), { cards } = data();
    if (!found.length) return '<p class="muted">No Null Signal card found that can be used in drafts.</p>';
    return `<ul>${found.slice(0, MOST_FOUND).map(c => `<li><button type="button" data-do="sp-add" data-code="${c.code}" ${inPack.has(c.code) ? 'disabled' : ''}>
      <span>${esc(c.title)}</span><small class="muted">${inPack.has(c.code) ? 'Already added' : `${SIDES[c.side]} ${cards[c.code].type}`}</small></button></li>`).join('')}</ul>
      ${found.length > MOST_FOUND ? `<p class="muted">And ${found.length - MOST_FOUND} more. Type more of the name.</p>` : ''}`;
  }

  function update() {
    const list = starter(), limit = new Map(data().facts.map(c => [c.code, c.deckLimit]));
    setHtml(part('cards'), list.map(({ code, title, copies }) => {
      const name = esc(title), most = limit.get(code);
      return `<li><button type="button" class="dr-name" data-do="sp-zoom" data-code="${code}">${name}</button>
        <span class="stepper"><button type="button" data-do="sp-fewer" data-code="${code}" aria-label="Fewer ${name}" ${copies <= 1 ? 'disabled' : ''}>−</button>
          <span class="n">${copies}</span><button type="button" data-do="sp-more" data-code="${code}" aria-label="More ${name}" ${copies >= most ? 'disabled' : ''}>+</button></span>
        <button type="button" class="dr-remove" data-do="sp-remove" data-code="${code}" aria-label="Remove ${name}">×</button></li>`;
    }).join('') || '<li class="muted">No cards, so players start with nothing.</li>');
    setHtml(part('found'), foundHtml());
    dialog.querySelector('[data-do="reset"]').disabled = samePack(list, DEFAULTS.starter_pack);
  }

  /**
   * Saves, draws, and puts the focus on the first of these that can have it, as the button that had it was drawn again. Never on the
   * search as a last resort: that opens the keyboard on a phone.
   */
  function set(list, ...focus) {
    change(list);
    update();
    focus.map(f => dialog.querySelector(f)).find(el => el && !el.disabled).focus({ preventScroll: true });
  }
  function add(code) {
    const c = data().facts.find(x => x.code === code);
    search.value = '';
    set([...starter(), { code, title: c.title, copies: 1 }], 'input'); // to add another one
    part('cards').lastElementChild.scrollIntoView({ block: 'nearest' });
  }
  function step(code, by) {
    const button = what => `[data-do="${what}"][data-code="${code}"]`, both = [button('sp-fewer'), button('sp-more')];
    set(starter().map(s => s.code === code ? { ...s, copies: s.copies + by } : s), ...(by > 0 ? both.reverse() : both), '.close');
  }
  const acts = {
    'sp-fewer': code => step(code, -1),
    'sp-more': code => step(code, 1),
    'sp-remove': code => set(starter().filter(s => s.code !== code), '.close'),
    'sp-add': add,
    'sp-zoom': code => zoom(ctx, data().cards, code),
    reset: () => set(DEFAULTS.starter_pack, '.close'),
  };
  dialog.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) acts[b.dataset.do]?.(b.dataset.code); });
  // The form around it must not take this for one of its fields.
  dialog.addEventListener('input', e => { e.stopPropagation(); setHtml(part('found'), foundHtml()); });
  search.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const first = matches()[0];
    if (first && !starter().some(s => s.code === first.code)) add(first.code);
  });
  return { dialog, update, open: from => { search.value = ''; update(); modal.open(from); } };
}

/** Whether two starter packs hold the same cards. */
export const samePack = (a, b) => a.length === b.length && a.every(x => b.some(y => y.code === x.code && y.copies === x.copies));
