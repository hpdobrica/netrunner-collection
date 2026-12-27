// The rules of a 2-player draft with everything face up: (state, pick) -> new state. No page or storage access, so
// the same code can check a pick that came in from another device. Cards are opaque strings (card codes).
//
// A draft is a list of stages. A 'grid' stage is 3x3: the first player takes a row or column, the second takes one
// from what is left (2 or 3 cards), and the rest is discarded. A 'passed' stage is one pack per player, one after the
// other in its cards: player 0 starts with the first pack, player 1 with the second. Each round both take 2 cards from
// the pack they hold (1 if that is all it has) and then swap packs, until the packs are empty. First pick alternates from
// stage to stage. Players can start with some cards, the same for both.

export const LINES = ['row', 'col'].flatMap(line => [0, 1, 2].map(index => ({ line, index })));

/** The slots of a row or column of a 3x3 grid, numbered 0-8 left to right, top to bottom. */
export const lineSlots = ({ line, index }) => [0, 1, 2].map(i => line === 'row' ? index * 3 + i : i * 3 + index);

/** The slots of one pack (0 or 1) of a 'passed' stage. */
export const packSlots = (stage, pack) => {
  const size = stage.cards.length / 2;
  return Array.from({ length: size }, (_, i) => pack * size + i);
};

const check = (ok, msg) => { if (!ok) throw new Error(msg); };

/**
 * stages: [{ kind, type: 'grid' | 'passed', cards }], first: the player (0 or 1) who picks first in the first stage. starter: the
 * cards each player starts with.
 */
export function createDraft({ stages, first = 0, starter = [] }) {
  check(first === 0 || first === 1, 'First player must be 0 or 1.');
  check(stages.length > 0, 'The draft has no cards.');
  for (const s of stages) {
    check(['grid', 'passed'].includes(s.type), `Unknown stage type: ${s.type}`);
    check(s.cards.length > 0, 'A stage has no cards.');
    check(s.type !== 'grid' || s.cards.length === 9, 'A grid needs exactly 9 cards.');
    check(s.type !== 'passed' || s.cards.length % 2 === 0, 'Both packs need the same number of cards.');
  }
  return {
    first,
    starter: [...starter],
    stages: stages.map(s => ({ kind: s.kind, type: s.type, cards: [...s.cards] })),
    stage: 0,   // the stage being drafted; stages.length when the draft is over
    turn: 0,    // turns taken in this stage
    owners: stages[0].cards.map(() => null), // who took each slot of this stage
    picks: [],  // every pick so far, in order: { player, stage, slots, cards }
  };
}

export const isDone = state => state.stage >= state.stages.length;

/** Who starts a stage. */
export const firstOf = (state, stage = state.stage) => (state.first + stage) % 2;

/** Whose turn it is and what they can take, or null when the draft is over. */
export function currentTurn(state) {
  if (isDone(state)) return null;
  const s = state.stages[state.stage];
  const player = (firstOf(state) + state.turn) % 2;
  if (s.type === 'grid') return { player, type: 'grid', lines: LINES.filter(l => openSlots(state, l).length) };
  const round = Math.floor(state.turn / 2), pack = (player + round) % 2; // counted from 0 here
  const slots = packSlots(s, pack), left = slots.filter(i => state.owners[i] === null).length;
  return { player, type: 'passed', pack, round: round + 1, rounds: Math.ceil(slots.length / 2), count: Math.min(2, left) };
}

/** The slots of a row or column that can still be taken. */
export const openSlots = (state, line) => lineSlots(line).filter(i => state.owners[i] === null);

/**
 * Applies a pick and returns the new state; the old one isn't changed. Throws if the pick isn't allowed.
 * pick: { player, line: 'row' | 'col', index: 0-2 } in a grid, { player, slots: [..] } from a passed pack.
 */
export function applyPick(state, pick) {
  const turn = currentTurn(state);
  check(turn, 'The draft is over.');
  check(pick.player === turn.player, 'It is the other player\'s turn.');
  const s = state.stages[state.stage];
  let slots;
  if (turn.type === 'grid') {
    check(LINES.some(l => l.line === pick.line && l.index === pick.index), 'Pick a row or a column.');
    slots = openSlots(state, pick);
    check(slots.length, 'That row or column is already taken.');
  } else {
    check(Array.isArray(pick.slots) && pick.slots.length === turn.count && new Set(pick.slots).size === turn.count,
      `Pick ${turn.count} card${turn.count === 1 ? '' : 's'}.`);
    check(pick.slots.every(i => packSlots(s, turn.pack).includes(i)), 'Pick from the pack you hold.');
    check(pick.slots.every(i => state.owners[i] === null), 'That card is already taken.');
    slots = [...pick.slots];
  }
  const owners = state.owners.map((o, i) => slots.includes(i) ? pick.player : o);
  const picks = [...state.picks, { player: pick.player, stage: state.stage, slots, cards: slots.map(i => s.cards[i]) }];
  const over = s.type === 'grid' ? state.turn === 1 : owners.every(o => o !== null);
  if (!over) return { ...state, owners, picks, turn: state.turn + 1 };
  const stage = state.stage + 1;
  return { ...state, stage, turn: 0, owners: (state.stages[stage]?.cards || []).map(() => null), picks };
}

/**
 * A player's cards: those they started with, then those they took, in order. kinds: only those taken from stages of these kinds.
 * Drafts from before there were starter packs have no starter.
 */
export const poolOf = (state, player, kinds = null) => [...(!kinds && state.starter || []), ...state.picks
  .filter(p => p.player === player && (!kinds || kinds.includes(state.stages[p.stage].kind)))
  .flatMap(p => p.cards)];
