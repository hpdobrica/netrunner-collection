// The form for a new draft set, and making it in the background. What you typed and chose stays until a draft set is made.
import { DEFAULTS } from './config.js';
import { countMissing, enoughCards, starterPack } from './generate.js';
import { starterText } from './lists.js';
import { newRecord } from './save.js';
import { build, plural, setHtml } from './page.js';

const MIN = 2, MAX = 10, SEED_LENGTH = 40;
const MOSTLY_MISSING = 0.75; // from this share of the draft set, Ignore collection limits starts ticked
const CHOICES = 'draftChoices';

/** The choices remembered on this device: { type, players, useDecks, starter, slots, singleton, place: 'device' | 'person' }. */
export function remembered(ctx) {
  const c = ctx.store.get(CHOICES, {}) || {};
  return {
    type: c.type === 'normal' ? 'normal' : 'grid',
    players: Number.isInteger(c.players) && c.players >= MIN && c.players <= MAX ? c.players : MIN,
    useDecks: c.useDecks === true,
    starter: c.starter !== false,
    slots: c.slots !== false,
    singleton: c.singleton === true,
    place: c.place === 'person' ? 'person' : 'device',
  };
}
export const remember = (ctx, change) => ctx.store.set(CHOICES, { ...remembered(ctx), ...change });

/** 8 small letters and digits, without lookalikes such as 0 and o. */
function randomSeed() {
  const from = '23456789abcdefghjkmnpqrstuvwxyz';
  let out = '';
  // Higher numbers are skipped, so that every character is as likely.
  while (out.length < 8) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b < from.length * 8) out += from[b % from.length];
  }
  return out;
}
/** Capitals, and spaces at the start and end, don't matter. */
const seedFrom = text => text.trim().toLowerCase() || randomSeed();

/** Runs one job in a worker of its own. -> { result: a promise, cancel }. */
function runJob(job, input) {
  const worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
  const result = new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.result);
    worker.onerror = e => reject(new Error(e.message || 'the generator could not be loaded.'));
    worker.postMessage({ id: 1, job, input });
  });
  const cancel = () => worker.terminate();
  result.then(cancel, cancel);
  return { result, cancel };
}

// What is on the form. ignore: Ignore collection limits, or null as long as the app chooses it.
let form = null;
let making = null; // the running job, while a draft set is being made
let failed = '';   // why the last one wasn't made: 'none' (no packs found), or an error

/** Stops making a draft set. */
export function cancel() {
  making?.cancel();
  making = null;
}

/** How many copies of each card the packs may use. */
const owned = (copies, inDecks, queued = false) => new Map([...copies].map(([code, c]) =>
  [code, c.free + (inDecks ? c.decks.reduce((n, d) => n + d.n, 0) : 0) + (queued ? c.queued : 0)]));

/**
 * The form. data() gives { cards, facts, unknown, copies } as they are now, see view.js. newer: a record from a newer version of the app is
 * stored. onMade(record): a draft set was made. changed(): draw the changes. -> { node, update }
 */
