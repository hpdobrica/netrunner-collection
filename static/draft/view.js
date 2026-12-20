// The Draft page (#draft). It has four screens: the form for a new draft set (form.js), the draft set, picking (pick.js), and the
// finished draft. There is one draft set at a time, and the page opens where you left off.
import { createDraft, applyPick, isDone, poolOf } from './rules.js';
import { cardInfo, cardList, stagesOf } from './pools.js';
import { showPick, poolHtml, setList, zoom } from './pick.js';
import { createSaver, defaultName } from './save.js';
import { withFacts } from './generate.js';
import { cancel, fillWithFallback, formScreen, remember, remembered, runJob } from './form.js';
import { inPersonSection, printDialog, pullSection, viewSwitch } from './print.js';
import { pilesOf } from './lists.js';
import { build, copy, setHtml } from './page.js';

const KEY = 'draft';
let host = null;   // { el, ctx } of the page as last opened
let file = null;   // the card file
// The screen: { key, node, update }, and start for the form. It's kept while you're on another tab, so nothing typed or selected is lost. update() draws
// only what depends on the collection, the print queue and the PDF.
let screen = null;
let tip = null;    // { id, text }: the tip about the staple fallback, for the draft set with this id

const saver = createSaver({ load: () => host.ctx.load(KEY), swap: (isSame, record) => host.ctx.swap(KEY, isSame, record) });

/** Opens the page in el, and updates it when the app's data changed. ctx: what it needs from the app, see viewDraft in app.js. */
export async function openDraft(el, ctx) {
  host = { el, ctx };
  file ||= await loadCardFile();
  await saver.open();
  if (host.el !== el) return;
  show();
  refreshOldCards();
}

// An app update can add cards that the device's card data doesn't have yet. Then it's refreshed, at most once each time the app is
// started. If that fails, the form says which cards are left out.
let refreshed = false;
async function refreshOldCards() {
  if (refreshed || !data().unknown.length) return;
  refreshed = true;
  try { await host.ctx.refreshCards(); } catch (e) { console.warn('Card data refresh for the draft failed:', e); }
}

async function loadCardFile() {
  const res = await fetch(new URL('cards.json', import.meta.url));
  if (!res.ok) throw new Error(`the card file could not be loaded (HTTP ${res.status}).`);
  return res.json();
}

/**
 * What the screens know about the cards and your copies, as they are now:
 *   cards   code -> { title, side, type, roles, points, printing }
 *   facts   the cards for the generator
 *   unknown the cards of the card file that the device's card data doesn't have
 *   copies  code -> { free, queued, decks }, see lists.js
 *   bySet   codes -> groups of cards in the order of the collection
 */
function data() {
  const { ctx } = host, { cards: facts, unknown } = withFacts(file, ctx.printings()), cards = cardInfo(file, facts);
  // Cards that were taken out of the card file after this draft set was made.
  for (const p of saver.record?.packs || []) {
    for (const code of p.cards) cards[code] ||= { title: code, side: p.kind === 'runner' ? 'runner' : 'corp', type: 'operation', roles: [], points: 0, printing: code };
  }
  // The app goes by the printing it knows.
  const codeOf = new Map(Object.entries(cards).map(([code, c]) => [c.printing, code]));
  const copies = new Map([...ctx.copiesOf([...codeOf.keys()])].map(([printing, c]) => [codeOf.get(printing), c]));
  const bySet = codes => ctx.bySet(codes.map(c => cards[c].printing))
    .map(g => ({ ...g, cards: g.cards.map(c => ({ ...c, code: codeOf.get(c.code) })) }));
  return { cards, facts, unknown, copies, bySet };
}

// Another tab may have moved the draft on while this one was in the background.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !host) return;
  if (await saver.refresh().catch(() => false)) takeOver();
});

/** Shows the version that another tab saved. */
function takeOver() {
  cancel();
  host.ctx.toast('The draft was changed in another tab. Showing that version.');
  screen = null;
  show();
}

/** Draws the screen if it's another one than before, and updates it. */
function show() {
  const { el } = host, r = saver.record;
  const [key, draw] = !r ? ['form', formPage] : !r.draft ? [`set/${r.id}`, setPage] : isDone(r.draft) ? [`done/${r.id}`, donePage]
    : [`pick/${r.id}/${r.draft.picks.length}`, pickPage];
  if (screen?.key !== key) screen = { key, ...draw(r) };
  if (screen.node.parentElement !== el) el.replaceChildren(screen.node);
  screen.update?.();
}

const PICKS = 'Your last picks aren\'t saved.', CHANGE = 'Your last change to the draft isn\'t saved.', MADE = 'The draft set isn\'t saved.';
let unsavedText = '';

