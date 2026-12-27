// Makes draft sets. No page, storage or network access: everything comes in as input, and there are no globals to change.
//
// The order of things decides which packs a seed gives:
// - Cards are always gone through in the order of cards.json, never sorted by code or name. This stays, so that a seed
//   gives the same packs on every device.
// - Use a Map or a list wherever order matters. A plain object with card codes as keys gives them back sorted by number.
//
// How it works, for the Runner packs, the Corp packs and the agenda packs:
//   1. Choose the cards. Fill every slot with random copies, then swap chosen copies for unused ones of the same slot until
//      every rule for the whole draft set holds.
//   2. Deal them. At random first, then swap cards of the same slot between packs until every rule for a pack holds, and
//      scarce cards are spread evenly over rounds and seats.
// If the collection falls short, step 1 runs again with missing copies allowed at a cost. The missing copies it still uses are
// the ones to print.
//
// The starter packs are set aside before that: the packs are made from what is left, and no pack rule counts them.
// Cards of which a player already has all they can use are left out of the packs, see fullSets().
//
// Without slots, Corp and Runner packs have one slot for any card (ANY) and no rules but the copy limits and no title twice in a
// pack. Agenda packs stay as they are.

const ICE_TYPES = ['barrier', 'gate', 'sentry'];
const BREAKERS = ['fracter', 'decoder', 'killer']; // each beats the ICE type at the same place above
const FACTIONS = { corp: ['haas-bioroid', 'jinteki', 'nbn', 'weyland-consortium'], runner: ['anarch', 'criminal', 'shaper'] };
// A grid draft is for 2 players. It's sized for 3, because about a third of every grid is left over.
const GRID = { players: 2, sizedFor: 3, packSize: 9 };
// Sets by NISEI whose cards are FFG's own, down to the print. FFG cards are never in drafts.
const FFG_PRINT = ['sc19', 'sm'];
const X_ADVANCEMENTS = 5; // Blood in the Water costs X, the cards in the Runner's grip: normally about 5
const ANY = 'any'; // the slot of every Corp and Runner card in packs without slots
const EPS = 1e-9;

// How long the search tries.
const CHOOSE_STEPS = 20000, DEAL_STEPS = 15000, DEAL_TRIES = 4, TRIES = 12, MORE_TRIES = 60;
const PLAN_STEPS = 60000, PLAN_TRIES = 4, MAX_PLAN_TRIES = 16, PLAN_ROUNDS = 6;
// How readily the search accepts a worse swap at first. A print costs 1, so planning starts cooler, or it would trade owned
// cards for prints.
const CHOOSE_HEAT = 3, PLAN_HEAT = 0.05;

/** The cards can't be chosen or dealt. rules: the ones that fail. */
class Short extends Error {
  constructor(rules) { super(rules.join(', ')); this.rules = rules; }
}

const sum = list => { let n = 0; for (const v of list) n += v; return n; };
const outside = (n, lo, hi) => n < lo ? lo - n : n > hi ? n - hi : 0;

/**
 * Adds NetrunnerDB's facts to the cards of the card file. file: cards.json. printings: NetrunnerDB's cards.
 * -> { cards, unknown }: the cards for makeDraftSet, in the same order, and the ones NetrunnerDB's data doesn't have.
 * canStart: it may be in a starter pack, also if it's never in packs. deckLimit: the copies a deck can hold.
 * printing: the code to look a card up by in that data. It only differs from code if the card was found by its title.
 */
export function withFacts(file, printings) {
  const byCode = new Map(), byTitle = new Map(), cards = [], unknown = [];
  for (const p of printings) { byCode.set(p.code, p); byTitle.set(p.title, p); }
  for (const c of file) {
    const p = byCode.get(c.code) || byTitle.get(c.title);
    if (!p) { unknown.push(c); continue; }
    cards.push({ ...c, printing: p.code, side: p.side_code, faction: p.faction_code, points: p.agenda_points ?? 0,
      advancements: p.advancement_cost ?? X_ADVANCEMENTS, canStart: !FFG_PRINT.includes(p.pack_code), deckLimit: p.deck_limit ?? 3 });
  }
  return { cards, unknown };
}

