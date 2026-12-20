// The cards players have drafted: stats and card lists. Also what is known about each card, and the stages of a grid draft.
// No page or storage access.

export const TYPES = {
  corp: ['ice', 'operation', 'asset', 'upgrade', 'agenda'],
  runner: ['program', 'hardware', 'resource', 'event'],
};
export const TYPE_NAMES = { ice: 'Ice', operation: 'Operations', asset: 'Assets', upgrade: 'Upgrades', agenda: 'Agendas',
  program: 'Programs', hardware: 'Hardware', resource: 'Resources', event: 'Events' };
/** Agenda points a 40-44 card Corp deck needs. */
export const POINTS_NEEDED = 18;

/**
 * What the Draft page knows about the cards: code -> { title, side, type, roles, points, printing }. file: the card file. facts:
 * the cards from withFacts(). Cards the device's card data doesn't have are in it too, without agenda points.
 */
export function cardInfo(file, facts) {
  const known = new Map(facts.map(c => [c.code, c]));
  return Object.fromEntries(file.map(c => {
    const type = c.slot === 'breaker' ? 'program' : c.slot, side = TYPES.corp.includes(type) ? 'corp' : 'runner', k = known.get(c.code);
    return [c.code, { title: c.title, side, type, roles: c.roles, points: k?.points || 0, printing: k?.printing || c.code }];
  }));
}

/** A grid draft set's packs as the stages for createDraft: Corp grids, the agenda packs to pass, Runner grids. */
export function stagesOf(packs) {
  const grids = kind => packs.filter(p => p.kind === kind).map(p => ({ kind, type: 'grid', cards: p.cards }));
  return [...grids('corp'), { kind: 'agenda', type: 'passed', cards: packs.filter(p => p.kind === 'agenda').flatMap(p => p.cards) }, ...grids('runner')];
}

/** What a player has for one side: [{ label, n, need? }], the roles first, then the card types. */
export function statsFor(codes, cards, side) {
  const mine = codes.map(c => cards[c]).filter(c => c.side === side);
  const role = r => mine.filter(c => c.roles.includes(r)).length;
  const ice = mine.filter(c => c.type === 'ice'), typed = ['barrier', 'gate', 'sentry'];
  const other = ice.filter(c => !typed.some(t => c.roles.includes(t))).length;
  const roles = side === 'corp' ? [
    { label: 'Barriers', n: role('barrier') }, { label: 'Code gates', n: role('gate') }, { label: 'Sentries', n: role('sentry') },
    ...(other ? [{ label: 'Other ice', n: other }] : []),
    { label: 'Economy', n: role('econ') },
    { label: 'Agenda points', n: mine.reduce((n, c) => n + (c.points || 0), 0), need: POINTS_NEEDED },
  ] : [
    { label: 'Fracters', n: role('fracter') }, { label: 'Decoders', n: role('decoder') }, { label: 'Killers', n: role('killer') },
    { label: 'Economy', n: role('econ') },
  ];
  return { roles, types: TYPES[side].map(t => ({ label: TYPE_NAMES[t], n: mine.filter(c => c.type === t).length })) };
}

/** A side's cards by type: [{ type, cards: [{ code, title, n }] }], without empty types. */
export function byType(codes, cards, side) {
  return TYPES[side].map(type => {
    const count = new Map();
    for (const c of codes) if (cards[c].side === side && cards[c].type === type) count.set(c, (count.get(c) || 0) + 1);
    return { type, cards: [...count].map(([code, n]) => ({ code, title: cards[code].title, n })).sort((a, b) => a.title.localeCompare(b.title)) };
  }).filter(g => g.cards.length);
}

/** A side's cards as a list to paste into a deck builder: "2 Hedge Fund" lines, by type and then name. */
export const cardList = (codes, cards, side) => byType(codes, cards, side).flatMap(g => g.cards.map(c => `${c.n} ${c.title}`)).join('\n');
