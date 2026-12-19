# Review of the draft generator plan

A review of [draft-generator-spec.md](draft-generator-spec.md) against the code here and the Python generator, written
2026-12-19. We go through the items one by one. When one is settled, its decision goes into the plan and its status here
becomes **done**.

Line numbers such as `:281` are for the plan at commit 536bc40. Tests ran on a copy of the Python generator. Nothing was
tested on a phone or in JavaScript.

| # | Item | Status |
|---|---|---|
| 1 | A grid draft can fail for a System Gateway-only collection | done |
| 2 | There's no result for "ran out of tries" | done |
| 3 | Planning prints is slower than stated, and new users hit it first | done |
| 4 | The print queue can't be reached from the Draft page | done |
| 5 | It's unclear which copies count when listing prints | done |
| 6 | Merging changes is ambiguous | done |
| 7 | The example of settings that fail is wrong | done |
| 8 | Step 1 is already done | done |
| 9 | The rounding rule never applies | done |
| 10 | Tier of an excluded or untagged card you allow | done |
| 11 | Optional prints aren't mentioned | done |
| 12 | Tests with changed settings are gone | done |
| 13 | What the quick check counts | done |
| 14 | Request and output details are missing | done |
| 15 | A card missing from the device's card data | done |
| 16 | The pull list with several printings | done |
| 17 | Python's random numbers don't need copying | done |
| 18 | Step 2 builds more than it needs | done |
| 19 | Glossary gaps | done |

## Fix before implementing

### 1. A grid draft can fail for a System Gateway-only collection

**Where:** `:281-287`

**Problem.** With the default settings, Python stops after about 23 seconds with "no valid corp packs exist even with
unlimited prints", with the staple fallback on or off. That's wrong: with 16 planning tries instead of 4 it found a list of
185 prints. The cards could be chosen each time, but dealing them into Corp grids failed. Under this plan the app would blame
the settings. The other 20 grid requests tried (4 more collections with the fallback on and off, and 12 random parts of
NSG+NISEI ×1) worked.

**Fix.** If planning fails, use the missing cards from an *Ignore collection limits* draft set as the print list. Add this
collection to the tests.

**Status:** done, and **changed by item 25**: the example was partly wrong, and the button is gone. Accepted, with a **Look for a shorter list** button added that continues planning with up to 16 tries. In a
test, the list from *Ignore collection limits* had 304–315 cards (10 seeds) against 185 with 16 tries, and all 15 draft sets
made after adding the listed cards worked. Now in the plan under "Making a draft set" and "Testing".

### 2. There's no result for "ran out of tries"

**Where:** `:281-287`

**Problem.** Python can also give up on a seed and say "Try another seed" (`generate.py:578`, `:808`). The plan only has "the
settings can't make this", which a failed search doesn't prove. It also promises to say which rule failed, but a failed deal
only reports "dealing the runner packs". `CONFIG_PLAN.md` step 6 covered that.

**Fix.** Add a fourth result, "No packs found, try again". Have the dealing step report which rules were still broken.

**Status:** done. Accepted: "No packs found" with **Try again** is its own result, built in step 3. "The settings can't make
this" is shown only when counting proves it. That result and naming the broken rules come in step 4, because they only matter
once settings can be changed. Now in the plan under "Making a draft set" and "Steps".

### 3. Planning prints is slower than stated, and new users hit it first

**Where:** `:393`

**Problem.** The plan says 2 and 5 seconds for two draft sets that needed prints. Measured on the PC: 3.8 seconds for
NSG+NISEI ×1 at 6 players and 20 for System Gateway only at 2. The Draft page opens without setup, so the collection can be
empty:

| Empty collection | Time | Cards to print |
|---|---|---|
| Grid draft | 13 s | 354 |
| 6 players | 16 s | 720 |
| 10 players | 28 s | 1,200 |

**Fix.** Correct the numbers. For an empty collection, skip planning and offer setup or *Ignore collection limits*.

