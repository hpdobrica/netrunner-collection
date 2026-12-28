// The Draft page (#draft). It has four screens: the form for a new draft set (form.js), the draft set, picking (pick.js), and the
// finished draft. An online draft has its own instead (online-screens.js), and is shown as long as this device is in one. There is one draft set at a time, and the page opens where you left off. The copy limits (limits.js) and
// slot settings (slots.js) are pages of their own, #draft/limits and #draft/slots.
import { createDraft, applyPick, isDone, poolOf } from './rules.js';
import { addUnknown, cardInfo, cardList, stagesOf } from './pools.js';
import { showPick, poolHtml, setList, zoom } from './pick.js';
import { createSaver, defaultName } from './save.js';
import { withFacts } from './generate.js';
import { limitsScreen } from './limits.js';
import { slotsScreen } from './slots.js';
import { remember, remembered } from './choices.js';
import { cancel, formScreen } from './form.js';
import { inPersonSection, printDialog, pullSection, viewSwitch } from './print.js';
import { allCards, pilesOf, starterText } from './lists.js';
import { codeFrom, NAME_LENGTH, nameFrom } from './names.js';
import * as online from './online.js';
import { hostPanel, joinScreen, keepName, lastName, onlineScreen, playersIn, PRIVACY, startProblem } from './online-screens.js';
import { build, copy, setHtml } from './page.js';

const KEY = 'draft';
let host = null;   // { el, ctx } of the page as last opened
let file = null;   // the card file
// The screen: { key, node, update }. It's kept while you're on another tab, so nothing typed or selected is lost. update() draws
// only what depends on the collection, the print queue and the PDF.
let screen = null;

const saver = createSaver({ load: () => host.ctx.load(KEY), swap: (isSame, record) => host.ctx.swap(KEY, isSame, record) });

