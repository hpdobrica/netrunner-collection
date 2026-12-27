// Counting, without making packs: what a draft set would be short of. No page or storage access.
import { GRID, setAside, starterPack, sum, supply, tableFor } from './generate.js';

const MIN_PLAYERS = 2;

/**
 * How many cards you'd have to print at least, without making packs: { missing, total }. input: as for makeDraftSet, without a
 * seed and randomFrom. It leaves out the rules that depend on the exact mix, such as faction balance.
 */
export function countMissing(input) {
  const t = tableFor(input), starter = starterPack(input), { rest: have, short } = setAside(input, starter);
  let missing = sum(short.values()), total = starter.length * (input.request.type === 'grid' ? GRID.players : t.players);
  for (const part of t.parts) {
    total += part.size * part.count;
    const copies = supply(t, part, have, false), left = new Map([...part.slots].map(([sl, k]) => [sl, k - copies.filter(c => c.type === sl).length]));
    // What a type has too much of can fill the flex slots.
    const spare = sum(part.flexTypes.map(sl => Math.max(0, -left.get(sl))));
    const types = sum([...left].map(([sl, k]) => Math.max(0, sl === 'flex' ? k - spare : k)));

    const roles = [...part.limits].filter(([tag]) => !['points', 'heavy', 'power', ...part.slots.keys()].includes(tag))
      .map(([role, [lo]]) => ({ role, short: lo - copies.filter(c => c.tags.includes(role)).length })).filter(r => r.short > 0);
    // Shortages of two roles only add up if no card has both, such as a barrier and an economy card.
    const together = (a, b) => t.cards.some(c => c.limit && c.side === part.side && c.roles.includes(a) && c.roles.includes(b));
    const most = (from, used) => Math.max(0, ...from.map((r, i) => used.some(u => together(u, r.role)) ? 0
      : r.short + most(from.slice(i + 1), [...used, r.role])));
    // One card can fill both a type and a role.
    missing += Math.max(types, most(roles, []));
  }
  return { missing, total };
}

/**
 * Whether there are enough cards for a draft set if you owned them all. Singleton packs for many players need more different cards
 * than there are. It only counts, like countMissing, so true doesn't prove that packs are possible. request: without a seed.
 */
export function enoughCards({ config, cards, request }) {
  const all = new Map(cards.map(c => [c.code, Infinity]));
  return !countMissing({ config, cards, owned: all, request }).missing;
}

/** How many copies of each card the packs may use. copies: see lists.js. queued: count those in the print queue too. */
export const usable = (copies, inDecks, queued = false) => new Map([...copies].map(([code, c]) =>
  [code, c.free + (inDecks ? sum(c.decks.map(d => d.n)) : 0) + (queued ? c.queued : 0)]));

/** Why a draft set can't be made whatever you own, as text, or ''. input: { config, cards, request }, the request without a seed. */
export function whyImpossible({ config, cards, request }) {
  const enough = change => enoughCards({ config, cards, request: { ...request, ...change } });
  if (enough()) return '';
  if (request.starter && enough({ starter: false })) {
    return `Too few cards are left for the packs, because ${request.singleton ? 'the cards in the starter pack aren\'t in singleton packs. Remove some of them.'
      : 'cards with a full set in the starter pack aren\'t in them. Lower the count of some.'}`;
  }
  if (!request.singleton) return 'There aren\'t enough different cards for this draft set.';
  let most = request.type === 'normal' ? request.players - 1 : 0;
  while (most >= MIN_PLAYERS && !enough({ players: most })) most--;
  return most >= MIN_PLAYERS ? `Singleton only works for up to ${most} players: there aren't enough different cards for ${request.players}.`
    : 'There aren\'t enough different cards for a singleton draft set.';
}
