// The print list, and what you need to draft in person: the pull list and the contents of each pack.
import { GROUPS, labelKey, labelled, packName, packsText, pileText, printRows, pullList, printText, pullNotes, pullText, starterPiles, tally, toPrint } from './lists.js';
import { build, copy, plural, setHtml } from './page.js';
import { zoom } from './pick.js';

const jobTitle = r => `${r.type === 'grid' ? 'Grid draft' : 'Normal packs'} ${r.seed}`;
const LABELS = { missing: 'Not owned', decks: 'In built decks', free: 'Free cards too, to print everything', queued: 'Already in the print queue' };

// The ticked checkboxes and the other choices made here, for the draft set they belong to.
let choices = { id: '' };
function choicesFor(r) {
  if (choices.id !== r.id) choices = { id: r.id, ticked: new Set(r.useDecks ? ['missing'] : ['missing', 'decks']), whole: false, side: '', view: 'players' };
  return choices;
}

const seg = (what, label, values) => `<div class="seg" role="group" aria-label="${label}">${values.map(([v, l]) =>
  `<button data-do="${what}" data-v="${v}">${l}</button>`).join('')}</div>`;
function markSeg(node, what, value) {
  for (const b of node.querySelectorAll(`[data-do="${what}"]`)) {
    b.classList.toggle('on', b.dataset.v === value);
    b.setAttribute('aria-pressed', b.dataset.v === value);
  }
}

const byName = cards => (a, b) => cards[a.code].title.localeCompare(cards[b.code].title);
const nameButton = (ctx, cards, code) => `<button data-do="zoom" data-code="${code}">${ctx.esc(cards[code].title)}</button>`;
const copiesIn = list => list.reduce((n, x) => n + x.n, 0);

/**
 * The print list, in a dialog. codes(whole): the cards it's for. choice: show the choice between the drafted cards and the whole
 * draft set. data: see view.js. -> { button, dialog, update }: the button that opens it, and the dialog, both to put on the page.
 */