// The change counts at once, also if it can't be saved: the app then shows a popup with Try again (retrySave).
function commit(next, text = CHANGE) {
  unsavedText = text;
  const saving = saver.commit(next), before = screen;
  show();
  if (screen !== before && host.el.isConnected) window.scrollTo(0, 0);
  return report(saving);
}

/** Saves a change that couldn't be saved before. */
export const retrySave = () => report(saver.retry());

async function report(saving) {
  const { ctx } = host;
  ctx.saveStatus('Saving…');
  const result = await saving;
  if (result === 'failed') ctx.saveStatus('Not saved', unsavedText, saver.error);
  else ctx.saveStatus(result === 'saved' ? 'Saved' : '');
  if (result === 'changed') takeOver();
}

const titleOf = r => r.type === 'grid' ? 'Grid draft' : `Normal packs for ${r.players} players`;
const dateOf = r => new Date(r.made).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
const playersOf = r => r.names.map((name, p) => ({ name: name.trim() || defaultName(p) }));

/** Deletes the draft set after asking, which leads to the form. before(): what to do first. Returns whether it was deleted. */
function deleteDraftSet(r, question, before) {
  const picked = r.draft ? '\n\nBoth players\' cards are deleted too.' : '';
  if (!confirm(`${question}\n\n${titleOf(r)}, made on ${dateOf(r)}.${picked}`)) return false;
  before?.();
  commit(null);
  return true;
}

const REPLACE = 'Delete this draft set to make a new one?';

/* ---------- 1. the form ---------- */

const formPage = () => formScreen(host.ctx, data, {
  newer: saver.newer,
  changed: show,
  onMade(record, { input, prints }) {
    commit(record, MADE);
    findTip(record, input, prints);
  },
});

// With the staple fallback you may need fewer prints. That's worked out afterwards, so the packs don't have to wait for it.
async function findTip({ id }, input, prints) {
  const { request } = input, needed = prints.reduce((n, p) => n + p.n, 0);
  if (!needed || request.fallback || request.ignoreLimits) return;
  const n = await runJob('fallbackPrints', input).result.catch(() => null);
  if (n === null || n >= needed || saver.record?.id !== id) return;
  tip = { id, text: `With the staple fallback, you'd need to print about ${n} cards instead of ${needed}.` };
  show();
}

/* ---------- 2. the draft set ---------- */

function setPage(r) {
  const { ctx } = host, { esc } = ctx, grid = r.type === 'grid', what = grid ? 'grids' : 'packs';
  const n = kind => r.packs.filter(p => p.kind === kind).length;
  let place = grid ? remembered(ctx).place : 'person';
  const node = build(`<section class="dr-set">
    <div class="dr-head"><h1>${titleOf(r)}</h1><button class="danger" data-do="abandon">Abandon draft</button></div>
    <p>${n('corp')} Corp ${what}, ${n('agenda')} agenda packs and ${n('runner')} Runner ${what}.<br>
      <span class="muted">Made on ${dateOf(r)} · Seed <b>${esc(r.seed)}</b>${r.askedToIgnore ? ' · Ignores collection limits' : ''}</span></p>
    ${r.ignoredLimits && !r.askedToIgnore ? '<p class="banner">No short print list was found for your collection, so these packs ignore what you own. The print list may be longer than needed.</p>' : ''}
    <div data-part="tip"></div>
    <section class="dr-part"><h2>Where you play</h2>
      <div class="dr-mode">
        <label class="check ${grid ? '' : 'muted'}"><input type="radio" name="place" value="device" ${place === 'device' ? 'checked' : ''} ${grid ? '' : 'disabled'}> On this device${grid ? '' : ' (Not available yet)'}</label>
        <label class="check"><input type="radio" name="place" value="person" ${place === 'person' ? 'checked' : ''}> In person</label></div>
      <div data-part="start">
        <div class="dr-players">${[0, 1].map(p => `<div><input type="text" data-name="${p}" maxlength="20" autocomplete="off" placeholder="${defaultName(p)}" aria-label="Name of player ${p + 1}" value="${esc(r.names[p])}">
          <label class="check"><input type="radio" name="first" value="${p}" ${r.first === p ? 'checked' : ''}> Picks first</label></div>`).join('')}</div>
        <p class="muted">Corp and Runner cards come in 3×3 grids: take turns picking a row or column. Agendas come in 2 packs: pick 2 cards, then swap packs. Then build a Corp and a Runner deck from your picks.</p>
        <p><button class="primary" data-do="start">Start draft</button></p>
      </div>
    </section>
  </section>`);
  const print = printDialog(ctx, r, data, () => r.packs.flatMap(p => p.cards)), person = inPersonSection(ctx, r, data);
  node.append(print.button, person.node, print.dialog);

  function update() {
    setHtml(node.querySelector('[data-part="tip"]'), tip?.id === r.id ? `<div class="banner">${tip.text}<div class="row"><button data-do="fallback">Use the staple fallback</button></div></div>` : '');
    node.querySelector('[data-part="start"]').hidden = place !== 'device';
    person.node.hidden = place !== 'person';
    print.update();
    if (place === 'person') person.update();
  }

  // Typing replaces the name it starts with.
  node.addEventListener('focusin', e => {
    const p = e.target.dataset.name;
    if (p && e.target.value === defaultName(+p)) e.target.select();
  });
  // r is the draft set as it was when this screen was drawn. The names and who picks first may have changed since.
  node.addEventListener('input', e => {
    const { name, value, dataset } = e.target, now = saver.record;
    if (name === 'place') { place = value; remember(ctx, { place }); update(); }
    if (name === 'first') commit({ ...now, first: +value });
    if (dataset.name) commit({ ...now, names: now.names.map((x, p) => p === +dataset.name ? value : x) });
  });
  node.addEventListener('click', e => {
    const what = e.target.closest('[data-do]')?.dataset.do, now = saver.record;
    if (what === 'start') commit({ ...now, draft: createDraft({ stages: stagesOf(now.packs), first: now.first }) });
    if (what === 'abandon') deleteDraftSet(now, 'Abandon this draft? Its packs are deleted.');
    // Makes it again with the same choices and the staple fallback, on the form.
    if (what === 'fallback' && deleteDraftSet(now, REPLACE, () => fillWithFallback(ctx, now))) screen.start();
  });
  return { node, update };
}

