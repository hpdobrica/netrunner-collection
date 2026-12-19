// Reads the draft file made by the pack generator, and works out stats and card lists from its card info.
// No page or storage access.

const SIDES = ['corp', 'runner'];
export const TYPES = {
  corp: ['ice', 'operation', 'asset', 'upgrade', 'agenda'],
  runner: ['program', 'hardware', 'resource', 'event'],
};
export const TYPE_NAMES = { ice: 'Ice', operation: 'Operations', asset: 'Assets', upgrade: 'Upgrades', agenda: 'Agendas',
  program: 'Programs', hardware: 'Hardware', resource: 'Resources', event: 'Events' };
/** Agenda points a 40-44 card Corp deck needs. */
export const POINTS_NEEDED = 18;

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The file's text -> { stages, cards }: the stages for createDraft and what is known about each card, by code.
 * Only these are taken: the file also lists its maker's whole collection ("owned"), which must not be kept or shared.
 * The file can come from anyone, so everything in it is checked. Throws a message for the user.
 */
export function readSet(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('This is not a JSON file.'); }
  // The generator also writes a file when the collection is too small: the cards to print, and no packs.
  if (isObj(d) && d.result === 'prints') {
    const n = Object.values(isObj(d.prints) ? d.prints : {}).reduce((sum, k) => sum + (Number.isInteger(k) && k > 0 ? k : 0), 0);
    throw new Error(`This file has no packs, because the collection it was made from is too small.${n ? ` ${n} more card${n === 1 ? ' is' : 's are'} needed: print ${n === 1 ? 'it' : 'them'}, then make the file again.` : ''}`);
  }
  if (!isObj(d) || !Array.isArray(d.packs)) throw new Error('This is not a draft file: it has no packs.');
  if (d.grid !== true) throw new Error('This is a pack draft. Only grid drafts can be played for now.');
  if (!isObj(d.cards)) throw new Error('This file has no card details. Make it again with the current pack generator.');
  const info = new Map(Object.entries(d.cards)), cards = {}, codeOf = new Map();
  const code = title => {
    if (codeOf.has(title)) return codeOf.get(title);
    const c = info.get(title);
    if (!isObj(c) || !/^\w{1,20}$/.test(c.code) || !SIDES.includes(c.side) || !TYPES[c.side].includes(c.type) || !Array.isArray(c.tags)
      || (c.type === 'agenda' && !Number.isFinite(c.points))) throw new Error(`Card details are missing or wrong for "${title}".`);
    if (cards[c.code]) throw new Error(`"${title}" and "${cards[c.code].title}" have the same card code.`);
    cards[c.code] = { title, side: c.side, type: c.type, tags: c.tags.filter(t => typeof t === 'string'), ...(c.type === 'agenda' && { points: c.points }) };
    codeOf.set(title, c.code);
    return c.code;
  };
  const of = kind => d.packs.filter(p => p?.kind === kind);
  const size = p => Array.isArray(p.cards) ? p.cards.length : 0;
  const grids = kind => of(kind).map(p => {
    if (size(p) !== 9) throw new Error(`A ${kind} grid has ${size(p)} cards instead of 9.`);
    return { kind, type: 'grid', cards: p.cards.map(code) };
  });
  // Agendas are one pack per player, to pass. Older files have 5 agenda grids instead.
  const agendas = () => {
    const packs = of('agenda'), all = n => packs.every(p => size(p) === n);
    if (packs.length === 5 && all(9)) return grids('agenda');
    const seats = [1, 2].map(seat => packs.find(p => p.seat === seat));
    if (packs.length !== 2 || !all(15) || !seats.every(Boolean)) {
      throw new Error(`The file needs 2 agenda packs of 15 cards, for seats 1 and 2. It has ${packs.length}: ${packs.map(p => `${size(p)} cards for seat ${Number(p.seat) || '?'}`).join(', ')}.`);
    }
    return [{ kind: 'agenda', type: 'passed', cards: seats.flatMap(p => p.cards.map(code)) }];
  };
  if (!['corp', 'agenda', 'runner'].every(k => of(k).length)) throw new Error('The file needs Corp grids, agenda packs and Runner grids.');
  const corp = grids('corp'), agenda = agendas(), runner = grids('runner');
  return { stages: [...corp, ...agenda, ...runner], cards };
}

/** What a player has for one side: [{ label, n, need? }], the roles first, then the card types. */
export function statsFor(codes, cards, side) {
  const mine = codes.map(c => cards[c]).filter(c => c.side === side);
  const tag = t => mine.filter(c => c.tags.includes(t)).length;
  const ice = mine.filter(c => c.type === 'ice'), typed = ['barrier', 'gate', 'sentry'];
  const other = ice.filter(c => !typed.some(t => c.tags.includes(t))).length;
  const roles = side === 'corp' ? [
    { label: 'Barriers', n: tag('barrier') }, { label: 'Code gates', n: tag('gate') }, { label: 'Sentries', n: tag('sentry') },
    ...(other ? [{ label: 'Other ice', n: other }] : []),
    { label: 'Economy', n: tag('econ') },
    { label: 'Agenda points', n: mine.reduce((n, c) => n + (c.points || 0), 0), need: POINTS_NEEDED },
  ] : [
    { label: 'Fracters', n: tag('fracter') }, { label: 'Decoders', n: tag('decoder') }, { label: 'Killers', n: tag('killer') },
    { label: 'Economy', n: tag('econ') },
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
