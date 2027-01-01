# Spec: Make draft packs in the app

Status: steps 1 to 3 are done, for the release of 2026-12-20. Steps 4 and 5 are planned. Starter packs replaced
the staples on 2026-12-27, see "Starter packs". *Slots* and *Singleton* were added the same day, see their part · 2026-12-27

## Goal

The app makes balanced draft packs from your own collection, with settings you can change later. It replaces the
draft file made by the Python generator (`generate.py`, in the separate `drafting-exploration` project).

All the packs or grids made for one draft are called a **draft set** here, never just a set, which is a
published product. See the
[glossary](glossary.md).

The generator is written directly in JavaScript here. The Python version gets no more features. The app was compared
with it until 2026-12-27, when starter packs changed the pack rules on purpose. This plan replaces its `CONFIG_PLAN.md`. Its snapshots, files for making a Python draft set
again, are dropped on purpose. The reasoning behind the pack rules stays in its
`PROPOSAL.md`.

**Two draft types:**

| | Normal packs | Grid draft |
|---|---|---|
| Players | 2–10 | 2 |
| Corp and Runner cards | 15-card packs: 3 Corp and 4 Runner per player | 9-card grids, sized as for 3 players: 15 Corp and 21 Runner |
| Agendas | One 15-card pack per player | The same: 2 packs |
| How it's drafted | In person, for now | On one device in the app, or in person |

Not in this plan: drafting normal packs in the app, remote drafting, other pack sizes in the UI, changing a card's roles,
and packs with cards only FFG published.

Other pack sizes would need exact halves rounded to the even number, as Python does, when counting packs per player. With 15 and 9
cards that never comes up.

## What the app already has

| Needed | Already there |
|---|---|
| Owned copies per card, whatever the printing | `S.owned`, `DB.byCode`, `DB.titles` |
| Cards sitting in built decks | `computeLocks()` |
| Cards grouped by set, under the printing you own | `bySet()` |
| A PDF of the cards to print, and a queue that adds them to the collection | `proxyImages()`, `startPdf()`, the print queue |
| Never printing FFG-only cards | `printablePrintings()` |
| Playing a grid draft | `static/draft/` |

The app groups printings by `stripped_title` and the generator by title. Compared on 2026-12-19, they agree for all 2,054
titles.

## Files

In `static/draft/`:

| File | Holds |
|---|---|
| `config.js` | The default settings |
| `settings.js` | The user's changes to them: reads and checks what is stored, and gives what to store |
| `limits.js`, `slots.js` | The copy limits page and the slot settings |
| `choices.js` | The choices on the form, remembered with the collection |
| `count.js` | Counts what a draft set would be short of, without making packs |
| `cards.json` | The reviewed card file |
| `generate.js` | The generator. No page, storage or network access |
| `random.js` | Repeatable random numbers from a seed (sfc32), see "Testing" |
| `worker.js` | Runs the generator in the background, so the page doesn't freeze |

The page's own files are listed in the README.

- All of them go into `FILES` in `sw.js`, so making packs works offline. The security policy already allows workers from
  the app's own files.
- The generator gets everything as inputs: the config, the cards, the owned copies, the request and the function that makes
  random numbers from a seed. It has no globals to change.
- `loadDB` must also check `agenda_points` and `advancement_cost` as numbers. It doesn't today, because nothing uses them.

## The card file

`cards.json` holds the judgements NetrunnerDB doesn't have. It starts as a one-time conversion of `cards.csv` and
`decisions.csv`, and is **edited by hand from then on**. `build_cards.py` and the comparison of sources stay behind.

| Field | Meaning |
|---|---|
| `code` | The card's newest Null Signal or NISEI printing. Any other printing's code also leads to the card |
| `title` | For people reading the file, and to find the card if the code isn't known |
| `slot` | The card type, except that fracters, decoders and killers are `breaker` |
| `roles` | `barrier gate sentry etr fracter decoder killer ai console econ gives-tags uses-tags` |
| `tier` | `playable` or `power` (at most one per pack) |
| `limit` | The copy limit, our decision. 0 means the card isn't used |
| `anrsealed` | Copies in anrsealed's card pool. Only for our own review of the cards: the app doesn't use or show it |
| `stimhack` | Copies in the Stimhack cube. Cards in it are slightly preferred when choosing what to print |
| `package`, `reason` | Notes from the review |

- Side, faction, agenda points and advancement costs come from the app's NetrunnerDB data.
- **Every card in the file is reviewed, and the limit alone decides whether it's used.** There are no excluded or untagged cards.
- **FFG cards are never in packs**, also when collection limits are ignored. Besides cards only FFG published, that means the cards
  only in System Core 2019 and Salvaged Memories: NISEI released those sets, but with FFG's own cards, "© FFG" included. They stay
  in the file with limit 0, so that older draft sets with them still open, and may not be raised in the draft settings. Cards that
  Null Signal reprinted in its own design, such as Hedge Fund and Sure Gamble, can be used. Added on 2026-12-27; `PROPOSAL.md` had
  left it open and counted both sets.
- **731 cards:** 579 can go in packs and 152 have limit 0, 90 of them FFG cards, which is their reason. Of the other 62,
  Superdeep Borehole is the only one with tier `power`, as its review says, and 22 have a reason from the review. The rest have
  none, so the app shows nothing for them.
- **Cards that aren't in the file can't be used at all:** identities and cards only FFG published.
- **Vantage Point** was reviewed by hand on 2026-12-30: 62 cards, 54 of them usable. anrsealed and the Stimhack cube don't have the set
  in the data we looked at, so both counts are 0.
- **`gives-tags` and `uses-tags`** are for Corp cards that give the Runner tags, and those that need a tagged Runner or are better with
  one. No rule uses them yet: they're for balancing tags in packs later. So far only the cards of Vantage Point have them.
- **The order of the file is fixed**, and the generator goes through cards in that order. It never sorts by code, or by name
  in the device's language: either could give other packs for the same seed. It starts in the order Python sorts titles.
  Lists on screen keep sorting by name.
- A new set isn't used in packs until its cards are added here.
- Blood in the Water (cost X) always counts as 5 advancements.

