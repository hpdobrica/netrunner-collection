// The choices on the form for a new draft set, and where you play. They're saved with the collection, so backups include them.
export const MIN = 2, MAX = 10; // players for normal packs
export const TABLE_SIZES = Array.from({ length: MAX - MIN + 1 }, (_, i) => MIN + i);

/**
 * The remembered choices: { type, players, useDecks, starter, slots, singleton, limits, ignore, place: 'device' | 'online' | 'person' }. They can come from
 * anyone's backup, so only what can be used counts. ignore: Use cards I don't own, or null as long as the app chooses it.
 */
export function remembered(ctx) {
  const c = ctx.draftChoices() || {};
  return {
    type: c.type === 'normal' ? 'normal' : 'grid',
    players: Number.isInteger(c.players) && c.players >= MIN && c.players <= MAX ? c.players : MIN,
    useDecks: c.useDecks === true,
    starter: c.starter !== false,
    slots: c.slots !== false,
    singleton: c.singleton === true,
    limits: c.limits !== false,
    ignore: typeof c.ignore === 'boolean' ? c.ignore : null,
    place: ['person', 'online'].includes(c.place) ? c.place : 'device',
  };
}
export const remember = (ctx, change) => ctx.saveDraftChoices({ ...remembered(ctx), ...change });
