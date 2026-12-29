# Plan: Better tests, without splitting `app.js`

Status: 2026-12-29, after a review. On the branch `test-improvements`, one commit for each step.

## Summary

`app.js` stays one file, and the app is published as it is: no build, no new folders. What we keep from the parked split are its tests. They start the real app and use it as a person would, or call its functions:
`app.js` is a plain script, so its functions can be reached from the page that started it. The code doesn't have to be in separate files.

**Nothing in `static/` changes.** So there's no risk for users, no `VERSION` bump and no changelog line.

## Steps

Each step is a commit of its own, and useful without the ones after it.

### 1. Run the tests before every deploy (done, `12e2f2b`)

- `node tests/run.mjs` runs the Draft page's 175 tests in Chrome, and checks that every file in `static/` is in `FILES` in `sw.js`.
- The workflow runs this on every push to `main`. If something fails, nothing is published.
- **What it costs:** a deploy waits a few minutes for the tests. All draft tests need NetrunnerDB: if that's down, nothing can be
  published, not even an urgent fix. Run the workflow again later.
- **`queue: max` in the workflow** (a commit of its own): without it, GitHub drops a waiting run when another push comes, and with it the changelog check of its commits.

### 2. Test the app as a whole

Take these from `40c0da1` on `tests-before-deploy`: `tests/app/pages.js`, `open-app.js`, `cards.js`, `tests.js`, `index.html` and `tests/harness.js`. Leave out what loads the split files.

The 12 tests open every page, change a count, check and save lists, build a deck, find published decks, make a PDF, back up and restore, and start an installed copy from its cache. They use made-up cards and need
no internet.

- **No downloads.** The tests make backups and a PDF, which Chrome saved in the real Downloads folder. The runner now refuses all downloads.
- **Nothing stays behind.** Closing the app also deletes the made-up collection and card data. Otherwise someone who opens the app at that address sees them, and could add cards that the next run replaces.
- Without the split, `cards.js` holds only the card data, and `tests.js` doesn't load the tests of split files.
- `tests/draft/tests.js` uses `tests/harness.js` too, so there's one copy of that code. The other draft tests stay as they are.
- `tests/app/` goes into `tests/runner/pages.mjs`, and the README describes the tests.

### 3. Test restoring backups thoroughly

The most valuable step: people rely on their backups, and today only the saved drafts in them have a test.

- **Directly:** the tests of `migrate()` and `readBackup()` from `40c0da1`, called in the started app (`tests/app/functions.js`). Old and new backups, damaged and hostile ones, limits, and files that aren't backups.
- **With the app's *Restore*,** what only shows there: everything is stored, a refused file and a locked collection change nothing, cancelling changes nothing, and the safety copy holds the collection from before.

Most cases can't be tested with *Restore* alone. It changes some dates itself, and storing the collection hides some mistakes, such as with `__proto__`.

### 4. Test reading deck lists

The tests of `parseDeckText()` and `splitDeckInputs()` from `40c0da1`, in the same way.

## What we don't keep

| Left out | Why |
|---|---|
| The split of `app.js`, and the build it needs | Parked on `tests-before-deploy`, with its plan in `docs/build-spec.md` there. **Don't push `40c0da1` to `main` without the build** |
| Tests of reading card data, planning decks, and which addresses are deck links | They use what's in `const` and `let`, which can't be reached from outside. The whole-app tests cover the common cases |

If `app.js` becomes a module one day, `functions.js` stops working at once, and imports the functions instead.

`docs/refactoring-plan.md` gets a note with step 2: the split is on hold, why, and where the parked work is.

## What was checked before starting

In scratch copies, with the published `app.js`: step 1 alone passes everything, the 12 tests of step 2 pass, and so do the 16 backup tests of step 3. Mistakes made on purpose in the restore code are noticed.

**Not checked:** the workflow on GitHub.

## Done when

- [ ] `node tests/run.mjs` and `node --test tests/runner/*.test.mjs` pass.
- [ ] `git diff main -- static` shows nothing.
- [ ] Each of these mistakes, made in a scratch copy, makes a test fail: a field forgotten, the lock lost, old counts lost, unsafe links accepted, `__proto__` let through.
- [ ] A test run adds nothing to the Downloads folder.
- [ ] After pushing: the workflow runs the tests and then publishes.

## Optional, later

- **`tools/changelog` refuses a change to `static/` without a `VERSION` bump.** Today that's only a written rule. If it's forgotten, installed copies never get the change.
- **Choosing the same file again after cancelling a restore** probably does nothing, because the file field isn't emptied. The fix changes `static/`, so it needs a `VERSION` bump and a changelog line.
