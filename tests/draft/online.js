// Tests of the draft service's rules: service/table.js and service/grid.js. The service itself isn't needed, nor the internet.
import { act, AWAY, checkMessage, checkRequest, expires, IDLE, join, KINDS, left, LIFE, MAX, newDraft, restarted, SILENT, view } from '../../service/table.js';
import { currentTurn, isDone, poolOf } from '../../static/draft/rules.js';
import { randomFrom } from '../../static/draft/random.js';

const SECOND = 1e3, MINUTE = 60e3, HOUR = 60 * MINUTE;
export const key = n => n.toString(16).padStart(32, '0');
export const NAMES = ['Ana', 'Ben', 'Cleo', 'Dan', 'Eva', 'Finn', 'Gia', 'Hal', 'Ida', 'Jo'];

/** A request for a grid draft in which every card is different, so each can be followed. */
export function gridRequest() {
  let code = 10000;
  const pack = (kind, size, i) => ({ kind, round: i + 1, seat: 1, cards: Array.from({ length: size }, () => String(code++)) });
  const packs = (kind, n, size) => Array.from({ length: n }, (_, i) => pack(kind, size, i));
  return { type: 'grid', draftKey: key(999), host: { id: key(1), name: NAMES[0] }, players: 2, starter: ['30075', '30075'],
    packs: [...packs('corp', 15, 9), ...packs('agenda', 2, 15), ...packs('runner', 21, 9)] };
}

// A tiny kind of draft for more than 2 players, where nobody waits for anyone: every seat has 3 cards of its own to pick one by one.
const own = {
  players: { min: 2, max: 10 },
  problem: () => null,
  arranged: packs => packs,
  start: (packs, n) => ({ picks: Array(n).fill(0) }),
  waiting: (packs, g, seat) => g.picks[seat] < 3 ? g.picks[seat] + 1 : null,
  over: (packs, g) => g.picks.every(n => n === 3),
  validPick: p => Number.isInteger(p.n),
  pick: (packs, g, seat, { n }) => n === g.picks[seat] + 1 && n <= 3 ? { picks: g.picks.with(seat, n) } : g,
  randomPick: (packs, g, seat) => ({ picks: g.picks.with(seat, g.picks[seat] + 1) }),
  view: (packs, g, seat) => ({ mine: g.picks[seat] }),
};
KINDS.own = own;
const ownRequest = players => ({ ...gridRequest(), type: 'own', players, packs: [] });

const freeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };

/** A draft with its phones, as the service will run it. Phones are 1, 2 and so on, and the host has phone 1. */
export class Table {
  constructor(request = gridRequest(), seed = 'online') {
    this.now = 1e12;
    this.random = randomFrom(seed).random;
    checkRequest(request);
    const { draft, state } = newDraft(request, 'hash', this.now);
    this.draft = freeze(draft); this.state = freeze(state);
    this.seen = new Map(); this.no = new Map(); this.writes = 0; this.ended = false;
    this.connect(1);
  }
  get ctx() { return { now: this.now, seen: this.seen, random: this.random }; }
  set(state) { if (state !== this.state) this.writes++; this.state = freeze(state); }
  /** A phone joins, or comes back: then without a name. */
  connect(phone, name) {
    const r = join(this.draft, this.state, name === undefined ? { id: key(phone) } : { id: key(phone), name }, this.ctx);
    this.set(r.state);
    if (r.refused) return r.refused;
    this.no.set(phone, r.no); this.seen.set(r.no, this.now);
    return 'in';
  }
  drop(phone) {
    const no = this.no.get(phone), last = this.seen.get(no);
    this.seen.delete(no);
    this.set(left(this.state, no, last, this.now));
  }
  send(phone, type, more = {}) {
    const msg = { type, ...more };
    checkMessage(this.draft, msg);
    const r = act(this.draft, this.state, this.no.get(phone), msg, this.ctx);
    this.set(r.state);
    if (r.end) this.ended = true;
    if (r.removed) this.seen.delete(r.removed);
    return r;
  }
  /** Time passes. The phones in `silent` send no pings. */
  wait(time, silent = []) {
    this.now += time;
    for (const [phone, no] of this.no) if (this.seen.has(no) && !silent.includes(phone)) this.seen.set(no, this.now);
  }
  player(phone) { return this.state.players.find(p => p.no === this.no.get(phone)); }
  view(phone) { return view(this.draft, this.state, this.no.get(phone), this.ctx); }
  randomFor(host, phone) { this.send(host, 'random', { player: this.no.get(phone) }); return this.player(phone).random; }
  get host() { return [...this.no].find(([, no]) => no === this.state.host)[0]; }
  /** The phone whose turn it is in a grid draft. */
  get turn() { return [...this.no].find(([, no]) => no === this.state.players[currentTurn(this.view(1).game).player].no)[0]; }
  /** A valid pick for whoever's turn it is, chosen at random from what their phone sees. */
  choice(phone = this.turn) {
    const { game } = this.view(phone), one = list => list[Math.floor(this.random() * list.length)];
    if (this.draft.type === 'own') return { n: game.mine + 1 };
    const n = game.picks.length + 1;
    if (this.draft.type === 'normal') return { n, card: one(game.pack || ['00000']) };
    const turn = currentTurn(game);
    if (turn.type === 'grid') return { n, ...one(turn.lines) };
    const left = game.stages[game.stage].cards.map((c, i) => c && game.owners[i] === null ? i : -1).filter(i => i >= 0);
    return { n, slots: left.slice(0, turn.count) };
  }
  pick() { const phone = this.turn; this.send(phone, 'pick', this.choice(phone)); return phone; }
  finish() { while (this.state.phase === 'drafting') this.pick(); }
}
/** A grid draft that has started, with 2 phones. */
function started(seed) {
  const t = new Table(gridRequest(), seed);
  t.connect(2, NAMES[1]);
  t.send(1, 'start');
  return t;
}
/** A draft of the tiny kind that has started. */
function startedOwn(players, seed) {
  const t = new Table(ownRequest(players), seed);
  for (let i = 2; i <= players; i++) t.connect(i, NAMES[i - 1]);
  t.send(1, 'start');
  return t;
}

