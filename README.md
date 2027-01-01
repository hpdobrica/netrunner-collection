# Netrunner Collection

Catalogue your Netrunner cards, track alt-art copies, and see whether you can build a deck
from what's free, or whether you need to print cards or take apart another deck.
Card data comes from NetrunnerDB.

The app is a static web page (`static/`): no server of its own, no build step. It keeps your collection in
your browser, fetches card data from NetrunnerDB directly, and can be installed to a phone's home screen or a
desktop and used offline. The plan is in [docs/pwa-spec.md](docs/pwa-spec.md); the statistics screen in
[docs/stats-spec.md](docs/stats-spec.md).

**Use it at https://netrunner-collection.dobrica.sh/**

## Run

Serve `static/` with any static file server and open it in a browser. It works under a sub-path too
(e.g. `https://example.com/netrunner/`). Opening `index.html` as a file does not work, because browsers
don't allow storage or NetrunnerDB requests from `file://` pages.

The Go program in this folder is one such server:

```
go run . -dev
```

It opens http://localhost:8765 and serves `static/` from disk. `go build -o netrunner.exe .` builds a single exe
with the UI built in.

- `-lan`: also reachable from your phone on the same Wi-Fi (it prints the address)
- `-port 9000`: use a different port
- `-no-open`: don't open a browser tab

It only serves files. The earlier version also had `/api/*` endpoints that kept the collection in `data/` on the
PC; they are gone, because anyone on the network could read or overwrite it through them. An old
`data/collection.json` loads with *Restore from backup*.

## Install and offline

- **Install**: Android Chrome and desktop Chrome/Edge offer *Install* in the browser menu; on iPhone use
  Share → *Add to Home Screen*. Installing also makes it much less likely the browser clears your data.
  The ⋯ menu shows whether storage is protected.
- **Offline**: after the first visit the app opens without a connection. Card images you've looked at are kept
  (up to about 600); others show the card title. Deck links need a connection; pasted lists don't.
- Offline use and installing need https or `localhost`. Over plain http on a LAN address (`-lan` on your
  phone) the app works, but only while the PC is reachable.

## Deploying a change

Every push to `main` runs the tests and then publishes `static/` to GitHub Pages (`.github/workflows/pages.yml`). If a test fails, nothing is
published. The Draft page's tests need NetrunnerDB: while it's down, nothing can be published. Run the workflow again on `main` later
(*Run workflow* on GitHub). Don't use that when the changelog check failed: it only checks the commits of a push. *Re-run* on an old run would publish that older version.

The service worker (`static/sw.js`) serves the app from its cache, so a changed file reaches people only when
**`VERSION` in `sw.js` changes**. Bump it with every deploy. Open copies then show *New version available*
with a Reload button; the app never reloads by itself.

Each `VERSION` bump also needs a line in `static/changelog.json`, which the app shows under *What's new* and in a
toast after an update, or `Changelog: none (reason)` in the commit message. The workflow checks every commit in
the push with `go run ./tools/changelog` and doesn't deploy if one is missing. How to write the lines:
`.claude/skills/changelog/SKILL.md`.

While editing with a service worker installed, either bump `VERSION`, or tick *Update on reload* under
DevTools → Application → Service workers.

## Your data

- Your collection and decks live in the browser you use the app in (IndexedDB), tied to the address you
  opened it at: `localhost:8765`, your PC's LAN address and a hosted copy are three separate collections.
- **Download backup** in the ⋯ menu saves everything as `netrunner-collection-<date>.json`. Keep it somewhere
  safe (cloud folder, email to yourself): clearing the browser's site data deletes the collection.
  The menu shows when you last backed up and how many changes you've made since.
- **Restore from backup…** loads a backup file. It also takes the exports and `data/collection.json` of the
  earlier version. It shows the backup's date and size, warns if this browser has newer changes, and downloads
  the current collection as a `…-before-restore.json` safety copy before replacing it. It's refused while the
  collection is locked.
- To move to another device or browser: download a backup on the old one, restore it on the new one.
- **Coming from the earlier version** (collection in `data/collection.json`): restore that file, or an export
  from it, once in each browser you use.
- Card data from NetrunnerDB is cached in the browser and refreshed in the background once it's a week old.
  **Refresh card data** in the ⋯ menu fetches it now, e.g. when a new set comes out.

**The backup format is in use: people have backup files and rely on restoring them.** Any change to the stored
collection or the backup file must keep it compatible: every existing backup must still restore
(extend `migrate()`, never drop a field it reads), and a new field must be optional. Breaking compatibility is not
an option.

Owned counts are stored per printing (NetrunnerDB card code), each with how many of those copies are
alt art. Decks are lists of cards. A deck marked **Built** is physically assembled, so its cards are borrowed
and no longer free. Reprints of the same title count together when checking a deck.