/** Opens the page in el, and updates it when the app's data changed. ctx: what it needs from the app, see viewDraft in app.js. */
export async function openDraft(el, ctx) {
  host = { el, ctx };
  file ||= await loadCardFile();
  await Promise.all([saver.open(), online.openOnline(ctx, () => { if (screen) show(); })]);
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
  for (const p of saver.record?.packs || []) for (const code of p.cards) addUnknown(cards, code, p.kind);
  online.addUnknownIn(cards, online.current() || {});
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
  online.refreshOnline().catch(() => {});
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
  const { el, ctx } = host, r = saver.record;
  const joinPage = online.available && ctx.page?.match(/^join(?:\/(.*))?$/);
  // After joining, or with the link to the draft you're in, it's the draft's turn.
  if (joinPage && online.current()?.code === codeFrom(joinPage[1] || '') && !online.current().joining && online.current().over !== 'ended' && online.current().over !== 'removed') {
    if (el.isConnected) location.replace('#draft'); // you may be on another tab of the app by now
    return;
  }
  const [key, draw, up] = PAGES[ctx.page] ? [ctx.page, PAGES[ctx.page]] : joinPage ? [ctx.page, () => joinScreen(ctx, joinPage[1] || '')]
    : onlineScreen(ctx, data, onlineDonePage) || (!r ? ['form', formPage] : !r.draft ? [`set/${r.id}`, setPage] : isDone(r.draft) ? [`done/${r.id}`, donePage]
    : [`pick/${r.id}/${r.draft.picks.length}`, pickPage]);
  if (screen?.key !== key) {
    const other = screen && (PAGES[screen.key] || PAGES[key]);
    screen = { key, ...draw(r) };
    if ((other || up) && el.isConnected) window.scrollTo(0, 0);
  }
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

/** Deletes the draft set after asking, which leads to the form. */
function deleteDraftSet(r, question) {
  const picked = r.draft ? '\n\nBoth players\' cards are deleted too.' : '';
  if (!confirm(`${question}\n\n${titleOf(r)}, made on ${dateOf(r)}.${picked}`)) return;
  commit(null);
}

const REPLACE = 'Delete this draft set to make a new one?';

/* ---------- 1. the form ---------- */

const formPage = () => formScreen(host.ctx, data, {
  newer: saver.newer,
  canJoin: online.available,
  changed: show,
  onMade: record => commit(record, MADE),
});

/** The pages with settings, by their part of the address: #draft/limits. */
const PAGES = { limits: () => limitsScreen(host.ctx, data), slots: () => slotsScreen(host.ctx, data) };

/* ---------- 2. the draft set ---------- */

function setPage(r) {
  const { ctx } = host, { esc } = ctx, grid = r.type === 'grid', what = grid ? 'grids' : 'packs';
  const n = kind => r.packs.filter(p => p.kind === kind).length;
  let { place } = remembered(ctx), starting = false, problem = '';
  if (place === 'online' && !online.available) place = 'device';
  if (place === 'device' && !grid) place = 'person';
  const node = build(`<section class="dr-set">
    <div class="dr-head"><h1>${titleOf(r)}</h1><button class="danger" data-do="abandon">Abandon draft</button></div>
    <p>${n('corp')} Corp ${what}, ${n('agenda')} agenda packs and ${n('runner')} Runner ${what}.${r.starter?.length ? ` Each player also gets a starter pack: ${esc(starterText(r.starter, data().cards))}.` : ''}<br>
      <span class="muted">Made on ${dateOf(r)} · Seed <b>${esc(r.seed)}</b>${r.slots === false ? ' · Without slots' : ''}${r.singleton ? ' · Singleton' : ''}${r.limits === false ? ' · All cards' : ''}${r.askedToIgnore ? ' · Also cards you don\'t own' : ''}</span></p>
    ${r.ignoredLimits && !r.askedToIgnore ? '<p class="banner">No short print list was found for your collection, so these packs ignore what you own. The print list may be longer than needed.</p>' : ''}
    <section class="dr-part"><h2>Where you play</h2>
      <div class="dr-mode">
        <label class="check ${grid ? '' : 'muted'}"><input type="radio" name="place" value="device" ${place === 'device' ? 'checked' : ''} ${grid ? '' : 'disabled'}> On this device${grid ? '' : ' (Not available yet)'}</label>
        ${online.available ? `<label class="check"><input type="radio" name="place" value="online" ${place === 'online' ? 'checked' : ''}> Online</label>` : ''}
        <label class="check"><input type="radio" name="place" value="person" ${place === 'person' ? 'checked' : ''}> In person</label></div>
      <div data-part="start">
        <div class="dr-players">${[0, 1].map(p => `<div><input type="text" data-name="${p}" maxlength="20" autocomplete="off" placeholder="${defaultName(p)}" aria-label="Name of player ${p + 1}" value="${esc(r.names[p])}">
          <label class="check"><input type="radio" name="first" value="${p}" ${r.first === p ? 'checked' : ''}> Picks first</label></div>`).join('')}</div>
        <p class="muted">Corp and Runner cards come in 3×3 grids: take turns picking a row or column. Agendas come in 2 packs: pick 2 cards, then swap packs. Then build a Corp and a Runner deck from your picks.</p>
        <p><button class="primary" data-do="start">Start draft</button></p>
      </div>
      <form data-part="online">
        <p class="muted">Each player picks on their own phone or computer. You get a code for the other ${r.players > 2 ? 'players' : 'player'}. It needs an internet connection.</p>
        <label class="dr-seed">Your name<input type="text" name="you" maxlength="${NAME_LENGTH}" autocomplete="off" value="${esc(lastName(ctx))}"><small>The other ${r.players > 2 ? 'players see' : 'player sees'} it.</small></label>
        <p class="muted">${PRIVACY}</p>
        <div data-part="problem"></div>
        <p><button class="primary">Start online draft</button></p>
        <p class="muted">Do you have a code from someone else? <a href="#draft/join">Join an online draft</a></p>
      </form>
    </section>
  </section>`);
  const print = printDialog(ctx, r, data, () => allCards(r)), person = inPersonSection(ctx, r, data);
  node.append(print.button, person.node, print.dialog);

  function update() {
    node.querySelector('[data-part="start"]').hidden = place !== 'device';
    person.node.hidden = place !== 'person';
    const form = node.querySelector('form'), button = form.querySelector('button');
    form.hidden = place !== 'online';
    button.disabled = form.elements.you.disabled = starting;
    button.textContent = starting ? 'Starting…' : 'Start online draft';
    setHtml(form.querySelector('[data-part="problem"]'), problem ? `<p class="banner print" role="alert">${esc(problem)}</p>` : '');
    print.update();
    if (place === 'person') person.update();
  }

  node.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = nameFrom(e.target.elements.you.value);
    problem = name ? '' : 'Enter your name.';
    if (name) {
      keepName(ctx, name);
      starting = true;
      update();
      const wrong = await online.start(saver.record, name);
      starting = false;
      problem = wrong ? startProblem(wrong) : '';
    }
    update();
  });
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
    if (what === 'start') commit({ ...now, draft: createDraft({ stages: stagesOf(now.packs), first: now.first, starter: now.starter }) });
    if (what === 'abandon') deleteDraftSet(now, 'Abandon this draft? Its packs are deleted.');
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
  const screen = finishedScreen({ r, pools: [0, 1].map(player => ({ player, codes: poolOf(r.draft, player) })), players: playersOf(r), whole: () => allCards(r),
    buttons: '<button data-do="again">Draft again</button> <button class="danger" data-do="new">New draft set</button>' });
  screen.node.addEventListener('click', e => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'again' && confirm('Draft the same grids again? Both players\' cards are deleted, so copy the lists first.')) commit({ ...r, draft: null });
    if (what === 'new') deleteDraftSet(r, REPLACE);
  });
  return screen;
}

