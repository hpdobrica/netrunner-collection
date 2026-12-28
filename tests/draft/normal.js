// Tests of online drafts with normal packs: service/normal.js, and what service/table.js does with it.
import { AWAY, checkMessage, checkRequest } from '../../service/table.js';
import { Draft } from '../../service/draft.js';
import { run, sample } from './data.js';
import { Fake } from './fake-cloudflare.js';
import { chaos, key, NAMES, Table } from './online.js';

const SECOND = 1e3, MINUTE = 60e3, KINDS = ['corp', 'corp', 'corp', 'agenda', 'runner', 'runner', 'runner', 'runner'];
const range = n => Array.from({ length: n }, (_, i) => i);

/** A request in which every card is different. The code says where it's from: 1 to 8 for the round, 0 to 9 for the seat, and the place. */
const cardAt = (round, seat, place) => `${round + 1}${seat}${String(place).padStart(3, '0')}`;
export function normalRequest(players) {
  const packs = ['corp', 'agenda', 'runner'].flatMap(kind => KINDS.flatMap((k, round) => k === kind ? [round] : []).flatMap((round, i) =>
    range(players).map(seat => ({ kind, round: i + 1, seat: seat + 1, cards: range(15).map(place => cardAt(round, seat, place)) }))));
  return { type: 'normal', draftKey: key(999), host: { id: key(1), name: NAMES[0] }, players, starter: ['30075'], packs };
}
function started(players, seed, removed = 0) {
  const t = new Table(normalRequest(players), seed);
  for (let i = 2; i <= players - removed; i++) t.connect(i, NAMES[i - 1]);
  for (const p of t.state.players.filter(q => !q.id)) t.send(1, 'remove', { player: p.no });
  t.send(1, 'start');
  if (t.state.phase !== 'drafting') throw new Error('it didn\'t start');
  return t;
}
const phones = t => [...t.no.keys()];
const pack = (t, phone) => t.view(phone).game.pack;
/** Phones by seat, from the first. */
const bySeat = t => t.state.players.map(p => phones(t).find(ph => t.no.get(ph) === p.no));
const pick = (t, phone) => t.send(phone, 'pick', t.choice(phone));
/** Random phones pick until the draft or the round is over. */
function play(t, round = 8) { while (t.state.phase === 'drafting' && t.state.game.round < round) { const ready = phones(t).filter(p => pack(t, p)); pick(t, ready[Math.floor(t.random() * ready.length)]); } }