## Set icons

The set symbols come from NetrunnerDB's icon font (MIT licence, © Cédric Bertolini), shipped in `static/icons/`.
When a new cycle comes out, regenerate the files and commit them:

```
go run ./tools/icons
```

Until then the new set shows without a symbol. Bump `VERSION` in `sw.js` too.

The home-screen icons in `static/icons/` are drawn by `go run ./tools/appicon`.

## Tests

`node tests/run.mjs` runs what a deploy waits for: the tests below, in Chrome without a window, and a check that every file in `static/` is in the
list in `sw.js` that makes it work offline. It needs Node.js and Chrome, and nothing to install. If Chrome isn't found, set `CHROME` to its program file.
Each run keeps a log in `logs/`. The runner itself is in `tests/runner/`; `node --test tests/runner/*.test.mjs` tests it.

The tests run in a browser, so without the command there is nothing to install either: serve this folder (not `static/`), e.g.
`python -m http.server 8766`, and open http://localhost:8766/tests/app/ or http://localhost:8766/tests/draft/. Opened like this, `tests/app/` saves a few files in your Downloads folder.

`tests/app/` starts the whole app with made-up data to open every page and use the main buttons (`pages.js`), and tests
restoring backups (`collection.js`) and reading deck lists (`decklist.js`) closely. It needs no internet. It uses the
storage of that address, so it refuses to run where there's a real collection, and deletes its own at the end.

The Draft page's rules, lists and saving have tests in `tests/draft/`.
`online.js`, `normal.js`, `service.js` and `connection.js` there test online drafts, see `docs/draft-service-spec.md`.
To try the service itself, install Node.js, run `npm install` and `npx wrangler dev` in `service/`, and open http://localhost:8766/tests/service/. It has two phones side by
side and checks to run. `node crash.mjs` in `tests/service/` kills the service during a draft and tries its limits.
To try online drafts in the app, run the service, and then `go run . -dev -port 8768 -draft-service http://127.0.0.1:8787`. The app has separate storage at http://localhost:8768 and
http://127.0.0.1:8768, so with both open you have two players. Without `-draft-service` the app uses the published service.
The tests of the draft set generator are there too: the random numbers, the card file, and a separate checker of all pack rules.
They get the card data from NetrunnerDB, so they need the internet, and take
a few minutes. Add `?seeds=10` to the address to check more draft sets, or `?only=copy limits` to run the tests with that in their name. `speed.html` measures how long making a draft set takes.
They only use sample collections: this repository is public, so never put a real one there.

## Using it

- **Getting around**: Cards, Decks, Stats and Draft are tabs, at the bottom of the screen on phones and tablets and in
  the top bar on wide screens. The top bar also has the print queue (printer button), the lock (padlock) and the options menu (⋯), on
  every page, and stays in view when you scroll.
- **Saving** is automatic. If it fails, a popup says why and offers *Try again*. Keep the app open until a save works:
  what isn't saved is lost when you close it.
- **Publisher**: the ⋯ menu (and setup) switches between all products, Null Signal only or FFG only.
  FFG is everything up to Reign and Reverie, Magnum Opus and NAPD Multiplayer, and also System Core 2019 and Salvaged
  Memories: NISEI released those two, but with FFG's own cards. Null Signal is everything else, and new cycles count as
  Null Signal automatically. Cards only the hidden publisher printed are hidden too.
  Copies you own of a reprint count no matter which printing they are.
- **Setup**: tick the products you own complete (×1, ×2…) and the ones you only have part of. You can also
  paste starter/printed deck lists. Then the cards of the partial products open in the Cards list, to set
  one by one. The first run starts with a welcome screen: *Add your collection* opens setup, *Skip setup* goes to Cards, and *Restore a backup*
  is for a new device. New collections show Null Signal products only, until you change that. Setup is shown on the first run only; later, add products on *Add by set*.
- **Add by set** (*Add cards: By set* on Cards): whole products only. Each shows the complete boxes you own
  and how far you are into the next one (*1 box + 204/205 of another*). **+** adds a box's worth of every card;
  **−** removes one, if you own a complete box; **Clear** sets every card to 0. Removing asks first if a built deck
  would be left short or alt-art copies would go. A product's name opens its cards in the Cards list, and
  *N missing* only the cards short of the next box.
