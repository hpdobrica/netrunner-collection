// The form for a new draft set, and making it in the background. What you typed and chose stays until a draft set is made.
import { MAX, MIN, remember, remembered } from './choices.js';
import { DEFAULTS } from './config.js';
import { countMissing, usable, whyImpossible } from './count.js';
import { fullSets, starterPack } from './generate.js';
import { starterText } from './lists.js';
import { newRecord } from './save.js';
import { build, GEAR, plural, setHtml } from './page.js';
import { configFrom, withStarter } from './settings.js';
import { slotsWarning } from './slots.js';
import { samePack, starterDialog } from './starter.js';

const SEED_LENGTH = 40;
const TICKS = ['starter', 'slots', 'limits', 'singleton', 'ignore', 'useDecks'];
const MOSTLY_MISSING = 0.75; // from this share of the draft set, Use cards I don't own starts ticked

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

// What is on the form: the remembered choices, see choices.js, and more. stored: those choices as they were last saved or read. open: whether
// Customize your draft is.
let form = null;
let making = null; // the running job, while a draft set is being made
let failed = '';   // why the last one wasn't made: 'none' (no packs found), or an error

/** Stops making a draft set. */
export function cancel() {
  making?.cancel();
  making = null;
}

/**
 * The form. data() gives { cards, facts, unknown, copies } as they are now, see view.js. newer: a record from a newer version of the app is
 * stored. canJoin: online drafts are offered. savedLink(): the link to the saved drafts, as HTML. onMade(record): a draft set was made. changed(): draw the changes. -> { node, update }
 */
