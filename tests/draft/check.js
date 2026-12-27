// Checks a finished draft set against every pack rule. Ported from check_packs.py in the Python project.
// Keep. It doesn't depend on Python.
//
// Independent on purpose: it shares no code with generate.js and config.js and states every number again, so a mistake there
// can't hide here.

const MAIN = { corp: ['haas-bioroid', 'jinteki', 'nbn', 'weyland-consortium'], runner: ['anarch', 'criminal', 'shaper'] };
const ICE = ['barrier', 'gate', 'sentry'], BRK = ['fracter', 'decoder', 'killer'];
// What every player starts with, if the draft set has starter packs.
const STARTER = { 'Hedge Fund': 2, 'Spin Doctor': 2, 'Sure Gamble': 2 };

// Sets by NISEI whose cards are FFG's own, down to the print. FFG cards are never in packs. Later reprints are Null Signal's.
const FFG_PRINT = ['sc19', 'sm'];

// The slots of a pack of 15, and the economy cards it has at least.
const MIX = { corp: { ice: 6, operation: 4, asset: 4, upgrade: 1, flex: 0, econ: 3 }, runner: { breaker: 2, program: 2, hardware: 2, resource: 3, event: 4, flex: 2, econ: 2 } };

const total = list => list.reduce((a, b) => a + b, 0);
const tally = list => { const m = new Map(); for (const x of list) m.set(x, (m.get(x) || 0) + 1); return m; };

/** What the checker knows about each card: code -> facts, from the card file and NetrunnerDB's cards. */
export function checkerCards(file, printings) {
  const facts = new Map(printings.map(p => [p.code, p]));
  return new Map(file.map(c => {
    const p = facts.get(c.code);
    // Blood in the Water: X, counted as 5.
    return [c.code, { ...c, side: p.side_code, faction: p.faction_code, points: p.agenda_points ?? 0, adv: p.advancement_cost ?? 5, inDeck: p.deck_limit, ffg: FFG_PRINT.includes(p.pack_code) }];
  }));
}

/**
 * Every broken rule, as text. set: what makeDraftSet returns (prints can be left out). request: what was asked for.
 * owned: Map of code -> copies. cards: from checkerCards(). starterPack: title -> copies, what every player starts with.
 * mix: the slots, if they aren't the usual ones. The minimums for ICE and breakers go up and down with them.
 */
