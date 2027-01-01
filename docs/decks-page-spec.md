# Decks page

Status: built on 2027-01-01.

## Why

The Decks page mixed three jobs. *Can I build this?*, with its large text box, came before your own decks. Built and
unbuilt decks were in one list. *New empty deck* sat beside *Check*, which it had nothing to do with.

## Goals

- The Decks page is about your decks, and they come first.
- Each job has its own page: importing a deck, and creating one.
- Someone new sees that they can start a deck from scratch as easily as import one.
- Checking a list without saving it stays possible. It may take one more tap.

Not goals: changing a saved deck's page, printing, how free cards are counted, or how decks show their status. Sorting,
filtering and searching your decks aren't part of this.

## The pages

### Decks (`#decks`)

- No tabs and no text box. The heading *Your decks*, and right after it three buttons: **Import deck**, **Create from
  scratch** and **Print cards**, which opens *Print cards for several decks*. On a phone, *Print cards* is beside the heading
  and the other two share the row below.
- Without decks, the page is part of getting started: two large buttons in the middle, and *No decks yet.* below them.
  - **Import deck**: Paste a deck, or find one on NetrunnerDB you can build
  - **Create from scratch**: Start empty and add cards by name
- Two groups: **Built**, with the number of decks and of cards they hold, and **Not built**, with the number of decks. A
  group without decks isn't shown. Within a group, decks keep the order they have now.
- The deck cards stay as they are, pills included: *Built*, *Conflict*, *Buildable*, *N in other decks*, *N printing*,
  *N to print*.

### Import deck (`#import` and `#find`)

A *← Decks* link, the heading *Import deck*, and two tabs. **Import deck** opens the tab used last on this device, at first
*Paste a deck*.

- **Paste a deck** (`#import`): the text *Paste a deck list or a NetrunnerDB deck link. You'll see if you can build it
  before you save it.*, a text box with an example link and an example list, and the button **Can I build this?**.
  Errors show under the button.
- **Find on NetrunnerDB** (`#find`): the search with all its filters, at the address it had. A deck's name opens the deck in
  the app without saving it (`#find/<its number on NetrunnerDB>`): all its cards, what it takes to build it, a link to it on
  NetrunnerDB and **Save to my decks**. *Save as deck* in the results still saves it at once.
  Going back leads to the same place in the results.

### The result (`#import/result`)

- *← Edit the list* leads back to the list as it was pasted. The browser's Back button does the same.
- The deck's name, its identity, the number of cards and *not saved*, then the status message of a deck's page, such as *To build: take
  4 from Tāo control and print 3.*
- **Save to my decks** saves it and opens its page. **Close without saving** forgets the list and returns to Decks.
- The cards that aren't free, and the lines that weren't recognised. With any of those, the status never says just *Ready to
  build*. The same goes for a published deck with cards that the app doesn't know.
- Opened without a checked list, for example after a reload, it leads to *Paste a deck*.

### Create from scratch

- Opens the page of a new deck without a name, ready for cards.
- The deck is saved when it gets its first card, or a name or notes that aren't just spaces. Until then the page says *Not
  saved yet: add a card or a name.*, leaves out the status message and the buttons for building, printing and deleting,
  and leaving it leaves nothing behind.

## Approaches considered

1. **A box that opens on the Decks page**, above your decks. Fewest changes, but two jobs stay on one screen, which was
   confusing in the mockup.
2. **One *Add a deck* button to a page with everything.** The cleanest Decks page, but starting from scratch was hidden
   behind importing.
3. **Separate pages with two buttons (chosen).** One job per page, and both ways to start are visible. It costs one more tap
   to check a list or to browse NetrunnerDB, which remembering the last tab partly makes up for.

Bars instead of pills for the status of a deck were tried in the mockup and left out for now.
