// Saving the draft set. It's one record: the packs, the players' names, who picks first, and the draft with its picks. Every
// change counts at once; one that couldn't be saved is included in the next save that works.
// No page access, and the storage is passed in, so the tests can make it fail.

/** The format of the record. Version 1 was never released, so it isn't converted. */
export const VERSION = 2;

/** The names to start with. An empty name counts as this too. */
export const defaultName = p => `Player ${p + 1}`;

/**
 * A new record. result: from makeDraftSet. request: what was asked for. useDecks: cards in built decks could be used. Older records
 * don't have starter (each player's starter pack), slots, singleton and limits: they have no starter packs, slots, no singleton, and copy limits.
 */
export const newRecord = (result, request, useDecks, made = new Date().toISOString()) => ({
  version: VERSION, id: crypto.getRandomValues(new Uint32Array(2)).join('-'), rev: 0, made,
  type: request.type, players: request.type === 'grid' ? 2 : request.players, seed: request.seed, useDecks,
  slots: request.slots !== false, singleton: !!request.singleton, limits: request.limits !== false, askedToIgnore: !!request.ignoreLimits, ignoredLimits: result.ignoredLimits, packs: result.packs, starter: result.starter, names: [0, 1].map(defaultName), first: 0, draft: null,
});

/** 'ok', 'none', or 'newer': made by a newer version of the app, so it can't be read and must be left alone. */
export const readable = r => !r || r.version < VERSION ? 'none' : r.version === VERSION ? 'ok' : 'newer';

// Enough to tell two versions of the record apart: every change raises rev. '' is no draft set.
const mark = r => readable(r) === 'ok' ? `${r.id}/${r.rev}` : '';

/**
 * load() gives what is stored. swap(isSame, record) stores the record (null for none) if isSame(what is stored), and gives whether
 * it did. Both may fail.
 */
export function createSaver({ load, swap }) {
  let record = null, newer = false, opened = false, error = null;
  let base = ''; // the last version this tab loaded or saved, to notice changes from another tab
  let taken = 0; // how often another version replaced the one here
  // One at a time, so that a Try again and a new pick can't get in each other's way.
  let queue = Promise.resolve();
  const inTurn = fn => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };
  const take = stored => {
    const state = readable(stored);
    record = state === 'ok' ? stored : null;
    newer = state === 'newer';
    base = mark(stored);
    error = null;
    taken++;
  };

  // 'saved', 'failed' (see error), or 'changed': another tab changed the stored record, so that version is used.
  async function write() {
    const next = record;
    try {
      // A record from a newer version may only be replaced knowingly: this tab has to have seen it.
      const seen = newer;
      if (!await swap(stored => mark(stored) === base && (readable(stored) === 'newer') <= seen, next)) { take(await load()); return 'changed'; }
    } catch (e) {
      error = e;
      return 'failed';
    }
    base = mark(next);
    newer = false;
    error = null;
    return 'saved';
  }

  return {
    get record() { return record; },
    /** A record from a newer version of the app is stored. */
    get newer() { return newer; },
    /** Why the record on screen isn't saved, or null if it is. */
    get error() { return error; },
    /** Loads the record, the first time. */
    open: () => inTurn(async () => { if (!opened) { take(await load()); opened = true; } }),
    /** Makes next the record at once, and then saves it. */
    commit(next) {
      const from = taken;
      record = next && { ...next, rev: (record?.id === next.id ? record.rev : 0) + 1 };
      // Another tab's version may have replaced this one while it was waiting.
      return inTurn(() => taken !== from ? 'changed' : write());
    },
    retry: () => inTurn(() => error ? write() : 'saved'),
    /** Takes over what another tab saved, but never while something here is unsaved. Returns whether it did. */
    refresh: () => inTurn(async () => {
      if (!opened || error) return false;
      const stored = await load();
      if (mark(stored) === base && (readable(stored) === 'newer') === newer) return false;
      take(stored);
      return true;
    }),
  };
}