- **Cards**: a list with a row per printing (no images, so it's quick on a phone). The first column is the
  set symbol and card number, so you know which box a card is filed in. Sorted by name, a card's printings sit
  together; *N printings* lists the others. Click a column heading to sort, again to reverse; *Set* sorts the way
  cards sit in a binder. Owned and Alt art are per printing. In decks and Free are per card (decks don't record
  which printing went in): sorted by name they span the card's rows, otherwise they show muted as *3 of 10*.
  The set filter has one entry per set symbol, so Downfall and Uprising are both Ashes (cards 1–130).
  To type counts, click a row, then `↑`/`↓` move, `0`–`9` set the count, `+`/`−` adjust, `A` / `Shift+A` alt art.
- **Card details** (click a card's name anywhere): image, text, copies per printing and decks. `←`/`→` or the
  ‹ › buttons either side of it go to the previous / next card of the page it was opened from, in the order shown
  (the whole filtered Cards list, not just the rows loaded so far).
- **Lock** (padlock at the top): stops count changes, so a stray tap can't edit your collection or a saved deck's
  cards (a deck's +/−, adding cards and Delete are hidden). New decks can still be saved, and decks built,
  deconstructed, renamed and printed.
  The lock is saved with the collection, so it's still on next time and is part of backups.
  **Add cards: From a list** adds a new starter deck, trade or booster on top of what you have.
- **Decks**: your decks, the built ones first. **Import deck** takes a pasted list or a NetrunnerDB link, and *Can I build this?*
  shows which cards are held by another built deck or have to be printed, before you save it or close it without saving.
  **Create from scratch** starts an empty deck, which is saved once you add a card, a name or notes. **Build** a saved deck to
  borrow the cards. A deck short of cards you don't own offers **Print cards** instead: printed cards become cards you
  own, so it's built once they're printed. **Print list** shows what you're short of, ready to copy. To add cards one by one, choose *Edit cards* and type a name:
  `↑`/`↓` choose from the list, and Enter adds the card. (Decks saved by
  earlier versions may still hold printed copies of their own, shown as *N printed* on the deck; × removes them.)
  Next to each card are the set symbol and card number of each printing you own, most copies first (decks record
  cards, not printings), else of its newest printing. **By set** groups a deck's cards by the first one's product in
  binder order, to gather them for building; **By type** (the default) groups them as deck lists do. The choice is
  remembered on the device.
- **Print cards** (on a deck): makes a PDF to print and cut out, laid out like NetrunnerDB's print-and-play: cards at
  63.5 × 88.9 mm, nine to a page, with NetrunnerDB's 300 dpi images. Choose the cards not owned, not free or the whole
  deck; paper (A4 or Letter; the first time, Letter in the US, Canada and a few other countries, else A4); cut marks
  (none, lines across the page, or short marks in the margin); and bleed (a 3 or 6 mm gap between cards, which shrink
  a little to make room). The choices are remembered on the device. Double-faced identities (Hoshiko, Earth Station,
  Dewi, Nebula, Méliès U) also print their other faces. Print at 100%, not "fit to page".
  **Only Null Signal Games cards are printed**: a card only Fantasy Flight Games published is greyed out, listed above
  the preview and left out of the PDF. Each card uses the image of its
  newest Null Signal printing that has one at 300 dpi. FFG's design from System Core 2019 or Salvaged Memories is used only
  for cards without another Null Signal printing. Cards printed only in System Core 2019 or System Update 2021
  have just a 300 × 420 image on NetrunnerDB and come out less sharp. If an image can't be loaded (say offline, when no PDF
  with that card was made on this device before), it says which and offers to try again or leave them out.
  **Print cards for several decks** (*Print cards* on Decks, and in the print queue) does the same for any decks you tick,
  deck after deck in one PDF, each deck counted as on its own page; *Each deck: New page* starts every deck on a fresh
  page.
- **Print queue** (the printer button at the top, with a dot while something waits): every PDF you download becomes a
  print job listing its cards. **Printed: add to collection** adds them to your collection, as copies of the printing
  whose image the PDF used (while the collection is locked, the button says *Locked: unlock at the top* and can't
  be used); **Cancel** drops the job. Until then the cards show as *printing* on decks: they aren't
  asked for again by Not owned or Not free, but a deck waiting for them can't be built yet. The same PDF made twice
  doesn't make a second job. The queue is saved with the collection and in backups. The PDF library ([jsPDF](https://github.com/parallax/jsPDF)
  4.2.1, MIT licence) is in `static/vendor/`, loaded only when making a PDF and precached for offline use.
- **Find on NetrunnerDB** (a tab on Import deck, which opens the tab you used last): fetches decklists published on NetrunnerDB over the last 1 to 24 months,
  keeps them in the browser, and ranks them by how many cards you'd be missing. Filter by side, faction, how many
  missing, tournament decks, and **Legal in Standard** or **Legal in Startup**, judged from each deck's cards (card
  pool and current ban list), not from the ban list its author picked. A deck's name opens it in the app without
  saving it, with all its cards and a link to NetrunnerDB. **Save as deck** adds one to your decks.
