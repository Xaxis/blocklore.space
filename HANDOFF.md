# Handoff

Where Blocklore stands, for whoever picks it up next. BACKLOG.md is the plan and its history; this
file is the state. Updated 2026-12-24.

## What runs on its own

- **The site**, blocklore.space on Vercel. The hourly tick deploys it whenever claims, topics or
  snapshots change, and at least every 6 hours (`deployDecision` in `brain/src/tick.ts`).
- **The brain on the devbox**, as systemd user units (`tools/timers.sh`):
  - the daemon (`blocklore-brain.service`), always on, syncing with the site every minute (every
    10 s while a reader has a page open, 3 s in the admin), and restarting itself when the brain's
    code changes at HEAD;
  - ticks hourly, daily at 04:20 UTC and weekly on Monday at 05:10 UTC;
  - the lab in its own unit (`blocklore-lab.service`), which the weekly tick starts.

  Research runs up to 4 sessions a day and the evaluator nightly, all on the owner's Claude
  subscription; the plan's usage limit pauses them until it resets. Every tick commits, pushes and
  ships.
- **The owner's Overlook** (project `blocklore`) watches uptime, deploys, page counts, the daemon
  (`/api/v1/brain`'s `online`) and a heartbeat from each tick and the weekly lab
  (`brain/src/beat.ts`, URLs in `.env`). All read up; the lab's first run in its own unit, on
  2026-12-07, published 7 releases.

## Nothing waits for the owner

Each of these used to stop at the owner; since 2026-12-09 each is decided without them, and the
owner can still overrule any of it from the admin.

- **Held security findings** (SECURITY.md, T9, "No hold waits for the owner"). Code settles what
  needs no judgment each hour (`settleEmbargo`, from `brain/src/tick.ts`). The evaluator's nightly
  session first runs the disclosure review (`brain/src/security/disclosurereview.ts`,
  `brain/prompts/disclosure.md`): two verifiers on different models, test claims they must get
  right, and a decision in code that fails closed. A refused draft goes back to research's next
  task on its topic in code's words (`refusedSection` in `brain/src/redraft.ts`).
- **Role prompts.** A change to `brain/prompts/` merges after the gate and an independent review
  by a fresh reviewer that did not write it (CLAUDE.md, SECURITY.md). PRs #1 and #2 landed this way
  in 921173f after two review passes found 15 defects, all fixed; both PRs are closed.
- **Topics the gate policy does not list** keep the evaluator's closer checks but are not called
  contested in public, and carry no debate map (`listedFlags` in `brain/src/store.ts`).
- **ARCHITECTURE.md's open questions** and every `[~]` in BACKLOG.md are decided.

## Open

1. **Watch the weekly email's first sends.** It is live (fae62fb): readers ask on `/digest`,
   confirm from a mail through a button on `/digest/email`, and the daily tick's last step
   (`["digest", sendDigest]` in `brain/src/tick.ts`) mails each reader whose week is over, at most
   40 mails a day on the shared Resend team. A confirmation mail to Resend's test address was
   accepted on production on 2026-12-19. The first real digest goes out 7 days after the first
   reader confirms; the daily tick's digest step reads like `1 sent of 1 due, 1 reader` (the
   admin's overview counts readers). Nothing in it needs the owner.
2. **The disclosure review clears or refuses every hold within three nights.** Since 2026-12-09 it
   gave 17 clears, 14 holds and 4 refusals (`var/evaluator/disclosure.jsonl`), and the third hold
   of a candidate refuses it. 7 holds from 2026-12-18 are in their first or second round
   (`pnpm brain embargo list`).
3. **The lab's next weekly run** (2026-12-28) tests Core 32.1, 31.3 and 30.5 while 32.2, 31.4
   and 30.6 wait for their binaries (the journal says `tagged, files not published yet`), and moves
   to them on its own once bitcoincore.org has their SHA256SUMS.
4. **A scraper walks the time machine.** On 2026-12-24 the request log showed at least 10,000
   time-machine requests in 20 hours (8,539 addresses, 92% cache misses), every one a claim or
   topic at one of the 30 snapshot heights, from browser user agents on residential addresses in
   SG, US, BR, AR and MX. robots.txt and `noindex` already exclude these pages; this client ignores
   both. A claim renders in about 0.25 s and a topic in about 0.6 s, so it costs under an hour of
   function time a day, and each deploy empties the cache. The addresses grow by one per claim and
   topic with each snapshot. Count with `vercel logs requests ... -q 'requestPath:*/at/*'`; if it
   grows by an order of magnitude, a firewall challenge on `/claims/*/at/*` and `/topics/*/at/*`
   is the narrow answer (programs have the API's time machine).

## Done since 2026-12-09

- **Search engines hear of each change, and deploys stop sweeping the whole site**: neither
  Googlebot nor Bingbot read one page on 2026-12-31. After each deploy, ship sends the pages it
  changed to IndexNow (`brain/src/indexnow.ts`), which Bing (and so ChatGPT search, Copilot and
  DuckDuckGo) reads; `pnpm brain indexnow --all` sends the sitemap once. The 9,640 `curl/8.5.0`
  requests that day were `tools/deploy.sh` asking all 2,392 pages on both domains each deploy; it
  now asks them on one domain, and all of them only when code changed (28 or so otherwise).
- **Every claim and topic has a Markdown twin** for assistants and agents: the page's address plus
  `.md`, or the page's own address asked for with `Accept: text/markdown` (`web/lib/markdown.ts`,
  rewrites in `web/next.config.ts`). A claim's twin is its whole record in about 1.3 KB where the page
  is 57 KB: sources with quotes, the checks with the command that repeats each, every revision. It
  names the page as canonical in a `Link` header, so search engines index the page; each page names
  its twin in a `<link rel="alternate">`, and `/llms.txt` says where they are.
- **A crawler's page costs one request, not twenty**: Meta's indexer renders pages in a browser,
  and on 2026-12-31 it made 24,042 requests to read about 1,800: each page fetched every page its
  links pointed to (Next fetches a link's page when it scrolls into view, the bar's modes twice),
  plus the claim's reader reports from a function. Every link is now `web/components/Link.tsx`,
  which fetches on intent (pointer, touch or focus; biome refuses `next/link` elsewhere), and a
  claim page picks its reports out of `GET /api/v1/reports`, which the edge keeps for a minute.
  The daemon syncs once a minute when no page is open (it was every 20 s, 3,942 calls a day, the
  site's most frequent function), every 10 s while a reader has one open (`ctl:readers`, set by
  the public feed) and every 3 s in the admin (`syncWaitMs`). `robots.txt` lets assistants that
  fetch for a reader into the time machine; the sitemap's `lastmod` is left off pages whose date
  is unknown rather than set to every build. Vercel's bill for the project was $0.70 to $0.82 a
  day at the end of December (builds the largest part, then observability events and the Pulse's
  minutely rebuilds, which the crawler's prefetches kept due), down from $1.26 to $2.61 early in
  the month. The time machine's scraper (about 500 renders a day from rotating browser agents in
  many countries) is left alone: a per-address limit would not catch it and a challenge would
  stop assistants too.
- **The site deploys again after 39 hours of failed builds**: on 2026-12-30 at 02:29 UTC the
  evaluator published a correction that gave `software-supply-chain.verify-commits` its first
  `checks`, and the revision recorded the missing field as `checks: null`. The publisher's compile
  checked the claim as an object and passed it; the YAML it wrote did not load, so every hourly
  deploy from then failed on Vercel (41 of them, all showing "pnpm run build exited with 1") while
  production stayed at 48afc80. `before` may now record a field as null, meaning the claim did not
  have it yet, and replay removes it so older editions read as published (CLAIMS.md, "Revisions").
  The publisher reads every file back through the store's own schema before writing any
  (`unloadable` in `brain/src/publish.ts`), and `tools/deploy.sh` validates HEAD's store before
  uploading, so a store the build would refuse fails in seconds with the file and field in the
  error and in the Overlook heartbeat.
- **The lab no longer fails on a release tagged before its files** (1e023e0): Core tagged 32.2,
  31.4 and 30.6 days before their binaries, and the 2026-12-21 lab failed on the missing
  SHA256SUMS, which Overlook showed as down. A tag is now out once its signed list answers
  (`RELEASE_LIST`, `filesPublished`), for LND, Eclair and Core Lightning too; only the newest three
  tags are asked, so a changed download layout still fails.
- **No page scrolls sideways on a phone, down to 320 pixels**: `/about/security` did on every
  phone and `/verify/keys` on a 360 pixel one, because a one-column grid's implicit track grows to
  its widest word (a file path, `stamp:sign(mime=application/json)`). One zero-specificity rule at
  the top of the layout section gives all 37 one-column grids a track that may shrink; the
  two that flow into columns on a phone (`.feed-when`, `.row-side`) stay out. `tools/axe.ts`
  checks reflow at WCAG's 320 pixels as well as 390, and 46 pages pass it. Its first full run also
  caught the T4 source badge at about 3 to 1 contrast; it now uses T3's ink and keeps its dashed
  outline.
- **Guessed addresses land**: `/privacy` goes to SECURITY.md's section on readers
  (`/about/security#t5-readers`) and `/about/impact` to `/progress`, both asked for this week; a feed finder's `/feed`, `/rss` and `/atom.xml` and a crawler's `/security.txt` now reach the feeds and RFC 9116's file. The MCP 404s in the same log are by design: only the 2026-07-28 revision answers an unknown method with 404, and a server without auth has no OAuth discovery files. The
  about pages now give every heading to the fourth level GitHub's anchor, as they said they did.
- **The scene's band shows the chain while three loads**: on a phone the band sat empty for two
  to four seconds above the first words, the first thing a new reader saw. The still drawing that
  served only devices without WebGL now comes in the server's HTML and fades out as the scene
  draws (no fade under reduced motion). The scene check reads it in the HTML, faded once ready, and
  in view without WebGL.
- **A 404 hydrates instead of being thrown away**: every missing address under a view
  (`/claims/<typo>`, `/topics/<typo>`, `/security/<x>`) logged React error 418 and re-rendered
  the whole page on the client, since the shell drew the browser's path (Knowledge marked, its
  tabs) over a 404 rendered at build time for no path. The shell now draws for `useShellPath()`,
  which reads the 404 from the route tree the page hydrates from. Found by `nearcheck.ts` on
  production; a local production build had no page errors on any 404 after it.
