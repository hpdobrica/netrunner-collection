# Spec: Draft online with a small service

Status: design agreed, nothing is built · 2026-12-27

## Goal

Players draft normal packs together, each on their own phone. One player makes the draft set in the app as today and shares a code. The others enter
it, take a seat, and the packs go around until everyone has their pool.

The app is only static files, so something has to hold the packs and pass them on: the **draft service**. It should
- run on a free plan that can't produce a bill,
- know nothing worth stealing, and have no access to anything else,
- lose no draft when it crashes or is updated,
- at worst be unavailable for a while, with the rest of the app still working.

The [draft generator's spec](draft-generator-spec.md) left out drafting normal packs in the app and remote drafting. This would add both.

**The first version has one kind of draft:** everyone opens a 15-card pack, picks a card and passes the rest. Others can follow, see [Other kinds of
drafts](#other-kinds-of-drafts).

**Not in the first version:** grid drafts online, bots, pick timers, chat, accounts, a list of open drafts, spectators, and playing the games.

## The decisions in short

| Question | Decision | Why |
|---|---|---|
| Where does it run? | Cloudflare Workers, with one Durable Object per draft | It's the "keep it in memory, with a small backup on disk" idea, with the backup built in |
| What does it get? | The finished packs, not the draft settings | The generator and the collection stay in the app, and the service needs no card data |
| Does the app need a key? | No | A key in a public web page isn't secret. Anyone may start a draft; limits do the protecting |
| Who may see a draft? | Whoever has its code. A seat then belongs to the device that took it | |
| What stops abuse? | Small fixed limits on everything, and a free plan that stops at its limits instead of billing | |
| When is a draft deleted? | Once every device has saved its pool, or after 3 days without a pick | |

## Where it runs

A **Worker** is a script that Cloudflare runs for each request. A **Durable Object** is a small single-threaded object with its own memory and its own
storage. Every draft gets one, found by its code. Two players picking at once are handled one after the other, so there are no locks to get wrong.

**Crashes.** The memory of a Durable Object can disappear at any time, and routinely does: it's removed after about 10 seconds without activity, while
the players' connections stay open. So memory is only a cache:
- Every pick is written to the object's storage before anyone is told about it.
- When the object starts again, it reads the draft back and goes on.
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

1. **The host** makes a draft set for normal packs, chooses **Online** under *Where you play*, and presses **Start online draft**.
2. The app sends the packs and gets a **draft code** such as `k7mf-2xqp`. It also shows a link with the code, to send to the others.
3. **Players** open the link or enter the code, type a name and get a free seat. Everyone sees who has joined.
4. When all seats are taken, the host starts the draft.
5. Everyone picks from the pack in front of them. A pack goes on as soon as its card is picked, so nobody waits for the whole table, and packs can
   queue up at a slow player.
6. When all packs of a round are empty, the next round opens: Corp 1–3, agendas, Runner 1–4.
7. At the end each device saves its pool, with the starter pack, and shows it as a list to copy. When all have confirmed, the service deletes the draft.

**Passing** alternates every round, as is normal in booster drafts: to the left first, then to the right, and so on. Seat 2 is to the left of seat 1.
So Corp goes left, right, left, the agendas right, and Runner left, right, left, right.

**Seats are shuffled** when the host starts the draft, so nobody chooses their neighbour.

**When something goes wrong:**

| Situation | What happens |
|---|---|
| A phone sleeps, reloads or loses its connection | It reconnects with its saved seat key. The seat stays taken |
| A phone is lost, or its browser data cleared | The host frees the seat, and someone takes it with the code. Picks stay with the seat |
| Someone leaves for good | The host can let the service pick random cards for that seat, so the others can finish |
| The host disappears | The draft goes on. Only freeing seats, random picks and ending the draft need the host |
| The same pick arrives twice | It counts once, because each pick names its round and pick number |
| Someone never opens the app again after the last pick | Their pool is kept for 3 days, then deleted |

## The interface

Two addresses, and one open connection (WebSocket) per device during the draft.

### `POST /v1/drafts`: start a draft

```json
{
  "type": "packs",
  "players": 6,
  "packs": [{ "kind": "corp", "round": 1, "seat": 1, "cards": ["30075", "33070"] }],
  "starter": ["30075", "30075"]
}
```

`packs` is what `makeDraftSet()` already returns. The answer is `201` with `{ "code": "k7mf2xqp", "hostKey": "…" }`.

**It has to be exactly right**, or nothing is stored:
- The body is at most 32 KB. The largest draft set, 1,200 cards for 10 players, is about 14 KB.
- Only the fields above, and nothing else.
- `type` is `packs`, the only kind for now.
- `players` is 2–10.
- For every seat exactly 3 Corp packs, 1 agenda pack and 4 Runner packs, with 15 cards each.
- Every card is a code of exactly 5 digits, and no pack has the same one twice.
- `starter` has at most 100 codes.

So the only text anyone can store is a player's name. The service doesn't check whether a card exists: the app looks codes up in its own card data, and
shows "Unknown card" if it finds none.

| Answer | Means |
|---|---|
| `400` | The draft isn't valid. The answer names the first rule it breaks |
| `404` | No draft has this code, or it's over |
| `413` | Too large |
| `429` | Too many drafts, from you or from everyone today. Says when to try again |
| `503` | New drafts are switched off |

`500` is only for our own mistakes.

### `GET /v1/drafts/{code}/live`: take part

This opens the WebSocket. The first message has to be `join`.

| From the device | |
|---|---|
| `join` | With a name for a free seat, or with a seat key to come back. The host also sends the host key |
| `pick` | Round, pick number and card |
| `saved` | The pool is stored on this device |
| `start`, `free`, `random`, `end` | Host only: start, free a seat, random picks for a seat, end the draft |

**After every change each device gets its complete view**, not only what changed: the names, how many packs wait at each seat, the pack in front of
this player and their pool. It's under 3 KB, sending costs nothing on Cloudflare, and reconnecting needs no code of its own. Nobody gets another player's
pack or pool.

Keys are sent inside messages and never in an address, because addresses end up in logs. In the link, the code is behind the `#` for the same
reason: `…/#draft/join/k7mf2xqp`.

## Security

### What could be attacked

There are no accounts, passwords, payments, email addresses or collections. The service has no secrets, no outgoing requests and no connection to
anything else. Somebody who took it over completely would get card numbers and first names.

| Attack | Protection |
|---|---|
| Starting thousands of drafts | The limits below. Beyond them nothing is stored |
| Huge or odd input | Size limit before reading, strict checks, unknown fields refused |
| Script in a player's name | At most 20 characters, no control characters, and the app escapes it like all other text |
| Guessing codes | 8 characters from 32 give about a trillion codes. With 350 drafts open and 100,000 guesses a day, one hit takes about 85 years on average |
| Picking for someone else | Every pick needs the seat's key: 128 random bits, known only to that device |
| Seeing other players' packs | They're never sent |
| Flooding an open connection | At most 20 messages in 10 seconds and 1 KB each, then it's closed. At most 30 connections per draft |
| Another website using the service | Only our address and localhost are allowed. This stops other websites in browsers, not scripts, so nothing depends on it |

**What we accept:** the host can look at the packs, since their app made them. The app will hide them once a draft is online, but someone determined can get
at them. Likewise, whoever has the code can take a free seat, so share it only with the players.

### Limits

| Limit | Value |
|---|---|
| New drafts per address | 5 an hour |
| New drafts, everyone together | 50 a day |
| Changes other than picks, per draft | 200 |
| Life of a draft | 3 days without a pick, 7 days in all |

One extra Durable Object, the **gate**, counts new drafts, because Cloudflare's own rate limiter counts separately in each of its locations and only
roughly. That limiter still comes first, to keep a simple flood away from the gate. It covers wrong codes too.

People behind one address, such as at a club, share the 5 an hour. Joining isn't counted there, so one host is enough for the table.

### The free plan

Checked on 2026-12-27, see [Sources](#sources):

| Cloudflare's free limit | Per day | What a 6-player draft uses | Enough for |
|---|---|---|---|
| Rows written | 100,000 | About 750: one per pick, and a few for joining | About 130 drafts |
| Requests to Durable Objects | 100,000 | About 40 for picks, as 20 messages count as one, plus connecting and staying connected | Hundreds |
| Requests to the Worker | 100,000 | One per connection | Thousands |
| Storage | 5 GB in all | Well under 100 KB | Tens of thousands at once |

Rows written run out first. **Our own limits stay below that:** 50 drafts, each with 10 players, every pick made and all 200 other changes used, write
70,000 rows. To keep it that way, a pick writes one row, and the cleanup alarm isn't moved with every pick. It fires, looks at when the last pick was,
and sets itself again if needed.

**The worst case is a flood of requests.** Refused requests count towards the 100,000 too, and no code of ours can change that. Then:
- Cloudflare answers with errors until midnight UTC. The free plan has no charge for extra use: it stops.
- Drafts in progress pause. Their picks are stored, and 3 days of life are long enough to outlast it.
- The app shows "Online drafts aren't available right now". Everything else works, because it doesn't need the service.

**What we could do then**, from least to most work:
1. Switch off new drafts with one setting. That helps when drafts are the problem, not when requests are.
2. Turn on the one free rate limiting rule of our domain. It blocks an address for 10 seconds at a time, before it reaches the Worker.
3. Add Turnstile, Cloudflare's free check for bots, to starting a draft. The app would then have to allow a script from Cloudflare, which its security
   policy forbids today. So not without a reason.

**The account** is the existing Cloudflare account, which so far only has the domain and its DNS:
- It stays on the free plan. **Never switch Workers to the paid plan:** the account has a payment method, because the domain was bought there, so a
  flood would then cost money. Check before publishing that *Workers & Pages* says Free.
- The service gets an address on our own domain from the start, because the rate limiting rule only works there, and installed apps would lose the service
  if its address changed. Its `workers.dev` address is switched off, as it would be a way around the rule.
- The limits count for all Workers in the account. There are no others now. DNS doesn't depend on them.
- Publishing uses a key that can only change Workers and this address, not DNS records or the domain's registration. The service itself has no key at all.
- The account needs two-factor sign-in.

### Privacy

- Stored: the packs, the picks, the names, and the keys of the seats and the host.
- The gate keeps addresses (IP) for an hour to count drafts, in memory only. After a restart that count begins again, while the daily one is stored.
- We log no names, keys, codes or addresses. Cloudflare itself sees addresses, as every host does.
- Deleting removes a draft from use at once. Cloudflare can restore an object's storage for up to 30 days, so it may not be gone from their systems right away.
- The app says before the first online draft that names and picks go through this service.

## Changes in the app

- *Where you play* gets **Online**, for normal packs.
- New screens: join, waiting for players, picking, and the finished pool. Picking can reuse the card grid and the enlarged card of the grid draft.
- The Content Security Policy in `index.html` has to allow the service's address, for both `https:` and `wss:`.
- The device stores its code, seat key and the last view, separately from the draft set. Joining a draft must never replace a draft set you made yourself.
- None of it goes into backups: a restored backup shouldn't take over a seat.
- Unlike the rest of the app, this doesn't work offline, and it has to say so.

## Files

A folder `service/` beside `static/`, so nothing in it is published with the app and it needs no `VERSION` bump:

| File | Does |
|---|---|
| `service/table.js` | The rules: checking a request, seats, picks, passing, rounds, and what each player may see. No network or storage, so it's testable on its own |
| `service/draft.js` | The Durable Object for one draft: connections, storage, alarm |
| `service/gate.js` | The Durable Object that counts new drafts |
| `service/worker.js` | Addresses, allowed origins, size limits |
| `service/wrangler.jsonc` | The setup for Cloudflare, including the limits |

Plain JavaScript without packages, like the app. Only Cloudflare's tool `wrangler` is needed, to run it locally and to publish it.

**Publishing is done by hand at first.** That way GitHub needs no key to the Cloudflare account. The address starts with `/v1`, because installed apps can be
older than the service: a change that would break them gets `/v2`.

## Testing

- **Rules** (`table.js`), in the existing test page: whole random drafts for 2–10 players. Every card ends up in exactly one pool, everyone has 120 cards,
  and no view ever has another player's cards.
- **Checks:** a valid request with one thing wrong, for every rule.
- **Crashes:** stop the local service in the middle of a draft, start it again, and finish the draft.
- **Connections:** drop them at random, send picks twice, and join one seat from two devices.
- **Limits:** the 51st draft of the day is refused, and the rows written per pick are counted.
- **For real:** 2 phones on mobile data, one of them locked for a few minutes. Then a real draft before it's announced.

## Steps

1. **The rules and their tests.** No Cloudflare account needed.
2. **The service, running locally,** with a simple test page. Try crashes and limits.
3. **The screens in the app,** against the local service.
4. **Publish the service** in the existing Cloudflare account, and try it with real phones.
5. **Release it in the app,** with a changelog line.

Until step 4 nothing is public, and it can be dropped without a trace.

## Other kinds of drafts

Not planned in detail, but the design leaves room for them:
- A request names its `type`, and the service refuses those it doesn't know.
- What depends on the type is only in `table.js`: which packs are valid, whose turn it is, and what a pick does. Codes, seats, keys, connections, storage
  and limits are the same for all.
- A grid draft online is the likely next one, because the app has its rules already.

We don't build a general system for this now. The second type will show what they really have in common.

## Decided on 2026-12-27

- Passing alternates every round, as in other booster drafts.
- If someone leaves for good, the host can let random picks finish for them.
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
- [Rate limiting rules for a domain](https://developers.cloudflare.com/waf/rate-limiting-rules/) and [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/)