**Status:** done, with a broader solution. The app counts what's missing before anything is generated. If at least three
quarters of the draft set would have to be printed, *Ignore collection limits* is on by default, which also covers an empty
collection. The size of the collection was considered as the measure and dropped, because what's enough depends on the number
of players. The times are corrected. Now in the plan under "Making a draft set", "Steps" and "Risks".

### 4. The print queue can't be reached from the Draft page

**Where:** `:286`, `:289`

**Problem.** `app.css:72` hides the print queue and the lock on the Draft page, but the PDF message says to use "the printer
button at the top". A locked collection also refuses "Printed: add to collection". PDF progress is only drawn on the two
existing print pages (`pdfKey()`, `app.js:1275`).

**Fix.** Decide where PDF progress and "Printed" appear on the Draft page, and what a locked collection shows.

**Status:** done, by making Draft a normal tab instead of a separate part of the app. The four tabs are at the bottom on phones
and tablets, and the printer button and lock are on every page. The top bar scrolls away on small screens, so a failed save gets
a popup. A mock-up showed two menus that need a fix. Now in the plan under "The tabs and the top bar", as step 1.

### 5. It's unclear which copies count when listing prints

**Where:** `:269-289`

**Problem.** Two cases are open:
- With built decks left out, does *Ignore collection limits* list cards you own but have in a deck?
- Do queued cards get requested again? Decks already avoid that (`planDeck()`).

**Fix.** Show "in a built deck" separately from "to print", and subtract queued copies from new print lists.

**Status:** done, with a simpler flow. The app always makes packs, also when the collection falls short: it plans the missing
cards and makes the packs as if you had them. Tested with 7 collection and draft combinations and 10 seeds each: all 70 draft
sets were valid and needed exactly the planned cards. The print list is shown with the packs and has checkboxes: not owned, in
built decks, free cards (to print everything) and already in the print queue. They never change the packs. **Use cards in built
decks** stays a choice beforehand, because it does change them, but isn't shown with *Ignore collection limits*. The separate
"collection falls short" result is gone. Now in the plan under "Making a draft set".

### 6. Merging changes is ambiguous

**Where:** `:209-210`

**Problem.**
- Changing only the flex slot's count replaces the whole item and loses `accepts`.
- A console maximum of 0 could mean "no consoles" or "no limit". `CONFIG_PLAN.md` used `null` for no maximum.

**Fix.** Merge items field by field, use `null` for no limit, and let 0 remove only slots and minimums.

**Status:** done. Only the changed values of an item are replaced, 0 simply means 0, and no maximum is `null`. While discussing
it, we found that rounding down removes the "at least 1 of each ICE type" rule from 9-card grids. That stays as it is for now, so
the packs can be compared with Python's, and is listed under "Risks" to look at after playtesting.

## Wrong or outdated claims

### 7. The example of settings that fail is wrong

**Where:** `:329-331`

**Problem.** 3 breaker slots and 1 program slot worked at 6 and 10 players for all 5 seeds with the normal 12 tries. With the
trial run's 2 tries, 1 of 3 seeds failed at 6 players and 2 of 3 at 10. So the trial run would warn about settings that work.
The example with 4 copies per staple is correct.

**Fix.** Remove the example, and retry with 12 tries before warning.

**Status:** done. The example is gone, and checking settings works differently. Save runs a quick check, and if that fails, a
longer one with 12 tries starts by itself. The settings can't be changed meanwhile, but you can stop the check to keep editing,
or proceed anyway. Until then, drafts use the previous settings. Now in the plan under "Checking settings".

### 8. Step 1 is already done

**Where:** `:375`

**Problem.** The grid draft was committed in e87c2bb.

**Fix.** Remove the step and renumber, including "step 2" in the [glossary](glossary.md).

**Status:** done. Step 1 is now the change to the tabs from item 4, so the other steps keep their numbers.

### 9. The rounding rule never applies

**Where:** `:258`

**Problem.** Packs of 15 or 9 cards never give an exact half for 1–10 packs per player.

**Fix.** Drop the rule, or keep it as a note for other pack sizes.