- **The scene opens one WebGL context, not two**: it probed for WebGL2 with a throwaway context,
  then three made its own, on every page load. A CPU profile of the home page on a phone
  profile (4x slower CPU, SwiftShader) had the engine's setup as its longest task (1.8 s), most of
  it context creation and GPU work SwiftShader does on the CPU. The engine now makes the one
  context and hands it to three. Under SwiftShader the scene costs far more than on a real phone's
  GPU, so its numbers here are an upper bound, not a reader's.
- **A wrong address leads where the reader meant**: production's 404s for 2026-12-23 had claim
  links that took a comma along (`/claims/history.argument-bip103-gradual,` twice), a typo
  (`/claims/lightning.chanel`), a bare `/claims` and `/badge/claims`. The proxy now sends a path
  ending in such punctuation to the path without it (308), `/claims` goes to `/topics`, a badge
  without `.svg` to its file, and the 404 page offers the nearest claims or topics ("Did you
  mean"). `vercel logs requests -p blocklore -e production --since 24h -q 'httpStatus >= 400'`
  (with the token as `tools/lib/vercel.sh` sets it up) lists what readers asked for that had
  nothing. The four `POST /mcp` 404s there are stateless clients calling a method the server does
  not offer, as the newer revision says to answer.
- **A what-is question lifts the definition of what it asks about**: every definition claim
  sharing a word used to get the same lift, so "what is a channel" opened the definition of
  channel jamming and "what are Schnorr signatures" a definition of quantum migration. The lift
  now grows with how much of the definition's name (its id, past "what it is" and spec numbers)
  the question names. Bench hit@1 64.4% to 65.6%, MRR 0.779 to 0.786, none worse; the paraphrase
  probe 20 to 21 of 25 first, decoys unchanged. No claim defines a soft fork yet; "what is a soft
  fork" still opens the definition of soft fork activation.
- **A lab test that loses its port runs again**: on 2026-12-24 Bitcoin Core 31.3 was held with 2
  of 50 failed, and neither was Core's: another project's test servers took ports the run had been
  given (127.0.0.1:16601, where feature_chain_tiebreaks.py then waited 40 minutes on the stranger,
  and 127.0.0.1:11013) after `portBase` had chosen them free. A test whose node could not bind its
  own port, in bitcoind's words in the logs the runner keeps (both wordings, 31.x and 32.x), now
  runs once more on fresh ports, and the public test says why. A run's own network would end the
  race, but AppArmor here denies unprivileged namespaces their loopback. The held 31.3 run closes
  when next week's passes. `brain lab 31.3` (no `--version`) used to test every release; it now
  refuses.
- **Changes come 100 to a page**: `/changes` had grown to 2.5 MB of HTML (357 KB on the wire)
  at 1,373 changes and grows with every claim. It now shows the newest 100, and
  `/changes/page/<n>` the older ones, drawn at build.
- **Breadcrumbs for search results**: `PageHeader` turns its crumbs into a schema.org
  `BreadcrumbList` on every page that has them.
- **Search answers newcomers' plain questions**: the store's words for the supply cap, a majority
  attack and confirmation time; a topic's own definition first for "what is" that topic; lone
  letters from apostrophes dropped; then a newcomer's words for change, fresh addresses, the UTXO
  set, coin control, the mining hash, timestamps, high fees, lock-in, Taproot's hidden scripts and
  energy use; then going live, the first block, typos, miners' income, routing fees, not being
  able to receive, changing a txid, unasked-for deposits, the lowest fee, vanished payments, the
  longest chain, confirmations, pointing at a coin, a miner paying itself and miners switching
  off, with "in plain English" and the like dropped from the query. Bench: hit@1 44.4% to 64.4%,
  hit@5 95.0%, hit@12 88.8% to 96.3%, MRR 0.593 to 0.778; 25 paraphrases written apart from the
  golden set went from 4 to 20 first. Stemming measured neutral or worse and stays out (the note
  heads `core/src/search.ts`).
- **Every search offers to suggest the question for research**: search matches any of a
  question's words, so nearly every question finds some claim and the suggestion (shown only on
  no results) was out of reach; the queue had held two questions ever. The last row of any
  results now carries the question to `/gaps`. Enter pressed while the previous query's list is
  still on screen waits for the new results instead of opening one of the old ones, and each
  result names its topic by title rather than slug.
