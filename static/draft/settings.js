// The draft settings with the user's changes: reading what is stored, and what to store. No page or storage access.
// Only changes are stored, in S.draftConfig, see "Storing the settings" in docs/draft-generator-spec.md:
//   { version, starter_pack: [{ code, title, copies }], copies: { changed_limits: [{ code, title, limit }] },
//     packs: { corp: { slots: [{ slot, count }] } }, minimums: { per_pack: { corp: [{ role: 'econ', min }] } } }, the last two also for runner
import { DEFAULTS } from './config.js';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const usable = stored => isObj(stored) && stored.version === DEFAULTS.version;

/**
 * The settings to use. stored can come from anyone's backup, so everything in it is checked. facts: from withFacts().
 * -> { config, problems }: problems is what can't be used, as text. The rest still counts. config.changed_slots: the sides with other slots.
 */
export function configFrom(stored, facts) {
  let config = { ...DEFAULTS, changed_slots: [] };
  const problems = [];
  if (stored == null) return { config, problems };
  if (!usable(stored)) return { config, problems: ['they were made by another version of the app, so the default ones are used'] };
  if (stored.starter_pack !== undefined) config.starter_pack = readStarter(stored.starter_pack, facts, problems);
  const limits = stored.copies?.changed_limits;
  if (limits !== undefined) config.copies = { ...DEFAULTS.copies, changed_limits: readLimits(limits, facts, problems) };
  for (const side of ['corp', 'runner']) {
    const mix = readMix(stored, side, problems);
    if (mix && !sameMix(mix, mixOf(DEFAULTS, side))) config = { ...withSlots(config, side, mix), changed_slots: [...config.changed_slots, side] };
  }
  return { config, problems };
}

/* ---------- slots ---------- */

const SIDE = { corp: 'Corp', runner: 'Runner' };
const NEEDED = { corp: ['ice', 'an ICE'], runner: ['breaker', 'a breaker'] }; // ICE is matched to breakers, so both are needed
export const PACK_SIZE = DEFAULTS.packs.standard_pack_size;

/** The slots of a side's packs: { slots: { ice: 6, … }, econ }. econ: the economy cards every pack has at least. */
export const mixOf = (config, side) => ({ slots: Object.fromEntries(config.packs[side].slots.map(s => [s.slot, s.count])),
  econ: config.minimums.per_pack[side].find(m => m.role === 'econ').min });
export const slotsIn = mix => Object.values(mix.slots).reduce((n, k) => n + k, 0);
export const sameMix = (a, b) => a.econ === b.econ && Object.keys(a.slots).every(s => a.slots[s] === b.slots[s]);

/** What makes a mix unusable, as sentences. */
export function mixProblems(side, mix) {
  const off = slotsIn(mix) - PACK_SIZE, [needed, name] = NEEDED[side], out = [];
  if (off) out.push(`This pack has ${slotsIn(mix)} slots instead of ${PACK_SIZE}. ${off > 0 ? 'Remove' : 'Add'} ${Math.abs(off)}.`);
  if (!mix.slots[needed]) out.push(`${SIDE[side]} packs need at least 1 ${name.split(' ')[1]} slot, because ICE and breakers are matched.`);
  return out;
}

/** The settings with another mix for one side. The minimums for card types follow the slots, or most mixes would be impossible. */
export function withSlots(config, side, mix) {
  const normal = mixOf(DEFAULTS, side), of = slot => mix.slots[slot] / normal.slots[slot], rounds = DEFAULTS.packs[side].packs_per_player;
  const share = { barrier: () => of('ice'), gate: () => of('ice'), sentry: () => of('ice'), etr: () => of('ice'),
    fracter: () => of('breaker'), decoder: () => of('breaker'), killer: () => of('breaker'),
    console: () => Math.min(1, of('hardware')), // a pack has at most 1, however much hardware it has
    econ: () => mix.econ / normal.econ };
  const scale = m => m.min === undefined ? m : { ...m, min: m.min * share[m.role]() };
  const { per_player, per_pack } = config.minimums;
  // The draft set normally has a little more economy than its packs need. With more in every pack, that's enough.
  const perPlayer = m => m.role === 'econ' && mix.econ > normal.econ ? { ...m, min: Math.max(m.min, mix.econ * rounds) } : scale(m);
  return { ...config,
    packs: { ...config.packs, [side]: { ...config.packs[side], slots: DEFAULTS.packs[side].slots.map(s => ({ ...s, count: mix.slots[s.slot] })) } },
    minimums: { per_player: { ...per_player, [side]: DEFAULTS.minimums.per_player[side].map(perPlayer) },
      per_pack: { ...per_pack, [side]: DEFAULTS.minimums.per_pack[side].map(scale) } } };
}