export function printDialog(ctx, r, data, codes, choice = false) {
  const c = choicesFor(r);
  const button = build('<button type="button" class="dr-print-open" aria-haspopup="dialog"></button>');
  const dialog = build(`<div class="modal" hidden><div class="modal-box narrow dr-print" role="dialog" aria-modal="true" aria-label="Print list">
    <button class="close" data-do="close" aria-label="Close">×</button>
    <h2>Print list</h2>
    ${choice ? seg('scope', 'Cards to print', [['drafted', 'Drafted cards'], ['whole', 'Whole draft set']]) : ''}
    <div class="dr-ticks">${GROUPS.map(g => `<label class="check"><input type="checkbox" name="${g}" ${c.ticked.has(g) ? 'checked' : ''}> ${LABELS[g]}
      <span class="muted" data-n="${g}"></span></label>`).join('')}</div>
    <div class="dr-bar"><b role="status" data-part="total"></b><button data-do="copy">Copy list</button></div>
    <ul class="dr-names" tabindex="0" aria-label="Cards to print"></ul>
    <details class="dr-more"><summary></summary><div class="pdf-opts"></div></details>
    <p class="muted small">Print at 100%, not "Fit to page".</p>
    <div data-part="pdf"></div>
    <div data-part="status"></div>
  </div></div>`);
  const part = name => dialog.querySelector(`[data-part="${name}"]`);
  const listNow = () => {
    const { cards, copies } = data(), rows = printRows(codes(c.whole), copies);
    return { cards, rows, list: toPrint(rows, c.ticked).sort(byName(cards)) };
  };

  function update() {
    const { cards, rows, list } = listNow(), n = copiesIn(list);
    for (const g of GROUPS) dialog.querySelector(`[data-n="${g}"]`).textContent = rows.reduce((k, x) => k + x[g], 0);
    markSeg(dialog, 'scope', c.whole ? 'whole' : 'drafted');
    part('total').textContent = n ? `${plural(n)} to print` : 'Nothing to print';
    dialog.querySelector('[data-do="copy"]').disabled = !n;
    setHtml(dialog.querySelector('.dr-names'), list.map(x => `<li>${x.n}× ${nameButton(ctx, cards, x.code)}</li>`).join(''));
    const pdf = ctx.printTools({ id: r.id, title: jobTitle(r), list: list.map(x => ({ code: cards[x.code].printing, n: x.n })) });
    dialog.querySelector('summary').textContent = pdf.chosen;
    setHtml(dialog.querySelector('.pdf-opts'), pdf.options);
    setHtml(part('pdf'), pdf.button);
    setHtml(part('status'), pdf.status);
    for (const el of dialog.querySelectorAll('input, [data-do="scope"]')) el.disabled = pdf.busy;
    // The PDF goes on when the dialog is closed, so the button shows how it's going.
    setHtml(button, pdf.busy ? `<span class="pdf-progress">${pdf.progress}</span>` : pdf.stuck ? 'Print list: the PDF isn\'t finished'
      : `Print list (${n ? plural(n) : 'nothing to print'})`);
  }

  // Escape closes only what's on top: an enlarged card, or the text to copy.
  const onKey = e => { if (e.key === 'Escape' && !document.querySelector('dialog[open], #modal:not([hidden])')) close(); };
  function close() {
    dialog.hidden = true;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('hashchange', close);
    button.focus();
  }
  button.addEventListener('click', () => {
    dialog.hidden = false;
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('hashchange', close);
    dialog.querySelector('.close').focus();
  });

  dialog.addEventListener('change', e => {
    if (e.target.checked) c.ticked.add(e.target.name); else c.ticked.delete(e.target.name);
    update();
  });
  dialog.addEventListener('click', e => {
    if (e.target === dialog) return close(); // beside the box
    const b = e.target.closest('[data-do]'), what = b?.dataset.do;
    if (what === 'close') close();
    if (what === 'scope') { c.whole = b.dataset.v === 'whole'; update(); }
    if (what === 'zoom') zoom(ctx, data().cards, b.dataset.code);
    if (what === 'copy') { const { cards, list } = listNow(); copy(ctx, 'Print list', printText(list, cards)); }
  });
  return { button, dialog, update };
}

/** What the pack labels stand for, as lines. */
function keyLines(r) {
  const starter = r.starter?.length ? [`<b>S1–S${r.players}</b> starter packs, one for each player`] : [];
  if (r.type === 'grid') {
    const n = kind => r.packs.filter(p => p.kind === kind).length;
    return [...starter, `<b>C1–C${n('corp')}</b> Corp grids, in the order they're played`, '<b>A1</b>, <b>A2</b> agenda packs of player 1 and player 2',
      `<b>R1–R${n('runner')}</b> Runner grids, in the order they're played`];
  }
  const what = { corp: k => `Corp packs, round ${k.round}`, agenda: () => 'agenda packs', runner: k => `Runner packs, round ${k.round}` };
  return [...starter, ...labelKey(r.packs).map(k => `<b>${k.from}–${k.to}</b> ${what[k.kind](k)}, seats 1 to ${k.seats}`)];
}

/**
 * The pull list. piles: where the cards go, each with a side. key: lines that explain the labels. changed(): another side is shown.
 * -> { node, update, shown }: shown() gives the piles of the side on screen.
 */