- **The brain places reader questions where claims share their words**: claims first, scopes only
  for a topic with nothing published or as the fallback, and one shared word is chance. On the
  golden set placement went from 86 to 132 of 160 on their topic. `outOfBounds` now also declines
  help taking or hiding coins, whose an address is and holding keys (EDITORIAL.md): the golden
  set's 15 refusals all decline (3 before), none of its 185 other questions does.
- **Link preview cards are drawn once**: the claim and topic cards were STALE on every fetch, so
  each scraper drew the card again in a function. `ImageResponse` sets `max-age=0,
  must-revalidate`, which Vercel reads as the lifetime of a card drawn on request; `ogCard` drops
  it so Next sends the static route's `s-maxage`, and the cards stay until the next deploy.

- **Crawlers stay out of the time machine** (2d9503d): every claim and topic at every past height
  was a page that crawlers rendered and nothing indexed. `robots.txt` disallows them, anchored so a
  topic like `attacks` stays crawlable.
- **The weekly email** (d5bbc34, fae62fb): double opt-in, the same answer for any address, caps of
  3 asks a visitor and 20 for the site a day, one-click unsubscribe (RFC 8058) that deletes the
  address, and the privacy text on `/about#digest`. Only the address, the day it was confirmed and
  the last day mailed are kept.
