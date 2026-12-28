# Spec: Saved drafts

Status: planned, not started. To be built after online drafts are released, see [their spec](draft-service-spec.md) · 2026-12-28

## Goal

Keep the result of a draft, so you can look it up later: what was drafted, and when. Delete it when you don't need it any more.

Today the app has one finished draft at a time on this device, plus one online draft. A new one replaces it.

## What you can do

- **Save draft**, a button on the *Draft finished* screen. For drafts on one device and online drafts, whatever their type. Nothing is saved by itself.
  Saving the same draft twice doesn't make a second copy.
- **Saved drafts**, a list on the Draft page, newest first: date, draft type and players.
- **Open one:** the same card lists as on the *Draft finished* screen, with *Copy list*, the pull list and the print list of the drafted cards.
- **Delete** one, after a question.

## What is saved

- the date, the draft type, the players' names, and which player you were in an online draft
- the pools this device knows: both in a grid draft, and only your own in an online draft with normal packs

That's a few kilobytes. The packs and the order of the picks aren't saved, so a saved draft can't be drafted again.

## Backups

Saved drafts are part of the collection, in an optional field of their own. So:

- Backups include them, and saving or deleting one counts as a change for the backup reminder.
- Restoring a backup replaces them, like the rest of the collection. The question before restoring says so if there are any.
- A backup without them restores as before. An older app drops them from a newer backup, and restores the rest.
- A backup can come from anyone, so they're checked field by field when read, with limits for lengths and numbers. Names are always shown as plain text.
- The lock doesn't cover them, because they don't change what you own.

**Online drafts:** a running or finished online draft stays out of backups, as decided. Only what you save goes in: names and pools, never the
device ID, draft key or draft code. The other players' names are then in your backup file.

## Tests

- Save, open and delete, for both kinds of places to play, and saving the same draft twice
- Old backup in the new app, new backup in an old app, and backups with broken saved drafts
- Cards that the device's card data doesn't have

## To decide when building

- How many can be saved. The collection is stored as a whole on every change, so there should be a limit, such as 100.
- Whether a saved draft can have a note, such as who won
