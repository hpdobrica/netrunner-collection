// What to print and what to take out of the collection for a draft set, worked out from its packs. No page or storage access.
//
// packs: as makeDraftSet returns them. copies: a Map of code -> { free, queued, decks: [{ name, n }] }, from the app: the copies
// that aren't in a built deck, those in the print queue, and those in built decks.

const LETTERS = { corp: 'C', agenda: 'A', runner: 'R' };

/** The packs with their labels: C1, C2… for Corp, A1… for agendas, R1… for Runner, in the order they're played. */
export function labelled(packs) {
  const n = {};
  return packs.map(p => ({ ...p, side: p.kind === 'runner' ? 'runner' : 'corp', label: LETTERS[p.kind] + (n[p.kind] = (n[p.kind] || 0) + 1) }));
}

/** What the labels of normal packs stand for: [{ from, to, round, seats }], one for each round. */
export function labelKey(packs) {
  const key = [];
  for (const p of labelled(packs)) {
    const last = key.at(-1);
    if (last?.kind === p.kind && last.round === p.round) Object.assign(last, { to: p.label, seats: p.seat });
    else key.push({ kind: p.kind, from: p.label, to: p.label, round: p.round, seats: p.seat });
  }
  return key;
}

/** How many starter packs a draft set has: one per player. r: its record. */
const starters = r => r.starter?.length ? r.players : 0;

/** Every card of a draft set, the starter packs included. */
export const allCards = r => [...Array.from({ length: starters(r) }, () => r.starter).flat(), ...r.packs.flatMap(p => p.cards)];

/** The starter packs as piles: S1 for player or seat 1, S2… Each has a Corp and a Runner part, as the lists can show one side. */
export const starterPiles = (r, cards) => Array.from({ length: starters(r) }, (_, i) => ['corp', 'runner'].map(side =>
  ({ kind: 'starter', side, label: `S${i + 1}`, counted: true, cards: r.starter.filter(c => cards[c].side === side) }))).flat().filter(p => p.cards.length);

/** What a starter pack holds: "2 Hedge Fund, 2 Spin Doctor and 2 Sure Gamble". starter: its codes. */
export function starterText(starter, cards) {
  const list = [...tally(starter)].map(([code, n]) => `${n} ${cards[code].title}`);
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

/** Code -> how often it's in the list. */
export function tally(codes) {
  const n = new Map();
  for (const c of codes) n.set(c, (n.get(c) || 0) + 1);
  return n;
}

const NONE = { free: 0, queued: 0, decks: [] };

/**
 * Where the copies of one card come from: { free, queued, decks: [{ name, n }], missing }. Each copy is in one group. Free copies
 * are used first, then those in the print queue, then those in built decks, as on the Decks page.
 */
export function sourcesOf(need, { free, queued, decks } = NONE) {
  let left = need;
  const take = n => { const k = Math.min(left, n); left -= k; return k; };
  return { free: take(free), queued: take(queued), decks: decks.map(d => ({ ...d, n: take(d.n) })).filter(d => d.n), missing: left };
}

/** The checkboxes of the print list, by what they add to the PDF. */
export const GROUPS = ['missing', 'decks', 'free', 'queued'];

/** The print list: [{ code, missing, decks, free, queued }], with the number of copies in each group. */
export const printRows = (codes, copies) => [...tally(codes)].map(([code, need]) => {
  const s = sourcesOf(need, copies.get(code));
  return { code, ...s, decks: s.decks.reduce((n, d) => n + d.n, 0) };
});

/** The cards that go into the PDF: [{ code, n }]. ticked: a Set of GROUPS. */
export const toPrint = (rows, ticked) => rows.map(r => ({ code: r.code, n: GROUPS.reduce((n, g) => n + (ticked.has(g) ? r[g] : 0), 0) })).filter(r => r.n);

/** The cards that go into the PDF as text: "3 Hedge Fund" lines. */
export const printText = (list, cards) => list.map(x => `${x.n} ${cards[x.code].title}`).join('\n');

/** The four piles of a finished draft: each player's Corp and Runner cards. pools: the cards of each player. */
export const pilesOf = (pools, players, cards) => pools.flatMap((codes, p) => [['corp', 'Corp'], ['runner', 'Runner']].map(([side, name]) =>
  ({ player: p, side, label: `${players[p].name} ${name}`, counted: true, cards: codes.filter(c => cards[c].side === side) })));

/**
 * The pull list: every card of the piles once, in the order to go through the collection. piles: packs from labelled(), or pilesOf().
 * bySet: codes -> groups of cards, from the app. -> the same groups, with for each card also n, its sources, and to: the piles its
 * copies go into, as [{ pile, n }].
 */
export function pullList(piles, copies, bySet) {
  const where = new Map();
  for (const pile of piles) for (const [code, n] of tally(pile.cards)) where.set(code, [...where.get(code) || [], { pile, n }]);
  return bySet([...where.keys()]).map(g => ({ ...g, cards: g.cards.map(c => {
    const to = where.get(c.code), n = to.reduce((k, x) => k + x.n, 0);
    return { ...c, n, to, ...sourcesOf(n, copies.get(c.code)) };
  }) }));
}

/** A pile on a line of the pull list: "C1", "S1 2×" or "Ana Corp 2×". Only starter packs and players' piles have a card twice. */
export const pileText = ({ pile, n }) => pile.counted ? `${pile.label} ${n}×` : pile.label;

/** What a line of the pull list says about copies you can't just take: "1 to print", "2 from Reg Kit". */
export const pullNotes = c => [c.missing && `${c.missing} to print`, c.queued && `${c.queued} in the print queue`,
  ...c.decks.map(d => `${d.n} from ${d.name}`)].filter(Boolean);

/** The pull list as text. cards: code -> { title }. */
export const pullText = (groups, cards) => groups.map(g => [g.name, ...g.cards.map(c => {
  const also = c.also.length ? ` (or ${c.also.map(a => `${a.name} ${a.number}`).join(', ')})` : '', notes = pullNotes(c);
  return `${c.number} ${cards[c.code].title}${also} ${c.n}× → ${c.to.map(pileText).join(', ')}${notes.length ? ` [${notes.join(', ')}]` : ''}`;
})].join('\n')).join('\n\n');

/** The name of a pack above its contents. The two parts of a starter pack have the same label. */
export const packName = p => p.kind === 'starter' ? `${p.label} ${p.side === 'corp' ? 'Corp' : 'Runner'}` : p.label;

/** The contents of packs as text. */
export const packsText = (packs, cards) => packs.map(p => [packName(p), ...p.cards.map(c => cards[c].title).sort((a, b) => a.localeCompare(b))].join('\n')).join('\n\n');
