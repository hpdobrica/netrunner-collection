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
        {slot: 'upgrade', count: 1},
        {slot: 'flex', count: 0, accepts: ['operation', 'asset', 'upgrade']}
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
