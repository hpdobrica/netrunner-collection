// The draft settings with the user's changes: reading what is stored, and what to store. No page or storage access.
// Only changes are stored, in S.draftConfig, see "Storing the settings" in docs/draft-generator-spec.md:
//   { version, starter_pack: [{ code, title, copies }], copies: { changed_limits: [{ code, title, limit }] } }
import { DEFAULTS } from './config.js';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const usable = stored => isObj(stored) && stored.version === DEFAULTS.version;

/**
 * The settings to use. stored can come from anyone's backup, so everything in it is checked. facts: from withFacts().
 * -> { config, problems }: problems is what can't be used, as text. The rest still counts.
 */
export function configFrom(stored, facts) {
  const config = { ...DEFAULTS }, problems = [];
  if (stored == null) return { config, problems };
  if (!usable(stored)) return { config, problems: ['they were made by another version of the app, so the default ones are used'] };
  if (stored.starter_pack !== undefined) config.starter_pack = readStarter(stored.starter_pack, facts, problems);
  const limits = stored.copies?.changed_limits;
  if (limits !== undefined) config.copies = { ...DEFAULTS.copies, changed_limits: readLimits(limits, facts, problems) };
  return { config, problems };
}

function readStarter(list, facts, problems) {
  if (!Array.isArray(list)) {
    problems.push('the starter pack can\'t be read, so the default one is used');
    return DEFAULTS.starter_pack;
  }
  return readCards(list, 'copies', 1, facts, why => problems.push(`${why}, so it's left out of the starter pack`))
    .map(({ card, n }) => ({ code: card.code, title: card.title, copies: Math.min(n, card.deckLimit) }));
}

function readLimits(list, facts, problems) {
  if (!Array.isArray(list)) {
    problems.push('the copy limits can\'t be read, so the default ones are used');
    return [];
  }
  return readCards(list, 'limit', 0, facts, why => problems.push(`${why}, so its copy limit isn't used`))
    .map(({ card, n }) => ({ code: card.code, title: card.title, limit: Math.min(n, DEFAULTS.copies.highest_limit), normal: card.limit }))
    .filter(c => c.limit !== c.normal).map(({ normal, ...c }) => c);
}

/** The cards of a stored list, each once, with the number under key, which is at least least. bad(why): one can't be used. */
function readCards(list, key, least, facts, bad) {
  const byCode = new Map(facts.map(c => [c.code, c])), byTitle = new Map(facts.map(c => [c.title, c])), out = new Map();
  for (const x of list) {
    const card = isObj(x) && (byCode.get(x.code) || byTitle.get(x.title));
    if (!card) bad(`${isObj(x) && typeof x.title === 'string' && x.title ? x.title.slice(0, 80) : 'a card'} isn't known`);
    else if (card.ffg) bad(`${card.title} is an FFG card`);
    else if (!Number.isInteger(x[key]) || x[key] < least) bad(`${card.title} has no valid number`);
    else out.set(card.code, { card, n: x[key] });
  }
  return [...out.values()];
}

/** What to store after a change, or null if nothing is changed any more. Settings from another version of the app are replaced. */
function changed(stored, change) {
  const next = { ...(usable(stored) ? stored : { version: DEFAULTS.version }), ...change };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  return Object.keys(next).length > 1 ? next : null;
}

/** What to store for another starter pack. */
export function withStarter(stored, list) {
  const key = pack => JSON.stringify(pack.map(s => [s.code, s.copies]).sort());
  return changed(stored, { starter_pack: key(list) === key(DEFAULTS.starter_pack) ? undefined : list.map(({ code, title, copies }) => ({ code, title, copies })) });
}

/** What to store for another copy limit. card: from withFacts(), with its default limit. Changes to cards this device doesn't know stay. */
export function withLimit(stored, card, limit) {
  const list = usable(stored) && Array.isArray(stored.copies?.changed_limits) ? stored.copies.changed_limits : [];
  const others = list.filter(x => isObj(x) && x.code !== card.code && x.title !== card.title);
  return withLimits(stored, limit === card.limit ? others : [...others, { code: card.code, title: card.title, limit }]);
}
export const withoutLimits = stored => withLimits(stored, []);

function withLimits(stored, list) {
  const { changed_limits: _, ...rest } = usable(stored) && isObj(stored.copies) ? stored.copies : {};
  const copies = list.length ? { ...rest, changed_limits: list } : rest;
  return changed(stored, { copies: Object.keys(copies).length ? copies : undefined });
}