/**
 * input:
 *   config      the draft settings
 *   cards       from withFacts()
 *   owned       Map: code in the card file -> copies that may be used
 *   request     { type: 'normal' | 'grid', players (normal packs only), seed, starter, slots, singleton, ignoreLimits }
 *               starter: every player gets a starter pack
 *               slots: false for packs of random cards. On if it's left out
 *               singleton: the packs have at most 1 copy of each card, and none of those in the starter pack
 *   randomFrom  text -> random numbers, see random.js
 * Returns one of:
 *   { result: 'packs', packs, starter, prints, planned, ignoredLimits }
 *     packs: [{ kind: 'corp' | 'agenda' | 'runner', round, seat, cards: [code] }]
 *     starter: [code], the starter pack each player gets, with a code for every copy. Empty without starter packs
 *     prints: [{ code, n }], the copies in these packs and the starter packs that aren't in owned
 *     planned: the same for the planned print list, or null if nothing had to be planned for the packs. It can have a few copies
 *       more
 *     ignoredLimits: the packs ignore collection limits, because you asked or because planning the prints failed
 *   { result: 'none' }: the search ran out of tries. That doesn't prove that packs are impossible
 */
export function makeDraftSet(input) {
  const { request } = input, { seed } = request, table = tableFor(input);
  const starter = starterPack(input), { rest: owned, short } = setAside(input, starter);
  const done = (packs, planned = null, ignoredLimits = false) => {
    const missing = new Map();
    for (const p of packs) for (const code of p.cards) missing.set(code, (missing.get(code) ?? -(owned.get(code) || 0)) + 1);
    for (const [code, n] of short) missing.set(code, Math.max(0, missing.get(code) || 0) + n);
    return { result: 'packs', packs, starter, prints: printList(input, missing), planned: planned && printList(input, add(planned, short)), ignoredLimits };
  };

  if (!request.ignoreLimits) {
    const first = tryPacks(table, owned, seed, TRIES);
    if (first) return done(first);
    const prints = planPrints(table, owned);
    if (prints) {
      const have = add(owned, prints);
      // With nothing to print, packs are possible, so this seed was only unlucky.
      const packs = (prints.size && tryPacks(table, have, seed, TRIES)) || tryPacks(table, have, `${seed}/more`, MORE_TRIES);
      return packs ? done(packs, prints) : { result: 'none' };
    }
  }
  // Any card, in any number.
  const all = new Map(input.cards.map(c => [c.code, Infinity]));
  const packs = tryPacks(table, all, seed, TRIES) || tryPacks(table, all, `${seed}/more`, MORE_TRIES);
  return packs ? done(packs, null, true) : { result: 'none' };
}

/** The starter pack each player gets: a code for every copy. Cards the device doesn't know are left out, as in the packs. */
export function starterPack({ config, cards, request }) {
  if (!request.starter) return [];
  const known = new Set(cards.map(c => c.code));
  return config.starter_pack.filter(c => known.has(c.code)).flatMap(c => Array(c.copies).fill(c.code));
}

/**
 * The cards of the starter pack that aren't in the packs: a player starts with as many as a deck can hold. In a singleton draft
 * that's every card of it, as there 1 copy is all a player should get.
 */
export function fullSets({ config, cards, request }) {
  if (!request.starter) return new Set();
  const limit = new Map(cards.map(c => [c.code, c.deckLimit]));
  return new Set(config.starter_pack.filter(s => request.singleton || s.copies >= limit.get(s.code)).map(s => s.code));
}