/** The stored mix of a side, or null if there's none that can be used. */
function readMix(stored, side, problems) {
  const slots = stored.packs?.[side]?.slots, mins = stored.minimums?.per_pack?.[side], mix = mixOf(DEFAULTS, side);
  if (slots === undefined && mins === undefined) return null;
  const count = v => Number.isInteger(v) && v >= 0 && v <= PACK_SIZE;
  const read = (list, key, value, into) => list === undefined || (Array.isArray(list) && list.every(x => {
    if (!isObj(x) || typeof x[key] !== 'string' || !Object.hasOwn(into, x[key]) || !count(x[value])) return false;
    into[x[key]] = x[value];
    return true;
  }));
  if (slots !== undefined) for (const slot of Object.keys(mix.slots)) mix.slots[slot] = 0; // a slot that isn't in the list has none
  const once = slots === undefined || (Array.isArray(slots) && new Set(slots.map(x => x?.slot)).size === slots.length);
  if (once && read(slots, 'slot', 'count', mix.slots) && read(mins, 'role', 'min', mix) && !mixProblems(side, mix).length) return mix;
  problems.push(`the slots of ${SIDE[side]} packs can't be used, so the default ones are`);
  return null;
}

/** What to store for another mix of one side. */
export function withMix(stored, side, mix) {
  const now = usable(stored) ? stored : {}, normal = mixOf(DEFAULTS, side), part = v => isObj(v) ? v : {};
  const put = (o, key, value) => { const { [key]: _, ...rest } = part(o), out = value === undefined ? rest : { ...rest, [key]: value }; return Object.keys(out).length ? out : undefined; };
  const slots = sameMix({ ...mix, econ: 0 }, { ...normal, econ: 0 }) ? undefined : { slots: Object.entries(mix.slots).map(([slot, count]) => ({ slot, count })) };
  const econ = mix.econ === normal.econ ? undefined : [{ role: 'econ', min: mix.econ }];
  return changed(stored, { packs: put(now.packs, side, slots), minimums: put(now.minimums, 'per_pack', put(now.minimums?.per_pack, side, econ)) });
}

/* ---------- the starter pack and copy limits ---------- */

function readStarter(list, facts, problems) {
  if (!Array.isArray(list)) {
    problems.push('the starter pack can\'t be read, so the default one is used');
    return DEFAULTS.starter_pack;
  }
  return readCards(list, 'copies', 1, facts, why => problems.push(`${why}, so it's left out of the starter pack`))
    .map(({ card, n }) => ({ code: card.code, title: card.title, copies: Math.min(n, card.deckLimit) }));
}

function readLimits(list, facts, problems) {
  if (!Array.isArray(list)) {
    problems.push('the copy limits can\'t be read, so the default ones are used');
    return [];
  }
  return readCards(list, 'limit', 0, facts, why => problems.push(`${why}, so its copy limit isn't used`))
    .map(({ card, n }) => ({ code: card.code, title: card.title, limit: Math.min(n, DEFAULTS.copies.highest_limit), normal: card.limit }))
    .filter(c => c.limit !== c.normal).map(({ normal, ...c }) => c);
}

/** The cards of a stored list, each once, with the number under key, which is at least least. bad(why): one can't be used. */
function readCards(list, key, least, facts, bad) {
  const byCode = new Map(facts.map(c => [c.code, c])), byTitle = new Map(facts.map(c => [c.title, c])), out = new Map();
  for (const x of list) {
    const card = isObj(x) && (byCode.get(x.code) || byTitle.get(x.title));
    if (!card) bad(`${isObj(x) && typeof x.title === 'string' && x.title ? x.title.slice(0, 80) : 'a card'} isn't known`);
    else if (card.ffg) bad(`${card.title} is an FFG card`);
    else if (!Number.isInteger(x[key]) || x[key] < least) bad(`${card.title} has no valid number`);
    else out.set(card.code, { card, n: x[key] });
  }
  return [...out.values()];
}

/* ---------- what to store ---------- */

/** What to store after a change, or null if nothing is changed any more. Settings from another version of the app are replaced. */
function changed(stored, change) {
  const next = { ...(usable(stored) ? stored : { version: DEFAULTS.version }), ...change };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  return Object.keys(next).length > 1 ? next : null;
}

/** What to store for another starter pack. */
export function withStarter(stored, list) {
  const key = pack => JSON.stringify(pack.map(s => [s.code, s.copies]).sort());
  return changed(stored, { starter_pack: key(list) === key(DEFAULTS.starter_pack) ? undefined : list.map(({ code, title, copies }) => ({ code, title, copies })) });
}

/** What to store for another copy limit. card: from withFacts(), with its default limit. Changes to cards this device doesn't know stay. */
export function withLimit(stored, card, limit) {
  const list = usable(stored) && Array.isArray(stored.copies?.changed_limits) ? stored.copies.changed_limits : [];
  const others = list.filter(x => isObj(x) && x.code !== card.code && x.title !== card.title);
  return withLimits(stored, limit === card.limit ? others : [...others, { code: card.code, title: card.title, limit }]);
}
export const withoutLimits = stored => withLimits(stored, []);

function withLimits(stored, list) {
  const { changed_limits: _, ...rest } = usable(stored) && isObj(stored.copies) ? stored.copies : {};
  const copies = list.length ? { ...rest, changed_limits: list } : rest;
  return changed(stored, { copies: Object.keys(copies).length ? copies : undefined });
}