export function formScreen(ctx, data, { newer, canJoin, savedLink = () => '', onMade, changed }) {
  form ||= { ...remembered(ctx), stored: '', seed: '', open: false };
  const f = form, { esc } = ctx;
  const storedNow = () => JSON.stringify(remembered(ctx));
  const keep = change => { remember(ctx, change); f.stored = storedNow(); };
  const option = (name, title, text) => `<label class="dr-choice" data-part="${name}"><input type="checkbox" name="${name}" ${f[name] ? 'checked' : ''}>
    <span><b>${title}</b><small>${text}</small></span></label>`;
  const type = (value, title, text) => `<label class="dr-choice"><input type="radio" name="type" value="${value}" ${f.type === value ? 'checked' : ''}>
    <span><b>${title}</b><small>${text}</small></span></label>`;
  const withGear = (choice, act, label) => `<div class="dr-with-gear">${choice}
    <button type="button" class="dr-gear" data-do="${act}" aria-label="${label}" title="${label}">${GEAR}</button></div>`;
  /** The draft settings as they are now. */
  const settings = () => configFrom(ctx.draftConfig(), data().facts);
  const node = build(`<form class="dr-setup">
    <h1>Draft</h1>
    <p class="muted">Make packs from your collection and draft with them. Cards you don't have can be printed.</p>
    ${canJoin ? '<p>Do you have a draft code? <a href="#draft/join">Join an online draft</a></p>' : ''}
    <div data-part="saved"></div>
    ${newer ? '<p class="error">A draft set made by a newer version of the app is saved here. This version can\'t open it. Making a new draft set replaces it.</p>' : ''}
    <fieldset>
      <h2>Draft type</h2>
      <div class="dr-kinds">
        ${type('grid', 'Grid draft', `For 2 players, on this device${canJoin ? ', online' : ''} or in person. Take turns picking a row or column of 9 cards.`)}
        ${type('normal', 'Normal packs', `For ${MIN} to ${MAX} players, ${canJoin ? 'online or ' : ''}in person. Open packs of 15 cards and pass them around.`)}
      </div>
      <div class="dr-count" data-part="players"><span>Players</span><span class="stepper"><button type="button" data-do="fewer" aria-label="Fewer players">−</button>
        <span class="n" role="status"></span><button type="button" data-do="more" aria-label="More players">+</button></span></div>
      <p class="dr-missing" role="status" data-part="missing"></p>
      <p data-part="empty">Your collection is empty. <a href="#welcome">Add your cards</a></p>
      <div data-part="unknown"></div>
      <div data-part="config"></div>
      <details class="dr-options" ${f.open ? 'open' : ''}><summary><span><b>Customize your draft</b><small data-part="changed"></small></span></summary>
      ${withGear(option('starter', 'Starter packs', '<span data-part="starter-text"></span>'), 'edit-starter', 'Edit the starter pack')}
      ${withGear(option('slots', 'Slots', 'Every pack has a fixed mix of card types, with enough ICE, breakers and economy. If this is off, Corp and Runner packs are random cards. Agenda packs stay the same. <span data-part="slots-text"></span>'),
        'edit-slots', 'Edit the slots')}
      ${withGear(option('limits', 'Curated cards', 'Cards picked to suit a draft: some are left out, and others have fewer copies. You can change them with the gear. If this is off, any available card can be in the packs, with every copy you own. <span data-part="limits-text"></span>'),
        'edit-limits', 'Edit the curated cards')}
      ${option('singleton', 'Singleton', 'The packs have at most 1 copy of each card. With <i>Curated cards</i> on, only the curated cards are used. With it off, any available card can be.')}
      <div data-part="warning" role="status"></div>
      ${option('ignore', 'Use cards I don\'t own', 'Use any card, whatever you own. You get more variety, and a list of what to print. If this is off, you only print what your collection is short of.')}
      ${option('useDecks', 'Use cards in built decks', 'If this is off, only free cards are used, so your built decks stay together.')}
      <label class="dr-seed"><b>Seed</b><small>The same seed gives the same packs, as long as your collection and the app stay the same.</small>
        <input type="text" name="seed" maxlength="${SEED_LENGTH}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Random" value="${esc(f.seed)}"></label>
      </details>
    </fieldset>
    <div data-part="make"></div>
  </form>`);
  const part = name => node.querySelector(`[data-part="${name}"]`);
  const editor = starterDialog(ctx, data, { starter: () => settings().config.starter_pack,
    change: list => { ctx.saveDraftConfig(withStarter(ctx.draftConfig(), list)); failed = ''; update(); } });
  const warning = slotsWarning();
  node.append(editor.dialog, warning.dialog);

  function starterHtml(config) {
    const { cards, facts } = data(), text = starterText(starterPack({ config, cards: facts, request: { starter: true } }), cards);
    return text ? `Every player starts with ${esc(text)}, and drafts the rest.` : 'The starter pack is empty. Add cards to it with the gear.';
  }

  /** What isn't as it was at first, so that it's noticed while Customize your draft is closed. */
  function changedText(config) {
    const changed = [(!f.starter || !samePack(config.starter_pack, DEFAULTS.starter_pack)) && 'Starter packs', (!f.slots || config.changed_slots.length) && 'Slots',
      (!f.limits || config.copies.changed_limits.length) && 'Curated cards', f.singleton && 'Singleton', f.ignore !== null && 'Use cards I don\'t own',
      f.useDecks && !part('useDecks').hidden && 'Use cards in built decks', f.seed.trim() && 'Seed'].filter(Boolean);
    return changed.length ? `You changed: ${changed.join(', ')}.` : 'Starter packs, curated cards and more.';
  }

  /** What Singleton doesn't change. */
  function warningHtml(config) {
    const more = config.starter_pack.filter(s => s.copies > 1);
    if (!f.singleton || !f.starter || !more.length) return '';
    return `<div class="banner borrow"><b>⚠ Players still get everything in the starter pack</b>, such as ${more[0].copies} ${esc(more[0].title)}. For only 1 copy of each card, edit the starter pack first.
      <span class="row"><button type="button" data-do="edit-starter">Edit starter pack</button></span></div>`;
  }

  /** The request, without a seed and Use cards I don't own. */
  const asked = () => ({ type: f.type, ...(f.type === 'normal' && { players: f.players }), starter: f.starter, slots: f.slots, singleton: f.singleton, limits: f.limits });

  /** Whether so much is missing that Use cards I don't own is ticked, as long as you don't choose. */
  const mostlyMissing = ({ missing, total }) => missing / total >= MOSTLY_MISSING;

  /** What's missing, and whether collection limits are ignored. */
  function count() {
    const { facts, copies } = data(), request = asked();
    const { config } = settings(), missing = (inDecks, queued) => countMissing({ config, cards: facts, owned: usable(copies, inDecks, queued), request });
    const auto = mostlyMissing(missing(f.useDecks)), ignore = f.ignore ?? auto;
    // Without collection limits, using cards in built decks is hidden and counts as off.
    const inDecks = !ignore && f.useDecks, now = missing(inDecks);
    return { ignore, auto, ...now, queued: now.missing - missing(inDecks, true).missing };
  }

  function missingText({ missing, total, queued }) {
    if (!missing) return `You seem to have enough cards: the draft set takes ${total}.`;
    const inQueue = queued === missing ? 'They\'re already in the print queue.' : `${queued} of them ${queued === 1 ? 'is' : 'are'} already in the print queue.`;
    return `You'd need to print at least <b>${missing}</b> of ${total} cards.${queued ? ` ${inQueue}` : ''}`;
  }

  /** What may be why no packs are found, if it isn't the seed. */
  function hintHtml() {
    const { config } = settings(), why = [fullSets({ config, cards: data().facts, request: asked() }).size > 3 && 'the starter pack',
      f.limits && config.copies.changed_limits.length && 'your curated cards', f.slots && config.changed_slots.length && 'your slot settings'].filter(Boolean);
    return why.length ? ` If it keeps happening, ${why.join(' or ')} may be the reason.` : '';
  }

  function makeHtml(blocked) {
    if (making) {
      return `<p role="status">Making the draft set…<br><small class="muted">This takes longer if you have to print many cards.</small></p>
        <progress aria-label="Making the draft set"></progress><p><button type="button" data-do="cancel">Cancel</button></p>`;
    }
    if (blocked) return '<p><button type="button" class="primary" disabled>Make draft set</button></p>';
    if (failed === 'none') {
      return `<p class="banner print" role="alert"><b>No packs found this time.</b> Try again with another seed.${hintHtml()}</p>
        <p><button type="button" class="primary" data-do="again">Try again</button></p>`;
    }
    return `${failed ? `<p class="banner print" role="alert">Could not make the draft set: ${esc(failed)}</p>` : ''}
      <p><button type="button" class="primary" data-do="make">Make draft set</button></p>`;
  }

  /** Takes over the choices if they were changed elsewhere: by restoring a backup, or in another tab. */
  function takeStored() {
    if (f.stored === storedNow()) return;
    Object.assign(f, remembered(ctx), { stored: storedNow() });
    node.elements.type.value = f.type;
    for (const name of TICKS) node.elements[name].checked = f[name];
  }

  function update() {
    takeStored();
    const { config, problems } = settings();
    const now = count(), blocked = whyImpossible({ config, cards: data().facts, request: asked() }), players = part('players');
    players.hidden = f.type !== 'normal';
    players.querySelector('.n').textContent = f.players;
    players.querySelector('[data-do="fewer"]').disabled = f.players <= MIN;
    players.querySelector('[data-do="more"]').disabled = f.players >= MAX;
    setHtml(part('missing'), blocked || missingText(now));
    setHtml(part('starter-text'), starterHtml(config));
    setHtml(part('warning'), warningHtml(config));
    const limits = config.copies.changed_limits.length;
    part('limits-text').textContent = limits ? `You changed ${plural(limits)}.` : '';
    setHtml(part('config'), problems.length ? `<p class="banner print">Some of your draft settings can't be used: ${esc(problems.join('; '))}.</p>` : '');
    part('slots-text').textContent = config.changed_slots.length ? `You changed the ${config.changed_slots.map(s => s === 'corp' ? 'Corp' : 'Runner').join(' and ')} slots.` : '';
    editor.update();
    setHtml(part('saved'), savedLink());
    part('empty').hidden = !ctx.isEmpty();
    const left = data().unknown.length;
    setHtml(part('unknown'), left ? `<p class="banner">${plural(left)} ${left === 1 ? 'is' : 'are'} left out of the packs, because the card data on this device doesn't have ${left === 1 ? 'it' : 'them'} yet.
      <span class="row"><button type="button" data-act="refresh-db">Refresh card data</button></span></p>` : '');
    node.elements.ignore.checked = now.ignore;
    part('useDecks').hidden = now.ignore;
    part('changed').textContent = changedText(config);
    node.querySelector('fieldset').disabled = !!making;
    setHtml(part('make'), makeHtml(blocked));
  }

  async function make(seed) {
    const { facts, copies } = data(), { ignore } = count(), useDecks = !ignore && f.useDecks;
    const request = { ...asked(), seed, ignoreLimits: ignore };
    const input = { config: settings().config, cards: facts, owned: usable(copies, useDecks), request }, job = making = runJob('draftSet', input);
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
    keep({ players: n });
    failed = '';
    update();
  }
  const acts = {
    fewer: () => setPlayers(Math.max(MIN, f.players - 1)),
    more: () => setPlayers(Math.min(MAX, f.players + 1)),
    make: () => make(seedFrom(f.seed)),
    again: () => { f.seed = node.elements.seed.value = ''; make(randomSeed()); },
    cancel: () => { cancel(); update(); },
    'edit-starter': b => editor.open(b),
    'edit-slots': b => warning.open(b),
    'edit-limits': () => { location.hash = '#draft/limits'; },
  };
  node.addEventListener('click', e => { const b = e.target.closest('[data-do]'); acts[b?.dataset.do]?.(b); });
  node.querySelector('.dr-options').addEventListener('toggle', e => { f.open = e.target.open; });
  node.addEventListener('submit', e => e.preventDefault());
  node.addEventListener('input', e => {
    const { name, value, checked } = e.target;
    if (name === 'seed') { f.seed = value; part('changed').textContent = changedText(settings().config); return; }
    // Ticked as the app would do it, it's the app's choice again, which follows the collection.
    f[name] = name === 'type' ? value : name === 'ignore' && checked === count().auto ? null : checked;
    keep({ [name]: f[name] });
    failed = '';
    update();
  });
  return { node, update };
}
