// The rules that all online drafts share: seats, who is away, random picks, the host, and saving the pools. See docs/draft-service-spec.md.
// No network, storage or clock, so the tests can run it on its own. What's special to a kind of draft is in KINDS.
//
// A draft is two values. `draft` never changes: { type, key, players, packs, starter }. `state` is everything else. The functions
// return a new state, or the same object if nothing changed: then there is nothing to write.
//
// ctx is what they need to know from outside: { now, seen, random }.
//   now     the time in milliseconds
//   seen    Map of player number -> when the open connection of that player was last heard of: its last ping, or when it was
//           opened. Players without an open connection aren't in it
//   random  () -> from 0 up to, but not including, 1
import * as grid from './grid.js';

/** The kinds of drafts, by the `type` of a request. */
export const KINDS = { grid };

const MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const AWAY = 5 * MINUTE;       // without a connection, or with something to pick
export const SILENT = 90e3;           // a connection without a ping for longer counts as lost
export const LIFE = 7 * DAY, IDLE = 3 * DAY; // since the draft was made, and since the last pick
export const MAX = { name: 20, losses: 30, moves: 10, continued: 10, joined: 20, opened: 10 };

/** A request or message that the app would never send. The text says what's wrong with it. */
export class Invalid extends Error {}
const check = (ok, text) => { if (!ok) throw new Invalid(text); };

