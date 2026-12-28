# Spec: Draft online with a small service

Status: design agreed, the service and the app's screens are built, for both kinds of drafts. The service is published, and the app's release comes next · 2026-12-28

## Goal

Players draft together, each on their own phone. One player makes the draft set in the app as today and shares a code. The others enter it, take a seat,
and draft until everyone has their pool.

The app is only static files, so something has to hold the packs or grids and pass on the picks: the **draft service**. It should
- run on a free plan that can't produce a bill,
- know nothing worth stealing, and have no access to anything else,
- lose no draft when it crashes or is updated,
- at worst be unavailable for a while, with the rest of the app still working.

The [draft generator's spec](draft-generator-spec.md) left out drafting normal packs in the app and remote drafting. This would add both.

**Two kinds of drafts, built one after the other:**
1. **Grid draft**, for 2 players. It comes first: the app already has its rules and its pick screen, and two phones are enough to try it. Codes, reconnecting and
   moving the host are then tested before the harder kind.
2. **Normal packs**, for 2–10 players: everyone opens a 15-card pack, picks a card and passes the rest.

Others can follow, see [Other kinds of drafts](#other-kinds-of-drafts).

**Not planned:** bots, pick timers, chat, accounts, a list of open drafts, spectators, and playing the games.

## The decisions in short

| Question | Decision | Why |
|---|---|---|
| Where does it run? | Cloudflare Workers, with one Durable Object per draft | It's the "keep it in memory, with a small backup on disk" idea, with the backup built in |
| What does it get? | The finished packs or grids, not the draft settings | The generator and the collection stay in the app, and the service needs no card data |
| Does the app need a key? | No | A key in a public web page isn't secret. Anyone may start a draft; limits do the protecting |
| Who may see a draft? | Whoever has its code. A seat then belongs to the device that took it | |
| What stops abuse? | Small fixed limits on everything, and a free plan that stops at its limits instead of billing | |
| When is a draft deleted? | Once every player has saved their pool, when the host ends it, or after 3 days without a pick | |

## Where it runs

A **Worker** is a script that Cloudflare runs for each request. A **Durable Object** is a small single-threaded object with its own memory and its own
storage. Every draft gets one, found by its code. Two players picking at once are handled one after the other, so there are no locks to get wrong.

**Crashes.** The memory of a Durable Object can disappear at any time, and routinely does: it's removed after about 10 seconds without activity, while
the players' connections stay open. So memory is only a cache:
- **Anything we can't afford to lose is on disk.** Every pick is written before anyone is told about it, and before the copy in memory changes.
- When the object starts again, it reads the draft back and goes on.
- A crash closes every connection without telling us. So when the object starts, a player with no connection and no saved time of losing it counts as
  gone from that moment, and that's saved. A phone that doesn't come back is then noticed like any other.
- A device that lost its connection reconnects by itself and gets the whole current state.

A crash therefore costs a few seconds, not the draft. The worst case is one pick that wasn't confirmed yet, which the device sends again.

**Alternatives considered:**

| Alternative | Why not |
|---|---|
| One ordinary server with everything in memory | The original idea, and it works. But each restart loses the drafts unless we write the saving ourselves, and the machine needs updates and watching |
| A Worker without Durable Objects | Workers share no memory: two players' requests can reach different copies |
| Devices connected directly to each other | No service for the packs, but one to connect the devices, and it often fails on mobile networks. If the host's phone sleeps, the draft stops |
| Sending a link after each pick | Nothing to host, but 720 links for 6 players |
| Draftmancer, with a file from the app | Ready-made and could keep our packs, but made for Magic. The fallback if this turns out to be too much |

## What a draft looks like

1. **The host** makes a draft set, chooses **Online** under *Where you play*, and presses **Start online draft**.
2. The app sends the packs or grids and gets a **draft code** such as `k7mf-2xqp`. It also shows a link with the code, to send to the others.
3. **Players** open the link or enter the code, type a name and get a free seat. Everyone sees who has joined.
4. When every seat is taken, the host starts the draft. If fewer players came than planned for normal packs, the host first removes the empty seats.
5. The players pick, see below.
6. At the end each device saves its pool, with the starter pack, and shows it as a list to copy. When every player's device has confirmed, the service deletes
   the draft. Until then it's kept for up to 3 days, unless the host ends it sooner.

**In a grid draft**, the rules are the ones the app has today on one device:
- The 2 players take turns, one at a time. There are 15 Corp grids, then 2 agenda packs, then 21 Runner grids.
- From a grid, the first player takes a row or column, the other takes one from what's left, and the rest is discarded.
- Each player holds one agenda pack, takes 2 agendas from it, and then they swap packs. They take turns here too.
- Who picks first alternates from grid to grid, and the agendas count as one. Seat 1 picks first in the first one, so the shuffled seats decide it.
- Everything is face up: both see the current grid or agenda pack, whose turn it is, and what both have picked. The grids still to come aren't sent,
  and neither is the other agenda pack until its turn.
- It's always 88 picks.

**With normal packs**, everyone picks at the same time:
- Everyone picks from the pack in front of them. A pack goes on as soon as its card is picked, so nobody waits for the whole table, and packs can
  queue up at a slow player.
- When all packs of a round are empty, the next round opens. There are always 8 rounds, however many play: 1–3 are Corp, 4 is agendas and 5–8 are Runner.
- **Passing** alternates every round, as is normal in booster drafts: to the left first, then to the right, and so on. Seat 2 is to the left of seat 1.
  So Corp goes left, right, left, the agendas right, and Runner left, right, left, right.

**Seats are shuffled** when the host starts the draft, so nobody chooses their neighbour or who picks first.

**From the start on, the players are fixed.** Nobody joins and nobody is removed. If someone drops out, random picks finish for them.

![The states of a draft: open or closed to new players, drafting, finished, deleted](images/draft-service-states.svg)

**When something goes wrong:**

| Situation | What happens |
|---|---|
| A phone sleeps, reloads or loses its connection | It reconnects with its device ID. The seat stays taken |
| Someone leaves for good after the start | Once they're [away](#away), the host can turn on random picks, so the others can finish |
| Someone leaves for good before the start | The host removes them. Someone else takes the seat, or the host removes the seat too |
| A phone is lost, or its browser data cleared, after the start | The device ID is gone with it, so that player can't come back. Random picks finish for them, and they don't get their pool |
| The host is away after the start | Another player [becomes the host](#a-new-host) |
| The host disappears before the start | The draft can't start and is deleted after 3 days. Someone else hosts a new one |
| The same message arrives twice | It counts once, see [Lost answers](#lost-answers) |
| Someone keeps taking seats before the start | The host ends the draft and starts another, which has a new code |
| Someone is connected but doesn't pick | They count as away once a pack or their turn has waited for them for 5 minutes. The host can then turn on random picks |
| Someone with random picks is back | They tap **Continue picking** and pick for themselves again |
| The same seat is open in two tabs or on two devices | The newer one gets the seat. The older one stops, and shows "Use it here" |
| Someone hasn't saved their pool after the last pick | It's kept for up to 3 days, also if random picks finished it for them, unless the host ends the draft |

### The host panel

Only the host sees it:

| Action | Does |
|---|---|
| **Start draft** | Only when every seat is taken. Shuffles the seats. Nobody can join any more |
| **Close to new players**, **Open to new players** | Before the start. While it's closed, nobody new can join, even with the code. Players who have a seat can always come back |
| **Remove player** | Before the start. Ends their connection, frees the seat and closes the draft to new players |
| **Remove seat** | Only for normal packs, before the start, for an empty seat. Its 8 packs aren't used. At least 2 seats have to stay, and it can't be undone |
| **Random picks** | After the start, for another player who is away. The player can end them with **Continue picking**, the host can't |
| **End draft** | Deletes it for everyone, after asking. After the last pick, it first names the players who haven't saved their pool yet |

A removed player still knows the code, so they could join again once the draft is open to new players. The host sees the name of everyone who joins, and can
remove them again. Their phone doesn't do it by itself, see [`join`](#lost-answers). The host can't remove themselves.

With normal packs, fewer seats are still a normal draft: everyone brings 8 packs of their own and makes 120 picks. The packs only come back sooner.

### Away

After the start, a player is **away** in either of these cases:
- They have been disconnected for 5 minutes.
- A pack has waited for them for 5 minutes, also while they're connected. The time starts when the pack is the one in front of them.
  In a grid draft, it's their turn that has waited for 5 minutes.

Being away changes nothing by itself. It allows random picks, and it moves the host role. Someone who comes back and picks isn't away any more.

**Coming back after 5 minutes or more gives a player a fresh 5 minutes** for the pack or turn that waited, so nobody gets random picks while they're looking at it after a night's
break. It's saved in the same write that clears the lost connection. The same goes for a player who is found gone when the object starts, such as after an outage. Shorter
gaps don't count, or a phone that keeps reconnecting would never be away. Two cases are left: phones that stay connected through an outage, and players with more than 30 lost
connections. The host still has to decide to turn on random picks for them.

A connection counts as lost when it closes, or when its phone hasn't sent a ping for 90 seconds. The 5 minutes start when it closed, or at the last ping if
that was more than 90 seconds earlier. Before the first ping, the time of connecting counts instead. Any other message counts as much as a ping. The time is saved when a connection closes, and cleared
when the player comes back. If someone isn't connected when the draft starts, it's the time of the start. The time when a pack or turn came to a player is saved
together with the pick that brought it there.

### Random picks

![The states of a seat after the start: playing, away, random picks, finished](images/draft-service-seat.svg)

- **They never start by themselves.** The player has to be away, and then the host has to turn them on. Nobody else can, and the host can't do it
  for themselves.
- **What's picked:** with normal packs, a random card from each pack that waits at the seat or reaches it, at once. In a grid draft, a random row or column, or random
  agendas, as soon as it's that player's turn.
- Until the host turns them on, a player who comes back simply goes on, however long they were gone.
- **A player with random picks can come back:** they tap **Continue picking** and pick for themselves again, from the next pack that reaches them or their next turn.
  What was picked for them stays picked. If they go away again, the host has to wait for 5 minutes again.
- **Coming back needs that tap.** A phone can reconnect by itself, or stay connected while its player has left. Random picks would then end with nobody there.
- Each player can do this 10 times a draft. After that, random picks stay on until the end, and the player only watches.
- A player with random picks gets their pool at the end like everyone else.
- Everyone sees which players have them.

### A new host

If the host is away after the start, the service makes a random other player the host. Otherwise nobody could turn on random picks any more.
- Only a player who is connected, not away and without random picks can become the host. If there is none, the role moves as soon as there is one.
- If nobody like that is there, a connected player who has used up **Continue picking** can become the host too. Otherwise the draft could wait forever.
- There is no timer. The service checks this whenever a message arrives, and waiting phones send one every minute. So it happens 5 to 6 minutes after the host is gone.
- The new host's phone shows the host panel, and everyone sees who the host is. They can turn on random picks for the old host at once, who is already away.
- The old host is a normal player when they come back. The role doesn't return by itself.
- A player who has random picks can become the host again after **Continue picking**.
- After a long break together, such as overnight, the first player who picks again can become the host. That does no harm.
- **Not before the start:** a stranger with the code could become the host while the host's phone sleeps. **Nor after the last pick**, when the only thing left to do is to
  end the draft.

## The interface

Three addresses, and one open connection (WebSocket) per device during the draft.

### `POST /v1/drafts`: start a draft

```json
{
  "type": "grid",
  "draftKey": "9f2c…",
  "host": { "id": "51be…", "name": "Ana" },
  "players": 2,
  "packs": [{ "kind": "corp", "round": 1, "seat": 1, "cards": ["30075", "33070"] }],
  "starter": ["30075", "30075"]
}
```

The example is shortened. `packs` is what `makeDraftSet()` already returns, in the order that `stagesOf()` puts grids in. For normal packs, rounds are counted for each kind there. The service
sorts them into rounds 1–8 when it stores them, and goes only by that order from then on. The answer is `201` with `{ "code": "k7mf2xqp" }`.

**It has to be exactly right**, or nothing is stored:
- The body is at most 32 KB. The largest draft set, 1,200 cards for 10 players, is about 14 KB.
- Only the fields above, and nothing else.
- `type` is `grid` or `normal`, the app's names.
- `draftKey` is 128 random bits, new for every draft. The code is made from it, see [Lost answers](#lost-answers).
- `host` is the host's device ID and name. They have a seat from the beginning, so nobody else can take the last one before them.
- `players` is 2 for a grid draft and 2–10 for normal packs.
- A grid draft has exactly 15 Corp grids with 9 cards each, 2 agenda packs with 15, and 21 Runner grids with 9, in this order. That's about 5 KB. Their `round` and `seat`
  are ignored: the generator sizes grids for 3 players, so there are grids for a seat 3.
- Normal packs: for every seat exactly 3 Corp packs, 1 agenda pack and 4 Runner packs, with 15 cards each.
- Every card is a code of exactly 5 digits, and no pack has the same one twice.
- `starter` is a list of codes, which can be empty. It has no limit of its own, because the app has none: with every usable card in it, the body is about
  27 KB. Draft sets from older versions have no `starter`, so the app sends an empty list.

So the only text anyone can store is a player's name. The service doesn't check whether a card exists: the app looks codes up in its own card data, and
shows "Unknown card" if it finds none.

| Answer | Means |
|---|---|
| `400` | The draft isn't valid. The answer names the first rule it breaks |
| `403` | From another website |
| `404` | No such address. A code without a draft is answered on its connection, see below |
| `409` | Another draft has this code. The app tries again with a new key |
| `413` | Too large |
| `429` | Too many drafts, from you or from everyone today. Says when to try again |
| `503` | New drafts are switched off |

`500` is only for our own mistakes. Every answer has the CORS headers, errors too, and `OPTIONS` is answered, or the app couldn't read them. Cloudflare's own
error pages don't have them, so the app shows anything it can't read as "Online drafting isn't available right now".

### `GET /v1/status`: can a draft be started?

`200` if this address could start a draft now, otherwise the same answers as above: `429`, `503` or an error. It asks the gate, because over a daily limit of the Durable Objects the
Worker still answers when drafts can't run. It writes nothing. The app asks it when you choose *Online*.

### `GET /v1/drafts/{code}/live`: take part

This opens the WebSocket. The first message has to be `join`.

| From the device | |
|---|---|
| `join` | The device ID. With a name to take a free seat, without one to come back |
| `pick` | In a grid draft: the turn's number (1–88), and a row, a column or the places of the agendas. With normal packs: the number of the player's pick (1–120) and the card |
| `continue` | Ends random picks for the player who sends it |
| `saved` | The pool is stored on this device |
| `look` | Asks for the current view. Changes and writes nothing |
| `start`, `close`, `open`, `remove`, `random`, `end` | Host only. `close` and `open` are about new players, `remove` is for a player or an empty seat, and `random` turns on random picks |

### The device ID

**Each device makes one ID, once, and uses it in all its drafts.** It's how the service knows a phone again after a lost connection.
- It's 128 random bits, made before the first online draft, written as 32 small letters and digits (0–9, a–f). The draft key looks the same.
- **It's secret,** because whoever has it can take that player's place. Only the service gets it, and the other players never see it.
- **It isn't in backups,** and restoring one doesn't change it. So two devices with the same collection are two players, and can draft together.
- The browser and the installed app on an iPhone don't share their storage, so they count as two devices.

### Messages and connections

**After every change each device gets its complete view**, not only what changed: the names, who the host is, who is connected, who is away or has random
picks, how many packs wait at each seat, the pack in
front of this player and what they picked. In a grid draft it's the current grid or agenda pack, whose turn it is, and what both picked. Cards of past grids are only in the picks. It's under 10 KB, sending costs nothing on Cloudflare, and reconnecting needs no code of its own. With normal packs nobody gets another
player's pack or pool, and in no draft what's still to come. The starter pack is sent only once, after joining, because it can be large.

**With every view the service says how many messages of this connection it has dealt with** (`heard`). With normal packs, a view that another player's pick caused can
arrive while your own pick is still on its way. Without that number the app would take it for the answer, and your pick for refused.

**A phone that silently disappears changes nothing,** so nobody would be told. That's what `look` is for: the app sends it once a minute while its player has
nothing to pick, and while the host panel is open. That includes players with random picks, and those who have made their own last pick, until the last pick of the whole draft. The service has no timer of its own, and works out who is gone whenever it makes a view.

**Players have a number**, which isn't secret, and messages about them use it instead of the seat, which changes when the seats are shuffled. Every new player gets a new
number, and none is ever used again. So a `remove` that arrives twice can't hit the next player. An empty seat has a number of its own too. If someone takes it while the
host removes it, the number no longer fits and they stay.

**If the service refuses a connection,** it accepts it first and answers the first message by closing it with a code of its own. Browsers don't tell a page why a WebSocket couldn't be opened.

| Code | Means | The app connects again by itself |
|---|---|---|
| 4000 `wrong` | A message the app never sends | Yes, waiting longer each time |
| 4001 `noDraft` | No such draft, or it's over | No |
| 4002 `closed`, 4003 `full` | Closed to new players, or no free seat | No |
| 4004 `removed` | Removed by the host, or never had a seat | No |
| 4005 `elsewhere` | Opened somewhere else | No, shows **Use it here** |
| 4006 `tooMany` | Too many messages, or too many connections that haven't joined | Yes, waiting longer each time |

**Staying connected:** each phone sends a fixed `ping` every 30 seconds, which Cloudflare answers without waking the object. Without an answer in 10 seconds it reconnects. When
the app comes back to the front, it reconnects at once if it heard nothing for 40 seconds, and otherwise sends a ping. A try that hasn't worked after 10 seconds is dropped, because on an iPhone it can hang forever after switching apps. The
app waits longer after each failed try, up to a minute, with a random part, so that phones don't all come
back at once after an outage.

**While it isn't connected**, the app keeps showing the pack, but picking is paused. A pick that was already sent is sent again after reconnecting.

**A message without an answer within 10 seconds counts as a lost connection too.** An answered ping only shows that Cloudflare is there, not that the draft is working: when
the service failed to store a pick in a test, the phone heard nothing and its pings were still answered. The app
reconnects, with the usual growing wait, and sends the pick again.

![The states of a phone during the draft](images/draft-service-phone.svg)

**The app doesn't reconnect by itself after** *no such draft*, *closed to new players*, *full*, *removed* or *opened somewhere else*. After the last one it shows **Use it here**,
which takes the seat back. Otherwise two tabs would throw each other out forever.
When the connection that was replaced closes, the seat doesn't count as disconnected.

The device ID and the draft key are sent inside messages and never in an address, because addresses end up in logs. The code has to be in the service's address, so its logs are off. In
the link to share, it's behind the `#`, which browsers don't send: `…/#draft/join/k7mf2xqp`.

### Lost answers

An answer can get lost after the service did its work, so **every message can be sent again without doing anything twice**:
- **The app makes the draft key and the device ID, and saves them before it sends them.** So a retry is recognised.
- **Starting a draft online:** the code is made from a hash of the draft key. The same key always leads to the same draft, which answers `201` again and isn't
  counted again. So the service first looks whether the draft exists, then asks the gate, and then stores it. The gate remembers the codes it counted that day, in case
  storing fails. If another draft already has that code, which is very unlikely, nothing is overwritten: the app tries again with a new key.
  Storing checks once more, inside the draft's own object, that nothing is there. Two requests for the same draft can overlap, and the slower one would erase players who joined.
- **`join`** from a device that has a seat always comes back to that seat. From any other device it takes a free seat if there's a name, and is answered with *removed* if not. The
  app sends the name only when its player presses **Join**, or while that hasn't been answered yet. So a removed player's phone can't take a new seat by itself.
- **`pick`** for a pick that's already made changes nothing, even with another card. The device gets the current view.
- **`start`, `close`, `open`, `remove`, `random`, `continue`, `saved` and `end`** do nothing if it's already done. `start` never shuffles twice.
- `close`, `open` and `remove` do nothing after the start, and `random` does nothing before it, if the player isn't away, or for the host's own seat.
- **Only `join`, `pick` and `saved` are sent again by the app itself.** Everything else needs a new tap, after the app has the current view. Otherwise an old `continue` could end
  random picks that the host turned on again later.
- After `saved`, "no such draft" means that it worked and the draft is deleted.
- Once the app has its code, it never sends the request to start that draft again. After the draft is deleted, the same key would make it anew.

### What is stored

Each draft has two values: `packs`, written once, with the packs, the starter pack and a hash of the draft key, and `state`, with everything that changes. **Every change writes the whole
`state` once.** That's one row and can't be half done. There are no tables, because an index would cost a second row for each pick.

An unknown code writes nothing. Storage is only set up when a draft is made.

**Deleting:**
- With normal packs, a phone that has all 120 cards keeps them, also if the draft ends while others are still picking.
- After the last pick, the draft is deleted once every player has confirmed that their pool is saved. That includes players with random picks, who may come back
  for it. The host can end the draft at any time.
- Otherwise an alarm is set for the time when the draft expires. Picks move that time without setting it again, so if it comes too early, it's set once more. It catches its own errors and sets itself again, because Cloudflare gives up after a few
  failures. Expiry is also checked whenever the draft is used.
- Deleting closes the connections, which causes events of its own. Once a draft is deleted, nothing writes to it any more, or a part of it would come back.
- `deleteAll()` removes the alarm too, with a compatibility date of 2026-02-24 or later. The service uses a current one.
- **Not known:** what happens to an alarm that is due while the account is over its daily limit for rows, when no object can start. In the worst case an expired draft
  stays until someone uses its code. It can only be tried after publishing.

## Security

### What could be attacked

There are no accounts, passwords, payments, email addresses or collections. The service has no secrets, no outgoing requests and no connection to
anything else. Somebody who took it over completely would get card numbers, first names and, until midnight UTC, internet addresses.

| Attack | Protection |
|---|---|
| Starting thousands of drafts | The limits below. Beyond them nothing is stored |
| Huge or odd input | Size limit before reading, strict checks, unknown fields refused |
| Script in a player's name | At most 20 characters, no control characters or ones that turn the text around, and the app escapes it like all other text |
| Guessing codes | 8 characters from 32 give about a trillion codes. With 350 drafts open and 100,000 guesses a day, one hit takes about 85 years on average |
| Picking for someone else | A seat belongs to a device ID: 128 random bits, known only to that device and the service |
| Seeing other players' packs, or grids still to come | They're never sent |
| Flooding an open connection | At most 20 messages in 10 seconds and 1 KB each, then it's closed. At most 1,000 messages per connection, where a whole draft needs a few hundred. After that the phone reconnects |
| Blocking the others' connections | One connection per seat: a new one replaces the old. At most 10 that haven't joined yet, and the oldest is dropped for a new one |
| Taking several seats | One connection takes one seat. Someone who opens several can still do it, so the host sees all names and can remove players before the start |
| Another website using the service | Only our address and localhost are allowed. This stops other websites in browsers, not scripts, so nothing depends on it |

**What we accept:** the host can look at the packs, since their app made them. The app will hide them once a draft is online, but someone determined can get
at them. Whoever has the code can take a free seat while the draft is open to new players, so share it only with the players. A player who becomes the host can end the draft for everyone. And someone with
4 internet addresses can use up everyone's 50 new drafts of a day within a few hours. Drafts that are already going aren't affected.

**A host who walks off can hold up a draft with normal packs.** If their device stays connected and no pack waits for them, they aren't away, so the role doesn't move. If someone
else then drops out, everyone waits until the host is back, at worst until the draft expires. It's rare, because phones lock and disconnect, and preventing it would need a second kind of
away.

### Limits

| Limit | Value |
|---|---|
| New drafts per address | 5 an hour and 15 a day |
| New drafts, everyone together | 50 a day |
| Lost connections that are saved, per seat | 30, counted from the start. After that the time of the last one stays. It then counts only for moving the host role, and random picks need a pack that has waited for 5 minutes. So a short gap never leads to random picks. Coming back always works |
| Moving the host role | 10 times a draft, then once an hour |
| Continue picking, per player | 10 times a draft |
| New players | 20 a draft, counting everyone who ever took a seat. After that the draft answers *closed to new players* |
| Opening a draft to new players | 10 times. Closing it always works |
| Requests per address | 60 a minute, with Cloudflare's rate limiter. Enough for 10 phones on one network that reconnect together |
| Life of a draft | 3 days without a pick, 7 days in all. So a draft that ends on its sixth day keeps the pools for a day |

**After the start, no limit can stop a draft from being finished.** Before it, someone with the code can use up the new players or the openings by taking every seat again and
again. The host can then remove the empty seats, or start another draft. Coming back, `random`, `remove`, `saved` and `end` are never refused for a limit.

One extra Durable Object, the **gate**, counts new drafts, because Cloudflare's own rate limiter counts separately in each of its locations and only
roughly. That limiter still comes first, to keep a simple flood away from the gate. It covers wrong codes too.

The gate's counts are on disk like everything else, because memory is cleared after 10 quiet seconds and the count would start again. At midnight UTC
both counts start again, and an alarm deletes all addresses. So one address can start 5 drafts just before midnight and 5 just after, which does no harm. An hour means the last 60 minutes. For IPv6 it counts the first half of the address, because one home connection has all addresses that start with it. It writes nothing for a draft it
refuses.

People behind one address, such as at a club, share the 5 an hour and 15 a day. Joining isn't counted there, so one host is enough for the table.

### The free plan

Checked on 2026-12-27, see [Sources](#sources):

| Cloudflare's free limit | Per day | What a draft with normal packs for 6 players uses | Enough for |
|---|---|---|---|
| Rows written | 100,000 | About 860: one per pick, two each time a phone loses its connection and comes back, and a few for joining | About 115 drafts |
| Requests to Durable Objects | 100,000 | About 40 for picks, as 20 messages count as one, plus connecting, waiting and staying connected | Hundreds |
| Requests to the Worker | 100,000 | One per connection | Thousands |
| Running time of Durable Objects | 13,000 GB-s, about 28 hours for all drafts together | Seconds, because a sleeping draft doesn't count | Hundreds |
| Storage | 5 GB in all | Well under 100 KB | Tens of thousands at once |

**A grid draft is much smaller:** about 130 rows, as it has only 88 picks. So 50 a day are no problem at all.

Rows written run out first. A 10-player draft writes about 1,400, so 50 of them on one day fit, with 70,000. **But our own limits don't guarantee it:**
- With every limit used up on purpose, a 10-player draft writes about 2,300 rows, and 50 of them 115,000.
- Drafts live for days, so more than 50 can be played on the same day.

Past the limit no draft in the account can start or go on until midnight UTC. Nothing is lost and nothing is billed, as in the worst case below.

**A draft has to be able to sleep,** or 14 drafts of two hours would use up the running time. So connections use `ctx.acceptWebSocket()`, what belongs to a
connection is kept with `serializeAttachment()`, and the object never uses `setTimeout` or `setInterval`.

Whether answered pings count as requests isn't clear from Cloudflare's documentation. If they do, 10 phones for 3 hours are about 180 requests. To be measured in step 6: it can't be seen on our own computer.
Their `look` messages are 90 at most. They wake the object, but it only counts as running while it answers.

**The worst case is a flood of requests, or drafts that use up the rows.** Refused requests count towards the 100,000 too, and no code of ours can change that. Then:
- Cloudflare answers with errors until midnight UTC. The free plan has no charge for extra use: it stops.
- Drafts in progress pause. Their picks are stored, and 3 days of life are long enough to outlast it.
- The app shows "Online drafting isn't available right now". Everything else works, because it doesn't need the service.

**On from the start:** the domain's one free rate limiting rule, for paths that begin with `/v1/`. It blocks an address for 10 seconds at a time, so it slows down a
flood but doesn't stop a patient one.

**What we could do then**, from least to most work:
1. Switch off new drafts with one setting. That helps when drafts are the problem, not when requests are.
2. Block the address or its whole network with one of the domain's 5 free custom rules, before it reaches the Worker.
3. Add Turnstile, Cloudflare's free check for bots, to starting a draft. The app would then have to allow a script from Cloudflare, which its security
   policy forbids today. So not without a reason.

**The account** is the existing Cloudflare account, which so far only has the domain and its DNS:
- It stays on the free plan. **Never switch Workers to the paid plan:** the account has a payment method, because the domain was bought there, so a
  flood would then cost money. Check before publishing that *Workers & Pages* says Free.
- The service gets an address on our own domain from the start, because Cloudflare's blocking rules only work there, and installed apps would lose the service
  if its address changed. Its `workers.dev` and preview addresses are switched off, as they would be a way around the rules.
- The limits count for all Workers in the account. There are no others now. DNS doesn't depend on them.
- **The publishing key** (an API token) is used only on our own PC, by `wrangler`, to upload a new version. It isn't in the project, on GitHub, in the app or in the
  service. **It can do more than change this service:** the app's address runs through Cloudflare too, so whoever has the key could put their own code in front of
  the app. So it gets only the permissions that publishing needs, and an expiry date, and it's cancelled in the dashboard if it may have leaked. Which permissions
  are enough is to be tried in step 6.
- The account needs two-factor sign-in.

### Privacy

- Stored: the packs, the picks, the names, the players' device IDs, and a hash of the draft key. All of it is deleted with the draft.
- A device uses the same ID in all its drafts, so the service could tell that two drafts have the same player. It doesn't look, and nothing is kept after a draft.
- The gate stores the internet addresses that started a draft until midnight UTC, to count new drafts. Players who only join aren't in it.
- The Worker's logs are switched off, so no names, device IDs, codes or addresses are logged. Cloudflare itself sees addresses, as every host does.
- Deleting removes a draft from use at once. Cloudflare can restore an object's storage for up to 30 days, so it may not be gone from their systems right away.
- The app says before the first online draft that names and picks go through this service.

## Changes in the app

- *Where you play* gets **Online**, for both draft types. *Picks first* isn't shown then, because the seats are shuffled.
- New screens for both: join, waiting for players, and the host panel.
- **Grid draft:** the pick screen that exists, which already hands its pick to whoever drew it. New is what a player sees while the other one picks: the same cards,
  which can be enlarged but not picked, and their own pool instead of the other's.
  - A view arrives after every change, so the screen is only drawn again when the turn changes. Otherwise a selected row would be lost. After a refused pick it's always drawn again.
  - It can't load the pictures of the next grid early, because it doesn't know them.
  - *Start over* and *Draft again* aren't shown.
  - The finished screen exists too. Its print list and pull list are for what both drafted. Only the player who made the draft set can also print all of it.
- **Unknown cards:** the pick and finished screens need an "Unknown card" for codes the app doesn't know, on the side of the pack it's in. Today they would fail.
- **The host's own draft set** shows no pack contents, print list or pull list while it's drafted online, and can't be started on this device. That ends with the last pick or when the draft ends.
- **Normal packs:** a pick screen of its own.
  - It shows the pack in front of you, how many more wait, and your own cards. The first tap selects a card, the second takes it.
  - The *Table* lists everyone by seat: *picking*, *waiting*, or how many packs they have. So you see who holds up the draft. It also says who you pass to in this round.
  - It's drawn again only when you picked or a new pack comes, so what others do never loses your selection.
  - The host panel stays open from pick to pick.
  - The finished screen has only your own cards, with a pull list for two piles. The player who made the draft set can also print all of it.
- **The app offers online drafts only if it knows a service.** The published address is in `static/draft/connection.js`, so the service is published before the app.
- The Content Security Policy in `index.html` has to allow the service's address, for both `https:` and `wss:`. For a local service, our own server (`main.go` with
  `-draft-service`) adds its address to the page and to the policy, so that exception can't be published.
- **If the service isn't available,** the app says so as soon as you choose *Online*, with *Check again*, and you can't start a draft. It asks only when you choose *Online* or start or join a draft,
  so people who don't draft online never use up the daily limits. During a draft it says that it isn't connected, and keeps trying.
- **Leave draft** forgets the draft on this device. The others go on, and the same code leads back to it.
- New files are added to the list in `static/sw.js`.
- On an iPhone, the link opens in the browser, which doesn't share its storage with the installed app. So the page also suggests entering the code in the app.
- The device stores its device ID, the draft's code and key, and the last view, separately from the draft set. Joining a draft must never replace a draft set you made yourself.
- **Joining another online draft** replaces the one on this device only once the service lets you in. If it refuses, or you cancel, the old one is back.
- None of it goes into backups, see [The device ID](#the-device-id).
- The app asks before removing a seat, and says that it can't be undone.
- Unlike the rest of the app, this doesn't work offline, and it has to say so.

## Files

The service is in a folder `service/` beside `static/`, so nothing in it is published with the app and it needs no `VERSION` bump:

| File | Does |
|---|---|
| `static/draft/connection.js` | The app's side: where the service is, starting a draft, and the connection with its waits and repeated picks |
| `static/draft/online.js`, `online-screens.js` | What the device stores of an online draft, and its screens |
| `static/draft/pack.js` | The pick screen for normal packs. The one for grid drafts is the existing `pick.js` |
| `static/draft/names.js` | Which names and draft codes are valid. The service uses it too |
| `service/table.js` | What all drafts share: seats, who is away, random picks on and off, the host, saving pools. No network or storage, so it's testable on its own, like the next two |
| `service/grid.js` | Grid drafts: checking the draft set, a random pick, and what a player may see. The rules come from the app's own `static/draft/rules.js` |
| `service/normal.js` | Normal packs: the same, and picks, passing and rounds |
| `service/draft.js` | The Durable Object for one draft: connections, storage, alarm |
| `service/gate.js` | The Durable Object that counts new drafts |
| `service/worker.js` | Addresses, allowed origins, size limits |
| `service/wrangler.jsonc` | The setup for Cloudflare, with the limit of requests and the switch for new drafts |
| `tests/draft/online.js`, `normal.js`, `service.js`, `connection.js` | Tests of the rules of both kinds, of the service with a small stand-in for Cloudflare (`fake-cloudflare.js`), and of the app's connection, with a clock the test sets |
| `service/publish.mjs` | Publishes the service. The steps are in [Publishing the draft service](publishing-the-draft-service.md) |
| `service/package.json`, `package-lock.json` | Only for `wrangler`, with its exact version |
| `tests/service/` | A page with two phones side by side for the real service, with checks that run against it, and `crash.mjs`, which kills it during a draft and tries its limits |

**How `rules.js` is used for a draft online:**
- Only the service calls `createDraft()` and `applyPick()`, because they need all cards. `state` keeps the picks without the cards of the grids, which are in `packs` already.
- The app uses the view as its state and never makes one itself. The view has the kind and type of every stage, for texts such as "3 of 15", but cards only for the current one.
- After the last pick the view has no cards but those in the picks.
- Both agenda packs are in one stage. A player gets the one that's being picked from, and `null` for the cards of the other.

`rules.js` and `names.js` are then used in two places: after a change to them, the service has to be published again. The service always decides whether a pick counts.

Plain JavaScript without packages, like the app. Only Cloudflare's tool `wrangler` is needed, to run it locally and to publish it.

**Publishing is done by hand at first.** That way GitHub needs no key to the Cloudflare account. The address starts with `/v1`, because installed apps can be
older than the service: a change that would break them gets `/v2`.

## Testing

- **Grid rules**, in the existing test page: whole random drafts, always 88 picks. Every card is in one pool or discarded, a pick out of turn is refused, and no view ever has a
  grid or agenda pack that's still to come.
- **Normal pack rules**, there too: whole random drafts for 2–10 players. Every card ends up in exactly one pool, everyone has 120 cards,
  and no view ever has another player's cards.
- **Checks:** a valid request with one thing wrong, for every rule.
- **Crashes:** stop the local service in the middle of a draft, start it again, and finish the draft.
- **Sleeping:** a quiet draft leaves memory after about 10 seconds, pings don't wake it, and it goes on with its connections. Checked with `wrangler` on 2026-12-28.
- **No answer:** the object fails while it handles a pick, but pings are still answered. The phone reconnects and the pick counts once. Look too at what happens to open
  connections over the daily limit, as far as it can be tried.
- **Late messages:** an old `continue` doesn't end new random picks. Two requests to start the same draft overlap.
- **Connections:** drop them at random, lose every kind of answer once, send every message twice, and join one seat from two devices.
- **People leaving:** a player disappears, and the host turns on random picks before and after 5 minutes. The same for a player who is connected but doesn't pick.
  Nobody but the host can do it. The player comes back before and after. In the second case they can pick only after **Continue picking**, also when the phone never lost its connection. The 11th time is refused.
  Also with a phone that goes silent without closing its connection, and with one that doesn't come back after a crash.
- **A new host:** the host disappears, also together with other players, and with nobody connected. The new host turns on random picks for the old one, who comes back.
  The role never moves before the start, or to someone who is away. It moves to someone with random picks only if they've used up **Continue picking** and nobody else is there.
  The host disappears after everyone else has made their last pick. The host tries random picks for themselves, which is refused.
- **After a break:** everyone comes back after a night, and after an outage. Nobody can get random picks in the first 5 minutes. A phone that reconnects every minute without picking does become away.
- **Before the start:** remove a player. With normal packs also remove empty seats, down to 2 and no further. Start with an empty seat is refused. A seat is taken and removed at the same moment. A removed
  player's phone reconnects while the draft is open, and doesn't get a seat. After removing seats, the rules' tests still hold with the packs that are left.
- **At the end:** a player with random picks comes back for their pool after the others have saved theirs. The host ends a draft early. A deleted draft stays deleted
  when its connections close. Two devices with the same collection draft together. `saved` before the last pick is refused.
- **Order of events:** a silent phone's connection closes late, also when that's what wakes the object, and its last ping still counts. Connections that were replaced or
  removed can still deliver messages for a moment, and are ignored. The app ignores what an old connection of its own still says.
- **Limits:** use up each limit of a started draft, and finish the draft anyway. The 51st draft of the day is refused, and the 16th from one address, and a pick writes one row. A wrong code and a refused draft write none.
- **For real:** 2 phones on mobile data, one of them locked for a few minutes. Then a real draft before it's announced.

## Steps

**The order was changed on 2026-12-28:** normal packs are built before anything is published, and both kinds are released together.

1. **What all drafts share, grid drafts, and their tests.** No Cloudflare account needed.
2. **The service, running locally,** with a simple test page. Try crashes and limits.
3. **The screens in the app,** against the local service.
4. **The rules of normal packs and their tests,** then the service locally with 10 connections.
5. **The screens for normal packs,** against the local service.
6. **Publish the service** in the existing Cloudflare account, as described in [Publishing the draft service](publishing-the-draft-service.md), and try both kinds from our own computer.
7. **Release both in the app,** with a changelog line. Then try both with real phones on mobile data: the service answers only the published app.

[Saved drafts](saved-drafts-spec.md) are built too, before publishing.

Until step 6 nothing is public, and it can be dropped without a trace.

## Other kinds of drafts

Not planned in detail, but the design leaves room for them:
- A request names its `type`, and the service refuses those it doesn't know.
- What depends on the type is in a file of its own, `grid.js` or `normal.js`: which packs are valid, whose turn it is, and what a pick does. Codes, seats, device IDs,
  connections, storage and limits are the same for all.
- What a `pick` holds depends on the type too, so a new kind needs no new message.

We don't build a general system for more than these two now.

## Decided

- Grid draft is built first, normal packs second (2026-12-28). Both are released together (changed on 2026-12-28).
- In an online grid draft, the shuffled seats decide who picks first, and the players take turns with the agendas too (2026-12-28).
- Passing alternates every round, as in other booster drafts.
- If someone leaves for good, random picks finish for them. Only the host can turn them on, once the player has been away for 5 minutes. They
  end when the player comes back and taps **Continue picking** (changed on 2026-12-28).
- Nobody joins or is removed after the start (2026-12-28).
- The draft starts only when every seat is taken. The host can remove empty seats, with their packs (2026-12-28).
- If the host is away for 5 minutes after the start, a random player who is there becomes the host (2026-12-28).
- Each device has one ID, which isn't in backups (2026-12-28).
- The host has a panel to start and end the draft, close it to new players, remove players and empty seats, and turn on random picks.
- A finished draft is kept for up to 3 days, until every player has saved their pool or the host ends it.
- One address can start 15 drafts a day, besides the 5 an hour.
- Seats are shuffled at the start.
- 50 new drafts a day are enough to begin with.
- It must never cost money: when a limit is reached, the service stops.
- It runs in the existing Cloudflare account, not a separate one.

## Sources

Passing: [Wizards of the Coast on booster drafts](https://magic.wizards.com/en/formats/booster-draft).

Cloudflare's documentation, read on 2026-12-27:
- [Durable Objects: pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- [Durable Objects: lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/), [WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), [alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) and [storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)
- [Workers: limits](https://developers.cloudflare.com/workers/platform/limits/) and [rate limiting in a Worker](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
- [Workers: pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/) and [custom rules](https://developers.cloudflare.com/waf/custom-rules/) for a domain, [API token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/), [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/)
