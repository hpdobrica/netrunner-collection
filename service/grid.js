// Grid drafts online: which draft sets are valid, and what a pick does. The rules themselves are the app's own.
//
// Seats are counted from 0 here. A game is the state of static/draft/rules.js without the cards of its stages, which are stored
// only once, in the packs. Every kind of draft has the same functions, see KINDS in table.js.
import { applyPick, createDraft, currentTurn, isDone, packSlots } from '../static/draft/rules.js';
import { stagesOf } from '../static/draft/pools.js';

export const players = { min: 2, max: 2 };

const SHAPE = [...Array(15).fill(['corp', 9]), ...Array(2).fill(['agenda', 15]), ...Array(21).fill(['runner', 9])];

/** What's wrong with the packs of a request, or null. Each is { kind, cards }, and the cards are already checked. */
export function problem(packs) {
  const right = packs.length === SHAPE.length && packs.every((p, i) => p.kind === SHAPE[i][0] && p.cards.length === SHAPE[i][1]);
  return right ? null : 'A grid draft has 15 Corp grids, 2 agenda packs and 21 Runner grids, in this order.';
}

/** The packs in the order they're stored: they came in the order they're played. */
export const arranged = packs => packs;

/** The state for rules.js, with all cards. It never leaves the service. */
const full = (packs, game) => ({ ...game, stages: stagesOf(packs) });
const stored = ({ stages, starter, ...game }) => game;

/** A new game. Seat 0 picks first in the first grid. */
export const start = packs => stored(createDraft({ stages: stagesOf(packs) }));

/** What a seat has to pick from now, as a number that's different for every pick, or null. */
export function waiting(packs, game, seat) {
  const turn = currentTurn(full(packs, game));
  return turn?.player === seat ? game.picks.length + 1 : null;
}

export const over = (packs, game) => isDone(full(packs, game));

/** The part of a pick that's special to grid drafts: n, the number of the turn from 1, and a line and index, or slots. */
export const validPick = ({ n, ...take }) => Number.isInteger(n) && (Object.keys(take).sort().join() === 'index,line'
  ? ['row', 'col'].includes(take.line) && [0, 1, 2].includes(take.index)
  : Object.keys(take).join() === 'slots' && Array.isArray(take.slots) && take.slots.length <= 2 && take.slots.every(Number.isInteger));

/** The game after a pick. If the pick isn't allowed, or was made already, it's the same game. */
export function pick(packs, game, seat, { n, ...take }) {
  if (n !== waiting(packs, game, seat)) return game;
  try {
    return stored(applyPick(full(packs, game), { ...take, player: seat }));
  } catch {
    return game; // a line that's taken, or the wrong cards
  }
}

/** The game after a random pick for the seat, which has to have something to pick from. below: n -> one of 0 to n - 1. */
export function randomPick(packs, game, seat, below) {
  const state = full(packs, game), turn = currentTurn(state), n = game.picks.length + 1;
  if (turn.type === 'grid') return pick(packs, game, seat, { n, ...turn.lines[below(turn.lines.length)] });
  const left = packSlots(state.stages[state.stage], turn.pack).filter(i => state.owners[i] === null), slots = [];
  while (slots.length < turn.count) slots.push(...left.splice(below(left.length), 1));
  return pick(packs, game, seat, { n, slots });
}

/**
 * What the players may see: a state for rules.js and pick.js that has only the cards that are face up now. Of the two agenda packs that's the
 * one being picked from. Both players see the same.
 */
export function view(packs, game) {
  const state = full(packs, game), turn = currentTurn(state);
  const shown = s => turn.type === 'grid' ? s.cards : s.cards.map((c, i) => packSlots(s, turn.pack).includes(i) ? c : null);
  return { ...game, stages: state.stages.map((s, i) => ({ kind: s.kind, type: s.type, cards: i === state.stage ? shown(s) : [] })) };
}