export default function normalTests(test, eq) {
  const normal = (name, fn) => test(`online normal packs: ${name}`, fn);
  const refused = (fn, what) => { try { fn(); } catch (e) { if (e.constructor.name === 'Invalid') return; throw e; } throw new Error(`accepted: ${what}`); };

  normal('whole drafts for 2 to 10 players, also with seats removed: everyone has 120 cards, each card is in one pool, and nobody sees others\' cards', () => {
    for (let players = 2; players <= 10; players++) for (const removed of new Set([0, Math.floor((players - 2) / 2), players - 2])) {
      const t = started(players, `normal ${players}`, removed), n = players - removed;
      while (t.state.phase === 'drafting') {
        const views = phones(t).map(p => [p, t.view(p)]), ready = views.filter(([, v]) => v.game.pack), shown = new Set();
        for (const [, v] of views) {
          const { you, game } = v, text = JSON.stringify(v), codes = text.match(/"\d{5}"/g) || [], mine = [...(game.pack || []), ...game.picks];
          eq(codes.length, mine.length, 'cards in the view');
          for (const c of mine) { if (shown.has(c)) throw new Error(`${c} is seen by two players`); shown.add(c); }
          if ((game.pack || []).some(c => +c[0] !== game.round)) throw new Error('a pack of another round');
          if (/[0-9a-f]{32}/.test(text) || text.includes('hash')) throw new Error('shows a device ID');
          if (text.length > 10e3) throw new Error('the view is too large');
          eq(!!game.pack, game.waiting[v.players.findIndex(p => p.no === you)] > 0);
        }
        eq(views.every(([, v]) => v.game.waiting.reduce((a, b) => a + b) <= n), true);
        pick(t, ready[Math.floor(t.random() * ready.length)][0]);
      }
      const pools = phones(t).map(p => t.view(p).game.picks);
      eq(pools.map(p => p.length), Array(n).fill(120));
      eq(pools.flat().sort(), range(8).flatMap(r => range(n).flatMap(s => range(15).map(i => cardAt(r, s, i)))), 'all cards of the seats that played');
      // 15 from each round, so the right number of each kind.
      for (const p of pools) eq(p.map(c => +c[0]), range(120).map(i => Math.floor(i / 15) + 1));
    }
  });
  normal('packs go to the left first, then to the right, and so on', () => {
    for (const n of [2, 3, 6, 10]) {
      const t = started(n, `pass ${n}`), seats = bySeat(t);
      for (let round = 0; round < 8; round++) {
        eq(seats.map(p => +pack(t, p)[0][1]), range(n), 'everyone opens their own');
        eq(t.view(1).game.left, round % 2 === 0);
        for (let i = 1; i < 15; i++) {
          for (const p of seats) pick(t, p);
          eq(seats.map(p => +pack(t, p)[0][1]), range(n).map(s => (((round % 2 ? s + i : s - i) % n) + n) % n), `round ${round + 1}, pick ${i + 1}`);
        }
        for (const p of seats) pick(t, p);
      }
      eq(t.state.phase, 'finished');
    }
  });
  normal('packs queue up at a slow player, in the order they came, and the next round waits for the last card', () => {
    const t = started(3), [a, b, c] = bySeat(t);
    const before = pack(t, b);
    pick(t, a); pick(t, c); pick(t, a); // c's pack, which then goes on to b too
    eq([t.view(b).game.waiting, pack(t, b)], [[0, 3, 0], before]);
    eq([pack(t, a), pack(t, c)], [null, null]);
    pick(t, b);
    eq([pack(t, b).length, pack(t, b)[0][1]], [14, '0']);
    pick(t, b);
    eq([pack(t, b).length, pack(t, b)[0][1]], [13, '2']);
    play(t, 1);
    eq([t.state.game.round, t.view(a).game.picks.length, phones(t).every(p => pack(t, p).length === 15)], [1, 15, true]);
  });
  normal('a pick counts once, only for a card that\'s there, and is one write', () => {
    const t = started(4), [a, b] = bySeat(t), cards = pack(t, a), before = t.writes;
    t.send(a, 'pick', { n: 1, card: pack(t, b)[0] });
    t.send(a, 'pick', { n: 1, card: '99999' });
    t.send(a, 'pick', { n: 2, card: cards[0] });
    eq(t.writes, before);
    t.send(a, 'pick', { n: 1, card: cards[0] });
    t.send(a, 'pick', { n: 1, card: cards[1] }); // the answer was lost
    t.send(a, 'pick', { n: 2, card: cards[1] }); // nothing in front
    eq([t.writes, t.view(a).game.picks], [before + 1, [cards[0]]]);
    pick(t, b);
    t.send(b, 'pick', { n: 2, card: cards[0] }); // taken by a
    eq([t.writes, pack(t, b)], [before + 2, cards.slice(1)]);
  });
  normal('requests: every seat needs exactly its packs, in any order', () => {
    for (let n = 2; n <= 10; n++) checkRequest(normalRequest(n));
    const r = normalRequest(3), change = (i, what) => ({ ...r, packs: r.packs.with(i, { ...r.packs[i], ...what }) });
    checkRequest({ ...r, packs: r.packs.toReversed() });
    eq(new Table({ ...r, packs: r.packs.toReversed() }).draft, new Table(r).draft, 'the order doesn\'t matter');
    const wrong = { '1 player': { ...normalRequest(2), players: 1 }, '11 players': normalRequest(11), 'too few packs': { ...r, packs: r.packs.slice(1) }, 'more players': { ...r, players: 4 },
      'a pack twice': { ...r, packs: r.packs.with(0, r.packs[1]) }, 'a small pack': change(0, { cards: r.packs[0].cards.slice(1) }), 'round 4 of Corp': change(0, { round: 4 }), 'round 0': change(0, { round: 0 }),
      'round 2 of agendas': change(9, { round: 2 }), 'a round as text': change(0, { round: '1' }), 'seat 4': change(0, { seat: 4 }), 'half a seat': change(0, { seat: 1.5 }), 'another kind': change(0, { kind: 'runner' }),
      'an unknown kind': change(0, { kind: 'x' }), 'the type of other packs': { ...normalRequest(2), type: 'grid' } };
    for (const [what, request] of Object.entries(wrong)) refused(() => checkRequest(request), what);
    const { draft } = new Table(r);
    for (const msg of [{}, { n: 1 }, { card: '10000' }, { n: '1', card: '10000' }, { n: 1, card: 10000 }, { n: 1, card: '10000', x: 1 }, { n: 1, line: 'row', index: 0 }]) refused(() => checkMessage(draft, { type: 'pick', ...msg }), JSON.stringify(msg));
  });
  normal('what the app makes is accepted, and the largest fits', async () => {
    for (const players of [2, 6, 10]) {
      const set = await run('draftSet', { owned: sample('NSG+NISEI x2'), request: { type: 'normal', players, seed: '1', starter: true, ignoreLimits: true } });
      const request = { ...normalRequest(players), packs: set.packs.map(({ kind, round, seat, cards }) => ({ kind, round, seat, cards })), starter: set.starter || [] };
      checkRequest(request);
      if (JSON.stringify(request).length > 20e3) throw new Error('larger than planned');
    }
  });
  normal('random picks take a card from every pack that waits or comes, until Continue picking', () => {
    const t = started(4), seats = bySeat(t), at = seats.indexOf(1), slow = seats[(at + 1) % 4], n = () => t.player(slow) && t.view(slow).game.picks.length;
    for (const p of seats) if (p !== slow) pick(t, p);
    t.wait(AWAY - SECOND);
    eq(t.randomFor(1, slow), false);
    for (const p of seats) if (p !== slow && p !== 1 && pack(t, p)) pick(t, p); // so that only the slow one and maybe the host have waited
    while (pack(t, 1)) pick(t, 1);
    t.wait(SECOND);
    const waited = t.view(slow).game.waiting[(at + 1) % 4];
    eq([waited > 1, t.randomFor(1, slow), n(), pack(t, slow)], [true, true, waited, null]);
    t.send(slow, 'continue');
    const now = n();
    while (!pack(t, slow)) pick(t, phones(t).find(p => pack(t, p)));
    eq(n(), now, 'not picked for them any more');
    play(t);
    eq(phones(t).map(p => t.view(p).game.picks.length), Array(4).fill(120));
  });
  normal('the 5 minutes count from when a pack is in front, and packs behind it change nothing', () => {
    const t = started(3), [a, b] = bySeat(t), away = p => t.view(a).players.find(q => q.no === t.no.get(p)).away;
    t.wait(4 * MINUTE); pick(t, a); // comes behind b's own
    t.wait(MINUTE - SECOND);
    eq(away(b), false);
    t.wait(SECOND);
    eq(away(b), true);
    pick(t, b); // the next one gets its own 5 minutes
    eq(away(b), false);
    t.wait(AWAY - SECOND);
    eq([away(b), away(a)], [false, false]); // a waits for a pack themselves
    t.wait(SECOND);
    eq([away(b), away(a)], [true, false]);
  });
  normal('200 drafts with everything going wrong at random: none gets stuck, and no card is lost', () => {
    for (let i = 0; i < 200; i++) {
      const n = 2 + i % 9, t = started(n, `normal chaos ${i}`);
      chaos(t, `normal events ${i}`, 60 + i * 3);
      const { pools } = t.state.game;
      eq([pools.map(p => p.length), new Set(pools.flat()).size], [Array(n).fill(120), 120 * n]);
    }
  });
  normal('the service with 10 phones: started again and again, one write for each of the 1,200 picks, and deleted at the end', async () => {
    let now = 1e12, picks = 0;
    const fake = new Fake(Draft, () => now), ws = [], view = i => ws[i].got.findLast(m => m.view).view;
    await fake.object.make(normalRequest(10), 'hash');
    const join = async (i, name) => { ws[i] = await fake.open(); await fake.say(ws[i], { type: 'join', id: key(i + 1), ...(name && { name }) }); };
    await join(0);
    for (let i = 1; i < 10; i++) await join(i, NAMES[i]);
    await fake.say(ws[0], { type: 'start' });
    while (view(0).phase === 'drafting') {
      if (picks % 7 === 0) fake.restart();
      if (picks === 600) { fake.crash(); for (let i = 0; i < 10; i++) await join(i); }
      now += 6 * SECOND; // the phones never send too much
      for (const s of ws) s.pong = now;
      const i = range(10).findLast(k => view(k).game.pack), { game } = view(i), before = fake.writes;
      await fake.say(ws[i], { type: 'pick', n: game.picks.length + 1, card: game.pack[0] });
      eq(fake.writes, before + 1);
      for (const s of ws) s.got.splice(0, s.got.length - 1); // only the last view is needed
      picks++;
    }
    eq([picks, new Set(range(10).flatMap(i => view(i).game.picks)).size], [1200, 1200]);
    if (JSON.stringify([...fake.data.values()]).length > 100e3) throw new Error('more is stored than planned');
    for (const s of ws) await fake.say(s, { type: 'saved' });
    eq(fake.data.size, 0);
  });
}