**When the device's card data is older than the card file**, it can miss cards that the file has, such as those of a new set:
- When Draft opens, the app checks whether it knows every card in the card file. That's instant and works offline. If cards are
  missing, it refreshes the card data in the background, at most once each time the app is started. Otherwise only the weekly refresh
  runs, as now. Printed cards hardly change, so this is only needed when an app update adds a new set.
- A card whose code isn't known is looked up by its title. If that fails too, it's left out of the packs, with a note that says how
  many cards were left out and why, and a **Refresh card data** button. (`CONFIG_PLAN.md` had an error here, but then one unknown
  card would stop all packs.)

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
        {"slot": "upgrade", "count": 1},
        {"slot": "flex", "count": 0, "accepts": ["operation", "asset", "upgrade"]}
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
  "starter_pack": [
    {"code": "30075", "title": "Hedge Fund", "copies": 2},
    {"code": "30053", "title": "Spin Doctor", "copies": 2},
    {"code": "30030", "title": "Sure Gamble", "copies": 2}
  ],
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
| `starter_pack` | What every player starts with: the cards, and copies of each |
| `copies.limits_written_for_players` | Smaller tables use the same limits; larger ones scale them up, rounded down |
| `copies.changed_limits` | The limits a user changed: `{"code", "title", "limit"}`. Reasons are only in the card file |

### Merging your changes

Only changes are stored, with the `version`: `{"version": 1, "copies": {"changed_limits": [{"code": "30053", "title": "Spin Doctor", "limit": 4}]}}`.

- Slots and minimums keep the default order, because order affects which packs a seed gives. A new item goes at the end.
- In an item that the defaults already have, only the values you change are replaced. With 3 flex slots, they still accept the
  same card types; with a new maximum for economy, its minimum stays.
- 0 simply means 0: no slots of that type, no minimum, or, as a maximum, none allowed. No maximum is `null`.
- Lists inside an item, such as the types a flex slot accepts, are replaced as a whole. So is the starter pack.
- Numbers are stored as written here. Percentages are only for display.
- All changes can be reset at once, or one setting at a time.
- In the app, the minus button stops at 1 for ICE and breaker slots, and says why: matching ICE to breakers needs both.

### Copy limits

Every card has a copy limit: the most copies of it the packs of one draft set can hold. It's a maximum, not a promise.

| Limit | What happens |
|---|---|
| 1 to 4 (`highest_limit`) | The card can be in packs, at most that often. Tables of 7 or more players scale it up |
| 0 | The card is never in packs |

- **On the form, the copy limits are called *Curated cards*.** Named on 2026-12-27: someone picked them with care. Not "curated set", as a set is a product. It decides which cards can be used, and *Singleton*, right below it,
  makes that 1 of each. Its text on the form says so for both cases. The text below still says copy limits.
- **Copy limits can be turned off** on the form. Then every card can be in the packs, also those with limit 0, but no FFG cards. Decided on
  2026-12-27: it's for drafting with the cards you have, so every copy you own can be used, not only a full set. A card you own fewer of
  can be printed up to a full set, and that's also the most with *Use cards I don't own*. Your changed limits stay stored.
  Singleton works for up to 3 players then, or 4 without slots: with slots, 4 need more Corp economy cards than there are.
- Singleton makes it 1 for every card above 0, or for every card without copy limits. Owning fewer copies also means fewer, unless collection limits are ignored.
- Copies in starter packs don't count. The number of copies a deck can hold is separate.
- FFG cards have no limit to change: they're never in packs.

**The copy limits page** (decided and built on 2026-12-27) is where you change them. It opens with the gear beside *Copy limits* on
the form, at `#draft/limits`, so the back button leaves it. It's a page and not a dialog, because it lists 641 cards.

- **One row per card:** name, type, faction, copies you own, and the limit with minus and plus, from 0 to 4. A changed card has a mark and
  a button with its default, such as "Reset to 3". Tapping the name shows the card.
- **Filters:** search by title, side, faction, type, and the limit: any, each number, or *Changed*. The search stays in view when you scroll.
  A row you change stays until you change a filter, also if it no longer matches, so the list doesn't jump.
- **Reset all** puts every limit back, after asking.
- **On phones** a row is the name with type, faction and owned copies under it, and the limit's buttons beside it, like the Cards list.
- **The review's reasons aren't shown.** They're for us, in `cards.json`. The plan first wanted them on screen.
- **Changes count and are saved at once**, for new draft sets only, like the starter pack.
- **Only differences from the defaults are stored,** as `copies.changed_limits` in `draftConfig`: about 50 bytes per changed card, 30 kB
  if all were changed. Cards you didn't change follow later improvements of the defaults.
- `configFrom()` checks what is stored. Limits above 4 count as 4. An unknown card, an FFG card or an invalid number is left out and named on
  the form. A change to a card this device doesn't know yet stays stored.

**Limits that can't work.** The form counts, and names what is short: "Too few Corp economy cards are left for the packs". It covers card types,
roles, and factions that can't reach their share. There are no trial drafts. What counting misses, such as agendas that can't reach the
points, ends in "No packs found", which then says that your copy limits may be the reason.

**In the code:** the generator applies the limits in one place (`tableFor()`), so the counts and the packs always agree.

### Starter packs

Every player starts with 2 Hedge Fund, 2 Spin Doctor and 2 Sure Gamble, and drafts the rest. It's an option on the form, on at first.

**Why.** Until 2026-12-27 the packs held a fixed number of staples: Hedge Fund, Petty Cash, Sure Gamble and Dirty Laundry, 2 copies of
each per player. A staple in a pack is the only sensible pick: if you pass it, you have one less and your opponent one more. If
everyone takes theirs, everyone has the same, so it was a hand-out that costs a pick. Spin Doctor is in 91% of other factions'
popular Standard decks (NetrunnerDB, March to December 2026), Sure Gamble in 88% and Hedge Fund in 69%. This replaces two rules of
`PROPOSAL.md`: "Starter cards: None", and that staples are drafted.

