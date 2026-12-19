# Spec: Make draft packs in the app

Status: planned, nothing implemented · 2026-12-19

## Goal

The app makes balanced draft packs from your own collection, with settings you can change later. It replaces the
draft file made by the Python generator (`generate.py`, in the separate `drafting-exploration` project).

All the packs or grids made for one draft are called a **draft set** here, never just a set, which is a
published product. See the
[glossary](glossary.md).

The generator is written directly in JavaScript here. The Python version gets no more features; it stays as the
reference to compare with. This plan replaces its `CONFIG_PLAN.md`. The reasoning behind the pack rules stays in its
`PROPOSAL.md`.

**Two draft types:**

| | Normal packs | Grid draft |
|---|---|---|
| Players | 2–10 | 2 |
| Corp and Runner cards | 15-card packs: 3 Corp and 4 Runner per player | 9-card grids, sized as for 3 players: 15 Corp and 21 Runner |
| Agendas | One 15-card pack per player | The same: 2 packs |
| How it's drafted | In person, for now | In the app, on one device |

Not in this plan: drafting normal packs in the app, remote drafting, other pack sizes in the UI, changing a card's roles,
and packs with cards only FFG published.

## What the app already has

| Needed | Already there |
|---|---|
| Owned copies per card, whatever the printing | `S.owned`, `DB.byCode`, `DB.titles` |
| Cards sitting in built decks | `computeLocks()` |
| Cards grouped by set, under the printing you own | `bySet()` |
| A PDF of the cards to print, and a queue that adds them to the collection | `proxyImages()`, `startPdf()`, the print queue |
| Never printing FFG-only cards | `nsgPrintings()` |
| Playing a grid draft | `static/draft/` |

The app groups printings by `stripped_title` and the generator by title. Compared on 2026-12-19, they agree for all 2,054
titles.

## Files

In `static/draft/`:

| File | Holds |
|---|---|
| `config.js` | The default settings and the loader that merges and checks changes |
| `cards.json` | The reviewed card file |
| `generate.js` | The generator. No page, storage or network access |
| `random.js` | Repeatable random numbers from a seed |
| `worker.js` | Runs the generator in the background, so the page doesn't freeze |

- All of them go into `FILES` in `sw.js`, so making packs works offline. The security policy already allows workers from
  the app's own files.
- The generator gets everything as inputs: the config, the cards, the owned copies, the request and the source of random
  numbers. It has no globals to change.
- `loadDB` must also check `agenda_points` and `advancement_cost` as numbers. It doesn't today, because nothing uses them.

## The card file

`cards.json` holds the judgements NetrunnerDB doesn't have. It starts as a one-time conversion of `cards.csv` and
`decisions.csv`, and is **edited by hand from then on**. `build_cards.py` and the comparison of sources stay behind.

| Field | Meaning |
|---|---|
| `code` | The card's newest Null Signal or NISEI printing. Any other printing's code also leads to the card |
| `title` | For people reading the file, and to find the card if the code isn't known |
| `slot` | The card type, except that fracters, decoders and killers are `breaker` |
| `roles` | `barrier gate sentry etr fracter decoder killer ai console econ` |
| `tier` | `power`, `playable`, `excluded` or `untagged` (not reviewed yet) |
| `copies` | The copy limit; blank if there is none |
| `cube` | Whether the Stimhack cube has it. Only breaks ties when choosing what to print |
| `package`, `reason` | Notes from the review |

- Side, faction, agenda points and advancement costs come from the app's NetrunnerDB data.
- **731 cards:** 610 can go in packs, 59 are excluded, and 62 (Vantage Point) are untagged and stay out until reviewed.
- **The order of the file is fixed**, and the generator goes through cards in that order. It never sorts by code, or by name
  in the device's language: either could give other packs for the same seed. It starts in the order Python sorts titles.
  Lists on screen keep sorting by name.
- A new set isn't used in packs until its cards are added here.
- Blood in the Water (cost X) always counts as 5 advancements.

## Settings

The full defaults, with the values the Python generator uses today:

