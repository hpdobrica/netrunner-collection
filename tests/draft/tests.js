// Tests for static/draft/. The ones for rules.js, set.js and save.js are here, those for making draft sets in generator.js and
// python.js, and those for the print list and pull list in lists.js. They run in a browser, so no Node is needed: see README, "Tests".
import { createDraft, applyPick, currentTurn, isDone, firstOf, poolOf, lineSlots, packSlots, LINES } from '../../static/draft/rules.js';
import { readSet, statsFor, cardList, byType } from '../../static/draft/set.js';
import { createSaver } from '../../static/draft/save.js';
import generatorTests from './generator.js';
import listTests from './lists.js';
import pythonTests from './python.js';

const tests = [], test = (name, fn) => tests.push([name, fn]);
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

const text = await (await fetch('grid-set.json')).text();
// The same file as an earlier generator made it: 5 agenda grids of 9.
const oldText = (() => {
  const d = JSON.parse(text), titles = d.packs.filter(p => p.kind === 'agenda').flatMap(p => p.cards), at = d.packs.findIndex(p => p.kind === 'agenda');
  const grids = [0, 1, 2, 3, 4].map(g => ({ kind: 'agenda', round: g + 1, seat: 1, cards: Array.from({ length: 9 }, (_, i) => titles[(g * 9 + i) % titles.length]) }));
  const packs = d.packs.filter(p => p.kind !== 'agenda');
  packs.splice(at, 0, ...grids);
  return JSON.stringify({ ...d, packs });
})();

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
test('the example file reads as 15 Corp grids, the agenda packs and 21 Runner grids', () => {
  const { stages, cards } = readSet(text);
  eq(stages.map(s => s.kind), [...Array(15).fill('corp'), 'agenda', ...Array(21).fill('runner')]);
  eq(stages.map(s => s.type), [...Array(15).fill('grid'), 'passed', ...Array(21).fill('grid')]);
  eq(stages.reduce((n, s) => n + s.cards.length, 0), 36 * 9 + 30);
  eq(stages.every(s => s.cards.every(c => cards[c])), true);
});
test('agenda packs are read by seat, not by their place in the file', () => {
  const d = JSON.parse(text), packs = d.packs.filter(p => p.kind === 'agenda');
  const turned = [...d.packs.filter(p => p.kind !== 'agenda'), ...[...packs].reverse()];
  eq(packs.map(p => p.seat), [1, 2]);
  eq(readSet(JSON.stringify({ ...d, packs: turned })), readSet(text));
});
test('an older file with agenda grids still reads', () => {
  const { stages } = readSet(oldText);
  eq(stages.map(s => s.kind), [...Array(15).fill('corp'), ...Array(5).fill('agenda'), ...Array(21).fill('runner')]);
  eq(stages.every(s => s.type === 'grid'), true);
});
test('the owner\'s collection is not kept', () => {
  const d = { ...JSON.parse(text), owned: { 'Secret Card': 3 }, collection: 'my-backup.json' };
  const out = readSet(JSON.stringify(d));
  eq(Object.keys(out), ['stages', 'cards']);
  eq(/Secret|backup/.test(JSON.stringify(out)), false);
});
for (const [name, file, count] of [['the example file', text, 36 * 2 + 16], ['an older file with agenda grids', oldText, 41 * 2]]) test(`a full draft of ${name}`, () => {
  const { stages, cards } = readSet(file);
  for (const seed of [1, 2, 3, 4, 5]) {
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
    eq(turns, count);
    for (const p of [0, 1]) {
      const corp = poolOf(s, p, ['corp']).length, runner = poolOf(s, p, ['runner']).length;
      const agendas = poolOf(s, p, ['agenda']).length;
      eq(file === text ? agendas === 15 : agendas >= 12 && agendas <= 15, true, `${agendas} agendas`);
      eq([corp >= 30 && corp <= 45, runner >= 42 && runner <= 63], [true, true], `${corp} corp, ${runner} runner`);
      for (const side of ['corp', 'runner']) {
        const lines = cardList(poolOf(s, p), cards, side).split('\n').reduce((n, l) => n + parseInt(l, 10), 0);
        eq(lines, side === 'corp' ? corp + agendas : runner);
        eq(statsFor(poolOf(s, p), cards, side).types.reduce((n, x) => n + x.n, 0), lines);
      }
    }
    // No card is handed out more often than the file holds it.
    const left = stages.flatMap(x => x.cards);
    for (const c of s.picks.flatMap(p => p.cards)) { const i = left.indexOf(c); eq(i >= 0, true, c); left.splice(i, 1); }
  }
});
test('stats count roles, agenda points and types', () => {
  const c = (side, type, tags = [], points) => ({ title: type + tags, side, type, tags, points });
  const cards = { b: c('corp', 'ice', ['barrier', 'etr']), x: c('corp', 'ice', ['etr']), e: c('corp', 'asset', ['econ']), g: c('corp', 'agenda', [], 3), f: c('runner', 'program', ['fracter']) };
  const n = (side, label) => { const s = statsFor(['b', 'b', 'x', 'e', 'g', 'g', 'f'], cards, side); return [...s.roles, ...s.types].find(r => r.label === label)?.n; };
  eq(['Barriers', 'Sentries', 'Other ice', 'Economy', 'Agenda points', 'Ice', 'Agendas'].map(l => n('corp', l)), [2, 0, 1, 1, 6, 3, 2]);
  eq(['Fracters', 'Killers', 'Programs'].map(l => n('runner', l)), [1, 0, 1]);
  eq(byType(['b', 'b', 'f'], cards, 'corp')[0].cards[0].n, 2);
});
test('files that can\'t be drafted are refused with a reason', () => {
  const d = JSON.parse(text), bad = o => () => readSet(JSON.stringify({ ...d, ...o }));
  throws(() => readSet('hello'), /not a JSON/);
  throws(() => readSet('[]'), /no packs/);
  throws(bad({ grid: undefined }), /pack draft/);
  const tooSmall = prints => () => readSet(JSON.stringify({ grid: true, result: 'prints', prints }));
  throws(tooSmall({ 'Petty Cash': 3, 'Dirty Laundry': 1 }), /too small\. 4 more cards are needed/);
  throws(tooSmall({ 'Petty Cash': 1 }), /1 more card is needed: print it/);
  throws(tooSmall(undefined), /too small\.$/);
  throws(bad({ cards: undefined }), /no card details/);
  throws(bad({ cards: {} }), /missing or wrong/);
  throws(bad({ packs: d.packs.filter(p => p.kind !== 'agenda') }), /agenda packs and Runner grids/);
  const [one, two] = d.packs.filter(p => p.kind === 'agenda'), short = (p, n) => ({ ...p, cards: p.cards.slice(0, n) });
  const agendas = (...a) => bad({ packs: [...d.packs.filter(p => p.kind !== 'agenda'), ...a] }), need = /needs 2 agenda packs of 15 cards, for seats 1 and 2\. It has /;
  throws(agendas(one), need);
  throws(agendas(one, two, { ...one, seat: 3 }), need);
  throws(agendas(one, two, { kind: 'agenda', seat: 3 }), need);
  throws(agendas(one, short(two, 14)), need);
  throws(agendas(one, short(two, 9)), need);
  throws(agendas(short(one, 9), short(two, 9)), need);
  throws(agendas(one, { ...two, seat: 1 }), need);
  throws(agendas(one, { ...two, seat: undefined }), need);
  throws(bad({ packs: d.packs.map(p => p.kind === 'corp' ? { ...p, cards: p.cards.slice(1) } : p) }), /8 cards/);
  throws(bad({ cards: { ...d.cards, [d.packs[0].cards[0]]: { ...d.cards[d.packs[0].cards[0]], code: '"><img>' } } }), /missing or wrong/);
});