/** Takes everyone's starter pack out of the collection. -> { rest, short }: Maps of what is left, and of the copies you don't have. */
function setAside({ owned, request }, starter) {
  const rest = new Map(owned), short = new Map(), players = request.type === 'grid' ? GRID.players : request.players;
  for (const code of starter) {
    const have = rest.get(code) || 0, take = Math.min(have, players);
    rest.set(code, have - take);
    if (take < players) short.set(code, (short.get(code) || 0) + players - take);
  }
  return { rest, short };
}

/**
 * How many cards you'd have to print at least, without making packs: { missing, total }. input: as for makeDraftSet, without a
 * seed and randomFrom. It leaves out the rules that depend on the exact mix, such as faction balance.
 */
export function countMissing(input) {
  const t = tableFor(input), starter = starterPack(input), { rest: have, short } = setAside(input, starter);
  let missing = sum(short.values()), total = starter.length * (input.request.type === 'grid' ? GRID.players : t.players);
  for (const part of t.parts) {
    total += part.size * part.count;
    const copies = supply(t, part, have, false), left = new Map([...part.slots].map(([sl, k]) => [sl, k - copies.filter(c => c.type === sl).length]));
    // What a type has too much of can fill the flex slots.
    const spare = sum(part.flexTypes.map(sl => Math.max(0, -left.get(sl))));
    const types = sum([...left].map(([sl, k]) => Math.max(0, sl === 'flex' ? k - spare : k)));

    const roles = [...part.limits].filter(([tag]) => !['points', 'heavy', 'power', ...part.slots.keys()].includes(tag))
      .map(([role, [lo]]) => ({ role, short: lo - copies.filter(c => c.tags.includes(role)).length })).filter(r => r.short > 0);
    // Shortages of two roles only add up if no card has both, such as a barrier and an economy card.
    const together = (a, b) => t.cards.some(c => c.limit && c.side === part.side && c.roles.includes(a) && c.roles.includes(b));
    const most = (from, used) => Math.max(0, ...from.map((r, i) => used.some(u => together(u, r.role)) ? 0
      : r.short + most(from.slice(i + 1), [...used, r.role])));
    // One card can fill both a type and a role.
    missing += Math.max(types, most(roles, []));
  }
  return { missing, total };
}

/**
 * Whether there are enough cards for a draft set if you owned them all. Singleton packs for many players need more different cards
 * than there are. It only counts, like countMissing, so true doesn't prove that packs are possible. request: without a seed.
 */
export function enoughCards({ config, cards, request }) {
  const all = new Map(cards.map(c => [c.code, Infinity]));
  return !countMissing({ config, cards, owned: all, request }).missing;
}

const printList = ({ cards }, prints) => cards.filter(c => prints.get(c.code) > 0).map(c => ({ code: c.code, n: prints.get(c.code) }));

const add = (owned, prints) => {
  const out = new Map(owned);
  for (const [code, n] of prints) out.set(code, (out.get(code) || 0) + n);
  return out;
};

/* ---------- what to make ---------- */

/** Everything about a request that doesn't change while searching. */
function tableFor({ config, cards, request, randomFrom }) {
  const grid = request.type === 'grid';
  const players = grid ? GRID.sizedFor : request.players;
  if (!(Number.isInteger(players) && players >= 2)) throw new Error('A draft needs at least 2 players.');
  const size = grid ? GRID.packSize : config.packs.standard_pack_size, slots = request.slots !== false;
  const full = fullSets({ config, cards, request });
  return {
    config, cards: cards.filter(c => !full.has(c.code)), players, randomFrom, slots, singleton: !!request.singleton,
    // Runner first: breakers are scarcer than ICE, so the ICE is matched to them and not the other way round. Agendas are
    // always passed, one pack per player at the table, also in a grid draft.
    parts: [makePart(config, 'runner', players, size, slots), makePart(config, 'corp', players, size, slots),
      makePart(config, 'agenda', grid ? GRID.players : players, config.agendas.cards_per_pack, true)],
  };
}