```json
{
  "version": 1,
  "packs": {
    "standard_pack_size": 15,
    "corp": {
      "packs_per_player": 3,
      "slots": [
        {"slot": "ice", "count": 6},
        {"slot": "operation", "count": 4},
        {"slot": "asset", "count": 4},
        {"slot": "upgrade", "count": 1}
      ]
    },
    "runner": {
      "packs_per_player": 4,
      "slots": [
        {"slot": "breaker", "count": 2},
        {"slot": "program", "count": 2},
        {"slot": "hardware", "count": 2},
        {"slot": "resource", "count": 3},
        {"slot": "event", "count": 4},
        {"slot": "flex", "count": 2, "accepts": ["event", "resource", "hardware"]}
      ]
    }
  },
  "agendas": {
    "cards_per_pack": 15,
    "points_per_pack": {"min": 29, "max": 32},
    "heavy_agenda_min_advancements": 5,
    "max_heavy_agendas_per_pack": 3
  },
  "minimums": {
    "per_player": {
      "corp": [
        {"role": "barrier", "min": 5},
        {"role": "gate", "min": 5},
        {"role": "sentry", "min": 5},
        {"role": "etr", "min": 13},
        {"role": "econ", "min": 10.8}
      ],
      "runner": [
        {"role": "fracter", "min": 2.4},
        {"role": "decoder", "min": 2.4},
        {"role": "killer", "min": 2.4},
        {"role": "console", "min": 1.6},
        {"role": "econ", "min": 10.8}
      ]
    },
    "per_pack": {
      "corp": [
        {"role": "etr", "min": 4},
        {"role": "econ", "min": 3},
        {"role": "barrier", "min": 1},
        {"role": "gate", "min": 1},
        {"role": "sentry", "min": 1}
      ],
      "runner": [
        {"role": "econ", "min": 2},
        {"role": "console", "max": 1}
      ]
    }
  },
  "balance": {
    "whole_draft_set": {
      "faction_share_tolerance": 0.05,
      "ice_to_breaker_tolerance": 0.2
    },
    "per_pack": {
      "max_faction_share": 0.4,
      "max_power_cards": 1
    }
  },
  "staples": {
    "titles": 2,
    "copies_per_player": 2,
    "order": {
      "corp": [
        {"code": "30075", "title": "Hedge Fund"},
        {"code": "35081", "title": "Petty Cash"},
        {"code": "25147", "title": "IPO"},
        {"code": "31080", "title": "PAD Campaign"},
        {"code": "30071", "title": "Regolith Mining License"}
      ],
      "runner": [
        {"code": "30030", "title": "Sure Gamble"},
        {"code": "31037", "title": "Dirty Laundry"},
        {"code": "26094", "title": "Daily Casts"},
        {"code": "29007", "title": "Lucky Find"},
        {"code": "30033", "title": "Smartware Distributor"},
        {"code": "25062", "title": "Armitage Codebusting"}
      ]
    }
  },
  "copies": {
    "limits_written_for_players": 6,
    "highest_limit": 4,
    "changed_limits": []
  }
}
```

What the less obvious ones mean:

| Setting | Meaning |
|---|---|
| `packs.standard_pack_size` | The pack that the slots and per-pack minimums are written for. Grids scale them down to 9 cards, rounded down, with more packs per player |
| `minimums.per_player` | What the whole draft set has at least, times the number of players it's sized for. No promise that each player ends up with that many |
| `minimums.per_pack` | What every pack has at least (`min`) or at most (`max`) |
| `faction_share_tolerance` | How far a faction's share of the faction cards may be from an even split. 0.05 means 20–30% for each of the 4 Corp factions |
| `ice_to_breaker_tolerance` | How far each ICE type's share may be from the share of the breakers that beat it |
| `staples.titles`, `copies_per_player` | How many titles from the top of `order` are used, and copies of each per player. Lower titles are used only with the staple fallback |
| `copies.limits_written_for_players` | Smaller tables use the same limits; larger ones scale them up, rounded down |
| `copies.changed_limits` | Your own limits: `{"code", "title", "limit", "reason"}`, `reason` optional |

### Merging your changes

Only changes are stored, with the `version`: `{"version": 1, "copies": {"changed_limits": [{"code": "30053", "title": "Spin Doctor", "limit": 4}]}}`.

- Slots and minimums keep the default order, because order affects which packs a seed gives. An item with the same name
  replaces the default one in place; a new one goes at the end. 0 removes it.
- The staple order is replaced as a whole.
- Numbers are stored as written here. Percentages are only for display.

### Copy limits

| Limit | What happens |
|---|---|
| 1 up to the highest limit | The card's new limit, also for an excluded or untagged card. For an untagged one the app warns that its roles were never reviewed |
| 0 | The card is never used |
| Above the highest limit | Not allowed |

- If the highest limit is below a reviewed limit, the card is lowered to it.
- A limit has no effect on a card used as a staple, which has its own count. The app says so.
- The copy limit is about the packs. The 3-copy limit for a deck is separate.

### Staples

