// Tests of the random numbers, the card file, the checker and the generator. Add ?seeds=20 to the address for a longer run.
import { randomFrom } from '../../static/draft/random.js';
import { configFrom, DEFAULTS, withStarter } from '../../static/draft/config.js';
import { enoughCards, makeDraftSet } from '../../static/draft/generate.js';
import { check, checkerCards } from './check.js';
import { cards, file, packs, printings, run, sample, unknown } from './data.js';

const SEEDS = Number(new URLSearchParams(location.search).get('seeds')) || 3;
const facts = checkerCards(file, printings);
const total = prints => prints.reduce((n, p) => n + p.n, 0);

export default function generatorTests(test, eq) {
  // Keep. If this fails, every seed gives other packs.
  test('random numbers: the same text gives the same numbers', () => {
    const first = text => { const r = randomFrom(text); return [r.random(), r.random(), r.random(), r.random()]; };
    eq(first('1'), [0.39367726165801287, 0.5734977738466114, 0.49397922051139176, 0.400773010449484]);
    eq(first('masquerade'), [0.8537285008933395, 0.7126344034913927, 0.36963762855157256, 0.08314047381281853]);
    eq(first('1/runner/0'), [0.8074940401129425, 0.26188998110592365, 0.5262233219109476, 0.92542659281753]);
    eq(first('Đorđe ✓'), [0.6536722020246089, 0.47295452118851244, 0.1743510696105659, 0.7417456407565624]);
  });
  test('random numbers: picking and shuffling are even', () => {
    const r = randomFrom('even'), picked = Array(8).fill(0), firsts = Array(5).fill(0);
    for (let i = 0; i < 40000; i++) {
      picked[r.below(8)]++;
      const list = [0, 1, 2, 3, 4];
      r.shuffle(list);
      firsts[list[0]]++;
    }
    if (picked.some(n => Math.abs(n - 5000) > 300) || firsts.some(n => Math.abs(n - 8000) > 400)) throw new Error(`${picked} / ${firsts}`);
  });

  test('the card file: every card is in NetrunnerDB, with the same title, side and type, and can be printed', () => {
    const byCode = new Map(printings.map(p => [p.code, p])), released = new Map(packs.map(p => [p.code, p.date_release || '9999']));
    const sides = { ice: 'corp', operation: 'corp', asset: 'corp', upgrade: 'corp', agenda: 'corp', breaker: 'runner', program: 'runner',
      hardware: 'runner', resource: 'runner', event: 'runner' };
    const roles = ['barrier', 'gate', 'sentry', 'etr', 'fracter', 'decoder', 'killer', 'ai', 'console', 'econ'], bad = [];
    for (const c of file) {
      const p = byCode.get(c.code), ok = (v, what) => { if (!v) bad.push(`${c.code} ${c.title}: ${what}`); };
      if (!p) { ok(false, 'not in NetrunnerDB'); continue; }
      ok(p.title === c.title, `the title is ${p.title}`);
      ok(p.side_code === sides[c.slot], `the side is ${p.side_code}`);
      ok(p.type_code === (c.slot === 'breaker' ? 'program' : c.slot), `the type is ${p.type_code}`);
      ok((c.slot === 'breaker') === ['fracter', 'decoder', 'killer'].some(r => c.roles.includes(r)), 'a breaker without its type, or the other way round');
      ok(released.get(p.pack_code) >= '2018-12', 'this printing is by FFG, so it can\'t be printed'); // FFG's last sets are from September 2018
      ok(!c.limit || !['sc19', 'sm'].includes(p.pack_code), 'this printing has FFG\'s own print, so the limit must be 0');
      ok(['playable', 'power'].includes(c.tier), `unknown tier ${c.tier}`);
      ok(Number.isInteger(c.limit) && c.limit >= 0 && c.limit <= DEFAULTS.copies.highest_limit, `limit ${c.limit}`);
      ok(c.roles.every(r => roles.includes(r)), `unknown role in ${c.roles}`);
    }
    if (new Set(file.map(c => c.code)).size !== file.length || new Set(file.map(c => c.title)).size !== file.length) bad.push('a card is listed twice');
    if (unknown.length) bad.push(`${unknown.length} cards left out`);
    if (bad.length) throw new Error(bad.join('\n'));
    return `${file.length} cards, ${file.filter(c => c.limit).length} usable`;
  });
  test('the cards of the starter pack are in the card file and usable', () => {
    for (const s of DEFAULTS.starter_pack) {
      const c = cards.find(x => x.code === s.code);
      eq([c?.title, c?.limit > 0, s.copies >= 1 && s.copies <= 3], [s.title, true, true], s.title);
    }
  });

  test('the checker notices broken draft sets', async () => {
    const owned = sample('NSG+NISEI x2'), request = { type: 'normal', players: 6, seed: '1', starter: true };
    const good = await run('draftSet', { owned, request });
    eq(check(good, request, owned, facts), [], 'the draft set to break');
    const rng = randomFrom('broken'), one = list => list[rng.below(list.length)], of = code => facts.get(code);
    const done = {}, missed = [], note = (edit, found, what) => { done[edit] = (done[edit] || 0) + 1; if (!found) missed.push(what); };
    // Event, resource and hardware may replace each other, because of the flex slots.
    const group = code => ['event', 'resource', 'hardware'].includes(of(code).slot) ? 'flex' : of(code).slot;
    for (let trial = 0; trial < 4000; trial++) {
      const set = { ...structuredClone(good), prints: undefined }, p = one(set.packs), i = rng.below(p.cards.length), old = p.cards[i];
      const same = file.map(c => c.code).filter(c => of(c).side === of(old).side), edit = one(['any card', 'duplicate', 'limit 0', 'swap packs']);
      if (edit === 'any card') p.cards[i] = one(same.filter(c => group(c) !== group(old)));
      else if (edit === 'duplicate') p.cards[i] = p.cards[(i || p.cards.length) - 1];
      else if (edit === 'limit 0') p.cards[i] = one(same.filter(c => !of(c).limit));
      else { // cards of different types between two packs of the same side
        const q = one(set.packs.filter(x => x.kind === p.kind && x !== p)), j = rng.below(q.cards.length);
        if (!['ice', 'breaker', 'program'].includes(of(old).slot) || of(old).slot === of(q.cards[j]).slot) continue;
        [p.cards[i], q.cards[j]] = [q.cards[j], old];
      }
      note(edit, check(set, request, owned, facts).length, `${edit}, trial ${trial}`);
    }
    // Rules that random edits rarely isolate.
    const title = good.packs[0].cards.find(c => !DEFAULTS.starter_pack.some(s => s.code === c));
    const edited = (name, expect, change) => {
      const set = structuredClone(good), r = { ...request }, o = new Map(owned);
      change(set, r, o);
      note(name, check(set, r, o, facts).some(b => b.includes(expect)), name);
    };
    edited('owned', '0 available', (s, r, o) => o.set(title, 0));
    edited('print list', 'print list', s => s.prints.push({ code: title, n: 1 }));
    edited('print list of any card', 'print list', (s, r, o) => { r.ignoreLimits = true; o.clear(); });
    const withFfg = new Map(facts).set(title, { ...of(title), ffg: true });
    note('FFG card', check(good, request, owned, withFfg).some(b => b.includes('FFG cards')), 'FFG card');
    edited('label', 'rounds or seats', s => { s.packs[0].seat = 2; });
    edited('starter pack', 'wrong starter pack', s => s.starter.pop());
    edited('starter packs off', 'wrong starter pack', (s, r) => { r.starter = false; });
    edited('starter packs not printed', 'print list', (s, r, o) => o.set(good.starter[0], 0));
    edited('singleton', 'over its limit', (s, r) => { r.singleton = true; });
    edited('without slots: agendas', 'an agenda', (s, r) => {
      r.slots = false;
      const [corp, agendas] = ['corp', 'agenda'].map(kind => s.packs.find(p => p.kind === kind));
      corp.cards[0] = agendas.cards[0];
    });
    edited('without slots: a title twice', 'a title twice', (s, r) => { r.slots = false; s.packs[0].cards[0] = s.packs[0].cards[1]; });
    edited('without slots: pack size', '14 cards', (s, r) => { r.slots = false; s.packs[0].cards.pop(); });
    edited('seat order', 'power per round uneven', s => {
      const power = p => p.cards.filter(c => of(c).tier === 'power').length;
      for (const kind of ['corp', 'agenda', 'runner']) {
        s.packs.filter(p => p.kind === kind).sort((a, b) => power(b) - power(a)).forEach((p, i) => { p.round = Math.floor(i / 6) + 1; p.seat = i % 6 + 1; });
      }
    });
    if (missed.length) throw new Error(`missed ${missed.length}: ${missed.slice(0, 10).join('; ')}`);
    return Object.entries(done).map(([k, n]) => `${k} ${n}/${n}`).join(', ');
  });
  test('the checker notices broken grid drafts', async () => {
    const owned = sample('NSG+NISEI x2'), points1 = file.filter(c => c.slot === 'agenda' && c.limit && facts.get(c.code).points === 1).map(c => c.code);
    let noticed = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const request = { type: 'grid', seed: String(seed) }, good = await run('draftSet', { owned, request });
      eq(check(good, request, owned, facts), [], 'the grid draft to break');
      for (const [expect, change] of [
        ['agenda: wrong rounds or seats', (all, [a]) => all.splice(all.indexOf(a), 1)],
        ['not 15 agendas', (all, [a]) => a.cards.pop()],
        ['a title twice', (all, [a]) => { a.cards[0] = a.cards[1]; }],
        [' points', (all, [a]) => { a.cards = points1.slice(0, 15); }],
      ]) {
        const set = structuredClone(good);
        change(set.packs, set.packs.filter(p => p.kind === 'agenda'));
        if (!check(set, request, owned, facts).some(b => b.includes(expect))) throw new Error(`missed: ${expect}`);
        noticed++;
      }
    }
    return `${noticed}/${noticed}`;
  });

  // Many draft sets, all checked. jobs: [{ name, owned, request }]. Returns the results with their job.
  const makeAll = async (jobs, allowed = () => true) => {
    const out = await Promise.all(jobs.map(async j => ({ ...j, set: await run('draftSet', { owned: j.owned, request: j.request }) })));
    const label = j => `${j.name}, ${JSON.stringify(j.request)}`;
    const bad = out.flatMap(j => (j.set.result !== 'packs' ? [`${label(j)}: no packs found`]
      : [...check(j.set, j.request, j.owned, facts), ...(allowed(j) ? [] : ['unexpected result'])].map(b => `${label(j)}: ${b}`)));
    if (bad.length) throw new Error(`${bad.length} problems in ${out.length} draft sets\n${bad.slice(0, 20).join('\n')}`);
    // The same request with other seeds must give other packs.
    const different = new Set(out.map(j => JSON.stringify(j.set.packs))).size;
    const short = out.filter(j => j.set.planned), last = out.filter(j => j.set.ignoredLimits && !j.request.ignoreLimits);
    const spare = short.filter(j => total(j.set.planned) !== total(j.set.prints));
    return { out, note: `${out.length} draft sets, ${different} different, ${short.length} with a planned print list`
      + `${spare.length ? ` (${spare.length} with spare cards on it)` : ''}${last.length ? `, ${last.length} that ignore collection limits as a last resort` : ''}` };
  };
  const seeds = Array.from({ length: SEEDS }, (_, i) => String(i + 1));
  const requests = types => types.flatMap(t => seeds.map(seed => ({ ...t, seed })));

  for (const name of ['NSG+NISEI x2', 'NSG+NISEI x1', 'NSG only x1', 'SG+SU21+Elevation+Borealis', 'SG+Elevation', 'SG only', 'empty']) {
    test(`every rule holds: ${name}, grid drafts and 2 to 10 players`, async () => {
      const types = [false, true].flatMap(starter => [{ type: 'grid', starter },
        ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map(players => ({ type: 'normal', players, starter }))]);
      return (await makeAll(requests(types).map(request => ({ name, owned: sample(name), request })))).note;
    });
  }
  // What singleton has enough different cards for.
  const small = [{ type: 'grid' }, { type: 'normal', players: 2 }, { type: 'normal', players: 3 }];
  test('every rule holds: singleton, with and without slots and starter packs', async () => {
    const names = ['NSG+NISEI x2', 'NSG+NISEI x1', 'NSG only x1', 'SG only', 'empty'];
    const types = small.flatMap(t => [true, false].flatMap(slots => [true, false].map(starter => ({ ...t, slots, starter, singleton: true }))));
    const jobs = names.flatMap(name => [...requests(types), ...requests(types).map(r => ({ ...r, ignoreLimits: true }))].map(request => ({ name, owned: sample(name), request })));
    return (await makeAll(jobs, j => !j.set.ignoredLimits || j.request.ignoreLimits)).note;
  });
  test('every rule holds: without slots, grid drafts and 2 to 10 players', async () => {
    const types = [{ type: 'grid', starter: true }, ...[2, 3, 6, 10].map(players => ({ type: 'normal', players, starter: true }))].map(t => ({ ...t, slots: false }));
    const names = ['NSG+NISEI x2', 'NSG only x1', 'SG only', 'empty'];
    return (await makeAll(names.flatMap(name => requests(types).map(request => ({ name, owned: sample(name), request }))), j => !j.set.ignoredLimits)).note;
  });
  test('without slots, every copy is as likely, whatever its type', async () => {
    const owned = sample('NSG+NISEI x1'), n = {}, of = {}, sets = 40;
    const out = await Promise.all(Array.from({ length: sets }, (_, i) => run('draftSet', { owned, request: { type: 'normal', players: 2, slots: false, seed: `even ${i}` } })));
    for (const { packs } of out) for (const p of packs) if (p.kind === 'corp') for (const c of p.cards) n[facts.get(c).slot] = (n[facts.get(c).slot] || 0) + 1;
    // A title is at most once in a pack, and at most its limit in the draft set.
    for (const [code, k] of owned) { const c = facts.get(code); if (c.side === 'corp' && c.slot !== 'agenda') of[c.slot] = (of[c.slot] || 0) + Math.min(k, c.limit, 6); }
    const all = Object.values(of).reduce((a, b) => a + b), drawn = sets * 90;
    const shares = Object.keys(of).map(s => [s, n[s] / drawn, of[s] / all]);
    if (shares.some(([, got, want]) => Math.abs(got - want) > 0.03)) throw new Error(JSON.stringify(shares));
    return shares.map(([s, got, want]) => `${s} ${Math.round(got * 100)}% of ${Math.round(want * 100)}%`).join(', ');
  });
  test('singleton: the cards of the starter pack aren\'t in the packs, and every missing copy is printed', async () => {
    // One copy of everything owned, and each starter card is needed 4 times for 2 players.
    const owned = new Map(cards.map(c => [c.code, 1])), request = { type: 'grid', starter: true, singleton: true, slots: false, ignoreLimits: true };
    for (const set of await Promise.all(seeds.map(seed => run('draftSet', { owned, request: { ...request, seed } })))) {
      eq([set.prints.map(p => [p.code, p.n]).sort(), check(set, request, owned, facts)], [DEFAULTS.starter_pack.map(s => [s.code, 3]).sort(), []]);
    }
  });
  // Starter packs other than the default one.
  const byTitle = new Map(cards.map(c => [c.title, c])), packOf = o => Object.entries(o).map(([title, copies]) => ({ code: byTitle.get(title).code, title, copies }));
  const withPack = o => ({ ...DEFAULTS, starter_pack: packOf(o) });
  test('every rule holds: other starter packs, and full sets aren\'t in the packs', async () => {
    const never = cards.find(c => !c.limit && c.canStart).title, one = cards.find(c => c.limit && c.deckLimit === 1).title;
    const list = [{ 'Sure Gamble': 3, 'Hedge Fund': 3, 'Spin Doctor': 1 }, { [never]: 2, [one]: 1, 'Daily Casts': 3 }, {}], out = [];
    for (const singleton of [false, true]) for (const pack of list) for (const name of ['NSG+NISEI x2', 'SG only']) {
      for (const r of requests([...small, ...(singleton ? [] : [{ type: 'normal', players: 6 }])])) out.push({ pack, name, request: { ...r, singleton, starter: true } });
    }
    const bad = (await Promise.all(out.map(async ({ pack, name, request }) => {
      const owned = sample(name), set = await run('draftSet', { config: withPack(pack), owned, request });
      return set.result !== 'packs' ? ['no packs'] : check(set, request, owned, facts, pack).map(b => `${JSON.stringify([pack, name, request])}: ${b}`);
    }))).flat();
    if (bad.length) throw new Error(bad.slice(0, 10).join('\n'));
    // The checker notices a full set in the packs.
    const owned = sample('NSG+NISEI x2'), request = { type: 'normal', players: 6, starter: true, seed: '1' }, set = await run('draftSet', { owned, request });
    const inPacks = facts.get(set.packs[0].cards[0]).title;
    eq(check({ ...set, starter: [set.packs[0].cards[0]].flatMap(c => [c, c, c, c, c, c]) }, request, owned, facts, { [inPacks]: 6 }).some(b => b.includes('all they can use')), true);
    return `${out.length} draft sets, with ${never} and ${one}`;
  });
  test('full sets that leave too few cards for the packs are noticed by counting', () => {
    const econ = cards.filter(c => c.side === 'corp' && c.slot !== 'agenda' && c.limit && c.roles.includes('econ')), most = {};
    for (const singleton of [true, false]) {
      const fits = k => enoughCards({ config: withPack(Object.fromEntries(econ.slice(0, k).map(c => [c.title, 3]))), cards, request: { type: 'grid', starter: true, singleton } });
      most[singleton ? 'singleton' : 'normal'] = Array.from({ length: econ.length + 1 }, (_, k) => k).filter(fits).at(-1);
    }
    eq([most.singleton, most.normal > most.singleton, most.normal < econ.length], [econ.length - 33, true, true]);
    return `of ${econ.length} Corp economy cards, at most ${most.singleton} in a singleton grid draft, ${most.normal} otherwise`;
  });
  test('stored draft settings: only what can be used counts, and the rest is named', () => {
    const read = starter_pack => { const { config, problems } = configFrom({ version: 1, starter_pack }, cards); return [config.starter_pack.map(s => [s.title, s.copies]), problems.length]; };
    const [casts] = packOf({ 'Daily Casts': 2 }), ffg = cards.find(c => !c.canStart), one = cards.find(c => c.deckLimit === 1);
    const normal = DEFAULTS.starter_pack.map(s => [s.title, s.copies]);
    eq(read([casts]), [[['Daily Casts', 2]], 0]);
    eq(read([]), [[], 0], 'an empty one');
    eq(read([{ ...casts, code: '99999' }]), [[['Daily Casts', 2]], 0], 'found by its title');
    eq(read([{ ...casts, copies: 9 }, { code: one.code, title: one.title, copies: 3 }]), [[['Daily Casts', 3], [one.title, 1]], 0], 'at most what a deck can hold');
    eq(read([casts, { code: ffg.code, title: ffg.title, copies: 1 }]), [[['Daily Casts', 2]], 1], 'an FFG card');
    eq(read([null, 'x', { code: '1', title: '<b>', copies: 1 }, { ...casts, copies: 0 }, { ...casts, copies: '2' }]), [[], 5], 'rubbish');
    eq(read({}), [normal, 1]);
    for (const [stored, n] of [[undefined, 0], [null, 0], [{ version: 1 }, 0], [{ version: 2, starter_pack: [casts] }, 1], ['x', 1]]) {
      const { config, problems } = configFrom(stored, cards);
      eq([config.starter_pack.map(s => [s.title, s.copies]), problems.length], [normal, n], JSON.stringify(stored));
    }
    // Only changes are stored.
    eq([withStarter(undefined, [casts]), withStarter({ version: 1, starter_pack: [casts] }, [...DEFAULTS.starter_pack].reverse()), withStarter({ version: 1, x: 1, starter_pack: [casts] }, DEFAULTS.starter_pack)],
      [{ version: 1, starter_pack: [casts] }, null, { version: 1, x: 1 }]);
  });
  test('singleton: counting says for how many players there are enough cards', () => {
    const enough = request => enoughCards({ config: DEFAULTS, cards, request });
    const most = slots => [2, 3, 4, 5, 6, 7, 8, 9, 10].filter(players => enough({ type: 'normal', players, slots, singleton: true }));
    // More with every set that is added to the card file. Then the changelog and this test change.
    eq([most(true), most(false), enough({ type: 'grid', singleton: true }), enough({ type: 'normal', players: 10 })], [[2, 3], [2, 3], true, true]);
  });
  test('every rule holds: random parts of a collection', async () => {
    const jobs = [];
    for (let k = 0; k < 24; k++) {
      const rng = randomFrom(`part ${k}`), keep = [0.3, 0.5, 0.7, 0.85][rng.below(4)], players = [2, 3, 4, 6, 8][rng.below(5)], owned = new Map();
      for (const [code, n] of sample('NSG+NISEI x1')) owned.set(code, Array.from({ length: n }, rng.random).filter(v => v < keep).length);
      const type = k % 4 === 3 ? { type: 'grid' } : { type: 'normal', players };
      jobs.push(...requests([{ ...type, starter: k % 2 === 0 }]).map(request => ({ name: `part ${k}, ${keep * 100}%`, owned, request })));
    }
    return (await makeAll(jobs)).note;
  });
  test('every rule holds: ignoring collection limits, and the packs don\'t depend on the collection', async () => {
    const types = [{ type: 'grid' }, ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map(players => ({ type: 'normal', players }))];
    const all = requests(types).map(r => ({ ...r, starter: true, ignoreLimits: true }));
    const [a, b] = await Promise.all(['empty', 'NSG+NISEI x1'].map(name => makeAll(all.map(request => ({ name, owned: sample(name), request })))));
    a.out.forEach((j, i) => {
      eq(j.set.packs, b.out[i].set.packs, 'other packs with another collection');
      eq(total(j.set.prints), j.set.packs.flatMap(p => p.cards).length + j.set.starter.length * (j.request.players || 2), 'with no cards, everything is printed');
    });
    return `${a.note}, twice`;
  });
  test('System Gateway only, grid draft: the planned prints are enough', async () => {
    const owned = sample('SG only'), request = { type: 'grid', starter: true, seed: '1' };
    const { out: [{ set }] } = await makeAll([{ name: 'SG only', owned, request }], j => j.set.planned);
    // With the listed cards added, packs must be possible.
    const have = new Map(owned);
    for (const { code, n } of set.planned) have.set(code, (have.get(code) || 0) + n);
    const after = await makeAll(seeds.map(seed => ({ name: 'SG only with its prints', owned: have, request: { ...request, seed } })), j => !j.set.planned && !j.set.ignoredLimits);
    return `${total(set.planned)} to print, then ${after.note}`;
  });
  test('starter packs are set aside first, so the packs never use those copies', async () => {
    const need = Object.fromEntries(DEFAULTS.starter_pack.map(s => [s.code, s.copies * 2]));
    const jobs = seeds.flatMap(seed => [0, 1].map(more => {
      const owned = sample('NSG+NISEI x2');
      for (const [code, n] of Object.entries(need)) owned.set(code, n + more);
      return { name: `${more} more than the starter packs need`, owned, more, request: { type: 'grid', starter: true, seed } };
    }));
    const { out } = await makeAll(jobs, j => !total(j.set.prints));
    for (const { set, more } of out) for (const code of Object.keys(need)) eq(set.packs.flatMap(p => p.cards).filter(c => c === code).length <= more, true, code);
    // One copy short: only that one is printed, and the packs are the same as with exactly enough.
    const [code] = Object.keys(need), { owned, request } = jobs[0], less = new Map(owned).set(code, need[code] - 1);
    const set = await run('draftSet', { owned: less, request });
    eq([set.prints, set.packs, check(set, request, less, facts)], [[{ code, n: 1 }], out[0].set.packs, []]);
  });
  test('without starter packs, their cards are ordinary cards', async () => {
    const [a, b] = await Promise.all([false, undefined].map(starter => run('draftSet', { owned: sample('NSG+NISEI x2'), request: { type: 'grid', starter, seed: '1' } })));
    eq([a.starter, a.packs], [[], b.packs]);
  });
  test('if planning fails, the packs ignore collection limits', () => {
    const owned = sample('SG only'), request = { type: 'normal', players: 2, starter: true, seed: '1' };
    const stuck = { random: () => 0, below: () => 0, shuffle: () => {} }; // always the same swap, so no plan is found
    const set = makeDraftSet({ config: DEFAULTS, cards, owned, request, randomFrom: text => text.startsWith('plan/') ? stuck : randomFrom(text) });
    eq([set.result, set.planned, set.ignoredLimits, check(set, request, owned, facts)], ['packs', null, true, []]);
    return `${total(set.prints)} to print`;
  });
  test('the same request gives the same packs, and a seed can be any text', async () => {
    const owned = sample('NSG+NISEI x2'), make = seed => run('draftSet', { owned, request: { type: 'grid', seed } });
    const [a, b, c] = await Promise.all(['masquerade', 'masquerade', 'Đorđe ✓'].map(make));
    eq(a, b);
    if (JSON.stringify(a) === JSON.stringify(c)) throw new Error('another seed gave the same packs');
  });
}