- **They're set aside first.** The packs are made from what is left of the collection. Copies you don't own go on the print list.
- **The same cards can still turn up in packs**, as ordinary cards with their normal copy limit. A player who has 2 can use only 1
  more, because a deck holds at most 3, so passing one costs less. The former staples are ordinary cards too.
- **No pack rule counts them.** The economy minimum is for the packs alone.
- A grid draft has 2 starter packs, one for each player, although its grids are sized for 3.
- Without the option, their cards are ordinary cards and nothing is guaranteed.
- On this device, a player's cards include the starter pack from the first pick, also in the stats. In person, the starter packs have
  the labels S1, S2… on the pull list and in the pack contents.
- They're stored with the draft set, so one made before there were starter packs, or by other settings, stays as it was.
- **The starter pack editor** opens with the gear beside the option: change the counts, remove cards, or search for one to add, which starts
  at 1 copy. A count can't go below 1. **Reset to default** brings back the three cards. Built on 2026-12-27, before the rest of step 4.
- **Full sets aren't in the packs:** if players start with as many copies as a deck can hold, another one is useless. That's
  NetrunnerDB's deck limit: 3 for most cards, 1 for a few. If too few cards are left for the packs, the form says so and
  **Make draft set** is off, as far as counting can prove it.
- Any card in the card file can be added, also with limit 0, because you choose it yourself, but no FFG cards. This was decided on 2026-12-27; the plan first
  asked for a limit of at least 1.
- It's stored in `draftConfig`, see "Storing the settings". `configFrom()` in `config.js` checks it on every use: a card it can't use is left out and
  named on the form, and counts above the deck limit are lowered to it. Changes count at once and only for new draft sets.

### Customize your draft

Decided on 2026-12-27: many options look like you have to understand them first, and nobody has to change any. So the form shows the draft type, the
players, what you'd have to print and **Make draft set**. Everything else, with the seed, is in *Customize your draft*, which is closed at first.
- It stays open while you use the pages behind the gears, and is closed again after a draft set is made or the app is reloaded.
- As the choices are remembered, the closed part names what was changed. Otherwise it says what's inside, as an invitation: not that you
  don't have to change anything, which sounds like a warning, and without "singleton", which new players may not know.

### Slots and singleton

Two options on the form, from players' feedback. The slots themselves can be changed too, see "Slot settings".

**Slots**, on at first. Without them, Corp and Runner packs are random cards:
- Every copy that may be used is as likely. No rule about card types, roles, factions or power cards counts, for a pack or the draft set.
- What stays: Corp and Runner packs are separate, their size and number, the copy limits, and no title twice in a pack.
- Agenda packs don't change, with their points and other rules. A Corp deck needs agendas, and they have only one slot anyway.

**Singleton**, off at first: the packs have at most 1 copy of each card, at any number of players.
- Starter packs keep their counts, but their cards aren't in the packs, so with 1 copy of each in the starter pack, nobody gets a second one.
  If the starter pack has more than 1 copy of a card, the form shows a warning with a button to edit it.
- The count of what's missing and the print list follow from it: at most 1 copy of a card for the packs, plus those for starter packs.
- **There aren't enough different cards for 4 players or more**, or 5 without slots: 4 need 240 Runner cards, and 243 can be used, but with
  slots too few of them fit the flex slots, and Corp economy cards run short. Then the form says for
  how many players it works, and **Make draft set** is off. The app counts this, so it changes by itself when cards are added. It's
  enough for a grid draft.

### Slot settings

Decided and built on 2026-12-27. The gear beside *Slots* opens `#draft/slots`, where you choose how many slots of each kind a pack has,
separately for Corp and Runner.

**A warning comes first.** These are advanced settings, so the gear opens a short dialog: you get the packs you ask for, but the app may not find
any, or the decks may not be playable. **Continue** opens the page.

**The page, for each side:**
- **15 squares, 5 in a row,** one for each slot of a pack, in the colour of its kind and with a short name, so colour isn't the only sign. Missing
  slots are empty squares, and those above 15 have a red border.
- **A line for each kind** with its colour, what it takes, and minus and plus. The squares follow at once.
- **Economy cards, at least:** a line of its own, without squares. Economy isn't a slot: an economy card is an operation, asset, event, resource,
  hardware or program, and takes that slot.
- **Reset to default,** for each side.
- A note that this is for packs of 15, and that the 9-card grids get the same mix, scaled down.

**Saving.** Unlike the other editors, changes wait for **Save**, because the numbers are wrong while you move a slot from one kind to another. Unsaved
changes stay while the app is open.

| Problem | What happens |
|---|---|
| Not exactly 15 slots; no ICE or no breaker slot; no draft type or table size can work, by counting | A red message, and **Save** is off |
| Some table sizes can't work, by counting; no economy | A yellow message. You can save |
| Counting can't tell | Nothing. If no packs are found, the form says that your slots may be the reason |

**The minimums follow the slots,** or almost every change would be impossible: 5 barriers per player don't fit in 3 ICE slots per pack.
`withSlots()` in `settings.js` works them out, so the generator only sees other numbers:
- Barriers, code gates, sentries and end-the-run ICE scale with the ICE slots, and breaker types with the breaker slots.
- Corp has a flex slot too, for any operation, asset or upgrade. It starts at 0, so the default packs are the same as without it.
- Consoles scale down with the hardware slots, but never up, because a pack has at most 1.
- Economy per player follows your number per pack.
- With few breaker slots, rounding up could ask for more than fit, so each type needs at most a third of them.

Tried on 2026-12-27: every move of one slot and one economy card more or fewer, for 5 kinds of table. Counting ruled out 19 of 250, and the others all
gave packs. It's a test now. Bigger changes can still fail without counting seeing it, mostly in singleton.

**On the copy limits page,** each card shows its slot, with a filter. A card has exactly one, which follows from its type; fracters, decoders and
killers have the breaker slot instead of the program slot. Events, resources and hardware can also fill a Runner flex slot, and operations, assets and
upgrades a Corp one. The cards don't say so, as it's true of most, but the filter has *Flex*. Economy cards are marked, and can be
filtered too.

