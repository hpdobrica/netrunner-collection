// A little made-up card data in NetrunnerDB's format.

const card = (code, pack_code, title, type_code, more = {}) => ({ code, pack_code, title, stripped_title: title, type_code, side_code: 'corp', faction_code: 'nbn',
  position: +code.slice(2), quantity: 3, deck_limit: 3, ...more });
const runner = { side_code: 'runner', faction_code: 'shaper' };

export const raw = {
  fetched: '2026-12-01T10:00:00.000Z', imageUrlTemplate: 'https://card-images.netrunnerdb.com/v2/large/{code}.jpg',
  cycles: [{ code: 'core', position: 1, rotated: true }, { code: 'draft', position: 0 }, { code: 'gateway', position: 26 }, { code: 'ashes', position: 25 },
    { code: 'sc19', position: 24 }, { code: 'salvaged-memories', position: 25.5 }],
  packs: [{ code: 'gw', cycle_code: 'gateway', position: 1, name: 'Gateway' }, { code: 'core', cycle_code: 'core', position: 1, name: 'Core Set' },
    { code: 'df', cycle_code: 'ashes', position: 1, name: 'Downfall' }, { code: 'ur', cycle_code: 'ashes', position: 2, name: 'Uprising' },
    { code: 'dr', cycle_code: 'draft', position: 1, name: 'Draft' }, { code: 'empty', cycle_code: 'gateway', position: 2, name: 'Not out yet' },
    { code: 'sc19', cycle_code: 'sc19', position: 1, name: 'System Core 2019' }, { code: 'sm', cycle_code: 'salvaged-memories', position: 1, name: 'Salvaged Memories' }],
  cards: [
    card('01110', 'core', 'Hedge Fund', 'operation'), card('30075', 'gw', 'Hedge Fund', 'operation'),
    card('01050', 'core', 'Sure Gamble', 'event', runner), card('30030', 'gw', 'Sure Gamble', 'event', { ...runner, text: 'A line of text.\n'.repeat(40) }),
    card('26001', 'df', 'Ice Wall', 'ice'), card('26002', 'ur', '15 Minutes', 'agenda'),
    card('30001', 'gw', 'Zahya Sadeghi: Versatile Smuggler', 'identity', { ...runner, quantity: 1, deck_limit: 1 }),
    card('30002', 'gw', 'Blueberry!™ Diesel', 'event', { ...runner, stripped_title: 'Blueberry! Diesel' }),
    card('30003', 'gw', 'Palé Ayla', 'resource', { ...runner, stripped_title: 'Pale Ayla' }),
    card('30004', 'gw', 'O₂ Shortage', 'operation', { stripped_title: 'O2 Shortage' }),
    card('25146', 'sc19', 'Hedge Fund', 'operation'), card('01056', 'core', 'Adonis Campaign', 'asset'), card('25070', 'sc19', 'Adonis Campaign', 'asset'),
    card('29001', 'sm', 'Medium', 'program', runner),
    card('00001', 'dr', 'The Shadow', 'identity', { quantity: 1 }),
  ],
};
