// Tests of the draft settings and what follows from them: reading and storing changes, and counting what can't work.
import { DEFAULTS } from '../../static/draft/config.js';
import { enoughCards } from '../../static/draft/count.js';
import { configFrom, withStarter } from '../../static/draft/settings.js';
import { cards, packOf, withPack } from './data.js';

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
}
