// Saving the draft. Every change counts at once; one that couldn't be saved is included in the next save that works.
// No page access, and the storage is passed in, so the tests can make it fail.

// Enough to tell two versions of a draft apart: picks are only ever added. '' is no draft.
const mark = d => d ? `${d.id}/${d.state.picks.length}` : '';

/** load() gives the stored draft or null, save(draft) stores it (null for none). Both may fail. */
export function createSaver({ load, save }) {
  let draft = null, opened = false, error = null;
  let base = ''; // the last version this tab loaded or saved, to notice changes from another tab
  // One at a time, so that a Try again and a new pick can't get in each other's way.
  let queue = Promise.resolve();
  const inTurn = fn => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };
  const take = stored => { draft = stored; base = mark(stored); error = null; };

  // 'saved', 'failed' (see error), or 'changed': another tab changed the stored draft, so that version is used.
  async function write() {
    try {
      const stored = await load();
      if (mark(stored) !== base) { take(stored); return 'changed'; }
      await save(draft);
    } catch (e) {
      error = e;
      return 'failed';
    }
    base = mark(draft);
    error = null;
    return 'saved';
  }

  return {
    get draft() { return draft; },
    /** Why the draft on screen isn't saved, or null if it is. */
    get error() { return error; },
    /** Loads the draft, the first time. */
    open: () => inTurn(async () => { if (!opened) { take(await load()); opened = true; } }),
    /** Makes next the draft and saves it. */
    commit(next) {
      const from = draft;
      return inTurn(() => {
        // next was made from a draft that another tab's version has replaced meanwhile.
        if (draft !== from) return 'changed';
        draft = next;
        return write();
      });
    },
    retry: () => inTurn(() => error ? write() : 'saved'),
    /** Takes over what another tab saved, but never while something here is unsaved. Returns whether it did. */
    refresh: () => inTurn(async () => {
      if (!opened || error) return false;
      const stored = await load();
      if (mark(stored) === base) return false;
      take(stored);
      return true;
    }),
  };
}
