# Publishing the draft service

How to put the draft service online at `netrunner-draft-api.dobrica.sh`, by hand, from your own computer. What it is and why it's safe is in
[its spec](draft-service-spec.md). It's published before the app that uses it.

## Once, in the Cloudflare dashboard

1. **Two-factor sign-in** is on: *My Profile → Authentication*.
2. **The plan is Free:** look under *Workers & Pages*. If anything offers or asks for Workers Paid, don't accept it. On the free plan a limit that's reached
   gives errors until midnight UTC. It never costs money.
3. **The account's `workers.dev` subdomain:** opening *Workers & Pages* for the first time creates it. If it asks for a name, any will do. Cloudflare doesn't
   accept a first Worker without one (error 10063), but the service isn't reachable there: `wrangler.jsonc` switches that address off.
4. **The publishing key:** *Manage account → Account API tokens → Create Token*, as a custom one. It lets this computer upload the service. It needs two permissions,
   both for the account:

   | Permission | For |
   |---|---|
   | Workers Scripts: Edit (or Write) | Uploading the service, and giving it its address |
   | Account Settings: Read | Finding the account |

   Let it expire after 30 days. Cloudflare shows it once: keep it in a password manager, and never in a file here, a message or a chat. If a permission is
   missing, publishing stops with an error that says so. Add it and publish again.
5. **The rule against floods.** If one address sends far more requests than a draft ever needs, Cloudflare turns it away before it reaches the service, so it uses
   up less of the daily limit. Open the domain `dobrica.sh`, then *Security → Security rules → Create rule → Rate limiting rules*:

   | Field | Value |
   |---|---|
   | Rule name | Draft service |
   | If requests match | *URI Path*, *starts with*, `/v1/` |
   | With the same characteristics | *IP* |
   | When rate exceeds | 30 requests in 10 seconds |
   | Then take action | *Block*, for 10 seconds |

   The free plan has one such rule. The service has limits of its own too, so it can be published before the rule is there.
6. **The rule that lets only the app's requests through.** Bots try addresses like `/.env` on every site. Cloudflare turns them away before they reach the
   service, so they don't use up the daily limit. In the same place, *Create rule → Custom rules*, with the name *Draft service: only the app* and the action
   *Block*. Choose *Edit expression* and paste:

   ```
   http.host eq "netrunner-draft-api.dobrica.sh" and not (
     (
       any(http.request.headers["origin"][*] eq "https://netrunner-collection.dobrica.sh")
       or any(http.request.headers["origin"][*] eq "http://localhost:8768")
     ) and (
       (http.request.uri.path eq "/v1/drafts" and http.request.method in {"POST" "OPTIONS"})
       or (http.request.uri.path eq "/v1/status" and http.request.method eq "GET")
       or (starts_with(http.request.uri.path, "/v1/drafts/") and ends_with(http.request.uri.path, "/live") and http.request.method eq "GET")
     )
   )
   ```

   - **Change it before publishing** a new address or method in `service/worker.js`, or a new address of the app. Otherwise Cloudflare blocks it, and the app
     says that online drafts aren't available.
   - `http://localhost:8768` is for [trying it](#trying-it) from this computer.
   - It doesn't stop someone who pretends to be the app. The rule against floods and the service's own limits are for that.
   - To check it, open `https://netrunner-draft-api.dobrica.sh/v1/status` in a browser: it shows Cloudflare's block page, while the app can still start
     and join a draft. *Security → Analytics* lists what was blocked.

## Every time

In a terminal, in the folder `service`:

| Command | What it does |
|---|---|
| `node publish.mjs --dry-run` | Builds it and uploads nothing |
| `node publish.mjs` | Publishes it |

It asks for the key without showing it, and doesn't store it. It publishes only what's committed. After a change to `static/draft/rules.js` or `names.js`, the
service has to be published again.

## Trying it

- **Before the release,** from this computer: `go run . -dev -port 8768 -draft-service https://netrunner-draft-api.dobrica.sh`. The service answers only the published app and
  this computer, so phones can't use it yet.
- **After it,** both draft types with phones on mobile data, and one of them locked for a few minutes.
- *Workers & Pages → netrunner-draft → Metrics*: how many requests and rows a draft uses, and whether answered pings count as requests.

## If something goes wrong

In all of these the app says that online drafts aren't available, and everything else in it works.

- **No new drafts:** set `NEW_DRAFTS` to `off` in *Settings → Variables*. Drafts that have started go on. Publishing sets it back to what's in `wrangler.jsonc`.
- **Everything off:** remove the address in *Settings → Domains & Routes*.
- **The key may have leaked:** delete it under *Account API tokens* at once.