/** Everything goes wrong at random for some steps. Then everyone but one is gone for good, and that one has to be able to finish alone. -> their phone */
export function chaos(t, seed, steps) {
  const r = randomFrom(seed), phones = [...t.no.keys()], there = p => t.seen.has(t.no.get(p));
  for (let step = 0; step < steps && t.state.phase === 'drafting'; step++) {
    const p = phones[r.below(phones.length)], what = r.below(9);
    if (what === 0 && there(p)) t.drop(p);
    else if (what === 1) t.connect(p);
    else if (what === 2) t.wait(r.below(7) * MINUTE, r.below(3) ? [] : [p]);
    else if (what === 3) { t.seen.clear(); t.set(restarted(t.state, t.ctx)); }
    else if (there(p)) {
      if (what === 4) t.send(p, 'continue');
      else if (what === 5) t.send(p, 'random', { player: t.no.get(phones[r.below(phones.length)]) });
      else { const c = t.choice(p); t.send(p, 'pick', c); t.send(p, 'pick', c); }
    }
    for (const q of t.state.players) if (q.random && q.since !== null) throw new Error('random picks, but something waits');
  }
  const last = phones[r.below(phones.length)];
  for (const p of phones) if (p !== last && there(p)) t.drop(p);
  t.connect(last);
  for (let min = 0; min < 400 && t.state.phase === 'drafting'; min++) {
    t.wait(MINUTE); t.send(last, 'look'); t.send(last, 'continue');
    for (let k = 0; k < 130 && t.state.phase === 'drafting'; k++) { const before = t.state; t.send(last, 'pick', t.choice(last)); if (t.state === before) break; }
    if (t.host === last) for (const p of phones) t.send(last, 'random', { player: t.no.get(p) });
  }
  if (t.state.phase !== 'finished') throw new Error(`${seed}: the draft is stuck`);
  return last;
}