**Stored** as in "Merging your changes", but a changed side stores all its slots, since they have to add up to 15:
`{"packs": {"corp": {"slots": [{"slot": "ice", "count": 5}, …]}}, "minimums": {"per_pack": {"corp": [{"role": "econ", "min": 4}]}}}`.
A side that can't be used, for example with 14 slots, falls back to the default, and the form says so.

### What the loader rejects

It returns all problems at once, each naming its setting:

- wrong types, negative numbers, shares above 100%, a minimum above its maximum
- unknown setting names, and a missing or unknown `version`
- slots that don't add up to `standard_pack_size` (flex slots included), unknown slots or types, more than one flex slot per side, a flex slot that accepts a type
  without a slot, fewer than 1 ICE or 1 breaker slot
- a starter pack that breaks the rules above, or lists a card twice (also under two codes)
- unknown or repeated cards in the copy limits, identities, cards only FFG published, and cards not reviewed yet, each with its
  own message
- a highest limit or reference table size below 1

A card with an unknown code is looked up by title, with a warning. If that fails too, it's a problem that names the card.

## Rules that stay in code

- The ICE and breaker types, and a card's slot following from its type.
- No title twice in a pack.
- Breakers of one type per pack: at most the breaker slots divided by 3, rounded up.
- The console maximum never drops below 1 in small packs, unless it's set to 0.
- Which cards are spread evenly over rounds, seats and packs.
- The faction cap also applies to agenda packs.
- A grid draft is for 2 players and sized for 3.
- How long the search tries.

## Making a draft set

The settings never mention players or the draft type. Those are part of each request:

| Choice | Default |
|---|---|
| Draft type | Grid draft the first time, then your last choice |
| Players (normal packs, 2–10) | 2 the first time, then your last choice |
| Use cards in built decks | Off the first time, then your last choice. Off means: packs only use cards that are free, so decks marked as built on the Decks page stay together. Python counts them by default. Not shown with *Use cards I don't own*, where the packs don't depend on the collection and it counts as off |
| Starter packs | On the first time, then your last choice |
| Slots | On the first time, then your last choice |
| Singleton | Off the first time, then your last choice |
| Curated cards | On the first time, then your last choice |
| Use cards I don't own | Off, but on if you'd have to print at least three quarters of the draft set, see below. Then your last choice, unless it's what the app would choose |
| Seed | Random each time, shown with the draft set. You can type your own |

**What's remembered**, with the collection and so in backups too: the draft type, the players, every checkbox on the form and where you play. So a
backup takes the exact configuration to another device (since 2026-12-27; before, it stayed on the device). The seed isn't remembered. A new draft set starts fresh with everything else: "Player 1" and "Player 2" as names, player 1 picking first, and the print list's checkboxes
at their starting values. While *Use cards in built decks* is hidden, your last choice is kept for when it's shown again.

**Use cards I don't own** makes packs from any card the copy limits allow, whatever you own, so a draft set never fails because of what you own.
The result lists the whole draft set, and which of its cards you still need to print (see "The print list"). The copy limits still apply. Python calls this "ideal packs" and has it only for normal
packs; here it works for grid drafts too, so those are tested with the checker.

**Counting what's missing.** As soon as the draft type and players are chosen, and again whenever a choice changes, the app
shows "You'd need to print at least 78 of 240 cards". It counts without making packs:
- For each of Corp, agendas and Runner, it compares what the draft set needs with the usable copies (allowed in packs, and
  within the copy limit): the cards of each type, and the cards with each role.
- One card can fill both a type and a role, so the larger of the two shortages counts, not their sum. Missing copies for the starter packs are added.
- It skips rules that depend on the exact mix, such as faction balance, so it says "at least". In 27 tests the planned list was
  at most 9 cards longer.
- **At three quarters of the draft set or more, *Use cards I don't own* is on by default.** In those tests that meant at most
  18% more cards to print, for more variety and no wait. The share is used and not the size of the collection, because the same
  collection can be fine for 2 players and far too small for 6: System Gateway only is 32% and 76%.
- Once you've set the option yourself, the app leaves it alone.
- Copies in the print queue aren't owned, so they count as missing, but the app says how many of them are already queued.
- With an empty collection, the form also offers **Add your cards**, a link to setup (`#welcome`). If setup was skipped, the app already
  sends that link on to *Add by set*. Someone who starts by printing a draft set and marks it printed is never offered setup, because
  the collection isn't empty then. That's accepted: *Add by set* does the same.

**The seed** can be any text of up to 40 characters, such as `masquerade`. A random one has 8 small letters and digits, without
lookalikes such as 0 and o. Capitals, and spaces at the start and end, don't matter. The same seed gives the same packs only with
the same settings, collection, card data and app version. With *Use cards I don't own*, the collection doesn't matter.

**The result names cards by code**, the one in the card file. Titles are looked up when they're shown.

**The Draft tab has four screens.** There is one draft set and at most one draft at a time, and the tab opens where you left off:

| Screen | Button | Goes to |
|---|---|---|
| **1. Form**, when there's no draft set | Make draft set | 2 |
| | Change, next to "Draft settings" (from step 4) | The settings page, and back to 1 |
| **2. Draft set**: the packs and the print list | Start draft (grid draft on this device only) | 3 |
| | Abandon draft, after asking: deletes the packs | 1 |
| **3. Picking** | The last pick | 4 |
| | Start over, after asking: deletes the picks, not the draft set | 2 |
| **4. Finished**: both players' cards and the print list | Draft again, after asking: deletes the picks, to play the same grids once more | 2 |
| | New draft set, after asking | 1 |

**When the screens update.** Only the parts that changed are drawn again, never the whole page, so typed text isn't lost:

| Screen | Updates by itself | Stays as it is |
|---|---|---|
| 1. Form | The count of what's missing, and *Use cards I don't own* unless you've set it yourself | Seed, draft type, players and the other choices |
| 2. Draft set | Print list, pull list and PDF progress | Names, who picks first, where you play, and the ticked checkboxes |
| 3. Picking | Nothing, as now | Everything, including a selected row or column |
| 4. Finished | Print list, pull list, PDF progress, and the sets you own the cards from | The ticked checkboxes, and the view |

What you typed or chose also stays when you go to another tab of the menu and come back.