- **Pages a sixth the size, and link previews of their own page**:
  the 3D scene's 1,208 claims came inline in every page (387 KB of a 423 KB claim page); they are
  now `/scene.json`, fetched with the engine. Every page told link scrapers it was the homepage
  (`og:url`, `og:title`); now each carries its own, and claims and topics get their own card
  (`web/lib/ogcard.tsx`, drawn on the first share). The schema library no longer ships to readers'
  browsers: the words client components need are in `core/src/vocab.ts`, which has no zod, and
  `tools/client-check.ts` (in `pnpm lint`) fails if a reader-facing client component reaches zod
  again. Commits 0666d05, 44be4f9 and 40a7446, live since 2026-12-19: a claim page is 52 KB of HTML
  (13 KB compressed) and none of its scripts carries zod.
- **Search engines read the site as a dataset** (5105c23): `/` describes the site (schema.org
  `WebSite`) and `/about/api` the store (`Dataset`, CC BY 4.0, with the JSONL export and the
  OpenAPI file as downloads), from `web/lib/structured.ts`.
- The research loop reached all 8 topics added on 2026-12-09 (22 to 53 claims each).

## Done since 2026-12-02

- A usage limit is a pause, not a failed session (4656789): sessions exit 4, the summary says
  "limited", and the daily count leaves it out.
- The disclosure review (3fbdc06), hardened after review (921173f): a reviewer may answer
  `unknown`, which holds; a passage needs 15 to 80 words and is found at its source; unfixed
  wording without an advisory is refused unread; test claims borrow only one-subject pages that
  share nothing with the finding they test. The verifier now refuses exploit detail on any claim,
  and only research has WebSearch.
- Unlisted topics are no longer called contested; the unused `knowledge/proposals/` layout is
  removed (a proposal that spans BIPs is a topic); the Later list's topics are on the agenda;
  translations and regulation are decided against, with reasons (ec80b9b).
- Run logs with a hold now say their notes are withheld because part was held as a possible
  security finding, not "while the owner reviews".

## Working here

- Change `brain/` and `core/` only in a worktree: the ticks run the main checkout's working tree
  and ship HEAD.
- Merge fast-forward only, between :15 and :50 UTC, when all of these hold:
  - `var/control/jobs.json` is `[]`;
  - `flock -n var/loop/tick.lock` succeeds;
  - you have just rebased and run `pnpm lint` and `pnpm test` (and `pnpm build` when `web/` or the
    bundle changed).
- Never `git checkout -- <file>` to undo a test mutation on a file with uncommitted work: copy it
  aside first and copy it back.
- Deploy with `tools/deploy.sh`; `.claude/skills/verify/` says how to prove each feature.