export default function onlineTests(test, eq) {
  const online = (name, fn) => test(`online: ${name}`, fn);
  const refused = (fn, what) => { try { fn(); } catch (e) { if (e.constructor.name === 'Invalid') return; throw e; } throw new Error(`accepted: ${what}`); };

  online('whole grid drafts: 88 picks, no card lost or twice, and nothing to come is ever shown', () => {
    for (let i = 0; i < 40; i++) {
      const t = started(`draft ${i}`), stages = t.draft.packs;
      const all = stages.flatMap(p => p.cards);
      let picks = 0;
      while (t.state.phase === 'drafting') {
        const [one, two] = [t.view(1), t.view(2)];
        eq(one.game, two.game, 'both see the same');
        const text = JSON.stringify([one, two]), at = one.game.stage;
        // Agenda packs are 2 packs but 1 stage.
        const later = stages.slice(at < 15 ? at + 1 : at === 15 ? 17 : at + 2).flatMap(p => p.cards);
        if (later.some(c => text.includes(`"${c}"`))) throw new Error(`stage ${at} shows a later card`);
        if (at === 15) {
          const hidden = stages[15 + (1 - currentTurn(one.game).pack)].cards.filter(c => !one.game.picks.some(p => p.cards.includes(c)));
          if (hidden.some(c => text.includes(`"${c}"`))) throw new Error('shows the other agenda pack');
        }
        if (text.includes(key(1)) || text.includes(key(2)) || text.includes('hash')) throw new Error('shows a device ID');
        if (JSON.stringify(one).length > 10e3) throw new Error('the view is too large');
        t.pick(); picks++;
      }
      const { game } = t.view(1), pools = [0, 1].map(p => poolOf(game, p));
      eq([picks, t.state.phase, isDone(game)], [88, 'finished', true]);
      eq(new Set(pools.flat()).size, pools.flat().length, 'a card twice');
      eq(pools.flat().every(c => all.includes(c)), true);
      eq(pools.map(p => p.filter(c => stages[15].cards.includes(c) || stages[16].cards.includes(c)).length), [15, 15]);
    }
  });
  online('one pick is one write, and the shuffled seats decide who picks first', () => {
    const t = started(), before = t.writes;
    t.pick();
    eq(t.writes, before + 1);
    const first = new Set(Array.from({ length: 30 }, (_, i) => started(`first ${i}`).turn));
    eq([...first].sort(), [1, 2]);
  });
  online('picks out of turn, a second time or of something taken change nothing', () => {
    const t = started(), first = t.turn, other = 3 - first, before = t.writes;
    t.send(other, 'pick', { n: 1, line: 'row', index: 0 });
    t.send(first, 'pick', { n: 2, line: 'row', index: 0 });
    t.send(first, 'pick', { n: 1, slots: [0, 1] });
    eq(t.writes, before);
    t.send(first, 'pick', { n: 1, line: 'row', index: 0 });
    t.send(first, 'pick', { n: 1, line: 'row', index: 1 }); // the answer was lost
    t.send(other, 'pick', { n: 2, line: 'row', index: 0 });
    eq([t.writes, t.state.game.picks.length], [before + 1, 1]);
  });
  online('requests: a valid one with one thing wrong is refused', () => {
    checkRequest(gridRequest());
    const wrong = {
      'no object': () => null, 'a list': () => [], 'an extra field': r => ({ ...r, more: 1 }), 'a missing field': ({ starter, ...r }) => r,
      'another type': r => ({ ...r, type: 'sealed' }), 'the type of other packs': r => ({ ...r, type: 'normal' }), 'an inherited type': r => ({ ...r, type: 'constructor' }),
      'a short key': r => ({ ...r, draftKey: 'abc' }), 'a key in capitals': r => ({ ...r, draftKey: 'A'.repeat(32) }),
      'no host': r => ({ ...r, host: null }), 'a wrong ID': r => ({ ...r, host: { ...r.host, id: 5 } }), 'more about the host': r => ({ ...r, host: { ...r.host, x: 1 } }),
      '3 players': r => ({ ...r, players: 3 }), 'players as text': r => ({ ...r, players: '2' }),
      'a missing pack': r => ({ ...r, packs: r.packs.slice(1) }), 'another order': r => ({ ...r, packs: r.packs.toReversed() }), 'packs as an object': r => ({ ...r, packs: {} }),
      'a small grid': r => ({ ...r, packs: r.packs.with(0, { ...r.packs[0], cards: r.packs[0].cards.slice(1) }) }),
      'a card twice': r => ({ ...r, packs: r.packs.with(0, { ...r.packs[0], cards: r.packs[0].cards.with(0, r.packs[0].cards[1]) }) }),
      'a card as a number': r => ({ ...r, packs: r.packs.with(0, { ...r.packs[0], cards: r.packs[0].cards.with(0, 30075) }) }),
      'text as a card': r => ({ ...r, packs: r.packs.with(0, { ...r.packs[0], cards: r.packs[0].cards.with(0, '<b>') }) }),
      'an extra field in a pack': r => ({ ...r, packs: r.packs.with(0, { ...r.packs[0], note: 'x' }) }),
      'text in the starter pack': r => ({ ...r, starter: ['hello'] }), 'no starter pack': r => ({ ...r, starter: null }),
    };
    for (const [what, change] of Object.entries(wrong)) refused(() => checkRequest(change(gridRequest())), what);
    for (const name of ['', ' Ana', 'a'.repeat(21), 'a\nb', '\u202eana', '\u200b', '\ud800', 5, null]) refused(() => checkRequest({ ...gridRequest(), host: { id: key(1), name } }), JSON.stringify(name));
    for (const name of ['Ana', 'Željko', '李', '👩‍👩‍👧', '<b>', 'a'.repeat(20)]) checkRequest({ ...gridRequest(), host: { id: key(1), name } });
  });
  online('messages the app never sends are refused', () => {
    const { draft } = started();
    for (const msg of [null, 'start', {}, { type: 'x' }, { type: 'constructor' }, { type: 'start', x: 1 }, { type: 'join' }, { type: 'join', id: 'x' }, { type: 'join', id: key(1), name: '' },
      { type: 'random' }, { type: 'remove', player: '1' }, { type: 'pick' }, { type: 'pick', n: 1 }, { type: 'pick', n: 1, line: 'row' }, { type: 'pick', n: 1, line: 'x', index: 0 },
      { type: 'pick', n: 1, line: 'row', index: 3 }, { type: 'pick', n: 1, slots: [0, 1, 2] }, { type: 'pick', n: 1, slots: ['0'] }, { type: 'pick', n: 1, slots: [0], line: 'row' }]) refused(() => checkMessage(draft, msg), JSON.stringify(msg));
  });

  online('joining: a name takes a seat, coming back needs none, and full, closed and unknown are refused', () => {
    const t = new Table();
    eq([t.connect(2), t.connect(2, 'Ben'), t.connect(2, 'Ben'), t.connect(2), t.connect(3, 'Cleo')], ['removed', 'in', 'in', 'in', 'full']);
    eq(t.state.players.map(p => p.name), ['Ana', 'Ben']);
    t.send(1, 'close');
    eq([t.connect(3, 'Cleo'), t.connect(2)], ['closed', 'in']);
  });
  online('a removed player\'s phone doesn\'t get back in by itself, and a late or repeated remove hits nobody else', () => {
    const t = new Table(), empty = t.state.players[1].no;
    t.connect(2, 'Ben');
    const ben = t.no.get(2);
    eq(t.send(1, 'remove', { player: ben }).removed, ben);
    eq([t.state.phase, t.connect(2)], ['closed', 'removed']);
    t.send(1, 'open');
    eq([t.connect(2), t.connect(3, 'Cleo')], ['removed', 'in']);
    const before = t.writes;
    for (const player of [ben, empty, 1]) eq(t.send(1, 'remove', { player }).removed, null);
    t.send(2, 'look'); // from the connection that's being closed
    eq([t.writes, t.state.players.map(p => p.name)], [before, ['Ana', 'Cleo']]);
  });
  online('only the host has the host panel, and the start needs every seat taken', () => {
    const t = new Table();
    t.send(1, 'start');
    eq(t.state.phase, 'open');
    t.connect(2, 'Ben');
    for (const type of ['start', 'close', 'end']) t.send(2, type);
    t.send(2, 'remove', { player: 1 });
    eq([t.state.phase, t.ended, t.state.players.length], ['open', false, 2]);
    t.send(1, 'start');
    const seats = t.state.players.map(p => p.no), before = t.writes;
    for (const type of ['start', 'close', 'open']) t.send(1, type);
    t.send(1, 'remove', { player: t.no.get(2) });
    eq([t.writes, t.state.players.map(p => p.no), t.connect(3, 'Cleo')], [before, seats, 'closed']);
  });
  online('empty seats can be removed down to 2, but not in a grid draft, or once someone took them', () => {
    const t = new Table(ownRequest(4)), empty = t.state.players.slice(1).map(p => p.no);
    t.connect(2, 'Ben'); // takes the first empty seat
    t.send(1, 'remove', { player: empty[0] });
    eq(t.state.players.length, 4);
    for (const player of empty) t.send(1, 'remove', { player });
    eq(t.state.players.map(p => p.name), ['Ana', 'Ben']);
    t.send(1, 'remove', { player: t.no.get(2) });
    t.send(1, 'remove', { player: t.state.players[1].no });
    eq(t.state.players.length, 2);
    const g = new Table();
    g.send(1, 'remove', { player: g.state.players[1].no });
    eq(g.state.players.length, 2);
  });
  online('before the start, new players and openings are limited', () => {
    const t = new Table();
    let joined = 1;
    for (let phone = 2; t.connect(phone, 'Ben') === 'in'; phone++) { joined++; t.send(1, 'remove', { player: t.no.get(phone) }); t.send(1, 'open'); }
    eq([joined, t.state.opened], [2 + MAX.opened, MAX.opened]);
    const u = new Table(ownRequest(10));
    joined = 1;
    for (let phone = 2; phone < 60; phone++) {
      if (u.connect(phone, 'Ben') === 'in') joined++;
      if (u.state.players.every(p => p.id)) { for (const p of u.state.players.slice(1)) u.send(1, 'remove', { player: p.no }); u.send(1, 'open'); }
    }
    eq(joined, MAX.joined);
  });

  online('random picks: only from the host, only after 5 minutes, and never for the host', () => {
    for (const how of ['gone', 'silent', 'not picking']) {
      const t = started(how);
      if (t.turn === 1) t.pick(); // so the host doesn't have the turn
      const n = t.state.game.picks.length, quiet = how === 'silent' ? [2] : [];
      if (how === 'gone') t.drop(2);
      t.wait(AWAY - SECOND, quiet);
      eq([t.view(1).players.find(p => p.no === t.no.get(2)).away, t.randomFor(1, 2)], [false, false], how);
      t.wait(SECOND, quiet);
      eq([t.view(1).players.find(p => p.no === t.no.get(2)).away, t.randomFor(1, 1), t.state.game.picks.length], [true, false, n], how);
      if (how === 'not picking') eq([t.randomFor(2, 1), t.randomFor(2, 2)], [false, false]);
      eq([t.host, t.randomFor(1, 2)], [1, true], how);
      eq(t.turn, 1, 'the service picked');
      t.finish();
      eq(t.state.game.picks.length, 88);
    }
  });
  online('a host who is away themselves can\'t turn on their own random picks', () => {
    const t = started();
    while (t.turn === 1) t.pick();
    t.wait(AWAY); t.randomFor(1, 2); // now it's the host's turn
    t.wait(AWAY);
    eq([t.host, t.view(2).players.find(p => p.no === 1).away, t.randomFor(1, 1)], [1, true, false]);
  });
  online('a player ends random picks only with Continue picking, 10 times, also if their phone never left', () => {
    const t = started();
    for (let i = 1; i <= MAX.continued + 1; i++) {
      while (t.turn === 1) t.pick();
      t.wait(AWAY);
      eq(t.randomFor(1, 2), true, `time ${i}`);
      t.send(2, 'pick', { n: t.state.game.picks.length + 1, line: 'row', index: 0 });
      t.connect(2);
      eq(t.player(2).random, true, 'coming back isn\'t enough');
      const before = t.state.game.picks.length;
      t.send(2, 'continue');
      eq([t.player(2).random, t.state.game.picks.length], [i > MAX.continued, before]);
      t.send(2, 'continue');
      eq(t.player(2).continued, Math.min(i, MAX.continued));
      eq(t.randomFor(1, 2), i > MAX.continued, 'not again before 5 minutes');
    }
    t.finish();
    eq(t.state.phase, 'finished');
  });

  online('the host role moves when the host is away, to someone who is there, and doesn\'t come back by itself', () => {
    const t = started();
    t.drop(1);
    while (t.turn === 2) t.pick();
    t.wait(AWAY - SECOND); t.send(2, 'look');
    eq(t.host, 1);
    t.wait(SECOND); t.send(2, 'look');
    eq([t.host, t.randomFor(2, 1)], [2, true]);
    t.connect(1); t.send(1, 'continue'); t.send(1, 'end');
    eq([t.host, t.ended, t.player(1).random], [2, false, false]);
  });
  online('a host who comes back before anyone noticed stays the host', () => {
    const t = started();
    t.drop(1); t.drop(2); t.wait(9 * HOUR); t.connect(1);
    eq(t.host, 1);
  });
  online('the new host is never someone who is gone, away or has random picks', () => {
    const chosen = new Set();
    for (let i = 0; i < 40; i++) {
      const t = startedOwn(6, `host ${i}`);
      t.drop(5); // away with a pack
      t.wait(AWAY - MINUTE);
      eq(t.randomFor(1, 5), false);
      t.send(1, 'pick', { n: 1 }); // or the host would be away too
      t.wait(MINUTE); t.randomFor(1, 5);
      t.connect(5); // here again, but still with random picks
      for (const phone of [2, 3, 4]) t.send(phone, 'pick', { n: 1 }); // 6 has the draft open, but doesn't pick
      t.drop(1); t.drop(4);
      t.wait(AWAY - MINUTE); for (const phone of [2, 3]) { t.send(phone, 'pick', { n: 2 }); chosen.add(t.host); }
      t.wait(MINUTE); t.send(2, 'look');
      chosen.add(t.host);
    }
    chosen.delete(1); // until it moved
    eq([...chosen].sort(), [2, 3]);
  });
  online('the role never moves before the start or after the last pick', () => {
    for (const silent of [false, true]) {
      const t = new Table(), u = started();
      t.connect(2, 'Ben'); u.finish();
      for (const table of [t, u]) {
        if (!silent) table.drop(1);
        table.wait(HOUR, [1]); table.send(2, 'look');
        eq(table.host, 1);
      }
    }
  });
  online('the host disappears after everyone else made their last pick', () => {
    let t;
    for (let i = 0; i < 50 && t?.turn !== 1; i++) { t = started(`last ${i}`); while (t.state.game.picks.length < 87) t.pick(); }
    t.drop(1); t.wait(AWAY); t.send(2, 'look');
    eq([t.host, t.randomFor(2, 1), t.state.phase], [2, true, 'finished']);
  });
  online('someone without any Continue picking left becomes the host if there is nobody else', () => {
    const t = started();
    for (let i = 0; i <= MAX.continued; i++) { while (t.turn === 1) t.pick(); t.wait(AWAY); t.randomFor(1, 2); t.send(2, 'continue'); }
    t.drop(1); t.wait(AWAY); t.send(2, 'look');
    eq([t.host, t.randomFor(2, 1), t.state.phase], [2, true, 'finished']);
    // With one left, they have to tap it first.
    const u = started();
    while (u.turn === 1) u.pick();
    u.wait(AWAY); u.randomFor(1, 2); u.drop(1); u.wait(AWAY); u.send(2, 'look');
    eq(u.host, 1);
    u.send(2, 'continue');
    eq(u.host, 2);
  });
  online('the role moves 10 times, then once an hour', () => {
    const t = started();
    let moves = 0, last = t.host;
    const swap = () => { const h = t.host; t.drop(h); while (t.turn !== h) t.pick(); t.wait(AWAY); t.connect(3 - h); t.send(3 - h, 'look'); t.connect(h); if (t.host !== last) { moves++; last = t.host; } };
    for (let i = 0; i < 11; i++) swap();
    eq(moves, MAX.moves);
    t.wait(HOUR); swap();
    eq(moves, MAX.moves + 1);
  });

  online('after a night, and after an outage, everyone gets 5 minutes again', () => {
    const night = started();
    while (night.turn === 1) night.pick();
    night.drop(1); night.drop(2); night.wait(9 * HOUR); night.connect(1); night.connect(2);
    eq(night.randomFor(1, 2), false);
    night.wait(AWAY - SECOND);
    eq(night.randomFor(1, 2), false);
    night.wait(SECOND);
    eq(night.randomFor(1, 2), true);
    // An outage: the connections are lost without a word, and the service starts again when the first phone is back.
    const outage = started();
    while (outage.turn === 1) outage.pick();
    outage.seen.clear(); outage.now += 9 * HOUR;
    outage.set(restarted(outage.state, outage.ctx));
    outage.connect(1);
    eq([outage.host, outage.randomFor(1, 2)], [1, false]);
    outage.wait(AWAY); // the other one doesn't come back
    eq(outage.randomFor(1, 2), true);
  });
  online('a phone that keeps reconnecting without picking does become away', () => {
    const t = started();
    while (t.turn === 1) t.pick();
    for (let i = 0; i < 5; i++) { t.wait(30 * SECOND); t.drop(2); t.wait(30 * SECOND); t.connect(2); }
    eq(t.randomFor(1, 2), true);
  });
  online('a silent phone: its last ping counts, also when its connection closes late', () => {
    const t = started();
    while (t.turn === 2) t.pick();
    t.wait(AWAY - MINUTE, [2]); t.pick(); // the turn has only just come to 2, if it has
    t.wait(MINUTE, [2]); t.drop(2);
    eq([t.now - t.player(2).gone, t.randomFor(1, 2)], [AWAY, true]);
    // A short silence doesn't count.
    const u = started();
    u.wait(SILENT, [2]); u.drop(2);
    eq(u.now - u.player(2).gone, 0);
  });
  online('someone who isn\'t there at the start is gone from then on', () => {
    for (const silent of [false, true]) {
      const t = new Table();
      t.connect(2, 'Ben');
      if (!silent) t.drop(2);
      t.wait(HOUR, [2]); t.send(1, 'start'); t.wait(AWAY - SECOND, [2]);
      eq(t.randomFor(1, 2), false);
      t.wait(SECOND, [2]);
      eq(t.randomFor(1, 2), true);
    }
  });
  online('after 30 lost connections nothing more is written, and a short gap never leads to random picks', () => {
    const t = started();
    while (t.turn === 2) t.pick(); // 2 has nothing to pick
    const before = t.writes;
    for (let i = 0; i < 50; i++) { t.drop(2); t.wait(SECOND); t.connect(2); }
    eq([t.writes - before, t.player(2).losses], [2 * MAX.losses - 1, MAX.losses]);
    t.wait(HOUR); t.drop(2); t.pick();
    if (t.turn === 1) t.pick();
    eq([t.turn, t.randomFor(1, 2)], [2, false]);
    t.wait(AWAY);
    eq(t.randomFor(1, 2), true);
    // A phone that goes silent for 5 minutes again and again is limited too.
    const u = started(), start = u.writes;
    for (let i = 0; i < 50; i++) { u.wait(AWAY, [2]); u.connect(2); }
    eq(u.writes - start <= MAX.losses, true);
  });
  online('someone whose 30th loss was a silent one still becomes away, and waking up writes nothing more', () => {
    const t = started();
    while (t.turn === 1) t.pick();
    for (let i = 0; i < MAX.losses - 1; i++) { t.drop(2); t.wait(SECOND); t.connect(2); }
    t.wait(AWAY, [2]); t.connect(2); // silent for 5 minutes, and back before the old connection closed
    eq(t.player(2).losses, MAX.losses);
    t.drop(2);
    const { writes } = t;
    for (let min = 0; min < 5; min++) { t.wait(MINUTE); t.set(restarted(t.state, t.ctx)); }
    eq([t.writes, t.randomFor(1, 2)], [writes, true]);
  });

  online('at the end: kept until every device has the pool, also the one with random picks', () => {
    const t = started();
    t.send(1, 'saved');
    while (t.turn === 1) t.pick();
    t.drop(2); t.wait(AWAY); t.randomFor(1, 2); t.finish();
    eq([t.state.phase, t.player(1).saved], ['finished', false], 'saved before the last pick doesn\'t count');
    t.send(1, 'saved'); t.send(1, 'saved');
    eq(t.ended, false);
    t.connect(2);
    eq(poolOf(t.view(2).game, t.state.players.indexOf(t.player(2))).length > 80, true);
    t.send(2, 'saved');
    eq(t.ended, true);
  });
  online('the host can end a draft at any time, and it expires after 3 days without a pick or 7 in all', () => {
    const t = started();
    t.send(1, 'end');
    eq(t.ended, true);
    const u = new Table(), made = u.now;
    eq(expires(u.state), made + IDLE);
    u.connect(2, 'Ben'); u.wait(HOUR); u.send(1, 'start'); u.wait(HOUR); u.pick();
    eq(expires(u.state), u.now + IDLE);
    u.wait(6 * 24 * HOUR); u.pick();
    eq(expires(u.state), made + LIFE);
  });

  online('3000 drafts with everything going wrong at random: no draft gets stuck, no card is lost', () => {
    let hosts = 0, randoms = 0;
    for (let i = 0; i < 3000; i++) {
      const isGrid = i % 3 === 0, t = isGrid ? started(`chaos ${i}`) : startedOwn(2 + i % 7, `chaos ${i}`), last = chaos(t, `events ${i}`, 60);
      if (isGrid) { const cards = [0, 1].flatMap(p => poolOf(t.view(last).game, p)); eq([t.state.game.picks.length, new Set(cards).size], [88, cards.length]); }
      hosts += t.state.moves; randoms += t.state.players.filter(p => p.random).length;
    }
    return `the host changed ${hosts} times, ${randoms} players ended with random picks`;
  });
}
