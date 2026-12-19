# The email digest

One mail a week, built by code from the daily digests, to readers who asked on `/digest` and confirmed from a link. The site keeps the readers in its Redis and sends through Resend (`RESEND_API_KEY`, the same sending key as admin sign-in, on a team other projects share); the brain's daily tick only says when.

<!-- covers: api:POST /api/v1/digest/subscribe, api:POST /api/v1/digest/confirm, api:POST /api/v1/digest/unsubscribe, api:POST /api/v1/digest/send, page:/digest/email -->

## Sub-features

- the mail (pure): `core/src/digestmail.ts`. `readAddress` (detectSecrets first, every kind but an email; lowercased), `dueWindow` (due once 7 whole UTC days have passed since `through`; a late send covers every day since), `daysIn`, `digestMail` (corrections first and in full; new claims by topic, busiest first, `TOPIC_LINES` = 3 each and "And N more on <topic>" linking the topic; 5 revisions, 10 BIP index changes; past `MAIL_LINES` = 40 the remaining topics are named with counts under "Also new"; HTML escaped), `confirmMail`.
- the store: `web/lib/subscribe.ts`. Keys under `dg:` (listed at the top of the file): a pending token for 2 days, the reader under an HMAC of the address (`ASK_SALT`), an unsubscribe token, the set of readers, one confirmation mail per address a day, mails sent per day. Caps: 3 asks a visitor a day; 20 asks a day for the site, counted before the address is looked at, so a day at its cap answers every address alike (and sends at most 20 confirmation mails); 40 digest mails a day. Without Redis and outside production it keeps state in memory and prints mail to the dev server's log instead of sending.
- routes: `subscribe` (JSON or a form; the same answer whether the address is new, waiting or confirmed), `confirm` (JSON or the button's form; a token works once), `unsubscribe` (RFC 8058 one-click with the token in the query, the button's form, or JSON; always succeeds), `send` (bearer `QUEUE_PULL_TOKEN`; counts only). Forms answer 303 to `/digest/email?result=<asked|confirmed|expired|unsubscribed|invalid|secret|limited|unavailable>`.
- pages: the form on `/digest` (`web/components/DigestSignup.tsx`, works without script); `/digest/email?confirm=<token>` and `?unsubscribe=<token>` show a button and change nothing when opened, so a mail scanner that follows links confirms nothing; noindex, no referrer. `/about#digest` says what is kept.
- the admin: the overview (`/admin`) has a tile with the confirmed readers (`digestReaders`), shown even while the brain is offline, since the site counts them. On dev, sign in with `BLOCKLORE_SITE=http://localhost:<port> pnpm brain admin-link` (the dev server needs `OWNER_EMAIL` and the same `CONTROL_KEY`) and POST the link's token to `/api/admin/auth` with an `Origin` header; the tile reads "1 email digest reader" after one confirm.
- the send: `brain/src/digest.ts`, the daily tick's last step, after `ship`. A day counts only once the deployed store holds all of it (`bundle.generated`), so a day is never skipped for want of a deploy. A refused Resend batch fails the step and leaves its readers due.

## How to reach it

- `pnpm dev` on 3721 (or `cd web && QUEUE_PULL_TOKEN=devtest npx next dev --port <port>` to drive `send`); mail lands in the dev server's output as `[digest] (dev, no RESEND_API_KEY) to <address>: <subject>`.
- `pnpm brain tick daily` runs the send against `BLOCKLORE_SITE` (production by default: do not run it to test).

## How to check it

Static: `pnpm lint`; `node --test core/test/digestmail.test.ts` (6 tests) and `node --test brain/test/digest.test.ts` (2).

Runtime, with `B=http://localhost:3721` and the dev server's log in `L`:

```sh
j() { curl -s -w " [%{http_code}]\n" -H "Content-Type: application/json" -X POST "$B$1" --data "$2"; }
j /api/v1/digest/subscribe '{"email":"Reader@Example.org"}'   # {"asked":true,...} [200], one "Confirm your Blocklore digest" in $L
j /api/v1/digest/subscribe '{"email":"reader@example.org"}'   # the same answer [200], no second mail
j /api/v1/digest/subscribe '{"email":"no-at-sign"}'           # "That is not an email address." [400]
T=$(grep -o 'digest/email?confirm=[A-Za-z0-9_-]*' $L | tail -1 | cut -d= -f2)
curl -s "$B/digest/email?confirm=$T" | grep -o '>Confirm</button'   # twice: the token still works after both
# backdate the confirmation (next dev only) so the reader is due today:
j /api/v1/digest/confirm "{\"token\":\"$T\",\"today\":\"$(date -u -d '-7 day' +%F)\"}"   # {"confirmed":true}
curl -s -X POST -H "Authorization: Bearer devtest" "$B/api/v1/digest/send"   # {"readers":1,"due":1,"sent":1,...}
curl -s -X POST -H "Authorization: Bearer devtest" "$B/api/v1/digest/send"   # "due":0: through moved on
U=$(grep -o 'unsubscribe=[A-Za-z0-9_-]*' $L | tail -1 | cut -d= -f2)
curl -s -X POST -H "Content-Type: application/x-www-form-urlencoded" --data "List-Unsubscribe=One-Click" "$B/api/v1/digest/unsubscribe?token=$U"   # Unsubscribed. [200]
curl -s -X POST -H "Authorization: Bearer devtest" "$B/api/v1/digest/send"   # "readers":0
```

Proves it when: the answers are as commented; the mail in `$L` has the subject "Blocklore: N new claims, ..., <first day> to <last day>", a section per topic with at most 3 lines and "And N more on <topic>: .../topics/<slug>", and ends with the unsubscribe link; a form post to `confirm` with a used token lands on `?result=expired`; `curl -s -X POST -H "Authorization: Bearer wrong" $B/api/v1/digest/send` is 401.

In production (never with a real address of anyone's but the owner's): `curl -s -o /dev/null -w '%{http_code}\n' https://blocklore.space/digest/email` is 200, `/digest` shows "By email, weekly", and `curl -s -X POST https://blocklore.space/api/v1/digest/send` is 401.

## Gotchas

- An address gets one confirmation mail a day: asking again the same day, even after unsubscribing, answers the same and sends nothing. Under test, ask from another visitor with `-H "x-real-ip: 10.0.0.2"`; the fourth ask from one visitor in a day is 429.
- `today` on `confirm` is honoured only outside production (`PRODUCTION` in `web/lib/kv.ts`).
- The Resend team is shared: keep `SENDS_PER_DAY` and `ASKS_PER_SITE` small. A reader past the day's cap is sent the next day, with the longer window.