// Saving. The storage is shared by the tabs; fail is the error its next uses give.
const storage = () => { const s = { draft: null, fail: null, saves: 0 }; return s; };
const tab = s => createSaver({
  load: async () => { if (s.fail) throw s.fail; return JSON.parse(JSON.stringify(s.draft)); },
  save: async d => { if (s.fail) throw s.fail; s.draft = JSON.parse(JSON.stringify(d)); s.saves++; },
});
const newDraft = id => ({ id, state: createDraft({ stages: [grid(), grid(), grid()] }) });
const pick = d => ({ ...d, state: play(d.state, currentTurn(d.state).lines[0]) });
const picks = d => d?.state.picks.length;
const full = new Error('full');
/** A tab with a saved draft of n picks. */
const drafting = async (s, n = 1) => { const t = tab(s); await t.open(); await t.commit(newDraft('a')); for (let i = 0; i < n; i++) await t.commit(pick(t.draft)); return t; };

test('a pick that can\'t be saved counts, and the next save that works includes it', async () => {
  const s = storage(), t = await drafting(s);
  s.fail = full;
  eq([await t.commit(pick(t.draft)), await t.commit(pick(t.draft))], ['failed', 'failed']);
  eq([picks(t.draft), picks(s.draft), t.error === full], [3, 1, true]);
  s.fail = null;
  eq([await t.commit(pick(t.draft)), picks(s.draft), t.error], ['saved', 4, null]);
});
test('Try again saves the picks that failed, and saves nothing if none did', async () => {
  const s = storage(), t = await drafting(s);
  s.fail = full;
  await t.commit(pick(t.draft));
  eq(await t.retry(), 'failed');
  s.fail = null;
  eq([await t.retry(), picks(s.draft), t.error], ['saved', 2, null]);
  const { saves } = s;
  eq([await t.retry(), s.saves], ['saved', saves]);
});
test('starting and abandoning a draft count too when they can\'t be saved', async () => {
  const s = storage(), t = await drafting(s);
  s.fail = full;
  eq([await t.commit(null), t.draft, s.draft.id], ['failed', null, 'a']);
  eq([await t.commit(newDraft('b')), t.draft.id, s.draft.id], ['failed', 'b', 'a']);
  s.fail = null;
  eq([await t.commit(pick(t.draft)), s.draft.id, picks(s.draft)], ['saved', 'b', 1]);
});
test('a draft changed in another tab wins, also over unsaved picks', async () => {
  for (const change of [pick, () => null, () => newDraft('b')]) for (const retry of [true, false]) {
    const s = storage(), one = await drafting(s), two = tab(s);
    await two.open();
    s.fail = full;
    await one.commit(pick(one.draft));
    s.fail = null;
    await two.commit(change(two.draft));
    eq(await (retry ? one.retry() : one.commit(pick(one.draft))), 'changed');
    eq([one.draft, one.error], [s.draft, null]);
    eq(s.draft, two.draft);
  }
});
test('coming back to the app shows another tab\'s version, but not while picks are unsaved', async () => {
  const s = storage(), one = await drafting(s), two = tab(s);
  await two.open();
  eq(await two.refresh(), false);
  await one.commit(pick(one.draft));
  eq([await two.refresh(), picks(two.draft)], [true, 2]);
  s.fail = full;
  await two.commit(pick(two.draft));
  s.fail = null;
  eq([await two.refresh(), picks(two.draft)], [false, 3]);
});
test('a pick made while Try again finds another tab\'s version is dropped, not saved over it', async () => {
  const s = storage(), one = await drafting(s), two = tab(s);
  await two.open();
  s.fail = full;
  await one.commit(pick(one.draft));
  s.fail = null;
  await two.commit(newDraft('b'));
  eq(await Promise.all([one.retry(), one.commit(pick(one.draft))]), ['changed', 'changed']);
  eq([s.draft.id, one.draft.id], ['b', 'b']);
});

generatorTests(test, eq);
listTests(test, eq);
await pythonTests(test);

let failed = 0;
for (const [name, fn] of tests) {
  const li = document.createElement('li');
  try { const note = await fn(); li.textContent = `✓ ${name}${note ? `: ${note}` : ''}`; } catch (e) { failed++; li.className = 'fail'; li.textContent = `✗ ${name}: ${e.message}`; }
  document.getElementById('out').append(li);
}
document.getElementById('sum').textContent = failed ? `${failed} of ${tests.length} failed` : `All ${tests.length} tests passed`;