const isObject = o => !!o && typeof o === 'object' && !Array.isArray(o);
const hasOnly = (o, keys) => isObject(o) && Object.keys(o).sort().join() === [...keys].sort().join();
const isKey = s => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
const isCard = s => typeof s === 'string' && /^[0-9]{5}$/.test(s);
// Something visible in it, no control characters, and none that change the direction of the text around the name.
const isName = s => typeof s === 'string' && s === s.trim() && s !== '' && [...s].length <= MAX.name && /[\p{L}\p{N}\p{P}\p{S}]/u.test(s)
  && !/[\p{Cc}\p{Cs}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(s);

/** Throws if a request to start a draft online isn't exactly right. body: the parsed JSON. */
export function checkRequest(body) {
  check(hasOnly(body, ['type', 'draftKey', 'host', 'players', 'packs', 'starter']), 'Wrong fields.');
  check(typeof body.type === 'string' && Object.hasOwn(KINDS, body.type), 'Unknown type of draft.');
  const kind = KINDS[body.type];
  check(isKey(body.draftKey), 'The draft key is wrong.');
  check(hasOnly(body.host, ['id', 'name']) && isKey(body.host.id) && isName(body.host.name), 'The host is wrong.');
  check(Number.isInteger(body.players) && body.players >= kind.players.min && body.players <= kind.players.max, 'Wrong number of players.');
  check(Array.isArray(body.packs) && body.packs.every(p => hasOnly(p, ['kind', 'round', 'seat', 'cards']) && Array.isArray(p.cards)), 'The packs are wrong.');
  check(body.packs.every(p => p.cards.every(isCard)), 'A pack has something else than card codes.');
  check(body.packs.every(p => new Set(p.cards).size === p.cards.length), 'A pack has a card twice.');
  check(Array.isArray(body.starter) && body.starter.every(isCard), 'The starter pack is wrong.');
  const wrong = kind.problem(body.packs, body.players);
  check(!wrong, wrong);
}

const emptySeat = no => ({ no, id: null });
const newPlayer = (no, { id, name }) => ({ no, id, name,
  gone: null,      // when the connection was lost. Only saved during the draft
  losses: 0,       // how often that was saved
  since: null,     // when what they have to pick from now came to them
  random: false,   // random picks are on
  continued: 0,    // how often they ended random picks
  saved: false }); // their device has the pool

/** A new draft from a request that was checked. key: the hash of its draft key. -> { draft, state } */
export function newDraft(body, key, now) {
  return {
    draft: { type: body.type, key, players: body.players, packs: body.packs.map(({ kind, cards }) => ({ kind, cards })), starter: body.starter },
    state: {
      phase: 'open', // 'open' or 'closed' to new players, then 'drafting', then 'finished'
      host: 1,       // the player's number
      players: [newPlayer(1, body.host), ...Array.from({ length: body.players - 1 }, (_, i) => emptySeat(i + 2))], // in the order of the seats
      next: body.players + 1, // the next new number. None is used twice
      joined: 1, opened: 0,   // counted for the limits
      moves: 0, movedAt: null, // of the host role
      made: now, picked: now, // when the draft was made, and when something was last picked
      game: null,
    },
  };
}

/** When the draft is to be deleted if nothing happens. */
export const expires = state => Math.min(state.made + LIFE, state.picked + IDLE);

const kindOf = draft => KINDS[draft.type];
const inLobby = state => state.phase === 'open' || state.phase === 'closed';
const playerOf = (state, no) => state.players.find(p => p.no === no && p.id) || null;
const change = (state, no, what) => ({ ...state, players: state.players.map(p => p.no === no ? { ...p, ...what } : p) });
const below = ctx => n => Math.floor(ctx.random() * n);

const connected = (p, { now, seen }) => seen.has(p.no) && now - seen.get(p.no) <= SILENT;
/** When the connection was lost, or null if it's there. A phone that went silent is gone since its last ping, or since the start if that's later. */
const goneSince = (p, ctx) => connected(p, ctx) ? null : Math.max(ctx.seen.get(p.no) ?? 0, p.gone ?? 0) || null;
const longAgo = (time, now) => time !== null && now - time >= AWAY;

/** Whether the host may turn on random picks for a player. After too many lost connections their time isn't exact any more, so then it doesn't count. */
const isAway = (p, ctx) => longAgo(p.since, ctx.now) || (p.losses < MAX.losses && longAgo(goneSince(p, ctx), ctx.now));
const hostIsAway = (p, ctx) => longAgo(p.since, ctx.now) || longAgo(goneSince(p, ctx), ctx.now);

/** Saves that a connection was lost, up to the limit. Before and after the draft it doesn't matter. */
function lose(state, p, gone) {
  if (state.phase !== 'drafting' || p.losses >= MAX.losses) return state;
  return change(state, p.no, { gone, losses: p.losses + 1 });
}

/** After the game changed: random picks, the times when something came to a player, and the end. */
function played(draft, state, game, ctx) {
  const kind = kindOf(draft), { packs } = draft;
  for (let again = true; again;) {
    again = false;
    state.players.forEach((p, seat) => {
      while (p.random && kind.waiting(packs, game, seat) !== null) { game = kind.randomPick(packs, game, seat, below(ctx)); again = true; }
    });
  }
  const before = state.game;
  const players = state.players.map((p, seat) => {
    const item = kind.waiting(packs, game, seat), same = before && item === kind.waiting(packs, before, seat);
    return same && !p.random ? p : { ...p, since: item === null ? null : ctx.now };
  });
  return { ...state, players, game, picked: game === before ? state.picked : ctx.now, phase: kind.over(packs, game) ? 'finished' : 'drafting' };
}

/** Makes another player the host if the host is away. Called after everything that happens. */
function moveHost(state, ctx) {
  if (state.phase !== 'drafting' || !hostIsAway(playerOf(state, state.host), ctx)) return state;
  if (state.moves >= MAX.moves && ctx.now - state.movedAt < HOUR) return state;
  const others = state.players.filter(p => p.no !== state.host && connected(p, ctx));
  const good = others.filter(p => !p.random && !hostIsAway(p, ctx));
  // Someone who can't end their random picks any more is better than nobody, or the draft could wait forever.
  const list = good.length ? good : others.filter(p => p.random && p.continued >= MAX.continued);
  return list.length ? { ...state, host: list[below(ctx)(list.length)].no, moves: state.moves + 1, movedAt: ctx.now } : state;
}

/**
 * A device joins or comes back. who: { id, name }, or { id } to come back only. ctx.seen still has the old connection of that player, if there is one.
 * -> { state, no }: the player's number, or { state, refused }: 'closed', 'full' or 'removed'.
 */
export function join(draft, state, who, ctx) {
  const p = state.players.find(q => q.id === who.id);
  if (p) {
    const here = { ...ctx, seen: new Map(ctx.seen).set(p.no, ctx.now) };
    return { state: moveHost(comeBack(state, p, ctx), here), no: p.no };
  }
  if (who.name === undefined) return { state, refused: 'removed' };
  if (state.phase !== 'open' || state.joined >= MAX.joined) return { state, refused: 'closed' };
  const seat = state.players.findIndex(q => !q.id);
  if (seat < 0) return { state, refused: 'full' };
  const players = state.players.with(seat, newPlayer(state.next, who));
  return { state: { ...state, players, next: state.next + 1, joined: state.joined + 1 }, no: state.next };
}

function comeBack(state, p, ctx) {
  const gone = goneSince(p, ctx);
  if (state.phase !== 'drafting' || gone === null) return state;
  // A phone that went silent has no saved time yet. Saving its return counts as a lost connection, or it could be done without end.
  const silent = p.gone === null, long = longAgo(gone, ctx.now);
  if (p.losses >= MAX.losses || (silent && !long)) return state;
  // After a long time they get a fresh 5 minutes to pick.
  return change(state, p.no, { gone: null, losses: p.losses + (silent ? 1 : 0), since: long && p.since !== null ? ctx.now : p.since });
}

/** The connection of a player closed. Not for one that was replaced by a newer one. last: when it was last heard of. */
export function left(state, no, last, now) {
  const p = playerOf(state, no);
  // A saved time stays: it's from the start, or past the limit.
  return p && p.gone === null ? lose(state, p, now - last > SILENT ? last : now) : state;
}

/**
 * The service started again. Players without a connection or a saved time are gone from now on, and get a fresh 5 minutes to pick. If a closing
 * connection was what started it, ctx.seen has to have that one, and left() comes next.
 */
export function restarted(state, ctx) {
  for (const p of state.players) {
    if (!p.id || p.gone !== null || ctx.seen.has(p.no) || state.phase !== 'drafting') continue;
    state = lose(state, p, ctx.now);
    if (p.since !== null) state = change(state, p.no, { since: ctx.now });
  }
  return state;
}

const ONLY_TYPE = ['start', 'close', 'open', 'end', 'continue', 'saved', 'look'];

/** Throws if a message isn't one that the app sends. */
export function checkMessage(draft, msg) {
  check(isObject(msg) && typeof msg.type === 'string', 'Not a message.');
  const { type, ...rest } = msg;
  if (type === 'join') check(isKey(rest.id) && (hasOnly(rest, ['id']) || (hasOnly(rest, ['id', 'name']) && isName(rest.name))), 'Wrong join.');
  else if (type === 'pick') check(kindOf(draft).validPick(rest), 'Wrong pick.');
  else if (type === 'remove' || type === 'random') check(hasOnly(rest, ['player']) && Number.isInteger(rest.player), `Wrong ${type}.`);
  else check(ONLY_TYPE.includes(type) && hasOnly(rest, []), 'Unknown message.');
}

/**
 * A message from a player, except join. msg was checked. What isn't allowed, or is done already, changes nothing.
 * -> { state, end, removed }: end if the draft is to be deleted, removed: the number of a player whose connection is to be closed.
 */
export function act(draft, state, no, msg, ctx) {
  const p = playerOf(state, no);
  if (!p) return { state, end: false, removed: null }; // removed a moment ago
  ctx = { ...ctx, seen: new Map(ctx.seen).set(no, ctx.now) }; // a message shows as much as a ping
  const next = (no === state.host && HOST[msg.type] || ANYONE[msg.type])?.(draft, state, p, msg, ctx) ?? state;
  return {
    state: moveHost(next, ctx),
    end: (msg.type === 'end' && no === state.host) || (next.phase === 'finished' && next.players.every(q => q.saved)),
    removed: msg.type === 'remove' && playerOf(state, msg.player) && !playerOf(next, msg.player) ? msg.player : null,
  };
}

const ANYONE = {
  pick(draft, state, p, { type, ...pick }, ctx) {
    if (state.phase !== 'drafting' || p.random) return state;
    const game = kindOf(draft).pick(draft.packs, state.game, state.players.indexOf(p), pick);
    return game === state.game ? state : played(draft, state, game, ctx);
  },
  continue(draft, state, p) {
    if (state.phase !== 'drafting' || !p.random || p.continued >= MAX.continued) return state;
    return change(state, p.no, { random: false, continued: p.continued + 1 });
  },
  saved: (draft, state, p) => state.phase !== 'finished' || p.saved ? state : change(state, p.no, { saved: true }),
};

const HOST = {
  start(draft, state, p, msg, ctx) {
    if (!inLobby(state) || state.players.some(q => !q.id)) return state;
    const players = state.players.map(q => connected(q, ctx) ? q : { ...q, gone: ctx.now, losses: 1 });
    for (let i = players.length - 1; i > 0; i--) {
      const j = below(ctx)(i + 1);
      [players[i], players[j]] = [players[j], players[i]];
    }
    return played(draft, { ...state, players }, kindOf(draft).start(draft.packs, players.length), ctx);
  },
  close: (draft, state) => state.phase === 'open' ? { ...state, phase: 'closed' } : state,
  open: (draft, state) => state.phase === 'closed' && state.opened < MAX.opened ? { ...state, phase: 'open', opened: state.opened + 1 } : state,
  remove(draft, state, p, { player }) {
    const target = state.players.find(q => q.no === player);
    if (!inLobby(state) || !target || target === p) return state;
    if (target.id) {
      return { ...state, phase: 'closed', next: state.next + 1, players: state.players.map(q => q === target ? emptySeat(state.next) : q) };
    }
    return state.players.length > kindOf(draft).players.min ? { ...state, players: state.players.filter(q => q !== target) } : state;
  },
  random(draft, state, p, { player }, ctx) {
    const target = playerOf(state, player);
    if (state.phase !== 'drafting' || !target || target === p || target.random || !isAway(target, ctx)) return state;
    return played(draft, change(state, player, { random: true }), state.game, ctx);
  },
};

/** Everything a player may see. Device IDs and what's still to come are never in it. The starter pack is sent on its own. */
export function view(draft, state, no, ctx) {
  const me = playerOf(state, no), drafting = state.phase === 'drafting';
  return {
    type: draft.type, phase: state.phase, you: no, host: state.host,
    continues: MAX.continued - me.continued,
    players: state.players.map(p => !p.id ? { no: p.no, name: null } : { no: p.no, name: p.name, connected: connected(p, ctx), random: p.random,
      away: drafting && !p.random && isAway(p, ctx), saved: p.saved }),
    game: state.game && kindOf(draft).view(draft.packs, state.game, state.players.indexOf(me)),
  };
}
