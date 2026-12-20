// The print list, and what you need to draft in person: the pull list and the contents of each pack.
import { GROUPS, labelKey, labelled, packsText, printRows, pullList, pullNotes, pullText, toPrint } from './lists.js';
import { build, copy, plural, setHtml } from './page.js';
import { zoom } from './pick.js';

const jobTitle = r => `${r.type === 'grid' ? 'Grid draft' : 'Normal packs'} ${r.seed}`;
const LABELS = { missing: 'Not owned', decks: 'In built decks', free: 'Free cards too, to print everything', queued: 'Already in the print queue' };

// The ticked checkboxes and the other choices made here, for the draft set they belong to.
let choices = { id: '' };
function choicesFor(r) {
  if (choices.id !== r.id) choices = { id: r.id, ticked: new Set(r.useDecks ? ['missing'] : ['missing', 'decks']), whole: false, side: '' };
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
 * The print list. codes(whole): the cards it's for. choice: show the choice between the drafted cards and the whole draft set.
 * data: see view.js.
 */
export function printSection(ctx, r, data, codes, choice = false) {
  const c = choicesFor(r);
  const node = build(`<section class="dr-part"><h2>Print list</h2>
    ${choice ? seg('scope', 'Cards to print', [['drafted', 'Drafted cards'], ['whole', 'Whole draft set']]) : ''}
    <div class="dr-ticks">${GROUPS.map(g => `<label class="check"><input type="checkbox" name="${g}" ${c.ticked.has(g) ? 'checked' : ''}> ${LABELS[g]}
      <span class="muted" data-n="${g}"></span></label>`).join('')}</div>
    <details class="dr-more"><summary></summary><ul class="dr-names"></ul></details>
    <div data-part="pdf"></div>
  </section>`);

  function update() {
    const { cards, copies } = data(), rows = printRows(codes(c.whole), copies), list = toPrint(rows, c.ticked).sort(byName(cards));
    for (const g of GROUPS) node.querySelector(`[data-n="${g}"]`).textContent = rows.reduce((n, x) => n + x[g], 0);
    markSeg(node, 'scope', c.whole ? 'whole' : 'drafted');
    node.querySelector('summary').textContent = list.length ? `${plural(copiesIn(list))} to print` : 'Nothing to print';
    setHtml(node.querySelector('.dr-names'), list.map(x => `<li>${x.n}× ${nameButton(ctx, cards, x.code)}</li>`).join(''));
    const pdf = ctx.printTools({ id: r.id, title: jobTitle(r), list: list.map(x => ({ code: cards[x.code].printing, n: x.n })) });
    setHtml(node.querySelector('[data-part="pdf"]'), pdf.html);
    for (const el of node.querySelectorAll('input, [data-do="scope"]')) el.disabled = pdf.busy;
  }

  node.addEventListener('change', e => {
    if (e.target.checked) c.ticked.add(e.target.name); else c.ticked.delete(e.target.name);
    update();
  });
  node.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), what = b?.dataset.do;
    if (what === 'scope') { c.whole = b.dataset.v === 'whole'; update(); }
    if (what === 'zoom') zoom(ctx, data().cards, b.dataset.code);
  });
  return { node, update };
}

/** What the pack labels stand for, as lines. */
function keyLines(r) {
  if (r.type === 'grid') {
    const n = kind => r.packs.filter(p => p.kind === kind).length;
    return [`<b>C1–C${n('corp')}</b> Corp grids, in the order they're played`, '<b>A1</b>, <b>A2</b> agenda packs of player 1 and player 2',
      `<b>R1–R${n('runner')}</b> Runner grids, in the order they're played`];
  }
  const what = { corp: k => `Corp packs, round ${k.round}`, agenda: () => 'agenda packs', runner: k => `Runner packs, round ${k.round}` };
  return labelKey(r.packs).map(k => `<b>${k.from}–${k.to}</b> ${what[k.kind](k)}, seats 1 to ${k.seats}`);
}

/** The pull list and the contents of each pack. */
export function inPersonSection(ctx, r, data) {
  const c = choicesFor(r), { esc } = ctx, packs = labelled(r.packs);
  const node = build(`<div>
    <section class="dr-part"><h2>Pull list</h2>
      <p class="muted">Go through your collection once, and put each card straight on the piles of its packs.</p>
      <div class="dr-bar">${seg('side', 'Side', [['', 'Both'], ['corp', 'Corp'], ['runner', 'Runner']])}<button data-do="copy-pull">Copy list</button></div>
      <details class="dr-more"><summary>What the pack labels mean</summary><ul class="dr-key">${keyLines(r).map(l => `<li>${l}</li>`).join('')}</ul></details>
      <div data-part="pull"></div>
    </section>
    <section class="dr-part"><h2>Pack contents</h2>
      <div class="dr-bar"><span class="muted">To check a finished pack.</span><button data-do="copy-packs">Copy all</button></div>
      <div data-part="packs"></div>
    </section></div>`);
  const shown = () => packs.filter(p => !c.side || p.side === c.side);
  const groups = () => pullList(shown(), data().copies, data().bySet);

  const line = (cards, x) => {
    const notes = pullNotes(x), also = x.also.map(a => `${a.icon}${esc(a.name)} ${a.number}`).join(', ');
    return `<li><span class="dr-no">${x.number}</span>
      <div>${nameButton(ctx, cards, x.code)} <b>${x.n}×</b>${also ? `<small class="muted">or ${also}</small>` : ''}
        ${notes.length ? `<small class="dr-note">${notes.map(esc).join(' · ')}</small>` : ''}</div>
      <span class="dr-labels">${x.labels.map(l => `<span>${l}</span>`).join('')}</span></li>`;
  };
  const contents = (cards, p) => `<details class="dr-more"><summary><b>${p.label}</b>${r.type === 'grid' ? '' : ` <span class="muted">round ${p.round}, seat ${p.seat}</span>`}</summary>
    <ul class="dr-names">${p.cards.map(code => ({ code })).sort(byName(cards)).map(x => `<li>${nameButton(ctx, cards, x.code)}</li>`).join('')}</ul></details>`;

  function update() {
    const { cards } = data();
    markSeg(node, 'side', c.side);
    setHtml(node.querySelector('[data-part="pull"]'), groups().map(g => `<h4>${g.icon}${esc(g.name)} <span class="muted">${plural(copiesIn(g.cards))}</span></h4>
      <ul class="dr-pull">${g.cards.map(x => line(cards, x)).join('')}</ul>`).join(''));
    setHtml(node.querySelector('[data-part="packs"]'), shown().map(p => contents(cards, p)).join(''));
  }

  node.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), what = b?.dataset.do;
    if (what === 'side') { c.side = b.dataset.v; update(); }
    if (what === 'zoom') zoom(ctx, data().cards, b.dataset.code);
    if (what === 'copy-pull') copy(ctx, 'Pull list', pullText(groups(), data().cards));
    if (what === 'copy-packs') copy(ctx, 'Pack contents', packsText(shown(), data().cards));
  });
  return { node, update };
}