**Status:** done. The rule is gone, with a note about other pack sizes under "Not in this plan".

## Lost from CONFIG_PLAN.md

### 10. Tier of an excluded or untagged card you allow

**Where:** `:218`

**Problem.** The old plan made such a card playable. Without that, its tier is undefined for the power card rule.

**Fix.** Add it back.

**Status:** done, by going back to what `CONFIG_PLAN.md` had settled: the copy limit is a card's only setting. The card file has no
excluded or untagged cards. Each card is playable or power, a limit of 0 means it isn't used, and cards that aren't in the file,
such as Vantage Point for now, can't be used. The copy counts of both sources are kept. Superdeep Borehole is a power card at 0.

Comparing both plans in full showed more decisions that had been dropped without saying so. Put back: resetting a single setting,
"Limit 3, you own 1", the minus button that stops at 1 for ICE and breaker slots, example packs after a check, the full search for
the likely cause, and economy counting for any card type. Left out on purpose: snapshots, filling in "Was 3" (the default limit is
shown instead), a separate warning before making a draft set, and checking settings again after an app update. Items 12 and 13
cover the rest.

### 11. Optional prints aren't mentioned

**Where:** `:285`

**Problem.** Python also suggests prints for more variety and better staples. The plan neither includes nor drops them.

**Fix.** Leave them out of the first version, and say so.

**Status:** done. Left out of the first version, and listed in the plan under "Possible later improvements".

### 12. Tests with changed settings are gone

**Where:** `:364-368`

**Problem.** The Python checker has the default numbers written in, so it can't check changed settings. The old plan's tests
for custom settings, renamed cards and reprints are also gone.

**Fix.** When settings can be changed, have the checker read them, and bring those tests back.

**Status:** done. The checker gets the settings as an input from step 4, and the old plan's tests are back, except those for
snapshots and `build_cards.py`. Now in the plan under "Testing".

### 13. What the quick check counts

**Where:** `:333`

**Problem.** The old list included agenda points, heavy agendas, faction limits and staples that overflow their slot. This
check can block saving, so what it counts matters.

**Fix.** Copy the list back.

**Status:** done. The old list is back, with the checks for staples and enough cards in step 4 and the others in step 5. Now in
the plan under "Checking settings".

## Decisions an implementer would have to guess

### 14. Request and output details are missing

**Where:** `:263-301`

**Problem.**
- The default number of players is given as "2–10", which is a range.
- The range of draft set numbers isn't given.
- The generator's output format isn't defined, including whether it uses codes or titles.
- It doesn't say what happens to a draft in progress when you make a new draft set.

**Fix.** Decide each one.

**Status:** done. Draft type and players start at a grid draft and 2, then remember the last choice. The draft set number became a
seed of any text, random by default. The result names cards by code. There's one draft at a time, as now. **Draft again** reuses the
last draft set; saving several is a later improvement. Now in the plan under "Making a draft set".

### 15. A card missing from the device's card data

**Where:** `:72-73`

**Problem.** The plan covers this for settings, but not for `cards.json`.

**Fix.** Skip the card, with a warning.

**Status:** done. The app refreshes the card data after an app update. A card that's still unknown is left out, with a note and a
**Refresh card data** button, instead of the error `CONFIG_PLAN.md` had. A development test checks the card file against
NetrunnerDB. Now in the plan under "The card file" and "Testing".

### 16. The pull list with several printings

**Where:** `:293-295`

**Problem.** "Going through the collection once" fails when copies are spread over sets. With NSG+NISEI ×1 at 5 players, 4
titles need this, including Hedge Fund (6 copies, at most 3 from one printing).

**Fix.** Give each printing its own line with its own packs, and mark copies that still need printing.

**Status:** done, simpler than proposed: a card keeps one line, which names every set you own it from, with the card numbers. You
pick which copies to take. Now in the plan under "Making a draft set".

## Simpler options

### 17. Python's random numbers don't need copying

**Where:** `:355-356`

**Problem.** Copying them means rebuilding Python's text seeding and its generator in JavaScript, just for tests.