**Abandon draft** and **New draft set** delete the existing one. They're at the top, beside the title, so you don't have to scroll past the lists
to reach them, and so is **Draft again**. The question names it, such as "Normal packs for 6 players, made on 19 December", and says so
if the players' cards are deleted too.

**Where you play** is a choice on the draft set screen: **On this device** or **In person**. It replaces today's choice with "Remote".
- It only changes what the screen shows, never the cards, so you can switch at any time before the draft starts.
- **Grid draft:** it starts with **On this device**, then remembers your last choice. On this device, you start the draft there. In
  person, you get the pull list and the contents of each grid instead, and the app doesn't follow the draft.
- **Normal packs:** the same choice is shown, but **On this device** is disabled with "Not available yet", so it's clear what may come later. With a draft service they can be drafted online, see [its spec](draft-service-spec.md).
- The print list is there for both.

**Player names and who picks first** are above **Start draft**, only for **On this device**. The names start as "Player 1" and
"Player 2", which typing replaces, and an empty name counts as that too. Player 1 is selected to pick first. After **Start over** or **Draft again** they're still filled in, so you can swap who
picks first.

**The result is one of three:**

| Result | What the app shows |
|---|---|
| Packs | The packs and the print list. To play on this device, the draft can start. In person: also a pull list, see below |
| No packs found: the search ran out of tries | "No packs found this time", and **Try again**, which uses a new random seed |
| The settings can't make this draft set | Which setting is the problem. Only when counting proves it, such as 7 end-the-run ICE in 6 ICE slots |

- **A collection that falls short gets packs too.** The app plans which cards are missing, then makes the packs as if you had
  them, and lists them to print. Python gives only the list, and you make the draft set again after printing. In 70 test draft
  sets from 7 collection and draft combinations that fell short, the packs needed exactly the cards on the planned list.
- It's never a crash. A search that fails doesn't prove that packs are impossible, so the app doesn't say they are.
- If the settings were changed, "No packs found" also names the rules the packs kept breaking, such as "too many cards of one
  faction", and offers to go back to the default settings. For that, the dealing step has to report which rules were still
  broken. Python's doesn't.
- **Planning the prints** makes 4 tries and takes the shortest list, as Python does. If all 4 fail, it continues until one works, up to
  16 tries.
- **Between cards that fill the same gap**, better ones are slightly preferred, as in Python. Each missing copy costs
  `1 + 0.02 × (3 − limit)`, plus 0.04 if the card isn't in the Stimhack cube. The limit is the one in use, so from step 4 it's the
  user's own.
- **If all 16 fail**, the app makes a draft set that ignores collection limits and lists the cards you're missing for it. That list
  always works, but the app says it may be longer than needed. Python stops with an error here.
- Making a draft set shows that it's working, and can be cancelled.

**The print list** opens in a dialog, from a button on the draft set screen and at the top of the finished one. The button says how many cards
there are to print, or how far the PDF is, because the PDF goes on when the dialog is closed. **Copy list** copies the cards as text, and the
paper options are behind one line, such as "A4 · Lines · No bleed". The list has checkboxes for what goes into the PDF. They only change what is printed, never
the packs, and the number of cards changes as you tick them. One button makes the PDF and puts the cards in the print queue.

| Checkbox | Starts |
|---|---|
| Not owned | Always on |
| In built decks | On, so the decks stay whole. Off if you chose **Use cards in built decks** |
| Free cards too, to print everything | Off |
| Already in the print queue | Off |

- Each copy the draft set needs is in one group. Free copies are used first, then copies in the print queue, then copies in built
  decks. The rest is not owned. The Decks page uses the same order: otherwise a reprint that's already in the queue would be listed
  again as "In built decks".
- The print list and the pull list follow the collection as it is now. For a copy that has to come from a built deck, the pull
  list names the deck, and a copy that's in the print queue is marked as such. Once reprinted copies are marked printed, they're free, so the deck stays whole.
- A grid draft can start before anything is printed, because the picking happens on the device.
- **After a grid draft, the finished screen has the print list too**, so you can print what you drafted and play with real cards.
  There you choose between only the cards both players drafted, which it starts with, and the whole draft set. The checkboxes are
  the same. While picking, the print list isn't shown.
- **The finished screen has two views**, to switch between at the top. **By player**, which it starts with, shows each player's cards with
  their stats. **Pull list** shows both players' cards as one list, to go through the collection once. Each line says which of four piles
  its copies go to: `Hedge Fund 4× → Ana Corp 2×, Boris Corp 2×`. Otherwise it works like the pull list for drafting in person, see below.
- **The draft set is kept on the device** until you delete it with **Abandon draft** or **New draft set**, so it's still there after printing, and closing the
  app halfway through sorting loses nothing. It isn't part of backups.

**How it's stored.** The draft set, the names and the picks are one record on the device, with a format version, an ID and the date the
draft set was made. They can't get out of step, and saving several draft sets later only needs a list of such records. The format
used on `grid-draft` so far was never released, so it isn't converted.

| Situation | What happens |
|---|---|
| You open another tab of the app's menu while packs are being made | It continues, and the draft set is there when you come back |
| You close or reload the app while packs are being made | It stops, and you're back on the form |
| Two browser tabs change the record, or both make a draft set | The version saved first wins. The other tab shows it, with a message |
| The record is from a newer app version | The app says it can't open it, and leaves it alone until you make a new draft set |
| Saving a new draft set fails | You can still use it, and the popup for failed saves says it isn't saved |

**Drafting in person, with normal packs or grids:**
- The **pull list** is made for going through the collection once. Every card of the draft set has one line, by set and card number,
  under the printing you own most of. The line says which packs its copies go into: `Hedge Fund 3× → C1, C4, C7`. You put each
  card straight on its pack's pile, with no sorting afterwards.
- If you own a card from several sets, its line names them all with their card numbers: `Hedge Fund (System Gateway 75, …) 6× → …`.
  Which copies you take is up to you. `bySet()` already returns the other sets.
- Copies you still have to print are marked on the line, such as "1 to print".
- Packs have short labels: C1, C2… for Corp, A1… for agendas, R1… for Runner, S1… for starter packs. A key says which round and seat each is for.
  Grids are C1–C15 and R1–R21, in the order they're played, with agenda packs A1 and A2.
