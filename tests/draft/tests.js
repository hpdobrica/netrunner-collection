// Tests for static/draft/. The ones for rules.js, pools.js and save.js are here, those for making draft sets in generator.js, for the settings in settings.js,
// those for the print list and pull list in lists.js, those for saved drafts in saved.js, and those for online drafts in online.js (the rules), service.js (the service) and connection.js (the app's side). They run in a browser, so no Node is needed: see README, "Tests".
import { createDraft, applyPick, currentTurn, isDone, firstOf, poolOf, lineSlots, packSlots, LINES } from '../../static/draft/rules.js';
import { statsFor, cardInfo, cardList, byType, stagesOf } from '../../static/draft/pools.js';
import { createSaver, newRecord, readable, VERSION } from '../../static/draft/save.js';
import { cards as facts, file, run, sample } from './data.js';
import generatorTests from './generator.js';
import listTests from './lists.js';
import onlineTests from './online.js';
import normalTests from './normal.js';
import connectionTests from './connection.js';
import savedTests from './saved.js';
import serviceTests from './service.js';
import settingsTests from './settings.js';

// ?only=text in the address runs the tests with that in their name.
const only = new URLSearchParams(location.search).get('only') || '';
const tests = [], test = (name, fn) => { if (name.includes(only)) tests.push([name, fn]); };
const eq = (a, b, what = '') => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${what}\n  got      ${x}\n  expected ${y}`); };
const throws = (fn, re) => { try { fn(); } catch (e) { if (re.test(e.message)) return; throw new Error(`wrong error: ${e.message}`); } throw new Error(`no error, expected ${re}`); };
// States are frozen before every pick, so a rule that changes its input fails.
const freeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
const play = (state, ...picks) => picks.reduce((s, p) => freeze(applyPick(freeze(s), { player: currentTurn(s).player, ...p })), state);
const grid = (p = 'c') => ({ kind: 'corp', type: 'grid', cards: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => p + i) });
// Pack 1 is a0-a14, pack 2 is b0-b14.
const passed = (n = 15) => ({ kind: 'agenda', type: 'passed', cards: ['a', 'b'].flatMap(p => Array.from({ length: n }, (_, i) => p + i)) });
/** The first cards left in the pack the current player holds. */
const next = s => { const t = currentTurn(s); return packSlots(s.stages[s.stage], t.pack).filter(i => s.owners[i] === null).slice(0, t.count); };
const row = index => ({ line: 'row', index }), col = index => ({ line: 'col', index });

test('rows and columns cover the right slots', () => {
  eq(lineSlots(row(1)), [3, 4, 5]);
  eq(lineSlots(col(2)), [2, 5, 8]);
});
test('a second pick that crosses the first gets 2 cards', () => {
  const s = play(createDraft({ stages: [grid()] }), row(0), col(1));
  eq(poolOf(s, 0), ['c0', 'c1', 'c2']);
  eq(poolOf(s, 1), ['c4', 'c7']);
});
test('a second pick that does not cross the first gets 3 cards', () => {
  const s = play(createDraft({ stages: [grid()] }), col(0), col(2));
  eq(poolOf(s, 0), ['c0', 'c3', 'c6']);
  eq(poolOf(s, 1), ['c2', 'c5', 'c8']);
});
test('every pair of lines: 3 cards first, then 2 if they cross, 3 if not, none for the same line', () => {
  for (const a of LINES) for (const b of LINES) {
    const s = play(createDraft({ stages: [grid(), grid()] }), a);
    if (a === b) { throws(() => play(s, b), /already taken/); eq(currentTurn(s).lines.length, 5); continue; }
    const t = play(s, b);
    eq([poolOf(t, 0).length, poolOf(t, 1).length], [3, a.line === b.line ? 3 : 2], JSON.stringify([a, b]));
  }
});
test('the rest of a grid is discarded and the next one starts full', () => {
  const s = play(createDraft({ stages: [grid('x'), grid('y')] }), row(0), row(1));
  eq([s.stage, s.turn, s.owners.every(o => o === null)], [1, 0, true]);
  eq(s.picks.flatMap(p => p.cards).some(c => ['x6', 'x7', 'x8'].includes(c)), false);
});
test('first pick alternates, from either starting player', () => {
  for (const first of [0, 1]) {
    let s = createDraft({ stages: [grid(), grid(), grid(), grid()], first });
    const order = [];
    while (!isDone(s)) { order.push(currentTurn(s).player); s = play(s, currentTurn(s).lines[0]); }
    const a = first, b = 1 - first;
    eq(order, [a, b, b, a, a, b, b, a]);
  }
});
test('passed packs: 16 turns, 8 rounds, 15 cards each, packs swap every round', () => {
  for (const first of [0, 1]) {
    let s = createDraft({ stages: [passed()], first });
    const seen = [];
    while (!isDone(s)) {
      const t = currentTurn(s);
      eq([t.type, t.rounds], ['passed', 8]);
      seen.push([t.round, t.player, t.pack, t.count]);
      s = play(s, { slots: next(s) });
    }
    // Seat 1's pack starts with player 0 and seat 2's with player 1, whoever picks first.
    eq(seen, Array.from({ length: 16 }, (_, i) => {
      const r = Math.floor(i / 2), p = (first + i) % 2;
      return [r + 1, p, (p + r) % 2, r === 7 ? 1 : 2];
    }));
    eq([poolOf(s, 0).length, poolOf(s, 1).length], [15, 15]);
    eq(new Set(s.picks.flatMap(p => p.cards)).size, 30);
  }
});
test('the last card of a pack goes to the player who holds it', () => {
  let s = createDraft({ stages: [passed()] });
  while (currentTurn(s).round < 8) s = play(s, { slots: next(s) });
  while (!isDone(s)) s = play(s, { slots: next(s) });
  eq(s.picks.slice(-2).map(p => [p.player, p.cards]), [[0, ['b14']], [1, ['a14']]]);
});
test('first pick keeps alternating across passed packs, which count as one stage', () => {
  for (const first of [0, 1]) {
    let s = play(createDraft({ stages: [grid(), passed(), grid()], first }), row(0), row(1));
    eq([0, 1, 2].map(i => firstOf(s, i)), [first, 1 - first, first]);
    eq(currentTurn(s).player, 1 - first);
    while (s.stage === 1) s = play(s, { slots: next(s) });
    eq([s.stage, s.turn, currentTurn(s).player, currentTurn(s).type], [2, 0, first, 'grid']);
  }
});
test('passed packs: picks that are not allowed are refused', () => {
  const s = createDraft({ stages: [passed()] }), of = (st, ...slots) => () => applyPick(st, { player: currentTurn(st).player, slots });
  throws(of(s, 15, 16), /pack you hold/);
  throws(of(s, 0, 15), /pack you hold/);
  throws(of(s, 0, 99), /pack you hold/);
  throws(of(s, 0, 1.5), /pack you hold/);
  for (const slots of [[], [0], [0, 1, 2], [0, 0]]) throws(of(s, ...slots), /Pick 2 cards\./);
  throws(() => applyPick(s, { player: 1, slots: [15, 16] }), /other player/);
  throws(() => applyPick(s, { player: 0, ...row(0) }), /Pick 2 cards/);
  const r2 = play(s, { slots: [0, 1] }, { slots: [15, 16] }); // now player 0 holds the second pack
  throws(of(r2, 15, 17), /already taken/);
  throws(of(r2, 2, 3), /pack you hold/);
  let end = s;
  while (currentTurn(end).round < 8) end = play(end, { slots: next(end) });
  throws(of(end, 29, 28), /Pick 1 card\./);
  throws(() => createDraft({ stages: [{ kind: 'agenda', type: 'passed', cards: ['a', 'b', 'c'] }] }), /same number/);
  throws(() => createDraft({ stages: [{ ...passed(), type: 'open' }] }), /Unknown stage type/);
});
test('picks that are not allowed are refused', () => {
  const g = createDraft({ stages: [grid()] });
  throws(() => applyPick(g, { player: 1, ...row(0) }), /other player/);
  throws(() => applyPick(g, { player: 0, line: 'row', index: 3 }), /row or a column/);
  throws(() => applyPick(g, { player: 0, line: 'diagonal', index: 0 }), /row or a column/);
  throws(() => applyPick(play(g, row(0), row(1)), { player: 0, ...row(2) }), /over/);
});
test('a draft saved as JSON at any turn of the passed packs carries on the same', () => {
  const finish = s => { while (!isDone(s)) s = play(s, currentTurn(s).type === 'grid' ? currentTurn(s).lines[0] : { slots: next(s) }); return s; };
  let s = play(createDraft({ stages: [grid(), passed(), grid()] }), row(0), col(0));
  const whole = finish(s);
  for (let i = 0; i < 16; i++) { eq(finish(JSON.parse(JSON.stringify(s))), whole, `turn ${i + 1}`); s = play(s, { slots: next(s) }); }
});
// A grid draft set from a sample collection, as the app makes it.
const gridSet = seed => run('draftSet', { owned: sample('NSG+NISEI x2'), request: { type: 'grid', seed } });
const info = cardInfo(file, facts);
test('the card info has every card of the card file, also those the device doesn\'t know', () => {
  eq(Object.keys(info).length, file.length);
  const of = (known, code) => cardInfo(file, known)[code], breaker = file.find(c => c.slot === 'breaker'), agenda = facts.find(c => c.slot === 'agenda' && c.points);
  eq([of([], breaker.code).side, of([], breaker.code).type, of([], breaker.code).title], ['runner', 'program', breaker.title]);
  eq([of([], agenda.code).points, of(facts, agenda.code).points], [0, agenda.points]);
  // Every card has the same side as in NetrunnerDB.
  for (const c of facts) eq(info[c.code].side, c.side, c.title);
});
test('a grid draft set is played as 15 Corp grids, the agenda packs and 21 Runner grids', async () => {
  const { packs } = await gridSet('1'), stages = stagesOf(packs);
  eq(stages.map(s => s.kind), [...Array(15).fill('corp'), 'agenda', ...Array(21).fill('runner')]);
  eq(stages.map(s => s.type), [...Array(15).fill('grid'), 'passed', ...Array(21).fill('grid')]);
  eq(stages.flatMap(s => s.cards), packs.flatMap(p => p.cards));
  eq(stages[15].cards.slice(0, 15), packs.find(p => p.kind === 'agenda' && p.seat === 1).cards, 'player 1 starts with the pack for seat 1');
});
test('a full draft of generated draft sets', async () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const stages = stagesOf((await gridSet(String(seed))).packs);
    let r = seed, s = createDraft({ stages, first: seed % 2 });
    const rnd = n => (r = r * 48271 % 2147483647) % n;
    let turns = 0;
    while (!isDone(s)) {
      const t = currentTurn(s);
      if (t.type === 'grid') s = play(s, t.lines[rnd(t.lines.length)]);
      else {
        const left = packSlots(s.stages[s.stage], t.pack).filter(i => s.owners[i] === null);
        s = play(s, { slots: Array.from({ length: t.count }, () => left.splice(rnd(left.length), 1)[0]) });
      }
      turns++;
    }
    eq(turns, 36 * 2 + 16);
    for (const p of [0, 1]) {
      const corp = poolOf(s, p, ['corp']).length, runner = poolOf(s, p, ['runner']).length, agendas = poolOf(s, p, ['agenda']).length;
      eq([agendas, corp >= 30 && corp <= 45, runner >= 42 && runner <= 63], [15, true, true], `${corp} corp, ${runner} runner`);
      for (const side of ['corp', 'runner']) {
        const lines = cardList(poolOf(s, p), info, side).split('\n').reduce((n, l) => n + parseInt(l, 10), 0);
        eq(lines, side === 'corp' ? corp + agendas : runner);
        eq(statsFor(poolOf(s, p), info, side).types.reduce((n, x) => n + x.n, 0), lines);
      }
    }
    // No card is handed out more often than the draft set holds it.
    const left = stages.flatMap(x => x.cards);
    for (const c of s.picks.flatMap(p => p.cards)) { const i = left.indexOf(c); eq(i >= 0, true, c); left.splice(i, 1); }
  }
});
test('both players start with the starter pack, which is no pick', () => {
  const s = play(createDraft({ stages: [grid(), grid()], starter: ['x', 'x'] }), row(0));
  eq([poolOf(s, 0), poolOf(s, 1), poolOf(s, 0, ['corp'])], [['x', 'x', 'c0', 'c1', 'c2'], ['x', 'x'], ['c0', 'c1', 'c2']]);
  // A draft saved before there were starter packs.
  const { starter, ...old } = s;
  eq(poolOf(JSON.parse(JSON.stringify(old)), 0), ['c0', 'c1', 'c2']);
});
test('stats count roles, agenda points and types', () => {
  const c = (side, type, roles = [], points) => ({ title: type + roles, side, type, roles, points });
  const cards = { b: c('corp', 'ice', ['barrier', 'etr']), x: c('corp', 'ice', ['etr']), e: c('corp', 'asset', ['econ']), g: c('corp', 'agenda', [], 3), f: c('runner', 'program', ['fracter']) };
  const n = (side, label) => { const s = statsFor(['b', 'b', 'x', 'e', 'g', 'g', 'f'], cards, side); return [...s.roles, ...s.types].find(r => r.label === label)?.n; };
  eq(['Barriers', 'Sentries', 'Other ice', 'Economy', 'Agenda points', 'Ice', 'Agendas'].map(l => n('corp', l)), [2, 0, 1, 1, 6, 3, 2]);
  eq(['Fracters', 'Killers', 'Programs'].map(l => n('runner', l)), [1, 0, 1]);
  eq(byType(['b', 'b', 'f'], cards, 'corp')[0].cards[0].n, 2);
});
// Saving. The storage is shared by the tabs; fail is the error its next uses give.
const storage = () => ({ record: null, fail: null, saves: 0 });
const tab = s => createSaver({
  load: async () => { if (s.fail) throw s.fail; return structuredClone(s.record); },
  swap: async (isSame, r) => {
    if (s.fail) throw s.fail;
    if (!isSame(s.record)) return false;
    s.record = structuredClone(r);
    s.saves++;
    return true;
  },
});
const newSet = () => newRecord({ packs: [], starter: [], ignoredLimits: false }, { type: 'grid', seed: 'abc' }, false);
const start = r => ({ ...r, draft: createDraft({ stages: [grid(), grid(), grid()] }) });
const pick = r => ({ ...r, draft: play(r.draft, currentTurn(r.draft).lines[0]) });
const named = (r, name) => ({ ...r, names: [name, ''] });
const picks = r => r?.draft?.picks.length;
const full = new Error('full');
const opened = async s => { const t = tab(s); await t.open(); return t; };
/** A tab with a saved draft of n picks. */
const drafting = async (s, n = 1) => { const t = await opened(s); await t.commit(newSet()); await t.commit(start(t.record)); for (let i = 0; i < n; i++) await t.commit(pick(t.record)); return t; };

test('a new record has the packs, what was asked for, the names to start with and no picks', () => {
  const packs = [{ kind: 'corp', round: 1, seat: 1, cards: ['x'] }];
  const { id, made, ...r } = newRecord({ packs, starter: ['y', 'y'], ignoredLimits: true }, { type: 'normal', players: 6, seed: 's', ignoreLimits: false }, true);
  eq(r, { version: VERSION, rev: 0, type: 'normal', players: 6, seed: 's', useDecks: true, slots: true, singleton: false, limits: true, askedToIgnore: false, ignoredLimits: true, packs, starter: ['y', 'y'], names: ['Player 1', 'Player 2'], first: 0, draft: null });
  eq([/^\d+-\d+$/.test(id), Date.now() - Date.parse(made) < 1000, newSet().players], [true, true, 2]);
});
test('a pick that can\'t be saved counts, and the next save that works includes it', async () => {
  const s = storage(), t = await drafting(s);
  s.fail = full;
  eq([await t.commit(pick(t.record)), await t.commit(pick(t.record))], ['failed', 'failed']);
  eq([picks(t.record), picks(s.record), t.error === full], [3, 1, true]);
  s.fail = null;
  eq([await t.commit(pick(t.record)), picks(s.record), t.error], ['saved', 4, null]);
});
test('Try again saves the picks that failed, and saves nothing if none did', async () => {
  const s = storage(), t = await drafting(s);
  s.fail = full;
  await t.commit(pick(t.record));
  eq(await t.retry(), 'failed');
  s.fail = null;
  eq([await t.retry(), picks(s.record), t.error], ['saved', 2, null]);
  const { saves } = s;
  eq([await t.retry(), s.saves], ['saved', saves]);
});
test('a new draft set, and abandoning or deleting one, count too when they can\'t be saved', async () => {
  const s = storage(), t = await drafting(s), { id } = s.record;
  s.fail = full;
  eq([await t.commit({ ...t.record, draft: null }), t.record.draft, picks(s.record)], ['failed', null, 1]);
  eq([await t.commit(null), t.record, s.record.id], ['failed', null, id]);
  eq([await t.commit(newSet()), t.record.id !== id, s.record.id], ['failed', true, id]);
  s.fail = null;
  eq([await t.commit(start(t.record)), s.record.id === t.record.id, picks(s.record)], ['saved', true, 0]);
});
test('a record changed in another tab wins, also over unsaved changes', async () => {
  const changes = [pick, () => null, newSet, r => named(r, 'Ana'), r => ({ ...r, draft: null })];
  for (const change of changes) for (const retry of [true, false]) {
    const s = storage(), one = await drafting(s), two = await opened(s);
    s.fail = full;
    await one.commit(pick(one.record));
    s.fail = null;
    await two.commit(change(two.record));
    eq(await (retry ? one.retry() : one.commit(pick(one.record))), 'changed');
    eq([one.record, one.error], [s.record, null]);
    eq(s.record, two.record);
  }
});
test('two tabs that both make a draft set: the one saved first wins', async () => {
  const s = storage(), one = await opened(s), two = await opened(s);
  eq(await Promise.all([one.commit(newSet()), two.commit(newSet())]), ['saved', 'changed']);
  eq([two.record, s.record], [one.record, one.record]);
});
test('a name typed quickly is saved as it is at the end', async () => {
  const s = storage(), t = await opened(s);
  await t.commit(newSet());
  const typed = ['A', 'An', 'Ana'].map(name => t.commit(named(t.record, name)));
  eq(t.record.names[0], 'Ana');
  eq([await Promise.all(typed), s.record.names[0]], [['saved', 'saved', 'saved'], 'Ana']);
});
test('coming back to the app shows another tab\'s version, but not while something is unsaved', async () => {
  const s = storage(), one = await drafting(s), two = await opened(s);
  eq(await two.refresh(), false);
  await one.commit(pick(one.record));
  eq([await two.refresh(), picks(two.record)], [true, 2]);
  s.fail = full;
  await two.commit(pick(two.record));
  s.fail = null;
  eq([await two.refresh(), picks(two.record)], [false, 3]);
});
test('a pick made while Try again finds another tab\'s version is dropped, not saved over it', async () => {
  const s = storage(), one = await drafting(s), two = await opened(s);
  s.fail = full;
  await one.commit(pick(one.record));
  s.fail = null;
  const other = newSet();
  await two.commit(other);
  eq(await Promise.all([one.retry(), one.commit(pick(one.record))]), ['changed', 'changed']);
  eq([s.record.id, one.record.id], [other.id, other.id]);
});
test('a record from a newer app version is left alone until a new draft set is made', async () => {
  const s = storage(), newer = { version: VERSION + 1, something: 'else' };
  s.record = structuredClone(newer);
  const t = await opened(s);
  eq([readable(newer), t.record, t.newer, await t.refresh(), s.record], ['newer', null, true, false, newer]);
  eq([await t.commit(newSet()), t.newer, s.record.id === t.record.id], ['saved', false, true]);
});
test('a record that a newer app version saves meanwhile isn\'t overwritten', async () => {
  const s = storage(), t = await opened(s);
  s.record = { version: VERSION + 1 };
  eq([await t.commit(newSet()), t.record, t.newer, s.record], ['changed', null, true, { version: VERSION + 1 }]);
});
test('a draft in the format before the release counts as none', async () => {
  const s = storage();
  s.record = { version: 1, id: 'a', state: {} };
  const t = await opened(s);
  eq([t.record, t.newer, await t.commit(newSet())], [null, false, 'saved']);
});

generatorTests(test, eq);
settingsTests(test, eq);
listTests(test, eq);
onlineTests(test, eq);
normalTests(test, eq);
serviceTests(test, eq);
connectionTests(test, eq);
savedTests(test, eq);

// All at once: they share the workers in data.js, so the computer isn't busier, and the slow ones don't wait for each other.
// The list keeps the order of the files.
let failed = 0;
await Promise.all(tests.map(async ([name, fn]) => {
  const li = document.createElement('li');
  li.textContent = `… ${name}`;
  document.getElementById('out').append(li);
  try { const note = await fn(); li.textContent = `✓ ${name}${note ? `: ${note}` : ''}`; } catch (e) { failed++; li.className = 'fail'; li.textContent = `✗ ${name}: ${e.message}`; }
}));
document.getElementById('sum').textContent = failed ? `${failed} of ${tests.length} failed` : `All ${tests.length} tests passed`;