export function formScreen(ctx, data, { newer, onMade, changed }) {
  form ||= { ...remembered(ctx), seed: '', ignore: null };
  const f = form, { esc } = ctx;
  const option = (name, title, text) => `<label class="dr-choice" data-part="${name}"><input type="checkbox" name="${name}" ${f[name] ? 'checked' : ''}>
    <span><b>${title}</b><small>${text}</small></span></label>`;
  const type = (value, title, text) => `<label class="dr-choice"><input type="radio" name="type" value="${value}" ${f.type === value ? 'checked' : ''}>
    <span><b>${title}</b><small>${text}</small></span></label>`;
  const { cards, facts } = data(), inStarter = starterText(starterPack({ config: DEFAULTS, cards: facts, request: { starter: true } }), cards);
  const node = build(`<form class="dr-setup">
    <h1>Draft</h1>
    <p class="muted">Make packs from your collection and draft with them. Cards you don't have can be printed.</p>
    ${newer ? '<p class="error">A draft set made by a newer version of the app is saved here. This version can\'t open it. Making a new draft set replaces it.</p>' : ''}
    <fieldset>
      <h2>Draft type</h2>
      <div class="dr-kinds">
        ${type('grid', 'Grid draft', 'For 2 players, on this device or in person. Take turns picking a row or column of 9 cards.')}
        ${type('normal', 'Normal packs', `For ${MIN} to ${MAX} players, in person. Open packs of 15 cards and pass them around.`)}
      </div>
      <div class="dr-count" data-part="players"><span>Players</span><span class="stepper"><button type="button" data-do="fewer" aria-label="Fewer players">−</button>
        <span class="n" role="status"></span><button type="button" data-do="more" aria-label="More players">+</button></span></div>
      <p class="dr-missing" role="status" data-part="missing"></p>
      <p data-part="empty">Your collection is empty. <a href="#welcome">Add your cards</a></p>
      <div data-part="unknown"></div>
      <h2>Options</h2>
      ${option('starter', 'Starter packs', `Every player starts with ${inStarter}, and drafts the rest.`)}
      ${option('slots', 'Slots', 'Every pack has a fixed mix of card types, with enough ICE, breakers and economy. If this is off, Corp and Runner packs are random cards. Agenda packs stay the same.')}
      ${option('singleton', 'Singleton', 'The packs have at most 1 copy of each card. Starter packs don\'t count.')}
      ${option('ignore', 'Ignore collection limits', 'Use any card, whatever you own. You get more variety, and a list of what to print.')}
      ${option('useDecks', 'Use cards in built decks', 'If this is off, only free cards are used, so your built decks stay together.')}
      <label class="dr-seed"><b>Seed</b><small>The same seed gives the same packs, as long as your collection and the app stay the same.</small>
        <input type="text" name="seed" maxlength="${SEED_LENGTH}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Random" value="${esc(f.seed)}"></label>
    </fieldset>
    <div data-part="make"></div>
  </form>`);
  const part = name => node.querySelector(`[data-part="${name}"]`);

  /** The request, without a seed and Ignore collection limits. */
  const asked = () => ({ type: f.type, ...(f.type === 'normal' && { players: f.players }), starter: f.starter, slots: f.slots, singleton: f.singleton });

  /** Why the chosen draft set can't be made whatever you own, or ''. */
  function impossible() {
    const enough = change => enoughCards({ config: DEFAULTS, cards: data().facts, request: { ...asked(), ...change } });
    if (!f.singleton || enough()) return '';
    let most = f.type === 'normal' ? f.players - 1 : 0;
    while (most >= MIN && !enough({ players: most })) most--;
    return most >= MIN ? `Singleton only works for up to ${most} players: there aren't enough different cards for ${f.players}.`
      : 'There aren\'t enough different cards for a singleton draft set.';
  }

  /** What's missing, and whether collection limits are ignored. */
  function count() {
    const { facts, copies } = data(), request = asked();
    const missing = (inDecks, queued) => countMissing({ config: DEFAULTS, cards: facts, owned: owned(copies, inDecks, queued), request });
    const normal = missing(f.useDecks), ignore = f.ignore ?? normal.missing / normal.total >= MOSTLY_MISSING;
    // Without collection limits, using cards in built decks is hidden and counts as off.
    const inDecks = !ignore && f.useDecks, now = missing(inDecks);
    return { ignore, ...now, queued: now.missing - missing(inDecks, true).missing };
  }

  function missingText({ missing, total, queued }) {
    if (!missing) return `You seem to have enough cards: the draft set takes ${total}.`;
    const inQueue = queued === missing ? 'They\'re already in the print queue.' : `${queued} of them ${queued === 1 ? 'is' : 'are'} already in the print queue.`;
    return `You'd need to print at least <b>${missing}</b> of ${total} cards.${queued ? ` ${inQueue}` : ''}`;
  }

  function makeHtml(blocked) {
    if (making) {
      return `<p role="status">Making the draft set…<br><small class="muted">This takes longer if you have to print many cards.</small></p>
        <progress aria-label="Making the draft set"></progress><p><button type="button" data-do="cancel">Cancel</button></p>`;
    }
    if (blocked) return '<p><button type="button" class="primary" disabled>Make draft set</button></p>';
    if (failed === 'none') {
      return `<p class="banner print" role="alert"><b>No packs found this time.</b> Try again with another seed.</p>
        <p><button type="button" class="primary" data-do="again">Try again</button></p>`;
    }
    return `${failed ? `<p class="banner print" role="alert">Could not make the draft set: ${esc(failed)}</p>` : ''}
      <p><button type="button" class="primary" data-do="make">Make draft set</button></p>`;
  }

  function update() {
    const now = count(), blocked = impossible(), players = part('players');
    players.hidden = f.type !== 'normal';
    players.querySelector('.n').textContent = f.players;
    players.querySelector('[data-do="fewer"]').disabled = f.players <= MIN;
    players.querySelector('[data-do="more"]').disabled = f.players >= MAX;
    setHtml(part('missing'), blocked || missingText(now));
    part('empty').hidden = !ctx.isEmpty();
    const left = data().unknown.length;
    setHtml(part('unknown'), left ? `<p class="banner">${plural(left)} ${left === 1 ? 'is' : 'are'} left out of the packs, because the card data on this device doesn't have ${left === 1 ? 'it' : 'them'} yet.
      <span class="row"><button type="button" data-act="refresh-db">Refresh card data</button></span></p>` : '');
    node.elements.ignore.checked = now.ignore;
    part('useDecks').hidden = now.ignore;
    node.querySelector('fieldset').disabled = !!making;
    setHtml(part('make'), makeHtml(blocked));
  }

  async function make(seed) {
    const { facts, copies } = data(), { ignore } = count(), useDecks = !ignore && f.useDecks;
    const request = { ...asked(), seed, ignoreLimits: ignore };
    const input = { config: DEFAULTS, cards: facts, owned: owned(copies, useDecks), request }, job = making = runJob('draftSet', input);
    failed = '';
    changed();
    let result;
    try { result = await job.result; } catch (e) { if (making === job) failed = e.message; }
    if (making !== job) return; // cancelled
    making = null;
    if (result?.result === 'packs') {
      form = null;
      onMade(newRecord(result, request, useDecks));
      return;
    }
    failed ||= 'none';
    changed();
  }

  function setPlayers(n) {
    f.players = n;
    remember(ctx, { players: n });
    failed = '';
    update();
  }
  const acts = {
    fewer: () => setPlayers(Math.max(MIN, f.players - 1)),
    more: () => setPlayers(Math.min(MAX, f.players + 1)),
    make: () => make(seedFrom(f.seed)),
    again: () => { f.seed = node.elements.seed.value = ''; make(randomSeed()); },
    cancel: () => { cancel(); update(); },
  };
  node.addEventListener('click', e => acts[e.target.closest('[data-do]')?.dataset.do]?.());
  node.addEventListener('submit', e => e.preventDefault());
  node.addEventListener('input', e => {
    const { name, value, checked } = e.target;
    if (name === 'seed') { f.seed = value; return; }
    f[name] = name === 'type' ? value : checked;
    if (['type', 'useDecks', 'starter', 'slots', 'singleton'].includes(name)) remember(ctx, { [name]: f[name] });
    failed = '';
    update();
  });
  return { node, update };
}