- The list can show one side at a time, because a 6-player draft set has 48 packs (18 Corp, 6 agenda, 24 Runner).
- The **contents of each pack** are there too, to check a finished pack.
- Both can be copied as text.

**Draft files** made by the Python generator can be loaded until step 3, which removes it before the release. Users have never had it.

## The tabs and the top bar

Drafting uses the collection, built decks and the print queue, so Draft is no longer a separate part of the app.

- **Cards, Decks, Stats and Draft are four equal tabs:** in a bar at the bottom on phones and tablets (up to 860 px, as the bar
  for Collection and Draft is now), and in the top bar on wide screens. Decks and Stats need icons.
- The tabs are in the page once, and only the styles decide where they and the top bar go, so both are easy to change back.
- **Draft works without setup**, as now, because drafts can be made with an empty collection by printing everything. The other three
  tabs still open setup until it's done or skipped.
- **The printer button, the lock and the options menu are in the top bar on every page**, also while picking.
- **The top bar stays in view when you scroll**, on every screen. On phones and tablets it scrolled away at first, but that felt unnatural.
- **A failed save shows a popup**, because "Not saved" in the top bar is easy to miss. It says why, has **Try again**, and stays until the
  save works or you close it. There's never more than one. "Saving…" and "Saved" stay in the top bar.
- **A failed save doesn't stop a draft.** Today the pick isn't made if saving fails. Instead, the pick counts, the next grid appears,
  and the same popup says "Your last picks aren't saved. Keep the app open." Every later pick saves the whole draft again, so the
  first save that works includes the picks that failed, and closes the popup. Closing the app before that loses them.
  - Starting a draft, starting over and deleting it follow the same rule: they count on screen, and the popup says the change isn't saved.
  - To notice changes from another tab, compare the stored draft with the last version this tab saved or loaded, not with the one
    on screen. If another tab did change it, that version still wins.
  - Don't reload the stored draft when the app comes back to the front while picks are unsaved.

Checked in a mock-up at 360 px, what depends on the top bar's place:
- **The print queue menu** was fixed 52 px from the top on phones. It's placed relative to the bar now, so it works wherever the bar is.
- **The options menu** is 714 px tall, so its end can be behind the tabs. Limit its height and let it scroll.
- Nothing else in the styles depends on it. Wide screens haven't been tried.

**Printing from the Draft page:**
- PDF progress and errors are shown in the print list's dialog, with the same texts and buttons as on a deck's print page.
- Print jobs are named after the draft set, such as "Grid draft 2af3d47k", with the seed.
- A locked collection doesn't stop you from making draft sets or PDFs. Only marking cards as printed needs it unlocked, as now.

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

**The choices on the form** are another optional field of the collection, `draftChoices`. Same rules, with these differences:
- They don't count as a change for the backup reminder, so trying options doesn't nag anyone to make a backup.
- `remembered()` in `choices.js` checks every value, and uses the usual one instead of one it can't use.
- They used to be in local storage. The app moves them into the collection when it starts.
- A backup without them restores the usual choices, like one without `draftConfig`.

## Checking settings

**Not built, and not needed for copy limits and the starter pack:** those have their own editors, count at once, and are only checked by
counting, see "Copy limits". Decided on 2026-12-27. What follows is the earlier plan for all settings, kept for step 5.

**The Draft settings page** opens from the form, where a line shows the state: "Default", "3 changes" or "3 changes, might not work".
It's off by default and turned on in the **⋯** menu. Until then the form doesn't have the line. The page has two parts:
- **Cards:** replaced by the copy limits page and the starter pack editor.
- **Advanced** (step 5), closed at first, with a note that changes here can easily make packs impossible: slots, minimums, agenda
  packs, balance and the rest.

**Normal packs and grid drafts are checked separately**, each with its own result, such as "Works for grid drafts, not for
normal packs". Settings can work for one and not the other, because grids round the slots and minimums of a pack down.

**You choose what's checked**, with checkboxes next to **Save**: grid draft, and normal packs for each number of players from 2 to 10.
- Everything is ticked at first. Your choice is remembered on the device, and at least one stays ticked.
- The settings still apply to every draft. If you then choose something that wasn't checked, the form says so, such as "These settings
  weren't checked for 8 players", and you can make the draft set anyway.

1. **On every change**, the loader and the **settings count**, see "What the settings count checks" below, and what the collection would be short
   of. For everything you ticked. Settings that are invalid, or that counting proves
   can't work for **anything** you ticked, can't be saved, but the edits are kept. If only some of it can't work, it's a warning. So
   is a collection that's short of cards: "you'd need to print at least N".
2. **On Save, a quick check** makes real packs with any number of copies, separately for each draft type you ticked: the grid draft, and
   the normal packs at 6 players first, then the other sizes. It skips what the settings count ruled out. It makes 2 tries each and
   never plans prints. It takes about 3 seconds on the PC for everything. If both types pass, the new settings are used from then
   on. The normal packs stop at the first size that fails.
3. **If it fails, a longer check starts by itself** for the size that failed, with the full 12 tries of a real draft set, because 2
   tries can fail with settings that work (seen with 3 breaker slots and 1 program slot). If that passes, the quick check goes on
   with the other sizes. If it fails, the warning names that size, and the remaining sizes show "Not checked". The other draft type
   is still checked. On the PC it takes about 30 seconds when the settings can't work, so about a minute if both types fail.

| When | What the app shows | Buttons |
|---|---|---|
| A check is running | "Checking…", and in the longer check "These settings might not work. Checking more thoroughly…" with the rules the packs kept breaking | **Stop and keep editing**, **Proceed anyway** |
| The longer check passed | The new settings are in use | |
| The longer check failed | "These settings probably don't work", with the reason, and the draft type and size that failed | **Proceed anyway**, **Discard changes** |

- The settings can't be changed while a check is running. **Stop and keep editing** stops it and makes them editable again. After
  a failed check they're editable too.
- **Proceed anyway** saves at once, without asking again. The settings stay marked as "might not work".
- Until a check passes or you choose **Proceed anyway**, drafts use the previous settings. The edits are kept on the device, also
  if the app is closed.