export function check(set, request, owned, cards, starterPack = STARTER, mix = MIX) {
  const bad = [], rule = (ok, message) => { if (!ok) bad.push(message); };
  const even = (counts, what) => rule(Math.max(...counts) - Math.min(...counts) <= 1, `${what} uneven: ${counts}`);
  // A grid draft is for 2 players, but its Corp and Runner grids are for 3.
  const grid = request.type === 'grid', n = grid ? 3 : request.players, size = grid ? 9 : 15;
  const name = code => cards.get(code)?.title ?? code;
  const all = set.packs.flatMap(p => p.cards), copies = tally(all);

  const unknown = [...copies.keys()].filter(c => request.limits === false ? !cards.has(c) || cards.get(c).ffg : !cards.get(c)?.limit);
  if (unknown.length) return [`not allowed in packs: ${unknown.map(name)}`];
  const ffg = [...copies.keys()].filter(c => cards.get(c).ffg);
  rule(!ffg.length, `FFG cards: ${ffg.map(name)}`);

  // Labels: whole rounds, one pack per seat.
  const rounds = grid ? { corp: 5, agenda: 1, runner: 7 } : { corp: 3, agenda: 1, runner: 4 };
  for (const [kind, r] of Object.entries(rounds)) {
    const seats = grid && kind === 'agenda' ? 2 : n, want = [];
    for (let i = 1; i <= r; i++) for (let s = 1; s <= seats; s++) want.push(`${i}/${s}`);
    rule(set.packs.filter(p => p.kind === kind).map(p => `${p.round}/${p.seat}`).sort().join() === want.sort().join(), `${kind}: wrong rounds or seats`);
  }

  // The starter packs, one for each player at the table. The packs are made from what is left of the collection.
  const codeOf = new Map([...cards.values()].map(c => [c.title, c.code])), at = grid ? 2 : n;
  const starter = new Map(Object.entries(request.starter ? starterPack : {}).map(([title, k]) => [codeOf.get(title), k]));
  rule([...tally(set.starter || [])].map(String).sort().join() === [...starter].map(String).sort().join(), `wrong starter pack: ${(set.starter || []).map(name)}`);

  const full = [...starter].filter(([c, k]) => copies.has(c) && (request.singleton || k >= cards.get(c).inDeck)).map(([c]) => name(c));
  rule(!full.length, `in the packs, but players start with all they can use: ${full}`);

  // The collection and the cards to print.
  const have = new Map(owned);
  for (const { code, n: k } of set.planned || []) have.set(code, (have.get(code) || 0) + k);
  for (const [c, k] of starter) have.set(c, Math.max(0, (have.get(c) || 0) - k * at));
  const free = request.ignoreLimits || set.ignoredLimits; // any card, in any number
  if (free) for (const code of cards.keys()) have.set(code, 1e6);
  for (const [c, k] of copies) rule(k <= (have.get(c) || 0), `${name(c)}: ${k} used, ${have.get(c) || 0} available`);
  if (set.prints) {
    const needed = new Map(copies);
    for (const [c, k] of starter) needed.set(c, (needed.get(c) || 0) + k * at);
    const want = [...needed].map(([c, k]) => [c, k - (owned.get(c) || 0)]).filter(([, k]) => k > 0);
    rule(want.map(String).sort().join(' ') === set.prints.map(p => `${p.code},${p.n}`).sort().join(' '), 'print list differs from the cards missing from the collection');
  }

  // Copies in the packs, without the starter packs.
  for (const [c, k] of copies) {
    // Without copy limits, a full set, or as many as you own after the starter packs.
    const any = request.limits === false, limit = any ? cards.get(c).inDeck : cards.get(c).limit;
    const own = any && !free ? Math.max(0, (owned.get(c) || 0) - (starter.get(c) || 0) * at) : 0;
    rule(k <= (request.singleton ? 1 : Math.max(limit, Math.floor(limit * n / 6), own)), `${name(c)}: ${k} copies is over its limit`);
  }

  const has = (c, role) => cards.get(c).roles.includes(role);
  const part = k => k * size / 15, lo = k => Math.floor(part(k)), hi = k => Math.ceil(part(k));
  const { corp, runner } = mix, ices = corp.ice / 6, brks = runner.breaker / 2, consoles = Math.min(1, runner.hardware / 2);
  for (const p of set.packs) {
    const ts = p.cards, what = `${p.kind} r${p.round} s${p.seat}`, side = p.kind === 'runner' ? 'runner' : 'corp';
    const num = role => ts.filter(c => has(c, role)).length, slots = tally(ts.map(c => cards.get(c).slot)), slot = s => slots.get(s) || 0;
    rule(ts.every(c => cards.get(c).side === side), `${what}: wrong side`);
    rule(new Set(ts).size === ts.length, `${what}: a title twice`);
    if (request.slots === false && p.kind !== 'agenda') { // random cards
      rule(ts.length === size, `${what}: ${ts.length} cards`);
      rule(!slot('agenda'), `${what}: an agenda`);
      continue;
    }
    rule(ts.filter(c => cards.get(c).tier === 'power').length <= 1, `${what}: more than one power card`);
    for (const f of MAIN[side]) {
      const k = ts.filter(c => cards.get(c).faction === f).length;
      rule(k <= ts.length * 0.4, `${what}: ${k} ${f} cards`);
    }
    if (p.kind === 'agenda') {
      rule(ts.length === 15 && slot('agenda') === 15, `${what}: not 15 agendas`);
      const points = total(ts.map(c => cards.get(c).points));
      rule(points >= 29 && points <= 32, `${what}: ${points} points`);
      rule(ts.filter(c => cards.get(c).adv >= 5).length <= 3, `${what}: too many 5+ advancement agendas`);
      continue;
    }
    rule(ts.length === size, `${what}: ${ts.length} cards`);
    const fixed = side === 'corp' ? { ice: corp.ice } : { breaker: runner.breaker, program: runner.program };
    const loose = side === 'corp' ? { operation: corp.operation, asset: corp.asset, upgrade: corp.upgrade } : { hardware: runner.hardware, resource: runner.resource, event: runner.event };
    for (const [s, k] of Object.entries(fixed)) rule(lo(k) <= slot(s) && slot(s) <= hi(k), `${what}: ${slot(s)} ${s}`);
    for (const [s, k] of Object.entries(loose)) rule(lo(k) <= slot(s) && slot(s) <= hi(k) + hi(mix[side].flex), `${what}: ${slot(s)} ${s}`);
    rule([...slots.keys()].every(s => s in fixed || s in loose), `${what}: wrong card types`);
    if (side === 'corp') {
      for (const t of ICE) rule(num(t) >= lo(ices), `${what}: ${num(t)} ${t}`);
      rule(num('etr') >= lo(4 * ices + 1e-9), `${what}: ${num('etr')} end-the-run ICE`);
      rule(num('econ') >= lo(corp.econ), `${what}: ${num('econ')} economy`);
    } else {
      const types = tally(ts.filter(c => cards.get(c).slot === 'breaker').map(c => BRK.find(b => has(c, b))));
      rule(Math.max(0, ...types.values()) <= Math.ceil(hi(runner.breaker) / 3), `${what}: breakers of the same type`);
      rule(num('console') <= Math.max(1, lo(1)), `${what}: ${num('console')} consoles`);
      rule(num('econ') >= lo(runner.econ), `${what}: ${num('econ')} economy`);
    }
  }

  if (request.slots === false) return bad; // the rest is about the mix of cards

  // Minimums for the whole draft set, per player.
  const count = role => all.filter(c => has(c, role)).length;
  for (const r of ICE) rule(count(r) >= 5 * ices * n - 1e-6, `draft set: ${count(r)} ${r}`);
  const places = total(BRK.map(count)); // with few breaker slots, a third of them is enough
  for (const r of BRK) rule(count(r) >= Math.min(2.4 * brks * n - 1e-6, Math.floor(places / 3)), `draft set: ${count(r)} ${r}`);
  rule(count('etr') >= 13 * ices * n - 1e-6, `draft set: ${count('etr')} end-the-run ICE`);
  rule(count('console') >= 1.6 * consoles * n - 1e-6, `draft set: ${count('console')} consoles`);
  for (const side of Object.keys(MAIN)) {
    const k = set.packs.filter(p => p.kind === side).flatMap(p => p.cards).filter(c => has(c, 'econ')).length;
    const usual = MIX[side].econ, want = mix[side].econ; // more in every pack is enough, fewer lowers it as much
    rule(k >= 10.8 * Math.min(1, want / usual) * n - 1e-6, `draft set: ${k} ${side} economy`);
  }

  // ICE to breaker ratio within 20%, as shares of the typed cards.
  const ice = total(ICE.map(count)), breakers = total(BRK.map(count));
  ICE.forEach((i, k) => {
    const b = BRK[k], q = count(b) ? (count(i) / ice) / (count(b) / breakers) : 0;
    rule(q >= 0.8 - 1e-6 && q <= 1.2 + 1e-6, `draft set: ${i} to ${b} ratio ${q.toFixed(2)}`);
  });

  for (const side of Object.keys(MAIN)) {
    const packs = set.packs.filter(p => p.kind === side);
    // Faction shares, without agendas and neutral cards.
    const f = tally(packs.flatMap(p => p.cards).map(c => cards.get(c).faction)), main = total(MAIN[side].map(x => f.get(x) || 0));
    for (const x of MAIN[side]) {
      const share = (f.get(x) || 0) / main;
      rule(Math.abs(share - 1 / MAIN[side].length) <= 0.05 + 1e-6, `draft set: ${x} share ${share.toFixed(3)}`);
    }

    // Spread evenly over rounds and seats, and over packs where it says so.
    const features = [...(side === 'corp' ? ICE : [...BRK, 'console']).map(r => [r, c => has(c, r)]),
      ['power', c => cards.get(c).tier === 'power']];
    const numbers = k => Array.from({ length: k }, (_, i) => i + 1);
    for (const [label, test] of features) {
      const home = ICE.includes(label) ? 'ice' : BRK.includes(label) ? 'breaker' : null;
      const per = packs.map(p => ({ round: p.round, seat: p.seat, k: p.cards.filter(test).length,
        room: p.cards.filter(c => cards.get(c).slot === home).length }));
      const sum = (list, key) => total(list.map(x => x[key]));
      const inRound = r => per.filter(x => x.round === r);
      // ICE and breaker types follow the slots of each round, which aren't equal in grids.
      const density = home && sum(per, 'k') / Math.max(1, sum(per, 'room'));
      if (home) {
        for (const r of numbers(rounds[side])) {
          const k = sum(inRound(r), 'k'), want = density * sum(inRound(r), 'room');
          rule(Math.abs(k - want) < 1 - 1e-9, `${side} ${label} per round uneven: round ${r} has ${k}, share ${want.toFixed(2)}`);
        }
      } else even(numbers(rounds[side]).map(r => sum(inRound(r), 'k')), `${side} ${label} per round`);
      even(numbers(n).map(s => sum(per.filter(x => x.seat === s), 'k')), `${side} ${label} per seat`);
      if (ICE.includes(label)) rule(per.every(x => Math.abs(x.k - density * x.room) < 1 - 1e-9), `${side} ${label} per pack uneven`);
    }
  }
  return bad;
}