/* ---------- 3. picking ---------- */

function pickPage(r) {
  const node = build('<div><div></div><p class="dr-foot"><button class="danger" data-do="restart">Start over</button></p></div>');
  showPick(node.firstElementChild, host.ctx, { state: r.draft, cards: data().cards, players: playersOf(r) },
    pick => commit({ ...r, draft: applyPick(r.draft, pick) }, PICKS));
  node.querySelector('[data-do="restart"]').addEventListener('click', () => {
    if (confirm('Start over? All picks are deleted. The packs stay.')) commit({ ...r, draft: null });
  });
  return { node };
}

/* ---------- 4. finished ---------- */

function donePage(r) {
  const { ctx } = host, pools = [0, 1].flatMap(p => ['corp', 'runner'].map(side => ({ p, side })));
  const node = build(`<section class="dr-result">
    <div class="dr-head"><h1>Draft finished</h1>
      <div><button data-do="again">Draft again</button> <button class="danger" data-do="new">New draft set</button></div></div>
    <p class="muted">Build a Corp and a Runner deck of at least 40 cards each, with any influence and at most 3 copies of a card. A 40–44 card Corp deck needs 18–19 agenda points. Identities: The Syndicate and The Catalyst.</p>
    <div data-part="players">
      <p class="muted">Cards are listed by set and card number, so you can fetch them. If your collection here has a card, its set is the one you own it from.</p>
      <div class="dr-cols">${'<div><div data-pool></div><div data-pool></div></div>'.repeat(2)}</div>
    </div>
  </section>`);
  const print = printDialog(ctx, r, data, whole => whole ? r.packs.flatMap(p => p.cards) : [0, 1].flatMap(p => poolOf(r.draft, p)), true);
  const pull = pullSection(ctx, r, data, { piles: pilesOf([0, 1].map(p => poolOf(r.draft, p)), playersOf(r), data().cards),
    intro: 'Go through your collection once, and make four piles: a Corp and a Runner pile for each player.' });
  const byPlayer = node.querySelector('[data-part="players"]');
  byPlayer.after(pull.node);
  byPlayer.before(print.button, viewSwitch(r, view => {
    byPlayer.hidden = view !== 'players';
    pull.node.hidden = view !== 'pull';
  }));
  node.append(print.dialog);

  function update() {
    const { cards, bySet } = data(), list = setList({ ...ctx, bySet });
    node.querySelectorAll('[data-pool]').forEach((box, i) => {
      const { p, side } = pools[i];
      setHtml(box, poolHtml(ctx, { state: r.draft, cards, players: playersOf(r) }, p, side, { list, extra: `<button data-do="copy" data-p="${p}" data-side="${side}">Copy list</button>` }));
    });
    pull.update();
    print.update();
  }

  node.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), what = b?.dataset.do;
    if (!b || print.dialog.contains(b) || pull.node.contains(b)) return;
    if (what === 'zoom') zoom(ctx, data().cards, b.dataset.code);
    if (what === 'copy') copy(ctx, b.closest('.dr-pool').querySelector('h3').textContent, cardList(poolOf(r.draft, +b.dataset.p), data().cards, b.dataset.side));
    if (what === 'again' && confirm('Draft the same grids again? Both players\' cards are deleted, so copy the lists first.')) commit({ ...r, draft: null });
    if (what === 'new') deleteDraftSet(r, REPLACE);
  });
  return { node, update };
}