/** The Corp, agenda or Runner packs of one draft set: their slots and rules. Rules are Maps: what is counted -> [least, most]. */
function makePart(config, kind, players, size, useSlots) {
  const { agendas, balance, minimums } = config, standard = config.packs.standard_pack_size, agenda = kind === 'agenda';
  const side = kind === 'runner' ? 'runner' : 'corp', packs = config.packs[side];
  const rounds = agenda ? 1 : Math.max(1, Math.round(packs.packs_per_player * standard / size));
  const count = rounds * players;

  // The slot of every place in a pack, the same for all seats in a round.
  const recipe = new Map(agenda ? [['agenda', size]] : !useSlots ? [[ANY, size]] : packs.slots.map(s => [s.slot, s.count * size / standard]));
  const flexTypes = agenda || !useSlots ? [] : packs.slots.find(s => s.accepts)?.accepts || [];
  const layout = [], given = new Map([...recipe.keys()].map(sl => [sl, 0]));
  for (let r = 1; r <= rounds; r++) {
    const n = new Map([...recipe].map(([sl, k]) => [sl, Math.floor(k + EPS)]));
    // Places left over by rounding down go to the slots that are furthest behind.
    const behind = [...recipe].map(([sl, k]) => [sl, given.get(sl) + n.get(sl) - k * r]).sort((a, b) => a[1] - b[1]);
    for (const [sl] of behind.slice(0, size - sum(n.values()))) n.set(sl, n.get(sl) + 1);
    for (const [sl, k] of n) given.set(sl, given.get(sl) + k);
    layout.push([...n].flatMap(([sl, k]) => Array(k).fill(sl)));
  }
  const slots = new Map([...given].map(([sl, k]) => [sl, k * players]));

  const factions = useSlots ? FACTIONS[side] : [], factionCap = Math.floor(balance.per_pack.max_faction_share * size + EPS);
  const power = balance.per_pack.max_power_cards;
  // limits: for the whole draft set. packLimits: for each pack.
  const limits = new Map(useSlots ? [['power', [0, power * count]]] : []), packLimits = new Map();
  const part = { kind, side, size, players, rounds, count, layout, slots, flexTypes, factions, factionCap, limits, packLimits,
    balance: balance.whole_draft_set, heavyMin: agendas.heavy_agenda_min_advancements, spread: [], even: [] };
  if (agenda) {
    const { min, max } = agendas.points_per_pack, heavy = agendas.max_heavy_agendas_per_pack;
    limits.set('points', [min * count, max * count]).set('heavy', [0, heavy * count]);
    for (const f of factions) limits.set(f, [0, factionCap * count]);
    packLimits.set('points', [min, max]).set('heavy', [0, heavy]);
    return part;
  }
  if (!useSlots) return part;
  for (const { role, min } of minimums.per_player[side]) limits.set(role, [Math.ceil(min * players - EPS), Infinity]);
  for (const sl of flexTypes) limits.set(sl, [slots.get(sl), Infinity]);

  // The numbers per pack are for a pack of the standard size. Grids get them rounded down, which makes some
  // rules weaker: "at least 1 barrier" becomes 0.6 and then 0, so about 1 in 10 Corp grids lacks an ICE type. The draft set as
  // a whole still has enough. Look at it again after playtesting, see "Risks" in the plan.
  const scaled = k => Math.floor(k * size / standard);
  for (const { role, min, max } of minimums.per_pack[side]) {
    packLimits.set(role, [scaled(min ?? 0), max == null ? Infinity : max && Math.max(1, scaled(max))]);
  }
  if (kind === 'runner') {
    const perType = Math.ceil(Math.ceil(recipe.get('breaker') - EPS) / BREAKERS.length);
    for (const b of BREAKERS) {
      const [lo, hi] = packLimits.get(b) || [0, Infinity];
      packLimits.set(b, [lo, Math.min(hi, perType)]);
    }
  }
  packLimits.set('power', [0, power]);
  // spread: even over rounds and over seats, give or take 1. even: also the same number in every pack, give or take 1.
  part.spread = kind === 'corp' ? [...ICE_TYPES, 'power'] : [...BREAKERS, 'console', 'power'];
  part.even = kind === 'corp' ? ICE_TYPES : [];
  // What the packs can hold also limits the draft set.
  for (const [tag, [lo, hi]] of packLimits) {
    const [a, b] = limits.get(tag) || [0, Infinity];
    limits.set(tag, [Math.max(a, lo * count), Math.min(b, hi * count)]);
  }
  return part;
}