**Fix.** Put the small `random.js` algorithm into the Python comparison script instead. Tried with a simple generator: 30
draft sets, all valid and all different. The tests then cover the real `random.js`, and seeds match Python. Either way, the
generator needs a function that makes a random source from a text seed, because Python starts a new one per part and try.

**Status:** done. Accepted as proposed. Now in the plan under "Testing" and "Files".

### 18. Step 2 builds more than it needs

**Where:** `:51`, `:376`

**Problem.** Step 2 includes merging and checking changes, but nothing can be changed until step 4.

**Fix.** Use fixed defaults in step 2 and move the loader to step 4. Make `standard_pack_size` fixed too, because the loader
requires 15 anyway (`:240`).

**Status:** done. The loader and its tests move to step 4; steps 2 and 3 use only the default settings. `standard_pack_size` stays a
setting, as `CONFIG_PLAN.md` decided, and the slots have to add up to it.

### 19. Glossary gaps

**Where:** the whole plan, and [glossary.md](glossary.md)

**Problem.** "Staple fallback", "power card", "flex slot", "heavy agenda" and "trial run" are used but not defined. Step 2
also leaves out renaming `grid-set.json`, which the glossary expects.

**Fix.** Define the terms that stay in the plan, and add the file to step 2.

**Status:** done. The terms are in the glossary, and step 2 renames the test file to `grid-draft-set.json`.

## Final read

After the 19 items, the whole plan was read once more. Settled then:
- **The Draft tab has four screens**, and **New draft set** deletes the existing one after asking. Keeping several is a later
  improvement. The Draft settings page opens from the form.
- **Settings from a backup** are used right away, marked as not checked.
- **The quick check stops at the first size that fails**, and the longer check starts there. Otherwise it would take about 45 seconds
  when no size works.
- **Loading Python's draft files** is removed in step 3.
- *Ignore collection limits* uses cards with a limit above 0, the pull list marks copies to print, and the check of settings by
  counting is called the settings count.

- **Limits changed in Draft settings have no `reason`.** `CONFIG_PLAN.md` had it mainly for "Was 3", and the app shows "Default: 3"
  instead. The card file keeps its reasons.

## Second review

**In progress: items 26–38 are open.**

A second full review on 2026-12-20 found 19 more points. "Before step" is the step of the plan that needs the answer.

| # | Item | Before step | Status |
|---|---|---|---|
| 20 | The print list can't be reached after the draft | 1 | done |
| 21 | Draft without setup, and failed saves while picking | 1 | done |
| 22 | Player names, who picks first and where you play have no screen | 3 | done |
| 23 | How a draft set is stored, and what a second tab does | 3 | done |
| 24 | Random numbers need an exact recipe | 2 | done |
| 25 | Planning prints: wrong System Gateway example, and whether **Look for a shorter list** is needed | 3 | done |
| 26 | JavaScript reorders objects that have card codes as keys | 2 | open |
| 27 | The comparison tests need fixed card data and owned copies | 2 | open |
| 28 | Step 2 renames `readSet()`, which step 3 removes | 2 | open |
| 29 | Features missing from the list of step 3 | 3 | open |
| 30 | Where **Add your cards** leads | 3 | open |
| 31 | Refresh card data only when the card file has an unknown card | 3 | open |
| 32 | When the form and the draft set screen redraw, without losing typed text | 3 | open |
| 33 | Which choices are remembered | 3 | open |
| 34 | The check on Save can't report each draft type separately, because it stops at the first failure | 4 | open |
| 35 | Five cards have an `anrsealed` count of 0, so they should start at 1 | 4 | open |
| 36 | Print tie-breaks also use the copy limit, not only `stimhack` | 2 | open |
| 37 | Old editor ideas dropped without saying so | 5 | open |
| 38 | Very large PDFs may fail on a phone (not tested) | 3 | open |

**20. Print list after the draft.** Done. The finished screen has it too, for only the drafted cards or the whole draft set. Now in
the plan under "Making a draft set".

