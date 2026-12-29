# Plan: Clean up the code

Status: decided against, 2026-12-30. The plan is from a review on 2026-12-27, while the draft options were added.

**Why not:** it's too big a change for too little benefit at this moment. We tried it. With `app.js` in several files, people can get files of different versions shortly after a deploy, and then the app doesn't start.
Preventing that needs a build that joins the files, which changes the folders, the local server, the tests and the deploy. Users would notice nothing, and the app works well as it is.

**What we did instead:** tests for the whole app, restoring backups and reading deck lists, with `app.js` in one file. See `test-improvements-plan.md`.

The rest of this page is the plan as it was, in case `app.js` gets in the way of bigger work one day.

## Where it stands

- **`static/draft/` is in good shape.** 17 small modules with one job each. The ones without page access have tests. The largest is
  `generate.js` with about 550 lines, which belong together: choosing the cards, dealing them, planning prints.
- **`static/app.js` is the problem.** 3,070 lines in one file with one scope: data, storage, eight pages, PDFs, backups and events. Any
  function can use any other, one table of actions covers every page, and almost nothing has tests, not even restoring a backup.
- `static/app.css` has 530 lines for all pages. It's ordered by page, so it can wait.

## Done with the draft options

- Reading stored draft settings (`settings.js`) and counting (`count.js`) moved out of `config.js`, `generate.js` and `form.js`, so the form
  only draws and both have tests.
- Dialogs on the Draft page share how they open and close (`modalOf()`).
- The draft tests run at the same time instead of one after another.

## Steps

Each step is a commit of its own that changes no behaviour, and can be released alone. The riskiest code gets its tests first.

1. **Tests for restoring backups.** Move `migrate()` and `readBackup()` with their helpers to `static/collection.js`, without page or storage
   access, and test old and new backups, damaged ones and hostile ones. People rely on this, and it has no tests today.
2. **Utilities and card data** to modules: `norm`, `loose`, `esc`, `loadDB` and the lookups. Most other steps need them.
3. **Decklist parsing** to a module, with tests. It takes whatever people paste.
4. **Storage and saving:** IndexedDB, and saving with several tabs open. Partly the same as `save.js` in the draft, so look at sharing it.
5. **One module per page,** loaded when it's first opened, as Draft is now: proxy sheets (430 lines), statistics (260), finding decks (235), then
   decks, adding by set and setup. Each brings its own actions.
6. **What is left in `app.js`:** start, routing, the top bar and updates. Aim for less than 500 lines.

## Rules

- Release the draft options first, so the two don't mix.
- New files go into `FILES` in `sw.js`, or the app doesn't work offline. A test that compares that list with the folder would catch it.
- No build step and no framework: the app is served as it is.
- After every step: the tests, and a look at each page, offline too.