/** How many copies of a card the packs may hold, for a number of players. */
function copyLimit({ config: { copies }, singleton }, card, players) {
  if (singleton) return Math.min(card.limit, 1);
  const limit = Math.min(card.limit, copies.highest_limit);
  return Math.max(limit, Math.floor(limit * players / copies.limits_written_for_players));
}

/* ---------- 1. choosing the cards ---------- */

/**
 * The copies a part may use. tags: everything that is counted for the rules.
 * missing: what using a copy costs that still has to be printed, 0 if it's owned.
 */
function supply(t, part, owned, printsOk) {
  const out = [];
  for (const card of t.cards) {
    const agenda = card.slot === 'agenda';
    if (card.side !== part.side || agenda !== (part.kind === 'agenda') || !card.limit) continue;
    const tags = [card.slot, card.faction, ...card.roles];
    if (card.tier === 'power') tags.push('power');
    if (agenda && card.advancements >= part.heavyMin) tags.push('heavy');
    const copies = (n, missing) => Array.from({ length: n }, () => ({ code: card.code, type: agenda || t.slots ? card.slot : ANY, points: card.points, tags, missing }));
    // No title is twice in a pack, so never more copies than packs.
    const most = Math.min(copyLimit(t, card, part.players), part.count), have = Math.min(owned.get(card.code) || 0, most);
    out.push(...copies(have, 0));
    // Each print costs 1. The small extra prefers better cards between those that fill the same gap.
    if (printsOk) out.push(...copies(most - have, 1 + 0.02 * (3 - card.limit) + (card.stimhack ? 0 : 0.04)));
  }
  return out;
}

/** The broken rules for the whole draft set: [rule, by how many cards]. n: Map of tag -> cards. */
function brokenRules(part, n, breakerShares) {
  const out = [], has = tag => n.get(tag) || 0;
  for (const [tag, [lo, hi]] of part.limits) {
    const v = outside(has(tag), lo, hi);
    if (v) out.push([tag, v]);
  }
  if (part.kind !== 'agenda') {
    const main = sum(part.factions.map(has)), even = 1 / part.factions.length, band = part.balance.faction_share_tolerance;
    for (const f of part.factions) {
      const v = outside(has(f), (even - band) * main, (even + band) * main);
      if (v > EPS) out.push([`${f} share`, v]);
    }
  }
  if (breakerShares) {
    const total = sum(ICE_TYPES.map(has)), band = part.balance.ice_to_breaker_tolerance;
    ICE_TYPES.forEach((type, i) => {
      const v = outside(has(type), breakerShares[i] * (1 - band) * total, breakerShares[i] * (1 + band) * total);
      if (v > EPS) out.push([`${type} to breaker ratio`, v]);
    });
  }
  return out;
}

