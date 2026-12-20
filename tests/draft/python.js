// The comparison with Python: with the same random numbers, the app must make the same draft sets as the Python generator.
// Delete this file and python-packs.json at the first intentional change to the pack rules. The checker stays.
//
// If it suddenly fails, check first whether NetrunnerDB changed a card's faction, agenda points or advancement cost.
import { withFacts } from '../../static/draft/generate.js';
import { check, checkerCards } from './check.js';
import { printings, run } from './data.js';

export default async function pythonTests(test) {
  const { file, owned, cases } = await (await fetch('python-packs.json')).json();
  const { cards } = withFacts(file, printings), facts = checkerCards(file, printings);
  const ownedOf = c => new Map(Object.entries(owned[c.owned]));
  const list = c => (c.planned ? Object.entries(c.planned).map(([code, n]) => ({ code, n })) : null);
  const text = prints => prints && prints.map(p => `${p.code} ${p.n}`).sort().join();
  const label = c => `${c.name}, ${c.owned}, ${c.request.players} players, seed ${c.seed}`;

  test('the checker accepts Python\'s draft sets', () => {
    const bad = cases.flatMap(c => check({ packs: c.packs, planned: list(c) }, c.request, ownedOf(c), facts).map(b => `${label(c)}: ${b}`));
    if (bad.length) throw new Error(bad.join('\n'));
    return `${cases.length} draft sets`;
  });

  test('the same draft sets as Python', async () => {
    const results = await Promise.all(cases.map(c => run('draftSet', { cards, owned: ownedOf(c), request: { ...c.request, seed: c.seed } })));
    const different = cases.flatMap((c, i) => {
      const r = results[i], what = [];
      if (JSON.stringify(r.packs) !== JSON.stringify(c.packs)) what.push('packs');
      if (text(r.planned) !== text(list(c))) what.push('planned print list');
      return what.length ? [`${label(c)}: other ${what.join(' and ')}`] : [];
    });
    if (different.length) throw new Error(`${different.length} of ${cases.length} differ\n${different.join('\n')}`);
    return `${cases.length} of ${cases.length}`;
  });

  test('the same number of prints with the staple fallback as Python', async () => {
    const short = cases.filter(c => c.planned && c.seed === '1'), got = [];
    for (const c of short) {
      const n = await run('fallbackPrints', { cards, owned: ownedOf(c), request: { ...c.request, seed: c.seed } });
      got.push(`${c.owned}: ${n}`);
      if (n !== c.fallbackPrints) throw new Error(`${label(c)}: ${n}, Python has ${c.fallbackPrints}`);
    }
    return got.join(', ');
  });
}
