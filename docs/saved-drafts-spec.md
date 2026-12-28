# Spec: Saved drafts

Status: built, before online drafts are published (see [their spec](draft-service-spec.md)) · 2026-12-28

## Goal

Keep the result of a draft, so you can look it up later: what was drafted, and when. Delete it when you don't need it any more.

Without saving, the app has one finished draft at a time on this device, plus one online draft. A new one replaces it.

## What you can do

- **Save draft**, a button on the *Draft finished* screen. For drafts on one device and online drafts, whatever their type. Nothing is saved by itself.
  Saving the same draft twice doesn't make a second copy: a saved draft with the same players and cards is the same draft. The button then says *Draft saved*.
  A saved draft is a copy of its own, so nothing done to the finished one changes it. Once it's saved, the finished screen says so, and *Close draft*
  closes an online draft without a question. If it isn't saved, the question says that its cards are deleted.
- **Saved drafts**, a page of its own (`#draft/saved`), newest first: date, draft type and players. Once there is one, the form, the draft set and the
  *Draft finished* screen link to it.
- **Open one:** the same card lists as on the *Draft finished* screen, with *Copy list*, the pull list and the print list of the drafted cards.
- **Delete** one, after a question.

## What is saved

- the date you saved it, the draft type, the players' names, and which player you were in an online draft
- the pools this device knows: both in a grid draft, and only your own in an online draft with normal packs

That's a few kilobytes. The packs and the order of the picks aren't saved, so a saved draft can't be drafted again.

## Backups

Saved drafts are part of the collection, in an optional field of their own. So:

- Backups include them, and saving or deleting one counts as a change for the backup reminder.
- Restoring a backup replaces them, like the rest of the collection. The question before restoring says so if there are any.
- A backup without them restores as before. An older app drops them from a newer backup, and restores the rest.
- A backup can come from anyone, so they're checked field by field when read, with limits for lengths and numbers (`readSaved` in `static/draft/saved.js`).
  A broken one isn't shown, and the others are. Those this version can't read stay in the collection, as they may be from a newer version. Names are always shown as plain text.
- The lock doesn't cover them, because they don't change what you own.

**Online drafts:** a running or finished online draft stays out of backups, as decided. Only what you save goes in: names and pools, never the
device ID, draft key or draft code. The other players' names are then in your backup file.

## Tests

- Save, open and delete, for both kinds of places to play, and saving the same draft twice
- Old backup in the new app, new backup in an old app, and backups with broken saved drafts
- Cards that the device's card data doesn't have

These are in `tests/draft/saved.js`, except for backups in an old app and the question before restoring, which were tried by hand.

## Older versions of the app

After an update, another tab can still run the version from before saved drafts, and that version leaves them out when it saves. A tab with this version
then puts them back. If only the old tab is open at that moment, they're lost, so reload every tab after that update.

## Limits

At most 100 saved drafts, because the collection is stored as a whole on every change. With 100, *Save draft* says to delete one first. Nothing is ever
deleted by itself.

## Not decided yet

Whether a saved draft can have a note, such as who won