/** The cards of one part: slot -> copies. Throws Short. */
function choose(t, part, owned, rng, breakerShares, printsOk = false) {
  const loose = supply(t, part, owned, printsOk);
  rng.shuffle(loose);
  if (printsOk) loose.sort((a, b) => (a.missing > 0) - (b.missing > 0)); // owned copies first, otherwise in the same order
  const most = new Map();
  for (const c of loose) for (const tag of c.tags) most.set(tag, (most.get(tag) || 0) + 1);
  for (const [tag, [lo]] of part.limits) if (tag !== 'points' && (most.get(tag) || 0) < lo) throw new Short([tag]);

  // Fill the slots for one type, then the flex slots from what is left.
  const chosen = new Map([...part.slots.keys()].map(sl => [sl, []])), left = new Map(part.slots);
  const place = (sl, c) => { chosen.get(sl).push(c); left.set(sl, left.get(sl) - 1); };
  let unused = [];
  for (const c of loose) if (left.get(c.type) > 0) place(c.type, c); else unused.push(c);
  if (part.flexTypes.length) {
    const rest = unused;
    unused = [];
    for (const c of rest) if (left.get('flex') > 0 && part.flexTypes.includes(c.type)) place('flex', c); else unused.push(c);
  }
  const open = [...left].filter(([, k]) => k > 0).map(([sl]) => sl);
  if (open.length) throw new Short(open);

  let n;
  const count = (c, k) => {
    for (const tag of c.tags) n.set(tag, (n.get(tag) || 0) + k);
    n.set('points', n.get('points') + k * c.points);
    n.set('missing', n.get('missing') + k * c.missing);
  };
  const countAll = cardsBySlot => {
    n = new Map([['points', 0], ['missing', 0]]);
    for (const cards of cardsBySlot.values()) for (const c of cards) count(c, 1);
  };
  const cost = () => 10 * sum(brokenRules(part, n, breakerShares).map(([, v]) => v)) + n.get('missing');
  const copy = () => new Map([...chosen].map(([sl, cards]) => [sl, [...cards]]));

  const spots = [...chosen].flatMap(([sl, cards]) => cards.map((_, i) => [sl, i]));
  // The places in unused, by the slot they can fill.
  const options = new Map([...part.slots.keys()].map(sl => [sl, []]));
  unused.forEach((c, i) => {
    options.get(c.type).push(i);
    if (part.flexTypes.includes(c.type)) options.get('flex').push(i);
  });
  const steps = printsOk ? PLAN_STEPS : CHOOSE_STEPS, start = printsOk ? PLAN_HEAT : CHOOSE_HEAT;
  countAll(chosen);
  let now = cost(), best = now, bestChosen = copy();
  for (let step = 0; step < steps && now >= EPS; step++) {
    const [sl, i] = spots[rng.below(spots.length)], from = options.get(sl);
    if (!from.length) continue;
    const j = from[rng.below(from.length)], cards = chosen.get(sl), a = cards[i], b = unused[j];
    if (a.code === b.code && a.missing === b.missing) continue;
    count(a, -1);
    count(b, 1);
    const next = cost(), heat = start * (1 - step / steps) + 0.05;
    if (next <= now || rng.random() < Math.exp((now - next) / heat)) {
      cards[i] = b;
      unused[j] = a;
      now = next;
      if (a.type !== b.type) { // only in a flex slot
        const of = options.get(b.type);
        of.splice(of.indexOf(j), 1);
        options.get(a.type).push(j);
      }
      if (now < best - EPS) { best = now; bestChosen = copy(); }
    } else {
      count(b, -1);
      count(a, 1);
    }
  }
  countAll(bestChosen);
  const broken = brokenRules(part, n, breakerShares);
  if (broken.length) throw new Short(broken.map(([rule]) => rule));
  return bestChosen;
}

/** The share of each breaker type among the breakers. */
function sharesOf(chosen) {
  const n = BREAKERS.map(b => chosen.get('breaker').filter(c => c.tags.includes(b)).length);
  return n.map(k => k / sum(n));
}

/* ---------- 2. dealing the packs ---------- */

/** Lists of copies, by round and then seat, or null. */
function deal(part, chosen, rng) {
  for (let i = 0; i < DEAL_TRIES; i++) {
    const packs = dealOnce(part, chosen, rng);
    if (packs) return packs;
  }
  return null;
}

