// Tests of the draft settings and what follows from them: reading and storing changes, and counting what can't work.
import { DEFAULTS } from '../../static/draft/config.js';
import { whatsShort, whyImpossible } from '../../static/draft/count.js';
import { SLOTS } from '../../static/draft/pools.js';
import { configFrom, mixOf, mixProblems, sameMix, withLimit, withMix, withoutLimits, withSlots, withStarter } from '../../static/draft/settings.js';
import { check, checkerCards } from './check.js';
import { formScreen } from '../../static/draft/form.js';
import { limitsScreen } from '../../static/draft/limits.js';
import { starterDialog } from '../../static/draft/starter.js';
import { cards, file, packOf, printings, run, sample, withPack } from './data.js';

const enoughCards = input => !whatsShort(input).length;
/** The default settings with other copy limits: title -> limit. */
const byTitle = new Map(cards.map(c => [c.title, c]));
const limitsOf = o => Object.entries(o).map(([title, limit]) => ({ code: byTitle.get(title).code, title, limit }));
const withLimits = o => ({ ...DEFAULTS, copies: { ...DEFAULTS.copies, changed_limits: limitsOf(o) } });
const facts = checkerCards(file, printings);

export default function settingsTests(test, eq) {
  test('stored draft settings: only what can be used counts, and the rest is named', () => {
    const read = starter_pack => { const { config, problems } = configFrom({ version: 1, starter_pack }, cards); return [config.starter_pack.map(s => [s.title, s.copies]), problems.length]; };
    const [casts] = packOf({ 'Daily Casts': 2 }), ffg = cards.find(c => c.ffg), one = cards.find(c => c.deckLimit === 1);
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
  test('starter pack editor: − and + never move the focus to the search, which opens the keyboard on a phone', () => {
    const one = cards.find(c => c.deckLimit === 1 && !c.ffg);
    let list = [...DEFAULTS.starter_pack, { code: one.code, title: one.title, copies: 1 }], taps = 0;
    const byCode = Object.fromEntries(cards.map(c => [c.code, { type: 'x' }]));
    const { dialog, open } = starterDialog({ esc: s => s, searchKey: s => s.toLowerCase() }, () => ({ facts: cards, cards: byCode }), { starter: () => list, change: l => { list = l; } });
    document.body.append(dialog);
    try {
      open(null);
      for (const { code } of DEFAULTS.starter_pack) for (const what of ['more', 'fewer', 'fewer', 'more', 'more']) {
        const b = dialog.querySelector(`[data-do="sp-${what}"][data-code="${code}"]`);
        if (b.disabled) continue;
        b.focus(); b.click(); taps++;
        const at = document.activeElement;
        eq([at.tagName, at.dataset.code], ['BUTTON', code], `${what}, ${list.find(s => s.code === code).copies} copies`);
      }
      dialog.querySelector(`[data-do="sp-remove"][data-code="${one.code}"]`).click();
      eq(document.activeElement.className, 'close', 'after removing a card');
    } finally { dialog.remove(); }
    return `${taps} taps`;
  });
  test('Curated cards page: Reset and Reset all show in the list at once', () => {
    let stored = null;
    const ctx = { esc: s => s, searchKey: s => s.toLowerCase(), factionName: f => f, factionColor: () => '', draftConfig: () => stored, saveDraftConfig: v => { stored = v; }, draftChoices: () => null };
    const byCode = Object.fromEntries(cards.map(c => [c.code, { type: c.slot === 'breaker' ? 'program' : c.slot }]));
    const { node } = limitsScreen(ctx, () => ({ cards: byCode, facts: cards, copies: new Map() }));
    const row = title => node.querySelector(`tr[data-code="${byTitle.get(title).code}"]`), shown = title => +row(title).querySelector('.n').textContent;
    const tap = (title, what) => row(title).querySelector(what).click(), titles = ['Hedge Fund', 'Sure Gamble'], all = node.querySelector('[data-do="reset-all"]');
    const ask = window.confirm;
    window.confirm = () => true;
    document.body.append(node);
    try {
      eq([titles.map(shown), all.disabled], [[3, 3], true]);
      for (const again of [1, 2]) {
        tap('Hedge Fund', '[data-by="-1"]'); tap('Hedge Fund', '[data-by="-1"]'); tap('Sure Gamble', '[data-by="1"]');
        eq([titles.map(shown), all.disabled], [[1, 4], false], `changed, time ${again}`);
        all.click();
        eq([titles.map(shown), all.disabled, stored, node.querySelectorAll('.dr-changed').length], [[3, 3], true, null, 0], `Reset all, time ${again}`);
      }
      tap('Hedge Fund', '[data-by="-1"]'); tap('Hedge Fund', '[data-do="reset"]');
      eq([shown('Hedge Fund'), stored], [3, null], 'Reset of one card');
    } finally { node.remove(); window.confirm = ask; }
  });
  test('the form: Customize your draft is closed at first, and says what was changed', () => {
    let choices = {};
    const ctx = { esc: s => s, searchKey: s => s, isEmpty: () => true, draftConfig: () => null, saveDraftConfig() {}, draftChoices: () => choices, saveDraftChoices: v => { choices = v; } };
    const byCode = Object.fromEntries(cards.map(c => [c.code, { title: c.title, type: 'x' }]));
    const { node, update } = formScreen(ctx, () => ({ cards: byCode, facts: cards, unknown: [], copies: [] }), { newer: false, onMade() {}, changed() {} });
    document.body.append(node); // a checkbox tells about clicks only on the page
    try {
      update();
      const box = node.querySelector('details'), text = () => node.querySelector('[data-part="changed"]').textContent;
      eq([box.open, text()], [false, 'Starter packs, curated cards and more.']);
      // Everything but the draft type and players is inside, and the button isn't.
      eq([...node.querySelectorAll('input[name]')].filter(i => !box.contains(i)).map(i => i.name), ['type', 'type']);
      eq(box.contains(node.querySelector('[data-do="make"]')), false);
      node.querySelector('[name="singleton"]').click();
      node.querySelector('[name="slots"]').click();
      eq(text(), 'You changed: Slots, Singleton.');
      node.querySelector('[name="singleton"]').click();
      node.querySelector('[name="slots"]').click();
      eq(text(), 'Starter packs, curated cards and more.');
      // Every tick is saved, and read again when a backup is restored while the app is open.
      const ticks = () => Object.fromEntries(['starter', 'slots', 'limits', 'singleton', 'ignore', 'useDecks'].map(n => [n, node.querySelector(`[name="${n}"]`).checked]));
      eq([ticks().ignore, choices.ignore], [true, null], 'nothing owned: the app ticks Use cards I don\'t own');
      for (const n of ['ignore', 'useDecks', 'starter', 'slots', 'limits', 'singleton']) node.querySelector(`[name="${n}"]`).click();
      node.querySelector('[value="normal"]').click();
      node.querySelector('[data-do="more"]').click();
      const all = { type: 'normal', players: 3, useDecks: true, starter: false, slots: false, singleton: true, limits: false, ignore: false, place: 'device' }, backup = JSON.stringify(choices);
      eq(choices, all);
      const other = { starter: false, slots: false, limits: false, singleton: true, ignore: false, useDecks: true };
      eq(ticks(), other);
      choices = null; update();
      eq([ticks(), node.querySelector('[value="grid"]').checked], [{ starter: true, slots: true, limits: true, singleton: false, ignore: true, useDecks: false }, true], 'a backup without them');
      choices = JSON.parse(backup); update();
      eq([ticks(), node.querySelector('[value="normal"]').checked, node.querySelector('.n').textContent], [other, true, '3'], 'restored');
      node.querySelector('[name="ignore"]').click();
      eq(choices.ignore, null, 'the app\'s choice again');
      choices = { type: '<b>', players: 99, slots: 'x', ignore: 'yes', place: 5 }; update();
      eq([ticks().ignore, node.querySelector('[value="grid"]').checked], [true, true], 'rubbish');
    } finally { node.remove(); }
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
  test('singleton: counting says for how many players there are enough cards', () => {
    const enough = request => enoughCards({ config: DEFAULTS, cards, request });
    const most = slots => [2, 3, 4, 5, 6, 7, 8, 9, 10].filter(players => enough({ type: 'normal', players, slots, singleton: true }));
    // More with every set that is added to the card file. Then the changelog and this test change.
    eq([most(true), most(false), enough({ type: 'grid', singleton: true }), enough({ type: 'normal', players: 10 })], [[2, 3], [2, 3], true, true]);
  });

  test('copy limits: the packs follow them', async () => {
    const changes = { 'Spin Doctor': 4, 'Hedge Fund': 0, 'Echo': 3, 'Superdeep Borehole': 1 }, seen = {};
    const now = new Map([...facts].map(([code, c]) => [code, c.title in changes ? { ...c, limit: changes[c.title] } : c]));
    const all = { type: 'normal', players: 6, ignoreLimits: true };
    const out = await Promise.all(Array.from({ length: 24 }, (_, i) => ({ ...all, seed: `limits ${i}` })).map(async request => ({ request, set: await run('draftSet', { config: withLimits(changes), owned: new Map(), request }) })));
    for (const { request, set } of out) {
      eq(check(set, request, new Map(), now), []);
      for (const title of Object.keys(changes)) seen[title] = Math.max(seen[title] || 0, set.packs.flatMap(p => p.cards).filter(c => c === byTitle.get(title).code).length);
    }
    // The checker has noticed more than 4 Spin Doctors. That all 4 turn up is rare, so that has a test of its own.
    eq([seen['Spin Doctor'] > 0, seen['Hedge Fund'], seen.Echo > 0, seen['Superdeep Borehole']], [true, 0, true, 1]);
    // Checked against the default limits, they are broken.
    eq(out.some(({ request, set }) => check(set, request, new Map(), facts).length > 0), true);
    // Limits you didn't change, and singleton.
    const request = { type: 'grid', seed: '1', singleton: true }, owned = sample('NSG+NISEI x2');
    eq(check(await run('draftSet', { config: withLimits(changes), owned, request }), request, owned, now), []);
  });
  test('copy limits: a raised limit is used in full', async () => {
    // Without slots, 6 players need 270 Corp cards. With exactly that many left, every copy is in the packs.
    const limits = { 'Spin Doctor': 4 }, request = { type: 'normal', players: 6, slots: false, ignoreLimits: true, seed: '1' };
    let left = 270 - 4;
    for (const c of cards) {
      if (c.side !== 'corp' || c.slot === 'agenda' || !c.limit || c.title === 'Spin Doctor') continue;
      limits[c.title] = Math.min(c.limit, left);
      left -= limits[c.title];
    }
    const set = await run('draftSet', { config: withLimits(limits), owned: new Map(), request });
    eq([left, set.packs.flatMap(p => p.cards).filter(c => c === byTitle.get('Spin Doctor').code).length], [0, 4]);
  });
  test('copy limits that can\'t work are noticed by counting, which names what is short', () => {
    const none = keep => Object.fromEntries(cards.filter(c => c.limit && !keep(c)).map(c => [c.title, 0]));
    const why = (keep, request = { type: 'grid' }) => whyImpossible({ config: withLimits(none(keep)), cards, request });
    const reason = what => `Too few ${what} are left for the packs, because of your copy limits. Raise some of them, or turn off Curated cards.`;
    eq(why(() => true), '');
    eq(why(c => c.slot !== 'upgrade'), reason('Corp upgrades'));
    eq(why(c => c.slot !== 'agenda'), reason('agendas'));
    eq(why(c => !(c.side === 'corp' && c.roles.includes('econ'))), reason('Corp economy cards'));
    eq(why(c => c.faction !== 'nbn' || c.slot === 'agenda'), reason('NBN cards'));
    eq(why(c => c.faction !== 'nbn' || c.slot === 'agenda', { type: 'grid', slots: false }), '', 'without slots, factions don\'t matter');
    eq(why(() => true, { type: 'normal', players: 4, singleton: true }).startsWith('Singleton only works for up to 3 players'), true);
  });
  test('stored copy limits: only what can be used counts, and only changes are stored', () => {
    const read = changed_limits => { const { config, problems } = configFrom({ version: 1, copies: { changed_limits } }, cards); return [config.copies.changed_limits.map(c => [c.title, c.limit]), problems.length]; };
    const [spin] = limitsOf({ 'Spin Doctor': 4 }), ffg = cards.find(c => c.ffg), card = byTitle.get('Spin Doctor'), other = byTitle.get('Echo');
    eq(read([spin]), [[['Spin Doctor', 4]], 0]);
    eq(read([{ ...spin, code: '99999' }]), [[['Spin Doctor', 4]], 0], 'found by its title');
    eq(read([{ ...spin, limit: 50 }, { ...spin, code: other.code, title: other.title, limit: 0 }]), [[['Spin Doctor', 4]], 0], 'at most 4, and a default is no change');
    eq(read([null, { ...spin, limit: -1 }, { ...spin, limit: 1.5 }, { code: ffg.code, title: ffg.title, limit: 3 }, { code: '1', title: '?', limit: 1 }]), [[], 5], 'rubbish');
    eq([read('x'), configFrom({ version: 1, copies: 'x' }, cards).problems.length], [[[], 1], 0]);
    // What is stored: next to the starter pack, and nothing once all is back to the default.
    const starter_pack = packOf({ 'Daily Casts': 1 }), unknown = { code: '99999', title: 'From a newer set', limit: 2 };
    const one = withLimit({ version: 1, starter_pack }, card, 4), two = withLimit(one, other, 1);
    eq(one, { version: 1, starter_pack, copies: { changed_limits: [spin] } });
    eq(two.copies.changed_limits.length, 2);
    eq([withLimit(one, card, card.limit), withoutLimits(two), withLimit(withLimit(undefined, card, 1), card, card.limit)], [{ version: 1, starter_pack }, { version: 1, starter_pack }, null]);
    eq(withLimit({ version: 1, copies: { changed_limits: [unknown] } }, card, 4).copies.changed_limits, [unknown, spin], 'a card this device doesn\'t know stays');
    eq(withStarter(one, DEFAULTS.starter_pack), { version: 1, copies: { changed_limits: [spin] } });
    // Even with every card changed, it fits in what a backup may hold, see migrate() in app.js.
    let all;
    for (const c of cards.filter(x => !x.ffg)) all = withLimit(all, c, c.limit ? 0 : 1);
    const size = JSON.stringify(all).length;
    eq([configFrom(all, cards).config.copies.changed_limits.length, size < 100000], [cards.filter(x => !x.ffg).length, true]);
    return `${Math.round(size / 1000)} kB with every card changed`;
  });

  test('without copy limits: every card with every copy you own, but no FFG cards', async () => {
    const zero = new Set(cards.filter(c => !c.limit && !c.ffg).map(c => c.code)), hedge = byTitle.get('Hedge Fund').code;
    const many = new Map(cards.map(c => [c.code, 2])); // FFG cards too
    many.set(hedge, 12);
    const tables = [{ type: 'grid' }, { type: 'grid', starter: true }, { type: 'grid', slots: false }, { type: 'grid', singleton: true, starter: true },
      { type: 'normal', players: 2 }, { type: 'normal', players: 4 }, { type: 'normal', players: 3, singleton: true, starter: true }, { type: 'normal', players: 8 }];
    const collections = [['2 of each', many], ['NSG+NISEI x2', sample('NSG+NISEI x2')], ['SG only', sample('SG only')], ['any', new Map()]];
    const out = await Promise.all(tables.flatMap(t => collections.flatMap(([name, owned]) => [1, 2, 3].map(seed => ({ name, owned, request: { ...t, limits: false, seed: String(seed), ignoreLimits: name === 'any' } })))).map(async j => {
      const set = await run('draftSet', { owned: j.owned, request: j.request });
      return { ...j, set, bad: (set.result === 'packs' ? check(set, j.request, j.owned, facts) : ['no packs']).map(b => `${j.name} ${JSON.stringify(j.request)}: ${b}`) };
    }));
    eq(out.flatMap(j => j.bad), []);
    const inPacks = j => j.set.packs.flatMap(p => p.cards);
    eq([out.some(j => inPacks(j).some(c => zero.has(c))), Math.max(...out.filter(j => j.name === 'any').map(j => inPacks(j).filter(c => c === hedge).length)) <= 4], [true, true]);
    // With only 45 Corp cards per player to choose from, all 12 Hedge Funds can be used.
    const corp = cards.filter(c => c.side === 'corp' && c.slot !== 'agenda' && !c.ffg && c.code !== hedge), own = new Map(cards.filter(c => c.side === 'runner' || c.slot === 'agenda').map(c => [c.code, 3]));
    corp.slice(0, 41).forEach(c => own.set(c.code, 3));
    own.set(hedge, 12);
    const request = { type: 'grid', slots: false, limits: false, seed: '1' }, set = await run('draftSet', { owned: own, request });
    eq([inPacks({ set }).filter(c => c === hedge).length, set.prints, check(set, request, own, facts)], [12, [], []]);
    // Changed limits don't matter then.
    const same = { type: 'grid', limits: false, seed: '1', ignoreLimits: true };
    eq((await run('draftSet', { config: withLimits({ 'Hedge Fund': 0 }), owned: new Map(), request: same })).packs, (await run('draftSet', { owned: new Map(), request: same })).packs);
    return `${out.length + 1} draft sets`;
  });
  test('without copy limits: singleton still works for up to 3 players, as 4 need more economy and agenda points', () => {
    const short = (players, slots) => whatsShort({ config: DEFAULTS, cards, request: { type: 'normal', players, singleton: true, starter: true, limits: false, slots } });
    eq([short(3, true), short(3, false), short(4, true), short(4, false)], [[], [], ['Runner economy cards', 'Corp economy cards', 'agenda points'], ['agenda points']]);
  });

  /* ---------- slots ---------- */

  const usual = { corp: mixOf(DEFAULTS, 'corp'), runner: mixOf(DEFAULTS, 'runner') };
  /** The usual mix of a side with some slots changed. */
  const mixWith = (side, { econ = usual[side].econ, ...slots }) => ({ slots: { ...usual[side].slots, ...slots }, econ });
  const configWith = change => Object.entries(change).reduce((config, [side, c]) => withSlots(config, side, mixWith(side, c)), DEFAULTS);
  const forCheck = change => Object.fromEntries(['corp', 'runner'].map(side => { const { slots, econ } = mixWith(side, change[side] || {}); return [side, { ...slots, econ }]; }));

  // Moved slots of every kind, for both sides at once.
  const MIXES = {
    'more ICE and breakers': { corp: { ice: 8, operation: 3, asset: 3 }, runner: { breaker: 3, event: 3 } },
    'less ICE, no upgrades, no flex': { corp: { ice: 4, operation: 5, asset: 6, upgrade: 0 }, runner: { breaker: 1, resource: 5, event: 5, flex: 0 } },
    'more economy': { corp: { econ: 5 }, runner: { econ: 5 } },
    'no economy, no hardware': { corp: { econ: 0 }, runner: { hardware: 0, event: 5, resource: 4, econ: 0 } },
    'Corp flex': { corp: { operation: 3, asset: 3, flex: 2 } },
    'only flex next to ICE': { corp: { operation: 0, asset: 0, upgrade: 0, flex: 9 } },
    'more hardware': { corp: { upgrade: 3, asset: 2 }, runner: { hardware: 4, flex: 0 } },
  };
  for (const [name, change] of Object.entries(MIXES)) {
    test(`slot settings: every rule holds: ${name}`, async () => {
      // Tables that counting rules out aren't offered, so they aren't tried.
      const config = configWith(change), requests = [{ type: 'grid' }, { type: 'grid', starter: true }, ...[2, 4, 6].map(players => ({ type: 'normal', players }))]
        .filter(request => enoughCards({ config, cards, request }));
      eq(requests.length >= 3, true, 'most tables work');
      const out = await Promise.all(requests.flatMap(r => [1, 2].map(seed => ({ ...r, seed: String(seed), ignoreLimits: true }))).map(async request => {
        const set = await run('draftSet', { config: configWith(change), owned: new Map(), request });
        return set.result !== 'packs' ? [`no packs: ${JSON.stringify(request)}`] : check(set, request, new Map(), facts, undefined, forCheck(change)).map(b => `${JSON.stringify(request)}: ${b}`);
      }));
      eq(out.flat(), []);
      // A collection, where some has to be printed.
      const request = { type: 'grid', seed: '1' }, owned = sample('NSG only x1');
      const set = await run('draftSet', { config: configWith(change), owned, request });
      eq([set.result, set.result === 'packs' && check(set, request, owned, facts, undefined, forCheck(change))], ['packs', []]);
    });
  }
  test('slot settings: the packs have exactly the chosen slots, and the usual checker rules notice it', async () => {
    const change = MIXES['more ICE and breakers'], request = { type: 'normal', players: 2, seed: '1', ignoreLimits: true };
    const set = await run('draftSet', { config: configWith(change), owned: new Map(), request });
    const counts = kind => set.packs.filter(p => p.kind === kind).map(p => { const n = {}; for (const c of p.cards) { const { slot } = facts.get(c); n[slot] = (n[slot] || 0) + 1; } return n; });
    eq(counts('corp').every(n => n.ice === 8 && n.operation === 3 && n.asset === 3 && n.upgrade === 1), true);
    eq(counts('runner').every(n => n.breaker === 3 && n.program === 2), true);
    eq(check(set, request, new Map(), facts).some(b => b.includes('8 ice')), true);
  });
  test('slot settings: with any one slot moved, there are packs for every table that counting allows', async () => {
    const tables = [{ type: 'grid' }, { type: 'grid', singleton: true }, ...[2, 4, 6].map(players => ({ type: 'normal', players }))];
    const jobs = [];
    let short = 0;
    for (const side of ['corp', 'runner']) {
      const { slots, econ } = usual[side], names = Object.keys(slots), mixes = [{ econ: econ + 1 }, { econ: econ - 1 }];
      for (const a of names) for (const b of names) if (a !== b && slots[a]) mixes.push({ [a]: slots[a] - 1, [b]: slots[b] + 1 });
      for (const mix of mixes) for (const table of tables) {
        if (mixProblems(side, mixWith(side, mix)).length) continue;
        const config = configWith({ [side]: mix }), request = { ...table, starter: true };
        if (enoughCards({ config, cards, request })) jobs.push({ name: JSON.stringify([side, mix, table]), config, request: { ...request, seed: '1', ignoreLimits: true } }); else short++;
      }
    }
    const none = await Promise.all(jobs.map(async ({ name, config, request }) => (await run('draftSet', { config, owned: new Map(), request })).result === 'packs' ? [] : [name]));
    eq(none.flat(), []);
    eq(short < jobs.length / 4, true);
    return `${jobs.length} with packs, ${short} ruled out by counting`;
  });
  test('slot settings: Corp flex at 0 leaves the packs as they were without it', async () => {
    const { corp } = DEFAULTS.packs, without = { ...DEFAULTS, packs: { ...DEFAULTS.packs, corp: { ...corp, slots: corp.slots.filter(s => s.slot !== 'flex') } } };
    const requests = [{ type: 'grid' }, { type: 'grid', singleton: true, starter: true }, { type: 'normal', players: 2 }, { type: 'normal', players: 6 }].map(r => ({ ...r, seed: 'flex' }));
    const same = await Promise.all(requests.flatMap(request => ['empty', 'NSG+NISEI x2'].map(async name => {
      const [a, b] = await Promise.all([DEFAULTS, without].map(config => run('draftSet', { config, owned: sample(name), request })));
      return a.result === 'packs' && JSON.stringify(a) === JSON.stringify(b);
    })));
    eq(same, same.map(() => true));
  });
  test('slot settings: the usual mix changes nothing', () => {
    for (const side of ['corp', 'runner']) eq(withSlots(DEFAULTS, side, usual[side]), DEFAULTS, side);
  });
  test('slot settings that can\'t be used: the wrong number, and no ICE or breakers', () => {
    const problems = (side, change) => mixProblems(side, mixWith(side, change));
    eq([problems('corp', {}), problems('runner', {})], [[], []]);
    eq(problems('corp', { ice: 5 }), ['This pack has 14 slots instead of 15. Add 1.']);
    eq(problems('runner', { event: 6 }), ['This pack has 17 slots instead of 15. Remove 2.']);
    eq(problems('corp', { ice: 0, asset: 10 }), ['Corp packs need at least 1 ICE slot, because ICE and breakers are matched.']);
    eq(problems('runner', { breaker: 0, event: 6 }), ['Runner packs need at least 1 breaker slot, because ICE and breakers are matched.']);
    // Fine by themselves, but there aren't enough cards.
    const why = (change, request) => whyImpossible({ config: { ...configWith(change), changed_slots: Object.keys(change) }, cards, request });
    eq(why({ corp: { upgrade: 12, ice: 1, operation: 1, asset: 1 } }, { type: 'normal', players: 6 }), 'Too few Corp upgrades for the packs, because of your slot settings. Change the slots, or draft with fewer players.');
    eq(why({ corp: { econ: 15 } }, { type: 'grid' }), 'Too few Corp economy cards for the packs, because of your slot settings. Change the slots.', 'ICE is never economy');
    eq(why({ corp: { upgrade: 12, ice: 1, operation: 1, asset: 1 } }, { type: 'grid', slots: false }), '', 'without slots, they don\'t matter');
    eq(why(MIXES['more economy'], { type: 'grid' }), '');
  });
  test('stored slot settings: only what can be used counts, and only changes are stored', () => {
    const starter_pack = packOf({ 'Daily Casts': 1 }), corp = mixWith('corp', { ice: 5, asset: 5 }), runner = mixWith('runner', { econ: 3 });
    const one = withMix({ version: 1, starter_pack }, 'corp', corp), two = withMix(one, 'runner', runner);
    eq(one, { version: 1, starter_pack, packs: { corp: { slots: [{ slot: 'ice', count: 5 }, { slot: 'operation', count: 4 }, { slot: 'asset', count: 5 }, { slot: 'upgrade', count: 1 }, { slot: 'flex', count: 0 }] } } });
    eq(two.minimums, { per_pack: { runner: [{ role: 'econ', min: 3 }] } });
    const { config, problems } = configFrom(two, cards);
    eq([mixOf(config, 'corp'), mixOf(config, 'runner'), config.changed_slots, problems], [corp, runner, ['corp', 'runner'], []]);
    eq(withMix(withMix(two, 'corp', usual.corp), 'runner', usual.runner), { version: 1, starter_pack });
    eq(withMix(withMix(null, 'corp', corp), 'corp', usual.corp), null);
    // From someone's backup.
    const read = (slots, econ) => { const r = configFrom({ version: 1, packs: { corp: { slots } }, ...(econ === undefined ? {} : { minimums: { per_pack: { corp: econ } } }) }, cards); return [sameMix(mixOf(r.config, 'corp'), usual.corp), r.config.changed_slots.length, r.problems.length]; };
    const good = one.packs.corp.slots, bad = [true, 0, 1];
    eq(read(good), [false, 1, 0]);
    eq(read(good.filter(s => s.slot !== 'flex')), [false, 1, 0], 'a slot that isn\'t in the list has none');
    for (const slots of ['x', null, [], [null], good.slice(1), [...good, good[0]], good.map(s => ({ ...s, count: 4 })), good.map((s, i) => i ? s : { ...s, slot: '__proto__' }),
      good.map(s => ({ ...s, count: String(s.count) })), good.map((s, i) => ({ ...s, count: [-1, 6, 5, 5, 0][i] }))]) eq(read(slots), bad, JSON.stringify(slots));
    for (const econ of ['x', [null], [{ role: 'econ', min: 99 }], [{ role: 'slots', min: 1 }], [{ role: 'econ', min: 1.5 }]]) eq(read(undefined, econ), bad, JSON.stringify(econ));
    for (const rest of [{ packs: 'x' }, { packs: { corp: 5 } }, { minimums: null }, { minimums: { per_pack: 1 } }]) eq(configFrom({ version: 1, ...rest }, cards).config.changed_slots, [], JSON.stringify(rest));
  });
  test('every card has exactly one slot, which goes with its type', () => {
    const types = { ice: 'ice', operation: 'operation', asset: 'asset', upgrade: 'upgrade', agenda: 'agenda', program: 'breaker program', hardware: 'hardware', resource: 'resource', event: 'event' };
    const typeOf = new Map(printings.map(p => [p.code, p.type_code]));
    eq(cards.filter(c => !SLOTS[c.slot] || !types[typeOf.get(c.printing)]?.split(' ').includes(c.slot)).map(c => c.title), []);
    eq(cards.filter(c => c.slot !== 'breaker' && ['fracter', 'decoder', 'killer'].some(r => c.roles.includes(r))).map(c => c.title), []);
  });
}
