// Normal packs online: which draft sets are valid, how packs are passed, and what a pick does. Everyone picks at the same time.
//
// Seats are counted from 0 here, and rounds too. Every kind of draft has the same functions, see KINDS in table.js. A game is:
//   round   the round being drafted, 8 when the draft is over
//   queues  for each seat: the packs that wait there, the first one in front of the player. A pack is named by the seat that opened it
//   taken   for each pack of this round: the cards that are gone from it
//   pools   for each seat: the cards picked, in order
// The packs are stored only once, see arranged(). If seats were removed before the start, the packs of the last seats aren't used.

export const players = { min: 2, max: 10 };

const SIZE = 15;
const ROUNDS = ['corp', 'corp', 'corp', 'agenda', 'runner', 'runner', 'runner', 'runner'];
/** The round of a pack in the request, where rounds are counted from 1 for each kind. */
const roundOf = p => ROUNDS.indexOf(p.kind) + p.round - 1;

/** What's wrong with the packs of a request, or null. Each is { kind, round, seat, cards }, and the cards are already checked. */
export function problem(packs, n) {
  const count = kind => ROUNDS.filter(k => k === kind).length, whole = (x, max) => Number.isInteger(x) && x >= 1 && x <= max;
  const right = packs.length === ROUNDS.length * n
    && packs.every(p => ROUNDS.includes(p.kind) && whole(p.round, count(p.kind)) && whole(p.seat, n) && p.cards.length === SIZE)
    && new Set(packs.map(p => `${roundOf(p)}/${p.seat}`)).size === packs.length;
  return right ? null : 'Normal packs are 3 Corp packs, 1 agenda pack and 4 Runner packs for every seat, with 15 cards each.';
}

/** The packs in the order they're stored: by round, and then by seat. */
export const arranged = packs => packs.toSorted((a, b) => roundOf(a) - roundOf(b) || a.seat - b.seat);
const packAt = (packs, round, seat) => packs[round * (packs.length / ROUNDS.length) + seat].cards;

/** Everyone opens a pack. */
const opened = (game, round) => ({ ...game, round, queues: game.pools.map((_, seat) => round < ROUNDS.length ? [seat] : []), taken: game.pools.map(() => []) });

/** A new game for so many players. */
export const start = (packs, n) => opened({ pools: Array.from({ length: n }, () => []) }, 0);

/** The seat that gets a pack next: to the left in the first round, which is the next seat, then to the right, and so on. */
const nextSeat = (game, seat) => { const n = game.pools.length; return (seat + (game.round % 2 ? n - 1 : 1)) % n; };

/** What a seat has to pick from now, as a number that's different for every pick, or null. */
export const waiting = (packs, game, seat) => game.queues[seat].length ? game.pools[seat].length + 1 : null;

export const over = (packs, game) => game.round === ROUNDS.length;

/** The part of a pick that's special to normal packs: n, the number of the player's pick from 1 to 120, and the card. */
export const validPick = ({ n, card, ...more }) => Number.isInteger(n) && typeof card === 'string' && !Object.keys(more).length;

/** What's left of the pack in front of a seat. */
function inFront(packs, game, seat) {
  const [pack] = game.queues[seat];
  return packAt(packs, game.round, pack).filter(c => !game.taken[pack].includes(c));
}

/** The game after a pick. If the pick isn't allowed, or was made already, it's the same game. */
export function pick(packs, game, seat, { n, card }) {
  if (n !== waiting(packs, game, seat) || !inFront(packs, game, seat).includes(card)) return game;
  const [pack, ...rest] = game.queues[seat], gone = [...game.taken[pack], card], to = nextSeat(game, seat);
  let queues = game.queues.with(seat, rest);
  if (gone.length < SIZE) queues = queues.with(to, [...queues[to], pack]);
  const next = { ...game, queues, taken: game.taken.with(pack, gone), pools: game.pools.with(seat, [...game.pools[seat], card]) };
  // A pack with cards always waits somewhere, so with nothing waiting the round is over.
  return queues.some(q => q.length) ? next : opened(next, game.round + 1);
}

/** The game after a random pick for the seat, which has to have something to pick from. below: n -> one of 0 to n - 1. */
export function randomPick(packs, game, seat, below) {
  const left = inFront(packs, game, seat);
  return pick(packs, game, seat, { n: waiting(packs, game, seat), card: left[below(left.length)] });
}

/**
 * What a player may see: the pack in front of them, or null, what they picked, and how many packs wait at each seat. Nothing of anyone else's
 * packs or picks. The round is from 1 here, up to rounds. kinds: the kind of pack in each round, so the app knows what an unknown card is.
 */
export const view = (packs, game, seat) => ({
  round: Math.min(game.round + 1, ROUNDS.length), rounds: ROUNDS.length, kinds: ROUNDS, left: game.round % 2 === 0,
  pack: game.queues[seat].length ? inFront(packs, game, seat) : null,
  picks: game.pools[seat], waiting: game.queues.map(q => q.length),
});
