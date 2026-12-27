// The choices on the form for a new draft set, remembered on this device.
export const MIN = 2, MAX = 10; // players for normal packs
export const TABLE_SIZES = Array.from({ length: MAX - MIN + 1 }, (_, i) => MIN + i);
const CHOICES = 'draftChoices';

/** The choices remembered on this device: { type, players, useDecks, starter, slots, singleton, limits, place: 'device' | 'person' }. */
export function remembered(ctx) {
  const c = ctx.store.get(CHOICES, {}) || {};
  return {
    type: c.type === 'normal' ? 'normal' : 'grid',
    players: Number.isInteger(c.players) && c.players >= MIN && c.players <= MAX ? c.players : MIN,
    useDecks: c.useDecks === true,
    starter: c.starter !== false,
    slots: c.slots !== false,
    singleton: c.singleton === true,
    limits: c.limits !== false,
    place: c.place === 'person' ? 'person' : 'device',
  };
}
export const remember = (ctx, change) => ctx.store.set(CHOICES, { ...remembered(ctx), ...change });
