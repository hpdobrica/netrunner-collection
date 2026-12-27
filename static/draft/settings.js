// The draft settings with the user's changes: reading what is stored, and what to store. No page or storage access.
// Only changes are stored, in S.draftConfig, see "Storing the settings" in docs/draft-generator-spec.md.
import { DEFAULTS } from './config.js';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * The draft settings with the user's changes. stored: S.draftConfig, only the changes, or nothing. It can come from anyone's backup, so
 * everything in it is checked. facts: from withFacts(). -> { config, problems }: what can't be used, as text. The rest still counts.
 */
export function configFrom(stored, facts) {
  const problems = [], config = { ...DEFAULTS };
  if (stored == null) return { config, problems };
  if (!isObj(stored) || stored.version !== DEFAULTS.version) return { config, problems: ['they were made by another version of the app, so the default ones are used'] };
  if (stored.starter_pack === undefined) return { config, problems };
  if (!Array.isArray(stored.starter_pack)) return { config, problems: ['the starter pack can\'t be read, so the default one is used'] };
  const byCode = new Map(facts.map(c => [c.code, c])), byTitle = new Map(facts.map(c => [c.title, c])), pack = new Map();
  for (const s of stored.starter_pack) {
    const card = isObj(s) && (byCode.get(s.code) || byTitle.get(s.title)), copies = isObj(s) ? s.copies : 0;
    const name = isObj(s) && typeof s.title === 'string' && s.title ? s.title.slice(0, 80) : 'a card';
    if (!card) problems.push(`${name} isn't known, so it's left out of the starter pack`);
    else if (card.ffg) problems.push(`${card.title} is an FFG card, so it's left out of the starter pack`);
    else if (!Number.isInteger(copies) || copies < 1) problems.push(`${card.title} has no valid number of copies, so it's left out of the starter pack`);
    else pack.set(card.code, { code: card.code, title: card.title, copies: Math.min(copies, card.deckLimit) });
  }
  config.starter_pack = [...pack.values()];
  return { config, problems };
}

/** What to store for another starter pack: the changes so far with this one, or null if nothing differs from the defaults. */
export function withStarter(stored, list) {
  const { starter_pack: _, ...rest } = isObj(stored) && stored.version === DEFAULTS.version ? stored : { version: DEFAULTS.version };
  const key = pack => JSON.stringify(pack.map(s => [s.code, s.copies]).sort());
  if (key(list) !== key(DEFAULTS.starter_pack)) return { ...rest, starter_pack: list.map(({ code, title, copies }) => ({ code, title, copies })) };
  return Object.keys(rest).length > 1 ? rest : null;
}
