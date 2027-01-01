# Glossary

One word per thing, in the app's text, the code, the docs and commit messages. Before naming something new, check here, and
add it. If a word already has a meaning here, pick another one.

## The app

| Term | Means | Not |
|---|---|---|
| **Tabs** | Cards, Decks, Stats and Draft: at the bottom of small screens, in the top bar on wide ones | modes |
| **Top bar** | The bar at the top of every page, with the print queue, the lock and the options menu | header |
| **Options menu** | The ⋯ menu in the top bar | |
| **Welcome screen** | The first page of a new collection: add your collection, skip setup or restore a backup | onboarding |
| **Setup** | The page where you tick the products you own, on the first run | wizard |
| **Dialog** | A box over the page that you open and close yourself, such as a card's details or the print list | popup, modal |
| **Popup** | A message over the page that stays until it's used, closed or solved, such as the one for a failed save | |

## Cards and products

| Term | Means | Not |
|---|---|---|
| **Card** | A title, whatever its printings: Hedge Fund | |
| **Printing** | One card in one set, with its own code and number | version |
| **Set** | Cards released together as one product, such as System Gateway. On its own, the word always means this, never a draft set | |
| **Product** | A set as something you buy and own boxes of, on *Add by set* and in setup | |
| **Cycle** | Sets that belong together and share a symbol, such as Borealis | |
| **Publisher** | Null Signal (which includes NISEI) or FFG. System Core 2019 and Salvaged Memories count as FFG: NISEI released them with FFG's own cards. The buttons that choose one say NSG and FFG | |

In the code, `pack` (`DB.packs`, `pack_code`) is NetrunnerDB's word for a set. In `static/draft/`, a pack is always a draft
pack.

## Collection

| Term | Means | Not |
|---|---|---|
| **Collection** | Everything you own | |
| **Cards** | The page that lists your collection | Collection list |
| **Owned** | Copies you have, including those in built decks | |
| **Built deck** | A deck marked as built: its cards are physically in it | |
| **Import deck** | The page to add a deck that exists already: paste it, or find it on NetrunnerDB | add deck |
| **Create from scratch** | Start an empty deck and add cards by name | build from scratch: building is for physical decks |
| **Free** | Owned copies that aren't in a built deck | available |
| **Print queue** | Cards in a PDF but not yet marked printed. Not owned yet | |

## Draft

| Term | Means | Not |
|---|---|---|
| **Draft** | Players picking cards, from the first pick to the last | |
| **Draft set** | All the packs or grids made for one draft. Always both words | set, cube |
| **Pack** | Cards that are opened together and passed around. Not a starter pack, which always has both words | booster |
| **Grid** | 9 cards laid out 3×3, to pick rows and columns from | |
| **Normal packs**, **grid draft** | The two draft types | |
| **Round**, **seat** | Which pack a player opens, and which player opens it | |
| **Online draft** | A draft where each player picks on their own device. See `draft-service-spec.md` | remote draft |
| **Table** | The players of an online draft with normal packs, in the order of their seats. The pick screen lists who has packs waiting | |
| **Draft service** | The small server that holds the packs or grids of an online draft and passes on the picks | backend |
| **Draft code** | The 8 letters and digits that let players join an online draft. Not the seed | room, game ID |
| **Draft link** | The app's address with a draft code in it, which opens *Join an online draft* | invite |
| **Leave draft** | Forget an online draft on this device. It goes on for the others, and the code leads back to it. Not *End draft*, with which the host deletes it for everyone, or *Close draft*, which removes a finished one from this device | |
| **Saved draft** | The result of a finished draft, kept with the collection until you delete it, see `saved-drafts-spec.md` | history, past draft |
| **Host** | The player who started an online draft, or the one who took over from them | owner |
| **Host panel** | The host's controls in an online draft: start, close or open it to new players, remove a player or an empty seat, random picks, end | host settings |
| **Closed to new players** | An online draft that nobody new can join, even with its code. Players with a seat can come back | locked |
| **Away** | A player in an online draft who has been disconnected for 5 minutes, or has let a pack or their turn wait that long | offline, inactive |
| **Random picks** | The service picks for a player who was away. The host turns them on | bot, autopick |
| **Continue picking** | The button that ends random picks for the player who taps it | resume, take over |
| **Device ID** | Random text by which the draft service knows a device again. Secret, one per device, not in backups | seat key, collection ID, password |
| **Draft key** | Random text the app makes for each online draft, which its draft code is made from. Never shown | host key |
| **Gate** | The part of the draft service that counts new drafts and refuses too many | |
| **Pool** | The cards one player has: their starter pack and what they picked | |
| **Print list** | The cards of a draft set to print, with checkboxes for what to include. Not the print queue, which holds cards already in a PDF | |
| **Planned print list** | The cards that make packs possible when a collection falls short, worked out before the packs are made. The print list comes from the packs themselves | |
| **Pull list** | The cards of a draft set, or the ones both players drafted, in the order to take them out of the collection | |
| **Pack label** | The short name of a pack in a draft set: C1 for Corp, A1 for agendas, R1 for Runner, S1 for a starter pack | |
| **Seed** | The text the random choices start from, such as `2af3d47k` | draft set number |
| **Draft settings** | The rules for making a draft set. `config` in the code | |
| **Customize your draft** | The part of the form with every choice but the draft type and players. Closed at first | options, advanced settings |
| **Card file** | `static/draft/cards.json`: our reviewed facts about each card, such as its roles and copy limit | |
| **Slot** | A place in a pack for one type of card. Every card has one slot. Economy is a role, not a slot | |
| **Slot settings** | The page where you change how many slots of each kind a pack has | |
| **Flex slot** | A slot that takes any of several card types | |
| **Without slots** | Corp and Runner packs of random cards. The option on the form is called *Slots* | |
| **Full set** | As many copies of a card as a deck can hold, usually 3. Not a set, which is a product | playset |
| **Singleton** | Packs with at most 1 copy of each card, and none of those in the starter pack. With *Curated cards*, that's 1 of each curated card, otherwise 1 of any available card | highlander |
| **Role** | What a card does in a deck, such as economy or killer | tag |
| **Gives tags**, **uses tags** | Two roles of Corp cards: those that give the Runner tags, and those that need a tagged Runner or are better with one | BAG |
| **Starter pack** | The cards every player starts with, before the first pick: 2 Hedge Fund, 2 Spin Doctor and 2 Sure Gamble, unless you change it. Not opened or passed, and not a starter deck, which is a product | staples |
| **Power card** | A very strong card. At most one per pack | bomb |
| **Playable card** | Any other reviewed card | |
| **Heavy agenda** | An agenda that needs 5 or more advancements | |
| **Use cards I don't own** | The option to make packs from any card the copy limits allow, whatever you own | ideal packs, ignore collection limits |
| **Quick check**, **longer check** | The two checks that run when you save draft settings | trial run |
| **Copy limit** | The most copies of a card that the packs of a draft set can have, for up to 6 players. Larger tables scale it up | rarity |
| **Curated cards** | The cards with a copy limit above 0, picked to suit a draft. The option with this name applies the copy limits, and its gear opens the page where you change them. Without it, any card but FFG cards can be in the packs | card pool, cards used, selected cards |

## Not consistent yet

- The set filter on *Cards* ("Any set") lists cycles, while *Add by set* and *Set completion* list sets.
- The Python generator says "set" for a draft set and "tags" for roles.
