// The default draft settings. What each one means: "Settings" in docs/draft-generator-spec.md. Cards are named by their code
// in cards.json; the titles are for people.

export const DEFAULTS = {
  version: 1,
  packs: {
    standard_pack_size: 15,
    corp: {
      packs_per_player: 3,
      slots: [
        {slot: 'ice', count: 6},
        {slot: 'operation', count: 4},
        {slot: 'asset', count: 4},
        {slot: 'upgrade', count: 1}
      ]
    },
    runner: {
      packs_per_player: 4,
      slots: [
        {slot: 'breaker', count: 2},
        {slot: 'program', count: 2},
        {slot: 'hardware', count: 2},
        {slot: 'resource', count: 3},
        {slot: 'event', count: 4},
        {slot: 'flex', count: 2, accepts: ['event', 'resource', 'hardware']}
      ]
    }
  },
  agendas: {
    cards_per_pack: 15,
    points_per_pack: {min: 29, max: 32},
    heavy_agenda_min_advancements: 5,
    max_heavy_agendas_per_pack: 3
  },
  minimums: {
    per_player: {
      corp: [
        {role: 'barrier', min: 5},
        {role: 'gate', min: 5},
        {role: 'sentry', min: 5},
        {role: 'etr', min: 13},
        {role: 'econ', min: 10.8}
      ],
      runner: [
        {role: 'fracter', min: 2.4},
        {role: 'decoder', min: 2.4},
        {role: 'killer', min: 2.4},
        {role: 'console', min: 1.6},
        {role: 'econ', min: 10.8}
      ]
    },
    per_pack: {
      corp: [
        {role: 'etr', min: 4},
        {role: 'econ', min: 3},
        {role: 'barrier', min: 1},
        {role: 'gate', min: 1},
        {role: 'sentry', min: 1}
      ],
      runner: [
        {role: 'econ', min: 2},
        {role: 'console', max: 1}
      ]
    }
  },
  balance: {
    whole_draft_set: {
      faction_share_tolerance: 0.05,
      ice_to_breaker_tolerance: 0.2
    },
    per_pack: {
      max_faction_share: 0.4,
      max_power_cards: 1
    }
  },
  starter_pack: [
    {code: '30075', title: 'Hedge Fund', copies: 2},
    {code: '30053', title: 'Spin Doctor', copies: 2},
    {code: '30030', title: 'Sure Gamble', copies: 2}
  ],
  copies: {
    limits_written_for_players: 6,
    highest_limit: 4,
    changed_limits: []
  }
};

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
    else if (!card.canStart) problems.push(`${card.title} is an FFG card, so it's left out of the starter pack`);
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