function dealOnce(part, chosen, rng) {
  const { rounds, players, count, size } = part;
  const stock = new Map([...chosen].map(([sl, cards]) => [sl, [...cards]]));
  for (const sl of [...stock.keys()].sort()) rng.shuffle(stock.get(sl));
  const roundOf = p => Math.floor(p / players), seatOf = p => p % players;
  const packs = Array.from({ length: count }, (_, p) => part.layout[roundOf(p)].map(sl => stock.get(sl).pop()));
  // Per round: slot -> its places in a pack.
  const places = part.layout.map(layout => new Map([...stock.keys()].map(sl => [sl, layout.flatMap((x, i) => x === sl ? [i] : [])])));
  const totals = new Map();
  for (const c of packs.flat()) for (const tag of c.tags) totals.set(tag, (totals.get(tag) || 0) + 1);

  // The two whole numbers around an even split. In grids, some rounds have more ICE or breaker slots than others, so a round's
  // share of their types follows its slots.
  const near = (tag, groups, round = null) => {
    const slot = ICE_TYPES.includes(tag) ? 'ice' : BREAKERS.includes(tag) ? 'breaker' : null;
    let have = totals.get(tag) || 0, of = groups;
    if (round !== null && slot) {
      have *= places[round].get(slot).length * rounds;
      of *= sum(places.map(p => p.get(slot).length));
    }
    return [Math.floor(have / of), Math.ceil(have / of)];
  };

  const rules = places.map((_, round) => { // per round, because the even split can differ
    const limits = new Map(part.packLimits);
    for (const tag of part.even) {
      const [lo, hi] = limits.get(tag) || [0, Infinity], [a, b] = near(tag, count, round);
      limits.set(tag, [Math.max(lo, a), Math.min(hi, b)]);
    }
    limits.delete('points');
    return [...limits].map(([tag, [lo, hi]]) => ({ tag, lo, hi }));
  });
  const points = part.packLimits.get('points');
  const packCost = (cards, round) => {
    const n = new Map(), codes = new Set();
    let total = 0;
    for (const c of cards) {
      codes.add(c.code);
      total += c.points;
      for (const tag of c.tags) n.set(tag, (n.get(tag) || 0) + 1);
    }
    let v = cards.length - codes.size;
    for (const { tag, lo, hi } of rules[round]) v += outside(n.get(tag) || 0, lo, hi);
    for (const f of part.factions) v += Math.max(0, (n.get(f) || 0) - part.factionCap);
    return points ? v + outside(total, ...points) : v;
  };

  // Cards with each tag to spread, per round and per seat, and what they may be.
  const groups = new Map(part.spread.map(tag => [tag, {
    rounds: Array(rounds).fill(0), seats: Array(players).fill(0),
    roundLimits: places.map((_, round) => near(tag, rounds, round)), seatLimits: near(tag, players),
  }]));
  const tally = (c, p, k) => {
    for (const tag of c.tags) {
      const g = groups.get(tag);
      if (g) { g.rounds[roundOf(p)] += k; g.seats[seatOf(p)] += k; }
    }
  };
  const move = (c, from, to) => { tally(c, from, -1); tally(c, to, 1); };
  packs.forEach((pack, p) => { for (const c of pack) tally(c, p, 1); });
  const spreadCost = () => {
    let v = 0;
    for (const g of groups.values()) {
      for (let r = 0; r < rounds; r++) v += outside(g.rounds[r], g.roundLimits[r][0], g.roundLimits[r][1]);
      for (let s = 0; s < players; s++) v += outside(g.seats[s], g.seatLimits[0], g.seatLimits[1]);
    }
    return v;
  };

  const costs = packs.map((pack, p) => packCost(pack, roundOf(p)));
  let spread = spreadCost();
  for (let step = 0; step < DEAL_STEPS; step++) {
    const bad = costs.flatMap((v, p) => v ? [p] : []);
    if (!bad.length && !spread) return packs;
    const p = bad.length && (!spread || rng.random() < 0.7) ? bad[rng.below(bad.length)] : rng.below(count);
    let q = rng.below(count - 1);
    if (q >= p) q++;
    const i = rng.below(size), to = places[roundOf(q)].get(part.layout[roundOf(p)][i]);
    if (!to.length) continue;
    const j = to[rng.below(to.length)], a = packs[p][i], b = packs[q][j];
    if (a.code === b.code) continue;
    packs[p][i] = b;
    packs[q][j] = a;
    const costP = packCost(packs[p], roundOf(p)), costQ = packCost(packs[q], roundOf(q));
    move(a, p, q);
    move(b, q, p);
    const nextSpread = spreadCost(), change = costP + costQ + nextSpread - costs[p] - costs[q] - spread;
    if (change <= 0 || rng.random() < Math.exp(-change / 0.3)) {
      costs[p] = costP;
      costs[q] = costQ;
      spread = nextSpread;
    } else {
      packs[p][i] = a;
      packs[q][j] = b;
      move(a, q, p);
      move(b, p, q);
    }
  }
  return null;
}