- A staple needs a limit of at least 1 and a type with a slot in the packs, so never an agenda or identity.
- Choosing a card at 0 asks "Include it and use it as a staple?". Setting a listed staple to 0 offers to take it off first.
- A staple counts as economy only if the card file says so. All default staples have the role.
- A title is never twice in one pack, so a staple can't have more copies than there are packs. At 15 cards that allows at
  most 3 Corp copies per player; grids have 5 Corp packs per player, so they allow more.

### What the loader rejects

It returns all problems at once, each naming its setting:

- wrong types, negative numbers, shares above 100%, a minimum above its maximum
- unknown setting names, and a missing or unknown `version`
- slots that don't add up to 15, unknown slots or types, more than one flex slot per side, a flex slot that accepts a type
  without a slot, fewer than 1 ICE or 1 breaker slot
- staples that break the rules above, are listed twice (also under two codes), are on the wrong side, or are fewer than the
  titles used
- unknown or repeated cards in the copy limits, identities, and cards only FFG published, each with its own message
- a highest limit or reference table size below 1

A card with an unknown code is looked up by title, with a warning. If that fails too, it's a problem that names the card.

## Rules that stay in code

- The ICE and breaker types, and a card's slot following from its type.
- No title twice in a pack.
- Breakers of one type per pack: at most the breaker slots divided by 3, rounded up.
- The console maximum never drops below 1 in small packs.
- Which cards are spread evenly over rounds, seats and packs.
- The faction cap also applies to agenda packs.
- A grid draft is for 2 players and sized for 3.
- Exact halves round to the even number, as in Python. `Math.round` gives a different pack count at some sizes.
- How long the search tries.

## Making a draft set

The settings never mention players or the draft type. Those are part of each request:

| Choice | Default |
|---|---|
| Draft type | Grid draft |
| Players (normal packs) | 2–10 |
| Use cards in built decks | Off: packs only use cards that are free, so decks marked as built on the Decks page stay together |
| Staple fallback | Off |
| Ignore collection limits | Off |
| Draft set number (the seed) | Random, shown with the draft set |

**Ignore collection limits** makes packs from any reviewed card in any number, so a draft set never fails because of what you own.
The result lists the whole draft set, and which of its cards you still need to print. The copy limits still apply, and the staple
fallback doesn't, because the top staples are always available. Python calls this "ideal packs" and has it only for normal
packs; here it works for grid drafts too, so those are tested with the checker and not against Python.

The same number gives the same packs only with the same settings, collection, card data and app version.

**The result is one of three:**

| Result | What the app shows |
|---|---|
| Packs | Grid: the draft can start. Normal: the packs and a pull list, see below |
| The collection falls short | The cards to print, and whether the staple fallback would need fewer. One button makes the PDF and puts them in the print queue |
| The settings can't make this draft set | Which rule failed. Never a crash |

- Cards in the print queue aren't owned yet. Once they're marked printed, they're in the collection and the draft set can be made.
- Making a draft set shows that it's working, and can be cancelled.

**Normal packs, for drafting in person:**
- The **pull list** is made for going through the collection once. Every card of the draft set is listed by set and card number,
  under the printing you own, and each line says which packs its copies go into: `Hedge Fund 3× → C1, C4, C7`. You put each
  card straight on its pack's pile, with no sorting afterwards.
- Packs have short labels: C1, C2… for Corp, A1… for agendas, R1… for Runner. A key says which round and seat each is for.
- The list can show one side at a time, because a 6-player draft set has 48 packs (18 Corp, 6 agenda, 24 Runner).
- The **contents of each pack** are there too, to check a finished pack.
- Both can be copied as text.
- The last draft set is kept on the device until a new one replaces it, so closing the app halfway through sorting loses nothing.
  It isn't part of backups.

**Draft files** made by the Python generator can still be loaded for now. Remove that once making draft sets in the app works.

## Storing the settings

Changed settings go into the collection as one optional field, `draftConfig`, so backups include them. The collection's
`version` stays 2.

| Case | What happens |
|---|---|
| New app, old backup | The default settings |
| Old app, new backup | Only the draft settings are lost |
| New app, settings it can't use (from a newer version, or with an unknown card) | The collection restores normally. The settings are kept, and the app says what's wrong with them |

- **`migrate()` treats this field differently from the others.** It keeps it as plain data without judging it, apart from
  a generous size cap. The loader checks it when it's used. Otherwise `migrate()` would silently drop settings it doesn't
  understand, on restore and at every start.