export function pullSection(ctx, r, data, { piles, intro, key = [], changed = () => {} }) {
  const c = choicesFor(r), { esc } = ctx;
  const node = build(`<section class="dr-part"><h2>Pull list</h2>
    <p class="muted">${intro}</p>
    <div class="dr-bar">${seg('side', 'Side', [['', 'Both'], ['corp', 'Corp'], ['runner', 'Runner']])}<button data-do="copy-pull">Copy list</button></div>
    ${key.length ? `<details class="dr-more"><summary>What the pack labels mean</summary><ul class="dr-key">${key.map(l => `<li>${l}</li>`).join('')}</ul></details>` : ''}
    <div data-part="pull"></div>
  </section>`);
  const shown = () => piles.filter(p => !c.side || p.side === c.side);
  const groups = () => pullList(shown(), data().copies, data().bySet);

  const line = (cards, x) => {
    const notes = pullNotes(x), also = x.also.map(a => `${a.icon}${esc(a.name)} ${a.number}`).join(', ');
    return `<li><span class="dr-no">${x.number}</span>
      <div>${nameButton(ctx, cards, x.code)} <b>${x.n}×</b>${also ? `<small class="muted">or ${also}</small>` : ''}
        ${notes.length ? `<small class="dr-note">${notes.map(esc).join(' · ')}</small>` : ''}</div>
      <span class="dr-labels">${x.to.map(t => `<span ${t.pile.player === undefined ? '' : `class="p${t.pile.player}"`}>${esc(pileText(t))}</span>`).join('')}</span></li>`;
  };

  function update() {
    const { cards } = data();
    markSeg(node, 'side', c.side);
    setHtml(node.querySelector('[data-part="pull"]'), groups().map(g => `<h4>${g.icon}${esc(g.name)} <span class="muted">${plural(copiesIn(g.cards))}</span></h4>
      <ul class="dr-pull">${g.cards.map(x => line(cards, x)).join('')}</ul>`).join(''));
  }

  node.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), what = b?.dataset.do;
    if (what === 'side') { c.side = b.dataset.v; update(); changed(); }
    if (what === 'zoom') zoom(ctx, data().cards, b.dataset.code);
    if (what === 'copy-pull') copy(ctx, 'Pull list', pullText(groups(), data().cards));
  });
  return { node, update, shown };
}

/** The pull list and the contents of each pack, to draft in person. */
export function inPersonSection(ctx, r, data) {
  const pull = pullSection(ctx, r, data, { piles: [...starterPiles(r, data().cards), ...labelled(r.packs)], key: keyLines(r), changed: () => contents(),
    intro: 'Go through your collection once, and put each card straight on the piles of its packs.' });
  const node = build(`<div><section class="dr-part"><h2>Pack contents</h2>
    <div class="dr-bar"><span class="muted">To check a finished pack.</span><button data-do="copy-packs">Copy all</button></div>
    <div data-part="packs"></div>
  </section></div>`);
  const section = node.firstElementChild;
  node.prepend(pull.node);

  const packHtml = (cards, p) => `<details class="dr-more"><summary><b>${packName(p)}</b>${p.kind === 'starter' ? ' <span class="muted">starter pack</span>' : r.type === 'grid' ? '' : ` <span class="muted">round ${p.round}, seat ${p.seat}</span>`}</summary>
    <ul class="dr-names">${[...tally(p.cards)].map(([code, n]) => ({ code, n })).sort(byName(cards)).map(x => `<li>${x.n > 1 ? `${x.n}× ` : ''}${nameButton(ctx, cards, x.code)}</li>`).join('')}</ul></details>`;
  function contents() {
    const { cards } = data();
    setHtml(section.querySelector('[data-part="packs"]'), pull.shown().map(p => packHtml(cards, p)).join(''));
  }
  section.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), what = b?.dataset.do;
    if (what === 'zoom') zoom(ctx, data().cards, b.dataset.code);
    if (what === 'copy-packs') copy(ctx, 'Pack contents', packsText(pull.shown(), data().cards));
  });
  return { node, update: () => { pull.update(); contents(); } };
}

/** The switch on the finished screen: each player's cards, or the pull list. changed(view) is called now and on every change. */
export function viewSwitch(r, changed) {
  const c = choicesFor(r), node = build(`<div class="dr-view">${seg('view', 'Show', [['players', 'By player'], ['pull', 'Pull list']])}</div>`);
  const set = view => { c.view = view; markSeg(node, 'view', view); changed(view); };
  node.addEventListener('click', e => { const b = e.target.closest('[data-do="view"]'); if (b) set(b.dataset.v); });
  set(c.view);
  return node;
}