/** The end of an online draft. Only the player who made the draft set can also print all of it. */
function onlineDonePage() {
  const { ctx } = host, now = online.current(), { view, code } = now, set = saver.record?.id === now.set ? saver.record : null;
  const screen = finishedScreen({ r: { id: `online-${code}`, type: view.type, seed: code, useDecks: false }, pools: online.poolsIn(now), players: playersIn(view),
    whole: set && (() => allCards(set)), buttons: '<button class="danger" data-do="close-draft">Close draft</button>' });
  const { node, update } = screen, notes = build('<div></div>'), panel = hostPanel(ctx);
  node.querySelector('.dr-head').after(notes);
  node.append(panel.node);
  node.addEventListener('click', e => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'save-again') online.saveAgain();
    if (what === 'close-draft' && confirm(`Close this draft? Its cards are deleted from this device, so copy the lists first.${set ? ' Your draft set stays.' : ''}`)) online.leave();
  });
  return { node, update() {
    update();
    panel.update();
    setHtml(notes, online.link().unsaved ? `<div class="banner print" role="alert"><b>These cards aren't saved on this device.</b> Keep the app open, or copy the lists.
      <span class="row"><button data-do="save-again">Try again</button></span></div>` : '');
  } };
}

/**
 * What was drafted. r: { id, type, seed, useDecks }, for the print list. pools: [{ player, codes }], in the order to show them. In an online draft
 * with normal packs it's only yours. whole: gives all cards of the draft set, or null if it isn't here. buttons: HTML beside the title.
 */
function finishedScreen({ r, pools, players, whole, buttons }) {
  const { ctx } = host, both = pools.length > 1, sides = pools.flatMap(({ codes }, i) => ['corp', 'runner'].map(side => ({ codes, side, p: i })));
  const node = build(`<section class="dr-result">
    <div class="dr-head"><h1>Draft finished</h1>
      <div>${buttons}</div></div>
    <p class="muted">Build a Corp and a Runner deck of at least 40 cards each, with any influence and at most 3 copies of a card. A 40–44 card Corp deck needs 18–19 agenda points. Identities: The Syndicate and The Catalyst.</p>
    <div data-part="players">
      <p class="muted">Cards are listed by set and card number, so you can fetch them. If your collection here has a card, its set is the one you own it from.</p>
      <div class="dr-cols">${both ? '<div><div data-pool></div><div data-pool></div></div>'.repeat(2) : '<div data-pool></div>'.repeat(2)}</div>
    </div>
  </section>`);
  const print = printDialog(ctx, r, data, all => all && whole ? whole() : pools.flatMap(p => p.codes), !!whole);
  const pull = pullSection(ctx, r, data, { piles: pilesOf(pools.map(p => p.codes), pools.map(p => players[p.player]), data().cards),
    intro: `Go through your collection once, and make ${both ? 'four piles: a Corp and a Runner pile for each player' : 'two piles, for Corp and Runner'}.` });
  const byPlayer = node.querySelector('[data-part="players"]');
  byPlayer.after(pull.node);
  byPlayer.before(print.button, viewSwitch(r, both ? 'By player' : 'Your cards', view => {
    byPlayer.hidden = view !== 'players';
    pull.node.hidden = view !== 'pull';
  }));
  node.append(print.dialog);

  function update() {
    const { cards, bySet } = data(), list = setList({ ...ctx, bySet });
    node.querySelectorAll('[data-pool]').forEach((box, i) => {
      const { p, side, codes } = sides[i], { name } = players[pools[p].player];
      setHtml(box, poolHtml(ctx, { codes, cards, name, p }, side, { list, extra: `<button data-do="copy" data-p="${p}" data-side="${side}">Copy list</button>` }));
    });
    pull.update();
    print.update();
  }

  byPlayer.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), what = b?.dataset.do;
    if (what === 'zoom') zoom(ctx, data().cards, b.dataset.code);
    if (what === 'copy') copy(ctx, b.closest('.dr-pool').querySelector('h3').textContent, cardList(pools[+b.dataset.p].codes, data().cards, b.dataset.side));
  });
  return { node, update };
}
