// Counting, without making packs: what a draft set would be short of. No page or storage access.
import { DEFAULTS } from './config.js';
import { FACTIONS, GRID, setAside, starterPack, sum, supply, tableFor } from './generate.js';

const MIN_PLAYERS = 2;
// What a draft set can be short of, for people. Slots, then roles, then factions.
const NAMES = { ice: 'ICE', operation: 'operations', asset: 'assets', upgrade: 'upgrades', agenda: 'agendas', breaker: 'icebreakers', program: 'programs',
  hardware: 'hardware', resource: 'resources', event: 'events', flex: 'cards for the flex slots', any: 'cards',
  barrier: 'barriers', gate: 'code gates', sentry: 'sentries', etr: 'end-the-run ICE', econ: 'economy cards', fracter: 'fracters', decoder: 'decoders',
  killer: 'killers', console: 'consoles',
  'haas-bioroid': 'Haas-Bioroid cards', jinteki: 'Jinteki cards', nbn: 'NBN cards', 'weyland-consortium': 'Weyland cards', anarch: 'Anarch cards',
  criminal: 'Criminal cards', shaper: 'Shaper cards' };

/** What one part is short of, by card type and by role: { copies, types, roles }, the last two as [{ what, short }]. */
function shortOf(t, part, have) {
  const copies = supply(t, part, have, false), left = new Map([...part.slots].map(([sl, k]) => [sl, k - copies.filter(c => c.type === sl).length]));
  // What a type has too much of can fill the flex slots.
  const spare = sum(part.flexTypes.map(sl => Math.max(0, -left.get(sl))));
  const types = [...left].map(([sl, k]) => ({ what: sl, short: sl === 'flex' ? k - spare : k })).filter(x => x.short > 0);
  const roles = [...part.limits].filter(([tag]) => !['points', 'heavy', 'power', ...part.slots.keys()].includes(tag))
    .map(([role, [lo]]) => ({ what: role, short: lo - roomFor(part, copies.filter(c => c.tags.includes(role))) })).filter(x => x.short > 0);
  return { copies, types, roles };
}

/** How many of these copies fit in the slots of a part. */
function roomFor(part, copies) {
  let fit = 0, spare = 0; // spare: could go in a flex slot
  for (const [sl, places] of part.slots) {
    const n = copies.filter(c => c.type === sl).length;
    fit += Math.min(n, places);
    if (part.flexTypes.includes(sl)) spare += Math.max(0, n - places);
  }
  return fit + Math.min(spare, part.slots.get('flex') || 0);
}

/**
 * How many cards you'd have to print at least, without making packs: { missing, total }. input: as for makeDraftSet, without a
 * seed and randomFrom. It leaves out the rules that depend on the exact mix, such as faction balance.
 */
export function countMissing(input) {
  const t = tableFor(input), starter = starterPack(input), { rest: have, short } = setAside(input, starter);
  let missing = sum(short.values()), total = starter.length * (input.request.type === 'grid' ? GRID.players : t.players);
  for (const part of t.parts) {
    total += part.size * part.count;
    const { types, roles } = shortOf(t, part, have);
    // Shortages of two roles only add up if no card has both, such as a barrier and an economy card.
    const together = (a, b) => t.cards.some(c => c.limit && c.side === part.side && c.roles.includes(a) && c.roles.includes(b));
    const most = (from, used) => Math.max(0, ...from.map((r, i) => used.some(u => together(u, r.what)) ? 0
      : r.short + most(from.slice(i + 1), [...used, r.what])));
    // One card can fill both a type and a role.
    missing += Math.max(sum(types.map(x => x.short)), most(roles, []));
  }
  return { missing, total };
}

/**
 * What a draft set would be short of if you owned every card, as text such as "Corp economy cards", or []. Then it can't be made. It
 * only counts, so [] doesn't prove that packs are possible. input: { config, cards, request }, the request without a seed.
 * kind: only the 'corp', 'runner' or 'agenda' packs.
 */
export function whatsShort(input, kind) {
  const t = tableFor(input), all = new Map(input.cards.map(c => [c.code, Infinity]));
  return t.parts.filter(part => !kind || part.kind === kind).flatMap(part => {
    const { copies, types, roles } = shortOf(t, part, all), side = part.kind === 'agenda' ? '' : part.kind === 'corp' ? 'Corp ' : 'Runner ';
    return [...types, ...roles].sort((a, b) => b.short - a.short).map(x => side + NAMES[x.what]).concat(shortFactions(part, copies).map(f => NAMES[f]), shortPoints(part, copies));
  });
}

/** Whether the agenda packs can't reach their points, even with the agendas that have the most. */
function shortPoints(part, copies) {
  if (part.kind !== 'agenda') return [];
  const best = copies.map(c => c.points).sort((a, b) => b - a).slice(0, part.size * part.count);
  return sum(best) < part.limits.get('points')[0] ? ['agenda points'] : [];
}

/** The factions that can't reach their share. Even if every neutral card is used, the rest of the packs must be faction cards. */
function shortFactions(part, copies) {
  if (part.kind === 'agenda' || !part.factions.length) return [];
  const of = f => copies.filter(c => c.tags.includes(f)).length, neutral = copies.length - sum(FACTIONS[part.side].map(of));
  const least = (1 / part.factions.length - part.balance.faction_share_tolerance) * (part.size * part.count - neutral);
  return part.factions.filter(f => of(f) < least);
}

/** How many copies of each card the packs may use. copies: see lists.js. queued: count those in the print queue too. */
export const usable = (copies, inDecks, queued = false) => new Map([...copies].map(([code, c]) =>
  [code, c.free + (inDecks ? sum(c.decks.map(d => d.n)) : 0) + (queued ? c.queued : 0)]));

/** Why a draft set can't be made whatever you own, as text, or ''. input: as for whatsShort. */
export function whyImpossible({ config, cards, request }) {
  const short = (change, settings = config) => whatsShort({ config: settings, cards, request: { ...request, ...change } });
  const enough = (change, settings) => !short(change, settings).length;
  const [what] = short();
  if (!what) return '';
  if (request.starter && enough({ starter: false })) {
    return `Too few ${what} are left for the packs, because ${request.singleton ? 'the cards in the starter pack aren\'t in singleton packs. Remove some of them.'
      : 'cards with a full set in the starter pack aren\'t in them. Lower the count of some.'}`;
  }
  if (config.copies.changed_limits.length && enough({}, { ...config, copies: { ...config.copies, changed_limits: [] } })) {
    return `Too few ${what} are left for the packs, because of your copy limits. Raise some of them, or turn off Selected cards only.`;
  }
  if (config.changed_slots?.length && enough({}, { ...config, packs: DEFAULTS.packs, minimums: DEFAULTS.minimums })) {
    return `Too few ${what} for the packs, because of your slot settings. Change the slots${request.type === 'normal' && request.players > MIN_PLAYERS ? ', or draft with fewer players' : ''}.`;
  }
  if (!request.singleton) return `There aren't enough ${what} for this draft set.`;
  let most = request.type === 'normal' ? request.players - 1 : 0;
  while (most >= MIN_PLAYERS && !enough({ players: most })) most--;
  return most >= MIN_PLAYERS ? `One copy of each card only works for up to ${most} players: there aren't enough different cards for ${request.players}.`
    : 'There aren\'t enough different cards for a draft set with one copy of each.';
}