- A failed check doesn't prove that settings are impossible, so it never blocks saving.
- For the likely cause (step 5), it puts your changes back to the default one at a time until packs work. The slots of one side
  count as one change, because they must add up. If no single change is enough, it starts from the defaults and adds the changes
  one by one until packs fail, and names the last one together with those before it.
- When a check has passed, the app shows one Corp and one Runner pack from it as an example. They can hold cards you don't own,
  and the app says so.
- Settings aren't checked again after an app update. If they stop working, making a draft set says so.
- Settings that came from a backup are used right away. They haven't been checked on this device, so they show as "Not checked, might not work",
  with a **Check now** button that runs the same check as Save, without having to change anything.
- Two ways back: to the defaults, and to the last settings that worked.

**What the settings count checks.** It's not the count of missing cards on the form. Each problem names the setting that causes it:

| Check | Example that can't work | Step |
|---|---|---|
| There are enough cards, even with everything printed | Most resources set to 0, so the rest can't fill the slots | 4 |
| The minimums fit in the slots, per pack and for the whole draft set: end the run, all ICE types together, economy, breaker types, consoles | At least 7 end-the-run ICE in a pack with 6 ICE slots | 5 |
| Agenda packs can reach their points and stay under the limit for heavy agendas | 15 agendas worth at least 60 points | 5 |
| The faction limits can work | At most 10% per faction, with too few neutral cards to fill the rest | 5 |

A faction limit that only works with enough neutral cards in the packs gives a warning, and doesn't block saving.

## Testing

The tests run in a browser, like those in `tests/draft/`, so nothing needs installing. Every deploy waits for them.

**1. The same packs as Python.** Dropped on 2026-12-27, with the starter packs. This is how it worked. With the same random numbers, the default settings must give the same packs, prints and
pull lists. This catches most porting mistakes. Python's optional prints aren't compared, because the app doesn't have them.
- **Python uses the app's random numbers, not the other way round.** The script below has the same few lines as `random.js` and
  swaps them in while it runs, so `generate.py` doesn't change. The tests then cover the `random.js` that users run, and the same
  seed gives the same packs in both. Tried with a simple generator: 30 draft sets, all valid and all different.
- **The same recipe on both sides.** The algorithm is sfc32, about 10 lines, written out in `random.js` and in the script:
  - The seed text becomes the starting numbers with the same small calculation.
  - Picking one of n: `floor(random() × n)`.
  - Shuffling: from the last item to the first, each swapped with a random one at or before its place.
  - The script must also replace Python's own `randrange` and `shuffle`. Replacing only `random()` can break them: in a test,
    picking from 0–7 gave 0 all 20,000 times.
- **Fixed data.** The script saves the card file and the owned copies it used next to the expected packs, and the comparison uses
  those, so editing the card file doesn't break it. They're never updated, and are deleted with the comparison. The card facts from
  NetrunnerDB aren't saved, because the comparison is only needed for a short time. If it suddenly fails, check first whether they
  changed. The other tests use the app's current card file.
- **The same order on both sides**, because the generator picks cards by position:
  - Use a `Map` or a list wherever order matters. A plain object with card codes as keys gives them back sorted by number.
  - Where Python sorts cards by title, use the order of the card file. Where it sorts card types by name, do the same.
  - A comment in `generate.js` says this. Matching Python's order is no longer needed once the comparison is dropped. Going through the
    cards in the order of the card file stays, so a seed gives the same packs on every device.
- **A small test of the random numbers**: a few seeds with their first numbers, so a difference there isn't mistaken for one in the
  pack rules.
- The generator takes a function as input that turns a text into a source of random numbers, because it starts a new one for each
  part and try, from `seed/part/try`, as Python does.
- For a collection that falls short, the planned print list is compared, and the packs with what Python makes once those cards
  are added.
- A script in the Python project writes the expected results, for the sample collections only: normal packs at several
  table sizes, a grid draft, the staple fallback, and two collections that fall short (NSG+NISEI ×1 for 6 players and
  System Gateway only for 2).
- Python 3.12's `sum()` adds decimals more precisely than a plain loop, and a last digit can change a choice. The script
  replaces it with a plain loop. `exp` may also differ in the last digit.
- **Limit the effort.** If a few draft sets still differ only because of last digits, rely on the checker for those.
- **When to drop it.** The comparison goes at the first intentional change to the pack rules, such as the rounding for grids,
  because the app is then meant to differ from Python. Until then it catches accidental changes. Each file says so in a comment
  at its top (the expected packs are JSON, so in a first field, `"note"`):

| File | Comment |
|---|---|
| The script in the Python project | Only writes the expected packs for the app's tests. Delete it at the first intentional change to the app's pack rules |
| The expected packs with their saved data, and the test that uses them | Delete both at the first intentional change to the pack rules. The checker stays |
| `generate.js` | Changing the pack rules on purpose? Then delete the comparison with Python, and the rules for matching its order, see "Testing" in the plan |
| `random.js`, and the test of its numbers | Keep. Changing this gives every seed other packs |
| The checker | Keep. It doesn't depend on Python |

**2. A checker that shares no code with the generator**, ported from `check_packs.py`. It counts every card with the economy
role, whatever its type, as the generator does. It first has to accept the draft sets made
by Python and notice the deliberately broken ones from `test_generator.py`. Then it checks many seeds, table sizes and
collections, and that every printed card has a Null Signal or NISEI printing. One of them is a grid draft from System Gateway
only: once the listed cards are added, packs must be possible.

**The card file** has a test of its own: every card in it is in NetrunnerDB's current data, with the same title, side and type. That
finds typos, and cards that were renamed.

**3. Loader tests**, from step 4: one for each rule above, and that old and new backups restore as described.

**4. Tests with changed settings**, from step 4. The checker then gets the settings as an input, and still works out everything
else itself. Until then it can use the default numbers. Each test is one small change:

| Change | What should happen |
|---|---|
| Spin Doctor's limit from 3 to 4 | Up to 4 copies in the packs |
| Spin Doctor's limit from 3 to 0 | It never appears |
| Echo's limit from 0 to 3 | It can appear |
| Superdeep Borehole's limit from 0 to 1 | It can appear, and counts as the power card of its pack |
| The highest limit set to 2 | No card has more than 2 copies in the packs of a 6-player table |
| A card at 0 in the starter pack | Allowed. It's still never in packs |
| A different starter pack | Every player gets the new one |
| A card that was renamed or reprinted | Its limit and its place in the starter pack still apply, and a reprint gives the same packs |
| Packs checked against other settings than they were made with | The checker reports them as broken |

In step 5, the same for the advanced settings:
- A different slot mix, no upgrade slots, and 1 ICE and 1 breaker slot with lower minimums all work. 0 of either is refused.
- Settings that contradict each other are blocked by the settings count.
- Blood in the Water isn't heavy if heavy starts at 6 advancements.
- A faction cap of 20% passes the settings count, but the check on Save names it as the likely cause, also when other settings were changed
  too. If only two changes together fail, it names both.

**This repository is public.** Test files never contain a real collection: not `2-players-my-collection`, and not
the generator's saved grid draft set, which was also made from a backup.

## Steps

1. **Make Draft a tab** next to Cards, Decks and Stats, see "The tabs and the top bar". The grid draft itself is already
   committed on `grid-draft`. The steps up to 3 build on it and stay off `main`.
   Update the README, which describes the old menu.
2. **Card file, default settings and generator**, with the checker and the comparison with Python. Nothing visible changes.
3. **Make a draft set on the Draft page**, with the default settings:
   - The four screens, both draft types, and where you play
   - Storing the draft set, names and picks as one record
   - *Use cards in built decks*, and the staple fallback, which went with the staples on 2026-12-27
   - *Use cards I don't own*, and the count of what's missing
   - Progress while packs are made, and cancelling
   - **Add your cards**, for an empty collection
   - "No packs found" with **Try again**, and the long print list when planning the prints fails
   - The pull list and the pack contents
   - The print list with its checkboxes and PDF progress, also on the finished screen, for the drafted cards or the whole draft set
   - Refreshing the card data, and the note about left-out cards with **Refresh card data**

   Remove loading draft files, and update the README:
   - Delete `readSet()`, with its support for older files that have agendas in grids. Rename what's left of `set.js`, the stats and
     card lists, to `pools.js`.
   - Delete `tests/draft/grid-set.json`. The tests then play a full draft with a draft set that the generator makes from a sample
     collection.

   **Try the largest PDF on a phone**, about 1,200 cards or 134 pages. Done, see "Risks".

   **Measure how long making a draft set takes on a phone**, with `tests/draft/speed.html`. Done, see "Risks". Moved here from step 2.

   **Then playtest**, because nothing has been playtested yet, **and release**.
4. **The starter pack editor and the copy limits page.** Done on 2026-12-27, on for everyone, with checks by counting only.
5. **Slot settings.** Done on 2026-12-27, see "Slot settings". The rest of the advanced settings (other minimums, agenda packs, balance), with finding
   the likely cause, only if playtesting shows they're needed.

**One changelog entry for the whole feature.** Steps 1–3 are released together: nothing goes to `main`, and so to users,
before step 3 is done. Every commit that changes `static/` still needs a `VERSION` bump, and until then says
`Changelog: none (part of the draft feature, announced when it's released)`. The last commit before the release adds the
entry, including that the Collection tab is now called Cards and that the tabs are at the bottom on phones. Steps 4 and 5 come after that and get their own lines.

## Possible later improvements

- **Sharing draft settings.** People will make their own setup and want to give it to others. A backup has it, but restoring one also replaces the
  collection. Ideas: a backup of only the collection or only the draft settings, and restoring only one part of a full backup. `draftConfig` is
  already a separate field with only the changes, so it's small enough for a text or link to paste. Noted on 2026-12-27.
- **Saved drafts**, to look up what was drafted. Built, see [its spec](saved-drafts-spec.md).
- **Saving several draft sets**, to run them again. It needs a list where you can open and delete them. Their cards have to be saved,
  not only the seed, because the seed gives other packs once the collection changes.
- **Optional print suggestions.** When the collection is big enough, Python also suggests up to 10 cards to print: more copies of
  the card types the draft set uses most of, for variety (`optional_prints()` in `generate.py`). Left out of the first version on purpose. Worth adding if drafts feel too similar.
- **Opening the draft settings to everyone.** They're off by default and turned on in the **⋯** menu until they're polished. Decide
  after using them for a while.
- **Nicer ways to change the draft settings**, from `CONFIG_PLAN.md`. Steps 4 and 5 start with plain numbers and buttons:
  - A pack builder that shows the slots of a pack as coloured blocks
  - Sliders for the minimums and the balance
  - Live odds: how likely each card is to appear

## Risks

- **Speed on a phone is no problem.** Measured on 2026-12-20 on an Android phone with Chrome: 0.01–0.06 seconds for a grid draft, 6 players
  and 10 players, and 0.5–1 second for System Gateway only, where prints are planned. That's about as fast as on the PC. Slower
  phones weren't tried.
- **Rounding down makes some rules weaker in grids.** "At least 1 barrier" becomes 0.6 and then 0 in a 9-card grid, so about 1
  in 10 Corp grids lacks an ICE type. The draft set as a whole still has enough. It's kept for now, and has a comment in `generate.js` where the numbers are scaled. Look at it again after playtesting. Rounding to
  the nearest number worked for all 60 grid draft sets tried: every Corp grid had all three ICE types and at least 2 economy
  cards, and the console rule above wasn't needed. But the grids were more alike, and whether small collections need more prints
  wasn't tested.
- **Very large PDFs work on a phone.** All card images stay in memory until the PDF is finished. Tried on the same phone with the largest
  draft set, 1,200 cards for 10 players: the PDF has 134 pages and opens fine. So it isn't split into parts. If that ever fails on another
  phone, the idea was parts such as "Part 1 of 4", each made and saved before the next one starts.
- **Tags aren't balanced.** Cards that need a tagged Runner can turn up without enough cards that give tags. The roles for it exist, see
  "The card file", but the older cards need them too, and the draft set needs minimums.