- Saving settings counts as a change for the backup reminder. The lock doesn't cover them, because they don't change owned
  counts.
- **Known gap:** a tab still running the previous app version drops the field if it saves the collection. This can only
  happen around the first update that adds it. Accepted.
- Check results and the last working settings stay on the device, not in the backup.

## Checking settings

Needed only once settings can be changed.

**Normal packs and grid drafts are checked separately**, each with its own result, such as "Works for grid drafts, not for
normal packs". Settings can work for one and not the other: with 4 copies per staple, or 3 breaker slots and 1 program slot,
the Python generator makes grids but fails at 15-card tables.

1. **On every change**, the loader and a quick count: can the slots hold the minimums, do the staples fit, what would the
   collection be short of. For grids and for normal packs at 2–10 players.
2. **After saving**, a trial run in the background makes real packs with any number of copies: a grid draft set first, then
   6 players, then the other sizes. It makes 2 tries each and never plans prints.

| | Can it be saved? |
|---|---|
| The collection is short of cards | Yes, with "you'd need to print at least N" |
| One draft type can't work, or a trial run failed | Yes, with a warning that names the type and sizes |
| The settings are invalid, or counting proves that **neither** type can work | No, but the edits are kept |

- A failed trial run doesn't prove that settings are impossible, so it only warns.
- For the likely cause, it puts your changes back to the default one at a time until packs work.
- An interrupted check shows as "Not checked, might not work".
- Two ways back: to the defaults, and to the last settings that worked.

## Testing

The tests run in a browser, like those in `tests/draft/`, so nothing needs installing. They don't run on deploy.

**1. The same packs as Python.** With the same random numbers, the default settings must give the same packs, prints and
pull lists. This catches most porting mistakes.
- The generator takes its random numbers as an input. The app uses `random.js`; the tests use a copy of Python's random
  numbers that lives only in `tests/`. So draft set #5 in the app has other packs than draft set #5 in Python.
- A script in the Python project writes the expected results, for the sample collections only: normal packs at several
  table sizes, a grid draft, the staple fallback, and two collections that fall short (NSG+NISEI ×1 for 6 players and
  System Gateway only for 2).
- Python 3.12's `sum()` adds decimals more precisely than a plain loop, and a last digit can change a choice. The script
  replaces it with a plain loop. `exp` may also differ in the last digit.
- **Limit the effort.** If a few draft sets still differ only because of last digits, rely on the checker for those.

**2. A checker that shares no code with the generator**, ported from `check_packs.py`. It first has to accept the draft sets made
by Python and notice the deliberately broken ones from `test_generator.py`. Then it checks many seeds, table sizes and
collections, and that every printed card has a Null Signal or NISEI printing.

**3. Loader tests**, one for each rule above, and that old and new backups restore as described.

**This repository is public.** Test files never contain a real collection: not `2-players-my-collection`, and not
the generator's saved grid draft set, which was also made from a backup.

## Steps

1. **Commit the grid draft**, which is still uncommitted on `grid-draft`. The steps up to 3 build on it and stay off `main`.
2. **Card file, config and generator**, with the checker and the comparison with Python. Rename `set.js` and `readSet()` to
   `draft-set.js` and `readDraftSet()`. Nothing visible changes. Measure
   how long it takes on a phone: a grid draft set, 6 and 10 players, and a collection that falls short.
3. **Make a draft set on the Draft page**, with the default settings: both draft types, the pull list, the pack contents, the
   cards to print and *Ignore collection limits*. **Then playtest**, because nothing has been playtested yet, **and release**.
4. **Copy limits and staple order**, with storing the settings, the quick check, the trial run and its warnings. Off by
   default, turned on in the app's settings.
5. **Advanced settings** (slots, minimums, balance and the rest) with finding the likely cause, if playtesting shows they're
   needed.

**One changelog entry for the whole feature.** Steps 1–3 are released together: nothing goes to `main`, and so to users,
before step 3 is done. Every commit that changes `static/` still needs a `VERSION` bump, and until then says
`Changelog: none (part of the draft feature, announced when it's released)`. The last commit before the release adds the
entry, including that the Collection tab is now called Cards. Steps 4 and 5 come after that and get their own lines.

## Risks

- **Speed on a phone is unknown.** On the PC, Python took 0.04–0.5 seconds for draft sets that worked, and 2 and 5 seconds for two
  that needed prints. Settings that can't work took 40 seconds or more. If step 2 shows it's too slow, reduce the search
  for prints first.
- **Vantage Point** needs its 62 cards reviewed before it can be in packs. Planned for once the feature works well.
