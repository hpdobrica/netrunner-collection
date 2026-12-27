// Tests of the draft settings and what follows from them: reading and storing changes, and counting what can't work.
import { DEFAULTS } from '../../static/draft/config.js';
import { whatsShort, whyImpossible } from '../../static/draft/count.js';
import { configFrom, withLimit, withoutLimits, withStarter } from '../../static/draft/settings.js';
import { check, checkerCards } from './check.js';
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
    const reason = what => `Too few ${what} are left for the packs, because of your copy limits. Raise some of them.`;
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
}
