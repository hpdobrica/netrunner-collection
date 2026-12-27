// Tests of what the Draft page works out from a draft set: the count of what's missing, the print list, the pull list and the
// pack labels.
import { DEFAULTS } from '../../static/draft/config.js';
import { countMissing } from '../../static/draft/generate.js';
import { allCards, labelled, labelKey, packsText, pilesOf, pileText, printRows, printText, pullList, pullNotes, pullText, sourcesOf, starterPiles, starterText, toPrint } from '../../static/draft/lists.js';
import { SAMPLES, cards, run, sample } from './data.js';

const total = prints => prints.reduce((n, p) => n + p.n, 0);
const copies = o => new Map(Object.entries(o).map(([code, c]) => [code, { free: 0, queued: 0, decks: [], ...c }]));

export default function listTests(test, eq) {
  const count = (owned, request) => countMissing({ config: DEFAULTS, cards, owned, request });
  test('what\'s missing: an empty collection misses everything, a large one nothing', () => {
    eq(count(new Map(), { type: 'grid' }), { missing: 354, total: 354 });
    eq(count(new Map(), { type: 'normal', players: 6 }), { missing: 720, total: 720 });
    eq(count(sample('NSG+NISEI x2'), { type: 'grid' }).missing, 0);
  });
  test('what\'s missing: starter packs count, one for each player', () => {
    eq(count(new Map(), { type: 'grid', starter: true }), { missing: 366, total: 366 });
    eq(count(new Map(), { type: 'normal', players: 6, starter: true }), { missing: 756, total: 756 });
    const owned = sample('NSG+NISEI x2');
    for (const s of DEFAULTS.starter_pack) owned.set(s.code, 1);
    eq([count(owned, { type: 'grid', starter: true }).missing, count(owned, { type: 'grid' }).missing], [9, 0]);
  });
  test('what\'s missing: never more than what really has to be printed', async () => {
    const jobs = Object.keys(SAMPLES).flatMap(name => [{ type: 'grid' }, ...[2, 4, 6, 10].map(players => ({ type: 'normal', players }))]
      .flatMap(r => [{}, { starter: true }, { slots: false }, ...(r.players > 3 ? [] : [{ singleton: true }, { singleton: true, slots: false, starter: true }])]
        .map(more => ({ name, request: { ...r, ...more, seed: '1' } }))));
    let short = 0, most = 0;
    await Promise.all(jobs.map(async ({ name, request }) => {
      const owned = sample(name), { missing } = count(owned, request), set = await run('draftSet', { owned, request });
      const prints = total(set.prints), what = `${name}, ${JSON.stringify(request)}: counted ${missing}, printed ${prints}`;
      if (missing > prints) throw new Error(what);
      if (set.planned) { short++; most = Math.max(most, total(set.planned) - missing); }
    }));
    return `${jobs.length} draft sets, ${short} with a planned print list, at most ${most} longer than the count`;
  });
  test('System Gateway only is fine for 2 players and far too small for 6', () => {
    const share = players => { const c = count(sample('SG only'), { type: 'normal', players }); return c.missing / c.total; };
    eq([share(2) < 0.5, share(6) >= 0.75], [true, true]);
    return [2, 6].map(p => `${p} players ${Math.round(share(p) * 100)}%`).join(', ');
  });

  test('each copy is in one group: free, then in the print queue, then in built decks, then not owned', () => {
    const c = { free: 1, queued: 2, decks: [{ name: 'A', n: 1 }, { name: 'B', n: 3 }] };
    eq(sourcesOf(1, c), { free: 1, queued: 0, decks: [], missing: 0 });
    eq(sourcesOf(5, c), { free: 1, queued: 2, decks: [{ name: 'A', n: 1 }, { name: 'B', n: 1 }], missing: 0 });
    eq(sourcesOf(9, c), { free: 1, queued: 2, decks: [{ name: 'A', n: 1 }, { name: 'B', n: 3 }], missing: 2 });
    eq(sourcesOf(2, undefined), { free: 0, queued: 0, decks: [], missing: 2 });
  });
  test('the print list: a card reprinted for a deck isn\'t listed again once it\'s in the queue', () => {
    const codes = ['x', 'x', 'x', 'y'], inDeck = { decks: [{ name: 'A', n: 3 }] }, ticked = new Set(['missing', 'decks']);
    eq(toPrint(printRows(codes, copies({ x: inDeck })), ticked), [{ code: 'x', n: 3 }, { code: 'y', n: 1 }]);
    eq(toPrint(printRows(codes, copies({ x: { ...inDeck, queued: 3 }, y: { queued: 1 } })), ticked), []);
  });
  test('the print list: the checkboxes add their own group only', () => {
    const rows = printRows(['x', 'x', 'x', 'x'], copies({ x: { free: 1, queued: 1, decks: [{ name: 'A', n: 1 }] } }));
    eq(rows, [{ code: 'x', free: 1, queued: 1, decks: 1, missing: 1 }]);
    for (const [n, ...groups] of [[0], [1, 'missing'], [2, 'missing', 'decks'], [4, 'missing', 'decks', 'free', 'queued']]) {
      eq(total(toPrint(rows, new Set(groups))), n, groups.join());
    }
  });

  test('the print list as text', () => eq(printText([{ code: 'x', n: 3 }, { code: 'y', n: 1 }], { x: { title: 'Hedge Fund' }, y: { title: 'IPO' } }), '3 Hedge Fund\n1 IPO'));

  const pack = (kind, round, seat, ...list) => ({ kind, round, seat, cards: list });
  const packs = [pack('corp', 1, 1, 'x', 'y'), pack('corp', 1, 2, 'x'), pack('corp', 2, 1, 'y'), pack('corp', 2, 2, 'x'), pack('agenda', 1, 1, 'a'),
    pack('agenda', 1, 2, 'a'), pack('runner', 1, 1, 'r'), pack('runner', 1, 2, 'r')];
  const titles = { x: { title: 'Hedge Fund' }, y: { title: 'IPO' }, a: { title: 'Offworld Office' }, r: { title: 'Sure Gamble' } };
  // As the app's: groups in the order of the collection.
  const bySet = codes => [['Gateway', ['a', 'x'], [{ name: 'Core 2019', number: 110 }]], ['Other', ['r', 'y'], []]].map(([name, of, also]) =>
    ({ name, icon: '', cards: of.filter(c => codes.includes(c)).map((code, i) => ({ code, number: i + 1, also: code === 'x' ? also : [] })) }));

  test('pack labels, and what they stand for', () => {
    eq(labelled(packs).map(p => p.label), ['C1', 'C2', 'C3', 'C4', 'A1', 'A2', 'R1', 'R2']);
    eq(labelKey(packs).map(k => `${k.from}-${k.to} ${k.kind} ${k.round} ${k.seats}`), ['C1-C2 corp 1 2', 'C3-C4 corp 2 2', 'A1-A2 agenda 1 2', 'R1-R2 runner 1 2']);
  });
  test('pack labels of a 6-player draft set: 18 Corp, 6 agenda and 24 Runner packs', async () => {
    const set = await run('draftSet', { owned: sample('empty'), request: { type: 'normal', players: 6, ignoreLimits: true, seed: '1' } });
    const all = labelled(set.packs), last = kind => all.filter(p => p.kind === kind).at(-1).label;
    eq([last('corp'), last('agenda'), last('runner'), new Set(all.map(p => p.label)).size], ['C18', 'A6', 'R24', 48]);
    const c8 = all.find(p => p.label === 'C8');
    eq([c8.round, c8.seat], [2, 2]);
    // The pull list has every copy once.
    const list = pullList(all, new Map(), codes => [{ name: 'All', cards: codes.map(code => ({ code, number: 1, also: [] })) }]);
    eq([list[0].cards.reduce((n, c) => n + c.to.length, 0), list[0].cards.length], [720, new Set(all.flatMap(p => p.cards)).size]);
  });
  test('the pull list: one line per card, with its packs and what can\'t just be taken', () => {
    const groups = pullList(labelled(packs), copies({ x: { free: 1, decks: [{ name: 'Reg Kit', n: 1 }] }, a: { queued: 2 }, y: { free: 9 }, r: { free: 2 } }), bySet);
    const hedge = groups[0].cards[1];
    eq([hedge.n, hedge.to.map(pileText), pullNotes(hedge)], [3, ['C1', 'C2', 'C4'], ['1 to print', '1 from Reg Kit']]);
    eq(pullText(groups, titles), ['Gateway', '1 Offworld Office 2× → A1, A2 [2 in the print queue]',
      '2 Hedge Fund (or Core 2019 110) 3× → C1, C2, C4 [1 to print, 1 from Reg Kit]', '', 'Other', '1 Sure Gamble 2× → R1, R2', '2 IPO 2× → C1, C3'].join('\n'));
  });
  test('the pull list of a finished draft: which player\'s pile each copy goes to', () => {
    const cards = { x: { title: 'Hedge Fund', side: 'corp' }, r: { title: 'Sure Gamble', side: 'runner' } };
    const piles = pilesOf([['x', 'r', 'x'], ['r', 'x']], [{ name: 'Ana' }, { name: 'Boris' }], cards);
    eq(piles.map(p => [p.label, p.cards]), [['Ana Corp', ['x', 'x']], ['Ana Runner', ['r']], ['Boris Corp', ['x']], ['Boris Runner', ['r']]]);
    const groups = pullList(piles, copies({ x: { free: 2 }, r: { free: 5 } }), bySet);
    eq(pullText(groups, cards), ['Gateway', '1 Hedge Fund (or Core 2019 110) 3× → Ana Corp 2×, Boris Corp 1× [1 to print]', '', 'Other',
      '1 Sure Gamble 2× → Ana Runner 1×, Boris Runner 1×'].join('\n'));
    // Two players with the same name still have piles of their own.
    eq(pullList(pilesOf([['x'], ['x']], [{ name: 'Ana' }, { name: 'Ana' }], cards), new Map(), bySet)[0].cards[0].to.map(t => t.pile.player), [0, 1]);
  });
  test('starter packs: a pile for each player, on the pull list and in the pack contents', () => {
    const r = { players: 2, starter: ['x', 'x', 'r'], packs: packs.slice(0, 1) }, cards = { ...titles, x: { title: 'Hedge Fund', side: 'corp' }, r: { title: 'Sure Gamble', side: 'runner' } };
    const piles = [...starterPiles(r, cards), ...labelled(r.packs)];
    eq(piles.map(p => [p.label, p.side, p.cards]), [['S1', 'corp', ['x', 'x']], ['S1', 'runner', ['r']], ['S2', 'corp', ['x', 'x']], ['S2', 'runner', ['r']], ['C1', 'corp', ['x', 'y']]]);
    eq(pullText(pullList(piles, copies({ x: { free: 5 }, r: { free: 1 }, y: { free: 1 } }), bySet), cards), ['Gateway', '1 Hedge Fund (or Core 2019 110) 5× → S1 2×, S2 2×, C1', '',
      'Other', '1 Sure Gamble 2× → S1 1×, S2 1× [1 to print]', '2 IPO 1× → C1'].join('\n'));
    eq(packsText(piles.slice(0, 2), cards), 'S1 Corp\nHedge Fund\nHedge Fund\n\nS1 Runner\nSure Gamble');
    eq([starterText(r.starter, cards), allCards(r)], ['2 Hedge Fund and 1 Sure Gamble', ['x', 'x', 'r', 'x', 'x', 'r', 'x', 'y']]);
    // Draft sets from before there were starter packs, and those without.
    for (const starter of [undefined, []]) eq([starterPiles({ ...r, starter }, cards), allCards({ ...r, starter })], [[], ['x', 'y']]);
  });
  test('the pack contents as text', () => eq(packsText(labelled(packs).slice(0, 2), titles), 'C1\nHedge Fund\nIPO\n\nC2\nHedge Fund'));
}