**21. Setup and failed saves.** Done. Draft works without setup, because drafts can be made by printing everything. A failed
save doesn't stop a draft: you can keep picking, the popup warns you, and the next save that works includes every pick. Now in the
plan under "The tabs and the top bar".

**22. Names, first pick and where you play.** Done. The draft set screen gets the choice between **On this device** and **In person**, so a grid
draft can also be played with real cards. Normal packs show it too, with **On this device** disabled. Names and who picks first are on
that screen too, and **Draft again** now leads there instead of straight to picking. Now in the plan under "Making a draft set".

**23. Storage.** Done. The draft set, names and picks are one record, with an ID and date, so a list of several can come later. Now in
the plan under "Making a draft set".

**24. Random numbers.** Done. sfc32 in `random.js` and in the Python script, with fixed rules for picking and shuffling, and a small
test. The comparison with Python is dropped at the first intentional change to the pack rules, and each file will say so in a
comment. Now in the plan under "Testing".

**25. Planning prints.** Item 1 above is partly wrong: with the staple fallback off, planning works for System Gateway only (185
prints, 10 of 10 draft sets valid). It fails with 4 tries only with the fallback on. With up to 16 tries that gave a list of 187.

Done. Planning continues by itself until a try works, up to 16, so the button is gone. The *Ignore collection limits* list is only the
last resort. The staple fallback tip is left out if only its own planning fails. How long 16 tries take wasn't measured. Now in the
plan under "Making a draft set" and "Testing".

### Open items

The fixes below are suggestions, not decisions.

**26. Card order in JavaScript.** Objects with card codes as keys are ordered by number, not in the order they were filled, which
would change the packs. *Suggested:* use `Map` or lists wherever order matters. Where Python sorts titles, use the card file's order.
Slot names are still sorted by name before dealing.

**27. Fixed data for the comparison tests.** The expected packs depend on card facts and owned copies, which change over time.
*Suggested:* put both in the test file, from the sample collections only.

**28. Rename in step 2.** Step 2 renames `readSet()` to `readDraftSet()`, and step 3 removes loading draft files. The tests need
another way to get their cards then, and the stats in `set.js` stay. *Suggested:* decide what is renamed, kept and removed.

**29. Missing from step 3's list:** the long list when planning fails, progress and cancelling, the note about left-out cards, the
staple fallback tip, and **Add your cards**. *Suggested:* add them.

**30. Where Add your cards leads.** Once setup is done, `#welcome` redirects to the collection, so the button can't always open setup.
Marking prints as printed also counts as having done setup, so setup is never offered after that. *Suggested:* open setup before
it's done, and adding by set after.

**31. Refreshing card data.** The plan refreshes after every app update, but the page doesn't know the app's `VERSION`. *Suggested:*
refresh only when the card file has a card the device doesn't know.

**32. Redrawing.** The form and the draft set screen depend on the collection, the print queue and the PDF progress. *Suggested:* say
when they redraw, without losing typed text.

**33. Remembered choices.** Only the draft type, the players and where you play are said to be remembered. *Suggested:* decide for
the others, and which value applies to *Use cards in built decks* while it's hidden.

**34. Check on Save per draft type.** The check stops at the first size that fails, so it can't say "works for normal packs, not for
grids", as the plan promises. *Suggested:* check each type separately, and skip a type that counting already ruled out.

**35. Cards with an `anrsealed` count of 0:** Storgotic Resonator, Direct Access, Jeitinho, The Nihilist and Whistleblower. Turned on,
they would start at 0. *Suggested:* start at 1 if the count is 0 or missing.

**36. Ties when choosing prints.** The plan says `stimhack` breaks them, but Python also uses the copy limit. *Suggested:* correct the
plan.

**37. Dropped without saying so:** the editor ideas (pack builder, sliders, live odds, dragging to reorder), opening the settings to
everyone later, "Check now", and "works at some sizes". *Suggested:* decide for each, and list them.

**38. Very large PDFs.** 1,200 cards are about 134 pages, which may be too much for a phone. Not tested. *Suggested:* try it in step 3.