/* ---------- the whole draft set ---------- */

/** The packs, Corp first, or null if no try works. Each part and try has random numbers of its own. */
function tryPacks(t, owned, seed, tries) {
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const out = {};
      let shares = null;
      for (const part of t.parts) {
        const rng = t.randomFrom(`${seed}/${part.kind}/${attempt}`);
        const chosen = choose(t, part, owned, rng, part.kind === 'corp' ? shares : null);
        if (part.kind === 'runner' && t.slots) shares = sharesOf(chosen);
        const packs = deal(part, chosen, rng);
        if (!packs) throw new Short([`dealing the ${part.kind} packs`]);
        out[part.kind] = packs.map((pack, p) => ({ kind: part.kind, round: Math.floor(p / part.players) + 1, seat: p % part.players + 1,
          cards: pack.map(c => c.code) }));
      }
      return [...out.corp, ...out.agenda, ...out.runner];
    } catch (e) {
      if (!(e instanceof Short)) throw e;
    }
  }
  return null;
}

/**
 * The prints that make packs possible: code -> copies, empty if packs are possible without any, or null if planning fails. It
 * doesn't depend on the seed, so the same collection and table always get the same list. Takes the shortest list of PLAN_TRIES
 * tries. If they all fail, it goes on until one works, up to MAX_PLAN_TRIES.
 */
function planPrints(t, owned) {
  let prints = new Map();
  for (let round = 0; round < PLAN_ROUNDS; round++) {
    const have = add(owned, prints);
    // Enough already? Several seeds, so it's no lucky hit.
    if ([0, 1, 2].every(check => tryPacks(t, have, `plan${round}.${check}`, 4))) return prints;
    const before = sum(prints.values());
    let shares = null;
    for (const part of t.parts) {
      let best = null;
      for (let attempt = 0; attempt < (best ? PLAN_TRIES : MAX_PLAN_TRIES); attempt++) {
        const rng = t.randomFrom(`plan/${round}/${part.kind}/${attempt}`);
        let chosen;
        try {
          chosen = choose(t, part, have, rng, part.kind === 'corp' ? shares : null, true);
        } catch (e) {
          if (e instanceof Short) continue;
          throw e;
        }
        if (!deal(part, chosen, rng)) continue;
        const missing = [...chosen.values()].flat().filter(c => c.missing);
        if (!best || missing.length < best.missing.length) best = { missing, chosen };
        if (!missing.length) break;
      }
      if (!best) return null;
      prints = add(prints, best.missing.map(c => [c.code, 1]));
      if (part.kind === 'runner' && t.slots) shares = sharesOf(best.chosen);
    }
    if (sum(prints.values()) > before) continue;
    // Packs are possible but too hard to find again. Add some slack: one copy of the best missing card per slot.
    for (const part of t.parts) {
      const spare = supply(t, part, have, true).filter(c => c.missing);
      for (const sl of part.slots.keys()) {
        const of = spare.filter(c => c.type === sl);
        if (of.length) prints = add(prints, [[of.reduce((a, b) => b.missing < a.missing ? b : a).code, 1]]);
      }
    }
  }
  return null;
}