- **Stats**: the shape of the collection at a glance: totals, how complete each set is (one box as sold is 100%,
  counting only that set's printings), how much is tied up in built decks, breakdowns by
  faction and type, and a shopping list. Tap a bar to go to that set, deck or filtered list. Nothing new is stored.
- **Draft** (it works without setup): makes balanced draft packs from your collection, with a list of the cards to print. FFG cards are
  never used, nor those in System Core 2019 and Salvaged Memories, which are FFG's own.
  - *Grid draft* is for 2 players: they take turns picking a row or column of each 3×3 grid. Corp grids come first, then the
    agendas, then Runner grids. First pick alternates. The agendas are 2 packs of 15: each player takes 2 from the pack they hold, then
    the packs are swapped, until both are empty. Draft on one device, or in person with real cards.
  - *Normal packs* are for 2 to 10 players, in person: 15-card packs, 3 Corp, 4 Runner and 1 agenda pack per player.
  - The form says how many cards you'd have to print at least. If that's three quarters of the draft set or more, *Use cards I
    don't own* starts ticked: the packs then use any card, whatever you own. *Use cards in built decks* is off at first, so your decks
    stay together. These and the options below are under *Customize your draft*, which is closed at first.
    With *Starter packs*, on at first, every player starts with 2 Hedge Fund, 2 Spin Doctor and 2 Sure Gamble.
    The gear beside it changes the cards and their counts. That's saved with the collection and in backups, like every choice here but the seed. Cards with a full set there aren't in the packs.
    The gear beside *Slots* opens the slot settings: how many slots of each kind Corp and Runner packs have.
    With *Curated cards*, on at first, some cards are left out and others have fewer copies. Its gear opens a page where you set how many
    copies of each card the packs can have, from 0 to 4. Only your changes are saved. Without it, the packs can have every copy of every card you own, except FFG cards.
    Without *Slots*, Corp and Runner packs are random cards instead of a fixed mix. With *Singleton*, the packs have at most 1 copy of
    each card, which there are enough cards for up to 3 players and in a grid draft. The same *seed*
    gives the same packs, as long as your collection, the card data and the app stay the same.
  - The *print list* opens from a button, and can be copied as text. It has checkboxes for what goes into the PDF: cards you don't own, cards in built decks, free cards and cards that
    are already in the print queue. They never change the packs. The PDF goes into the print queue like any other.
  - In person, the *pull list* has every card once, by set and card number, with the packs its copies go into, such as C1 and C4.
    The contents of each pack are there too, to check it.
  - At the end of a grid draft, each player's cards are listed by set and card number, and can be copied. Its *Pull list*
    view has both players' cards in one list, with whose Corp or Runner pile each copy goes to. You can print only the drafted
    cards, or the whole draft set. *Draft again* plays the same grids once more.
  - *Save draft* keeps the cards of a finished draft with the collection and in backups, up to 100 drafts. They're listed under *Saved drafts*, see the
    [spec](docs/saved-drafts-spec.md).
  - There's one draft set at a time. It's saved in this browser with every pick, apart from the collection and its backups, until
    you choose *Abandon draft*, or *New draft set* when it's finished. If saving fails you can keep drafting: the next save that works includes every pick.

  The code is in `static/draft/`: `view.js` (the four screens), `form.js` (the form, and making a draft set), `starter.js` (the starter pack editor), `limits.js` (the *Curated cards* page), `slots.js` (the slot settings), `choices.js` (the choices remembered on the device), `pick.js` (picking),
  `print.js` (the print list, pull list and pack contents), `save.js` (the saving rules), `rules.js` (the rules of a grid draft),
  `pools.js` (the drafted cards), `lists.js` (what the print list and pull list hold), `saved.js` (saved drafts), `page.js` (helpers), `generate.js` (the
  generator, run by `worker.js`), `random.js`, `count.js` (what a draft set would be short of), `config.js` (the default settings), `settings.js` (your changes to them) and `cards.json` (the card file). See the
  [plan](docs/draft-generator-spec.md).
- **Several tabs**: a change in one tab shows up in the others. A tab that somehow missed it reloads instead
  of overwriting the newer data.

## Disclaimer

This is an unofficial fan tool. It is not affiliated with, endorsed by or sponsored by Fantasy Flight Games,
Wizards of the Coast, Null Signal Games or NetrunnerDB. Netrunner and Android are trademarks of Fantasy Flight
Publishing, Inc. and/or Wizards of the Coast LLC. Card names, text, images and set symbols belong to their
respective owners. Card data and images are loaded from NetrunnerDB at runtime and are not part of this repository.
