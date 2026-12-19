# Glossary

One word per thing, in the app's text, the code, the docs and commit messages. Before naming something new, check here, and
add it. If a word already has a meaning here, pick another one.

## Cards and products

| Term | Means | Not |
|---|---|---|
| **Card** | A title, whatever its printings: Hedge Fund | |
| **Printing** | One card in one set, with its own code and number | version |
| **Set** | Cards released together as one product, such as System Gateway. On its own, the word always means this, never a draft set | |
| **Product** | A set as something you buy and own boxes of, on *Add by set* and in setup | |
| **Cycle** | Sets that belong together and share a symbol, such as Borealis | |
| **Publisher** | Null Signal (which includes NISEI) or FFG | |

In the code, `pack` (`DB.packs`, `pack_code`) is NetrunnerDB's word for a set. In `static/draft/`, a pack is always a draft
pack.

## Collection

| Term | Means | Not |
|---|---|---|
| **Collection** | Everything you own, and the part of the app with Cards, Decks and Stats | |
| **Cards** | The page that lists your collection | Collection list |
| **Owned** | Copies you have, including those in built decks | |
| **Built deck** | A deck marked as built: its cards are physically in it | |
| **Free** | Owned copies that aren't in a built deck | available |
| **Print queue** | Cards in a PDF but not yet marked printed. Not owned yet | |

## Draft

| Term | Means | Not |
|---|---|---|
| **Draft** | Players picking cards, from the first pick to the last | |
| **Draft set** | All the packs or grids made for one draft. Always both words | set, cube |
| **Pack** | Cards that are opened together and passed around | booster |
| **Grid** | 9 cards laid out 3×3, to pick rows and columns from | |
| **Normal packs**, **grid draft** | The two draft types | |
| **Round**, **seat** | Which pack a player opens, and which player opens it | |
| **Pool** | The cards one player has picked | |
| **Pull list** | The cards of a draft set, in the order to take them out of the collection | |
| **Draft set number** | The number the random choices start from. `seed` in the code | set number |
| **Draft settings** | The rules for making a draft set. `config` in the code | |
| **Slot** | A place in a pack for one type of card | |
| **Role** | What a card does in a deck, such as economy or killer | tag |
| **Staple** | A basic economy card that every draft set has a fixed number of | |
| **Copy limit** | How many copies of a card a draft set may hold at a 6-player table | |

## Not consistent yet

- The set filter on *Cards* ("Any set") lists cycles, while *Add by set* and *Set completion* list sets.
- `static/draft/set.js`, `readSet()` and `tests/draft/grid-set.json` are about draft sets. They are renamed in step 2 of the
  [draft generator plan](draft-generator-spec.md).
- The Python generator says "set" for a draft set and "tags" for roles.
