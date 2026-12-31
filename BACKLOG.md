# Backlog

Prioritized. Each item ends in a check that proves it. Milestones follow the founding brief; the
owner's later instruction (2026-11-20) was to choose the stack and keep building, so work runs
through the milestones without stopping at M0.

Status: `[x]` done and proven, `[ ]` open, `[~]` built but waiting on the owner (the question number
refers to ARCHITECTURE.md), `[-]` removed by the owner's decision, kept here as history.

## M0: foundations

- [x] ARCHITECTURE.md with assumptions, open questions and risks at the top
- [x] CLAIMS.md, the claim schema
- [x] SOURCES.md, the source registry with tiers, fetch methods and licenses
- [x] EDITORIAL.md, voice, neutrality and style
- [x] SECURITY.md, threat model and privilege split
- [x] This backlog

## M1: the store, ingest, checks, the first ten topics

1. [x] Workspace: `core`, `brain`, `web`; biome, TypeScript, `node:test` (not vitest: Node 24 runs
   the TypeScript directly); `pnpm lint` includes the style check (no dashes) over everything we write.
2. [x] `core`: zod schemas for claims, topics, proposals, debates, runs; the loader; the compiler to
   one bundle; the gate; canonical hashing and Merkle roots; the revision replayer (as of).
3. [x] `brain check`: schema, style, locators resolve, quotes found, code and chain checks, with a
   cache so re-runs are cheap; a report a person and a model can both read.
4. [x] `ChainSource`: the Esplora pair that must agree; Core RPC adapter (`CoreRpc`) written against
   the same interface for when Q1 is answered.
5. [x] Ingest adapters for T1 and T2 feeds: BIPs, Core, bitcoindev, Delving, Optech, Stack Exchange,
   transcripts; cursors; health. Also Core and Knots releases, BOLTs and Inquisition.
6. [x] `brain publish`: merge verified candidates, apply the gate, append revisions, refuse history
   rewrites, compile, commit as the owner.
7. [x] `brain review`: list, show, approve, reject, approve a topic.
8. [x] Seed ten topics through the full loop: UTXO model; proof of work and difficulty; halvings
   and supply; SegWit; Taproot; Lightning basics; fee market and mempool policy; self-custody
   basics; the BIP process; covenant proposals overview. Eight are published; self-custody (safety)
   and covenants (contested) went through the loop and wait whole at the owner's gate.

## M2: the public knowledge base

9. [x] Site skeleton on Vercel (project `blocklore`), deploy script that proves the live commit,
   security headers, Overlook counter.
10. [x] Topic pages with the depth dial and the ladder (concept, BIP, code, review, Optech).
11. [x] Claim pages: sources with quotes and check marks, checks with reader commands, revisions,
    hash and snapshot.
12. [x] Research log, corrections log, review queue counts, about, editorial and security pages.
13. [x] Screenshots at desktop and phone width, light and dark (`tools/shots.ts`), axe clean
    (`pnpm a11y`: 22 pages, every doc among them, 4 views each, no violations on 2026-11-20).

## M3: what changed, and proposals

14. [x] The Pulse: every revision as an event with time and height, "since block N", RSS global and
    per topic. Done: `/pulse` with the chain now (two explorers that must agree, read on the server,
    a minute old at most), BIP status moves, recent revisions and the upstream wire
    (`knowledge/wire.json`, written by ingest); Atom and RSS 2.0 of every change; an Atom feed per
    topic (`/topics/<slug>/changes.xml`, linked from the topic's rail); "since block N" and "on
    topic T" in the API (`/api/v1/changes?since=&topic=`) and MCP (`list_changes`); on the site,
    `/changes/since/<block or date>` lists every change after that moment, from a form on Changes.
15. [x] Daily digest: `/digest/<date>` compiled from the day's events (corrections first, new claims
    by topic, revisions, BIP index moves, runs), so every line is a published claim. A written
    summary on top would be a later choice, checked like claims.
16. [x] Proposal Tracker: one page per proposal, BIP status from the BIPs repo, implementations,
    objections and responses, dated stances (gated), live version-bit signaling. Done: the BIP index
    at a commit with its change history (`pnpm brain bips`), `/proposals` (consensus BIPs by status
    with the claims citing each) and `/bips` (the whole index, filterable); a page per BIP at
    `/proposals/<n>` for every BIP in the index (`/bips/<n>` redirects there), built by
    `core/src/bipview.ts` from the bundle alone: the entry as the index states it at its commit with
    a link to its text there, its recorded changes, every published claim citing it by topic and
    depth with contested claims, stances and arguments marked, and the code and pull requests those
    claims cite (no claim, no line); the same as `GET /api/v1/bips/<n>` and the MCP tool `get_bip`,
    linked from `/proposals`, `/bips`, Pulse, the digests, every claim's BIP sources and the sitemap.
    Done 2026-11-23: version-bit signaling, from the chain itself. The hourly `watch` step's block
    following reads every block's version in the tip's difficulty period from both explorers, which
    must agree on it as on each hash, time and target (no second reader, timer or commit), at most
    about a minute a run; `core/src/signaling.ts` counts BIP 9's prefix, each bit 0 to 12, BIP
    320's bits 13 to 28 apart (never as signaling) and versions without the prefix, and keeps the
    last period's final tally; `knowledge/chain/signaling.json` goes in the watches' commit.
    `/proposals` shows "Version bits this period" (heights, blocks so far of 2016, the block it is
    as of, a row per deployment bit any block set or "No block set a deployment bit", the BIP 320
    count, the last period beside it), as do BIP 9's and BIP 320's pages; `GET /api/v1/signaling`,
    the MCP tool `signaling` and `pnpm brain signaling` (read-only) give the same. Counts and
    shares only, never a forecast. A deployment's name shows only from Bitcoin Core's mainnet
    `chainparams.cpp` at its newest release (v32.1: no deployment on bits 0 to 12, `DEPLOYMENT_TESTDUMMY`
    on bit 28, never active), so a BIP page shows its bit's row once a release defines one.
    Done 2026-11-24: implementations in Bitcoin Core's own words. The hourly `core bips` step (after
    `bips`, and in `pnpm brain bips`) reads `doc/bips.md` at bitcoin/bitcoin's head commit and
    writes `knowledge/core-bips.json` only when an entry changed: each entry's text (links and
    emphasis taken out), the BIPs it names, the first version it names and its pull requests, at the
    first commit read with those words, and every change per BIP since (added, removed, text).
    A BIP Core lists shows "In Bitcoin Core" on its page, Core's words quoted with the other BIPs
    the entry covers, its pull requests and the entry's line at the pinned commit; `/bips` and
    `/proposals` say since which version; `bitcoin_core` in `GET /api/v1/bips/<n>` and `get_bip`.
    First reading: 64 entries naming 74 BIPs at `dbe9eacd17`. Other implementations (btcd, LND,
    libsecp256k1) still appear only where a claim cites their code.
    Done 2026-11-30: Bitcoin Knots beside Core, in Knots' own words. Of the other implementations
    only Knots publishes a list of the BIPs it implements (btcd, LND, libsecp256k1, BDK,
    rust-bitcoin and Floresta publish none), `doc/bips.md` in bitcoinknots/bitcoin, in Core's format.
    One reader and one view for both (core's `BIP_LISTS`; `parseBipList`, `refreshBipList`,
    `bipInList`): the hourly `knots bips` step (after `core bips`, and in `pnpm brain bips`) reads it
    at the head of the default branch the remote names (not a hard-coded one) and writes
    `knowledge/knots-bips.json` only when an entry changed, with the same entries and change
    history. Knots' release names (`v28.1.knots20250301`) are its versions as written; its pull
    requests in bitcoinknots/bitcoin are kept with their repository. A BIP Knots lists shows "In
    Bitcoin Knots" on its page after "In Bitcoin Core", each its own project's statement, quoted,
    never compared; `/bips` and `/proposals` have an "In Bitcoin Knots" column beside Core's;
    `bitcoin_knots` in `GET /api/v1/bips/<n>` and `get_bip`. First reading: 65 entries naming 74
    BIPs at `b4c8f9f4aa` (`29.x-knots`). The same reader read Core's list unchanged.
    Done 2026-11-24: no pin to keep by hand. The hourly `chainparams` step reads `CMainParams` in
    `chainparams.cpp` at Bitcoin Core's newest release (the tag's commit, from git) whenever that
    release changes, with each deployment's bit, start time, lines and the BIPs its comment names,
    into `knowledge/chain/chainparams.json`, so a release that defines a soft fork's deployment
    names its bit on `/proposals` and on its BIPs' pages within the hour. Its first reading
    reproduced the hand pin exactly (v32.1, `f0de87f0`, lines 132 to 137); the parser reads
    v0.13.1's CSV and SegWit and v22.0's Taproot from the real files.
    Done 2026-11-24: the Lightning specification beside the BIPs. The hourly `bolts` step (and
    `pnpm brain bolts`) reads BOLT #0, the specification's own index, and every BOLT it lists at
    lightning/bolts' head, hashing each text, into `knowledge/bolts.json`, and records a change when
    a BOLT is added, removed or retitled or its text's hash moves, so a reader sees when the
    specification changed under a claim that cites it. `/bolts` and a page per BOLT
    (`/bolts/<n>`) show the claims citing it, grouped as a BIP's page groups them (one shared
    `citingGroups` and `CitingClaims`), with `GET /api/v1/bolts[/<n>]` and the MCP tool `bolts`.
    First reading: BOLTs 0 to 5 and 7 to 12 at `191462825a`, 31 published claims citing nine.
    Left: objections and responses, and dated stances,
    which wait on gated `argument` and `stance` claims that cite a BIP (the page marks them once
    they publish); owners, which the index names but the store leaves out on purpose (a BIP's text
    names them). Decided 2026-12-09: a proposal that spans several BIPs is a topic (`segwit`,
    `taproot`, `covenants` already gather their BIPs' claims, and each BIP's page groups its citing
    claims by topic), so the `knowledge/proposals/` layout no one wrote or showed was removed.

## M4: Ask the Brain (removed 2026-11-21) and the research queue

17. [-] Ask the Brain: retrieval over claims (BM25 with a glossary of reader words and a
    definition boost, measured on the golden set), synthesis with checked citations
    (`core/src/ask.ts`), refusal of secrets, prices and advice, a daily budget and per-visitor
    limits in Redis, an answer cache, and the claims alone whenever no checked answer can be
    written. `/ask` and `POST /api/v1/ask`. Coverage is the model's verdict (answered, partial,
    not covered), scored against the golden set's labels. Removed by the owner's decision on
    2026-11-21: readers bring their own model through the MCP server (`/connect`), so the site
    runs none. The pipeline in `core/src/ask.ts` stays for the owner's bench (item 29).
18. [x] Public research queue, now reader suggestions. Done: any reader suggests a question in
    the box on `/gaps` (a search with no match hands its words over in `#suggest=`); `POST
    /api/v1/queue` takes `{"q"}`, runs the secret detector, strips links and contacts, counts
    repeats, and takes 5 a day from each visitor and 200 a day for the site; `/gaps` lists
    triaged suggestions only; the owner triages in the admin, the brain with `pnpm brain queue
    pull|accept|research|answer|decline` over bearer-token endpoints. Until 2026-11-21 only an Ask
    answer's signed ticket could queue a question, and `/queue` was its own page; both went with
    Ask. Done 2026-11-25: an accepted question reaches research. Until then the admin said the
    brain triaged on its daily tick and nothing did, and a question set to "Being researched" sat
    there. Now the hourly tick pulls every question, so the owner's triage reaches the brain; the
    planner places each accepted question on the topic search finds nearest, as the gap map places
    golden questions, and takes that topic after reported claims and before any other gap; the
    task carries it in an escaped `<question>` element labeled as data, and one that reads as
    instructions to a model never reaches research. The run's public record lists the questions in
    `asked`, the brain keeps which runs carried each in `var/queue/taken.json` (a run that
    publishes nothing counts too, so one hard question cannot hold research), and `/gaps`, `GET
    /api/v1/queue` and the admin link each question to the runs that carried it; the admin also
    shows the nearest topic or says research cannot place it. Done 2026-11-26: the brain triages
    and answers by itself, so a question needs no one between the box and its answer. Each hour,
    after the pull, it accepts a waiting question search places near a published claim, unless it
    reads as instructions to a model; research names in run.yaml `answers` the claims that answer
    each question its task carried, publishing keeps that privately (`var/queue/answers.json`, so a
    held claim is never named before it publishes), and once every named claim is decided and one
    is published the brain marks the question answered with them. It acts on a question once per
    step (`var/queue/brain.json`), so the owner's later choice stands (`brain/src/answers.ts`,
    `pnpm brain queue auto`). Done 2026-11-26: nothing waits for the owner. A question is placed by
    its own words (without the "bitcoin" that matches nearly every claim's sources) on the agenda
    topic whose scope is nearest, else the nearest published claims' topic, so one on a topic with
    nothing published yet reaches research there (`placeQuestion`, the admin places it the same
    way); one that reads as instructions to a model, asks for a price prediction or trading
    advice, or that nothing places is declined with a note the admin shows. The owner can change
    any status, and the brain never acts on a question twice.
19. [-] Lightning boosts that buy priority, never conclusions. Dropped 2026-11-23 (Q3): paying to
    move a question up would let money steer what the record covers.

## M5: agents, snapshots, safety, debates

20. [x] `/api/v1` read API with documentation (API.md, `/about/api`); BM25 search by POST so
    reader text never sits in a logged URL; `/llms.txt` and `/llms-full.txt`;
    `/exports/claims.jsonl`.
21. [x] `/mcp` server with read-only tools: search claims, get claim, list and get topics,
    changes since a height, get and list BIPs. Stateless; serves 2026-07-28 and the
    initialize-era revisions. `/connect` shows readers how to add it to Claude Code, Claude,
    Cursor and VS Code.
22. [x] Snapshots: canonical hashes, Merkle root, OpenTimestamps proof, `/verify` instructions and
    a verifier script (`pnpm verify:snapshot`), audit paths on claim pages. [x] signature with
    OrangeCheck (ORANGECHECK.md, `pnpm verify:orangecheck`, `/verify/keys`).
23. [x] Safety Desk: threat-model guide and a sourced scam-pattern library (all gated). Done
    2026-11-24: `/safety` (a Security tab) groups the people-facing threats on the map by threat
    model (what you hold, who can learn that you hold it, where you live and travel) and the scam
    patterns (`core/src/desk.ts`), each with the published claims the threat map links to it; the
    `safety_desk` MCP tool gives the same. Next: the claims themselves. On 2026-11-30, 11 of its 12
    threats are explained by 35 published claims (2 on 2026-11-24), each linked by research itself
    once it published (42); physical coercion is still being researched through the gap map, which
    needs no one.
24. [x] Debate Maps: argument graphs with empirical and value nodes. Done: the rules a map keeps
    (`core/src/debateview.ts`, CLAIMS.md "Debate maps"): every node a published claim, value nodes
    attributed stances or arguments under a position, empirical nodes facts, mechanisms, events or
    traces, definitional nodes definitions, edges inside the map, every position with a value node,
    a question and labels in a neutral voice naming no one, and a contested topic. `brain check`
    reports on a run's `debates/*.yaml` beside its claims so research can repair them; `brain
    publish` writes a map only when it keeps every rule against the store after the commit, keeps
    one waiting on gated claims in `var/review/debates/` and retries it on every commit to the
    store, and drops one built on an evaluator test claim. The bundle rebuilds each map from the
    published claims, so a withdrawn node drops out and a map that then breaks a rule is hidden.
    `/debates`, `/debates/<slug>` (positions side by side with holders and dates, the shared ground,
    supports and rebuts as lists), a link on each topic it is filed under, `GET
    /api/v1/debates[/{slug}]` and the MCP tool `debates`. Done 2026-11-23: the owner's veto over a
    whole map, from the admin's Debate maps page (`debate.withdraw`): the file keeps the map and
    gains a `withdrawn` record, its claims stay published, every list drops it, its page and the API
    say when and why, and no map publishes under its slug again. Done 2026-12-09: research may write
    a map (`brain/prompts/research.md`, "A debate map", and the role's `./debates/**` write
    permission), and only on a topic the gate policy lists as contested: its task says which. Done 2026-11-30: the
    evaluator reviews a map's framing (`brain/src/framing.ts`, `core/src/framing.ts`): once every
    node is published, two verifiers on different models must accept its question, labels and sides
    and reject a test copy with one value claim moved to the other side; a fooled, failed or silent
    verifier holds it, a rejection drops it with the reasons, and the map's file and page record
    the review. Done 2026-12-09: both prompts landed after the gate and an independent review
    (SECURITY.md, "Separation of roles"), not the owner's, after waiting 9 and 10 days for it. Covenants, the topic `brain/policy/topics.yaml` marks contested, now has
    13 published claims, so a map on it can publish as soon as research may write one (a map on
    data carriers needs a topic for it marked contested).

## M6: payments, time, Nostr

25. [x] Time machine: a topic or a claim exactly as Blocklore stated it at a block height or a
    UTC date (`/topics/<slug>/at/<moment>`, `/claims/<id>/at/<moment>`, every topic at
    `/topics/at/<moment>`, linked from each sealed edition on `/verify`), with what changed
    since; `?at=` on the claim and topic API, `at` on the MCP tools `get_claim` and `get_topic`.
26. [x] Nostr publishing of digests and snapshots (Q5). Snapshot stamps and the owner's records
    publish (`pnpm brain orangecheck publish`, the hourly tick). The channel people follow
    (ORANGECHECK.md, "The Nostr channel"): its own HKDF sibling key, NIP-05 at
    `/.well-known/nostr.json`, the daily digest as a NIP-23 article and a note per sealed edition,
    behind the owner's "Post to Nostr" switch in the admin (off by default), with the next notes
    previewed under it and two relays for published. The owner turns it on.
27. [-] L402 tier for heavy automated use. Dropped 2026-11-23 (Q3): reading stays free for people
    and programs; heavy users fetch the export.

## The loop

28. [x] Timers on the devbox: `pnpm brain tick` and `tools/timers.sh` (systemd user units, one
    lock): ingest, the BIP index, proof upgrades and the queue hourly; `brain recheck` daily (the
    30 stalest claims read again, failures public in `knowledge/rechecks.json`); bench weekly; each
    tick commits, pushes and deploys when the site is behind. Installed and running since
    2026-11-20. Research sessions are no longer a timer: the daemon runs them continuously (4 a day,
    30 minutes apart, on the owner's subscription), pausing when the plan's limit is reached. Moved on: live signaling with the proposal pages (item 16), budget
    alerts (SECURITY.md).
29. [x] Golden question set (200, `brain/bench/golden.yaml`) and `pnpm brain bench`:
    retrieval hit rates and answer scores per kind in `knowledge/bench.json`, which feeds the gap
    map. An internal measurement the owner runs: search is refreshed weekly by the timer, answers
    are scored on demand (paid). The public scorecard (`/scorecard`, `/api/v1/scorecard`) was
    removed with Ask on 2026-11-21.
30. [x] Gap map: `core/src/gaps.ts` compiles what the store lacks into the bundle (golden questions
    the store answers only in part or not at all in the bench's last scored run, placed on the
    nearest topic by search; thin depths; failed rechecks; review counts), shown at `/gaps` and
    `/api/v1/gaps`, linked from each topic. The research tick takes the topic with the most open
    gaps and gets them in its task (`brain/src/plan.ts`, `pnpm brain gaps`). Reader suggestions
    the brain accepted go before any gap (18). Since 2026-11-30 an agenda topic no session has
    started on in 14 days, or ever, goes before the gap ranking too: transactions and
    wallet-standards had never had a session, since a topic with nothing published scores 5 and
    topics whose gaps keep coming back stayed above it. Left: contradictions between published claims beyond
    failed rechecks, and proposing new agenda topics for questions near none.
31. [x] Weekly self-review of the loop (2026-11-23, after research went three days without a
    session while every slot went to the evaluator and nothing said so). `core/src/loopreview.ts`
    compiles one UTC week, Monday to Monday, from the daemon's sessions, the run logs, the
    evaluator's decisions, rechecks, reader reports, the agenda, the gap map and the review queue:
    the week's counts, and findings, each a fixed code with its numbers and evidence (research gone
    longer than 2 days, and why: paused, no subscription, research off, every topic in review, or
    the evaluator taking the slots; a test claim let through; a gated claim waiting over 3 days;
    failed rechecks; a source's quote failing twice; reader reports open past a week; a rule broken
    by 3 claims; 3 drafts a verifier rejected for restating a published claim it names, added
    2026-11-30; agenda topics no session touched in 14 days). One the owner can act on carries an
    existing admin command as a proposal; a lesson is built from the rule's own description, never
    from a model's words. The weekly tick writes `var/loop/reviews/<week>.json`, the daemon
    carries the latest to the admin's Weekly review (`/admin/loop`), whose buttons send only when
    pressed, and `pnpm brain review-loop` prints any week. Left: proposed changes to the role
    prompts as pull requests (they merge after the gate and an independent review); findings on research quality
    beyond counts (claims the verifier keeps sending back for the same reason).
    Done 2026-11-30: the commonest reason a verifier rejected a draft outright was that it restated
    a published claim: 10 of the 15 outright rejections from 27 to 30 November, each after a full
    verifier session, 6 of them a claim on another topic (BIP 30's rule drafted under
    consensus-security, already published as `utxo-model.bip30`). Research saw only its own topic's
    claims. Now
    its context also has `elsewhere.tsv`, every current claim on other topics nearest the topic's
    scope first (`byNearness` in `core/src/search.ts`, `elsewhereFile` in `brain/src/research.ts`),
    and its task says to search it before drafting and to place a claim already said in the layout
    rather than draft it again. The drafts waiting for the evaluator come with their statements
    too (`waiting.tsv`): research had only their ids, so it could not tell that a claim it was
    about to draft already waited. Word overlap alone was measured as a check on the 586 past
    decisions and rejected: at any threshold it flagged about as many published claims as
    restatements.
    Done 2026-11-24: a claim the verifiers only asked to revise is no longer lost. In the 24
    November batch 6 of the 8 real claims the verifiers read failed only on "revise", and every
    such verdict came with the verifier's own rewording, which the evaluator threw away. Now the first
    verifier's rewording goes back to the queue once and is checked afresh like any claim (the
    disclosure gate, the recheck, the rules, two new verifier sessions), and its review record
    says whose words it is (`requeueRevision` in `brain/src/evaluator.ts`); what still fails, and
    drafts revised with no rewording, reach research's next run on the topic as drafts a verifier
    judged fixable (`brain/src/redraft.ts`), by id and statement only, never the verifier's
    words.
32. [x] The brain daemon (ADMIN.md): `pnpm brain daemon` under `blocklore-brain.service` syncs with
    the site every minute (10 seconds while a reader has a page open, 3 while the admin is), applies
    the owner's signed commands (approve and reject bound to content hashes, settings, lessons,
    agenda edits, ticks, ship, start and stop a research session), and schedules research sessions
    as the owner set them: off, daily at an hour, or continuous with rest, a daily cap and the
    budget. The research role streams its turns to the admin; the owner's lessons and focus reach
    its task. Since 2026-11-21 every session runs on the owner's Claude subscription, never an API
    key, and the plan's usage limit pauses research until it resets.
33. [x] The admin (ADMIN.md): `/admin`, signed in by a one-time mailed link (or `pnpm brain
    admin-link`), with the review queue, research control and its live feed, runs and spend, the
    agenda, lessons and focus, triage of reader suggestions, and settings. Ask's switch and
    budget went with Ask on 2026-11-21.
34. [x] One app, not pages (the owner's decision, 2026-11-21). A persistent 3D scene of the store
    (`web/components/scene/`) beside a docked panel that every view renders into; six views in
    the bar (Explore, Changes, Proposals, Proof, Method, Connect; `web/lib/nav.ts`), with every
    URL still working on its own and `/topics` redirecting to `/`. No model for readers: `/ask`,
    `/scorecard` and `/queue` are gone, `/connect` shows how to bring your own over MCP, and
    suggestions live on `/gaps`. Proves it: every view at desktop and phone width, light and
    dark, axe clean, and no fact shown only in the scene.

## The security watch

35. [x] Threat map, watches, disclosure gate, lab, `/security` (ARCHITECTURE.md, SECURITY.md T9):
    40 threats over eight layers in `knowledge/security/threats/`; seven watches on the hourly tick
    (pools, block gaps, timestamps, difficulty, reorgs, advisories, node versions) with documented
    thresholds; the weekly lab running Bitcoin Core's own functional tests for known vulnerability
    classes in regtest against the verified release; the embargo with the owner's admin page;
    thin threats as research gaps; watch and lab feed events; MCP tools `threats` and `watches`.
36. [x] Advisories on their threats (`core/src/advisories.ts`, `brain/src/security/advisorylog.ts`):
    every advisory the watch has read is kept in `knowledge/security/advisories.json` and filed by
    code under six explicit rules, strongest first (the owner's placement, its page in the
    threat's record, a CVE or GHSA id the threat lists, every advisory of a project, a threat
    term in its title, the owner's words for the threat in its title), with the owner's
    `knowledge/security/advisory-map.yaml` holding the words, projects, placements and vetoes.
    `/security/<threat>` lists its own advisories, each saying which rule filed it and quoting the
    words of a match by words; `/security` shows each advisory's threats; one nothing files is
    listed on `/gaps` and in `GET /api/v1/gaps` for the owner to map, never for research; the
    MCP tool `threats` carries them. `pnpm brain advisories` prints the matching. Proves it: on
    2026-11-23, 34 advisories read, 23 filed under 6 threats, 11 to map; a test for each rule.
    Done 2026-11-26: the 11 no longer wait for the owner. A seventh rule, `claim`, files an
    advisory under a threat when a published claim the threat lists cites its page or names its
    id, so research files one by explaining it; and each unmapped advisory rides into the research
    task of its project's topic (all 11 on p2p-network, where 22 of Bitcoin Core's 24 filed
    advisories are), escaped as data, with the ask to write claims citing it and name the threat
    they explain (42).
37. [x] The gate policy from the admin. The control exists (2026-11-23): the admin's Gate policy
    page (`/admin/policy`, `core/src/gatepolicy.ts`, `brain/src/policy.ts`) shows every topic on
    the agenda or published with its flags as `brain/policy/topics.yaml` sets them and how many
    of its claims wait, and the owner sets a topic's contested and safety flags and adds or
    removes contested terms there; the brain's job edits the file keeping every other line,
    commits it as the owner's and ships it. Decided 2026-12-09, so nothing waits for the owner: a
    topic the file does not list (`consensus-security`, `p2p-network`, `cryptography`,
    `software-supply-chain`, `transactions`, `script`, `wallet-standards`,
    `bitcoin-core-development`) keeps the gate's closer checks, as the evaluator decides every
    claim on it without anyone, but is not called contested in public (`listedFlags` in
    `brain/src/store.ts`): until then those 8 showed readers a "Contested topic" badge only because
    no one had listed them, and research could have drafted a debate map there. No `security`
    group: `/security` is security's own place, and its topics stay under protocol and
    foundations. The owner can still set any of it on the Gate policy page.
38. [x] The record against NVD (`brain/src/security/nvd.ts`, `checkCve` in
    `core/src/advisories.ts`): every CVE id a threat's record or terms name, and every
    advisory's, is looked up in NVD's public CVE API 2.0 (no key, 6.5 seconds apart, each record
    asked again only when it may have changed, 8 a run on the advisories watch). Each threat's
    page shows "Checked against NVD": whether each id exists, what NVD says it affects, since
    when, and a finding for the owner when NVD has no record, rejected it, or names another
    product than its advisory or cited page implies; the record is never changed to match.
    Proves it: on 2026-11-23, 21 CVE ids checked, 17 found, 8 mismatched (four replacement
    cycling ids NVD has no record of; OpenSSL, Trezor firmware, Libbitcoin Explorer and xz named
    where no Bitcoin project was expected), and 4 of the advisories' 32 ids not in NVD yet.
39. [x] Watch and lab alerts as Nostr notes (item 26): a note when a watch changes state and when
    a lab run passes. A failing run, and anything the embargo or the disclosure gate holds, never
    goes out (`noteScreen` in `core/src/nostr.ts`).
40. [x] More lab coverage. Done: the lab on every maintained Core major (`maintainedReleases`,
    `MAINTAINED_MAJORS` = 3 per https://bitcoincore.org/en/lifecycle/): the newest point release
    of each, one after another under `heavy`, each with its own test list and its own pass
    through the disclosure gate, one run per release in `lab.json` (up to 12 of each major);
    `/security` shows each release's run newest first, a threat's page each test by release, and
    the MCP tools `watches` and `threats` carry the same. Releases before 32.0 write their
    `config.ini.in` components as `@X_TRUE@` prefixes, which `configIni` now fills, and the tests'
    ports start where nothing on the machine listens (`portBase`), since another project's server
    on 11600 failed a test and held a false finding. Proves it: on 2026-11-23, 31.3 (11 of 40
    builder signatures good, 47 of 47 passed, tests 285 s, whole run 416 s) and 30.5 (13 of 40, 45
    of 45, 294 s, 304 s) beside 32.1's run of 2026-11-22. Done: libsecp256k1's own `tests`,
    `noverify_tests` and `exhaustive_tests`, built with gcc from the copy each release ships, with
    the defines and modules read from that release's own CMake files (`secpBuild` in
    `brain/src/security/secp256k1.ts`), run in their default settings, recorded as
    `secp256k1/<program>` in the release's run and embargoed like any failing test; mapped to
    `signature-library` and, for the deterministic nonce tests, `nonce-reuse`. Proves it: on
    2026-11-23, 32.1 (libsecp256k1 0.8.1) 50 of 50, 31.3 (0.7.2) 50 of 50 and 30.5 (0.7.1) 48 of
    48, each program passing on each; 104 to 151 s of build and test time added per release.
    Done: LND's newest release (`brain/src/security/lnd.ts`), checked as LND's own
    `scripts/verify-install.sh` checks it with the script and keys read from LND's repository at
    the tag, built with the Go its `go.mod` names (from go.dev, SHA-256 checked, everything under
    `var/security/lab/go/`), its own unit tests of contractcourt, htlcswitch, lnwallet, sweep and
    watchtower/lookout run as `make unit` does, each package one lab test (`lnd/contractcourt`),
    mapped to `old-state`, `pinning` (contractcourt only) and `lightning-bugs`; every run records
    its project, a failing LND run goes to LND's contact alone, and `/security` and each threat's
    tables show LND's runs as LND's. Proves it: on 2026-11-23, LND 0.21.8-beta (manifest matched;
    4 of 16 maintainer signatures good and roasbeef's good but made by a subkey that expired on
    2026-10-29, 5 by LND's own count, its minimum) 5 of 5 passed: contractcourt 34.4 s,
    htlcswitch 63.2 s, lnwallet 11.8 s, sweep 3.1 s, watchtower/lookout 0.1 s; tests 112.6 s,
    whole run 138 s with Go 1.26.10 and the modules already in place (326 s the first time). About
    2 GB under `var/security/lab/go/`: Go 270 MB, its archive 64 MB, modules 641 MB, build cache
    1 GB. Channel jamming and replacement cycling stay unmapped for LND: no unit test exercises a
    defense against either (`lnd.ts`'s header says why).
    Done: LDK's newest release (`brain/src/security/ldk.ts`). LDK publishes no release files, so
    the lab checks its signed annotated tag: the signature over the tag object must be good by a
    key LDK's SECURITY.md lists both at the tag and at the release before it (each fetched by its
    fingerprint from keys.openpgp.org, or from keyserver.ubuntu.com when that has none), the tag
    must name itself and the commit checked out, and the tree must be clean. Built with Rust stable
    from static.rust-lang.org (each archive checked against its `.sha256` and the channel
    manifest, all under `var/security/lab/rust/`), with a Cargo.lock resolved at the release's
    first run and kept, then `--locked --offline`. Four modules of the `lightning` crate, each one
    lab test (`ldk/ln/monitor_tests`), mapped to `pinning` (chain/package, ln/monitor_tests),
    `old-state` (ln/functional_tests, ln/monitor_tests) and `lightning-bugs` (all four); a failing
    LDK run goes to LDK's contact alone, and `/security`, each threat's tables and the MCP tools
    show LDK's runs as LDK's. Proves it: on 2026-11-24, LDK 0.2.8 (tag v0.2.8 naming 254bc9687d,
    its signature good by Matt Corallo's key 07DF3E57A548CCFB7530709189BBB8663E2E65CE through the
    signing subkey that has signed every signed LDK release since v0.0.107; all 6 listed keys
    fetched, Jeffrey Czyz's from keyserver.ubuntu.com since keys.openpgp.org has none) 4 of 4
    passed, 156 tests: chain/package 12 in 0.1 s, ln/functional_tests 99 in 16.4 s,
    ln/monitor_tests 27 in 2.7 s, ln/onion_route_tests 18 in 1.1 s; tests 20.3 s, the crate's
    tests built in 239 s (each run clones afresh, so each rebuilds), whole run 462 s with every
    step waiting on `heavy`'s load gate. The first run took 389 s: Rust 1.100.0 fetched (123 MB of
    archives, 599 MB unpacked), 123 crates resolved and fetched (334 MB), the build 273.2 s (559 MB
    of build output). Three runs that day, all 4 of 4; every test `ldk.ts`'s header names passed
    in each. About 1.6 GB under `var/security/lab/` for LDK in all. Channel jamming and replacement cycling stay
    unmapped for LDK: the crate has no jamming defense to test, and no test puts its claim
    rebroadcasting under a cycling attack (`ldk.ts`'s header says why).
    Done: Eclair's newest release (`brain/src/security/eclair.ts`), with no JDK on the devbox and
    nothing installed for it. Its tag is lightweight, so the lab checks it as its release notes
    say: the key id the notes name must end a fingerprint pinned in `ECLAIR_KEYS`, that key comes
    from acinq.co into a keyring of its own, `SHA256SUMS.asc` must decrypt good by it, the
    eclair-node zip must match the sums gpg says were signed, and the full commit in its jar's
    manifest must be the commit the tag names, checked out clean. Then Temurin (the JDK the notes
    name) and Maven (the one Eclair's wrapper pins), each checked against a hash pinned in code, the
    publisher's own hash file and its signature by a key fetched by fingerprint, unpacked under
    `var/security/lab/java/`; HOME, every JVM's user.home, the temporary folder and the Maven
    repository are the lab's. The first run resolves dependencies online with
    `--strict-checksums` and keeps the SHA-256 of each (`resolved.sha256`); later runs check them
    and go offline. Six groups of eclair-core suites, each one lab test (`eclair/channel/states`),
    mapped to `old-state` (channel/states, transactions), `replacement-cycling` (channel/states,
    channel/publish, blockchain/bitcoind/ZmqWatcherSpec) and `lightning-bugs` (all six); pinning
    and channel jamming stay unmapped (`eclair.ts`'s header says why). A failing run goes to
    Eclair's contact alone. Proves it: on 2026-11-26, Eclair 0.14.6 (tag v0.14.6 naming
    50e046ef6f; the notes name key E04E48E72C205463, Fabrice Drouin's
    55092314AD0547C59BDB7AE8E04E48E72C205463, and SHA256SUMS.asc was good by it;
    eclair-node-0.14.6-50e046e-bin.zip matched and its jar names the commit checked out). Temurin
    21.0.12.1+1 and Maven 3.9.9 each matched its pinned hash, its published hash and its
    signature (563 MB under `var/security/lab/java/`, 207 MB of it the archives). Built in
    530.7 s, and the zip it built was byte for byte the one ACINQ signed, on Ubuntu 24.04 rather
    than the 26.04.1 the notes ask for. 1061 dependency files resolved and kept (754 MB). Groups:
    blockchain/bitcoind/ZmqWatcherSpec 12 tests in 82 s, channel/states 816 tests in 21 suites in
    109 s, crypto 90 in 12 suites in 8.2 s, router 181 in 11 suites in 33.1 s (1 ignored),
    transactions 54 in 7 suites in 4.1 s, all passed; channel/publish 132 of 152 passed in 7
    suites in 1182 s, and its 20 failures were all ReplaceableTxPublisherSpec's HTLC fee bumping
    tests timing out (50 s) while bitcoind generated 144 regtest blocks, with the devbox's load
    average between 48 and 67. 5 of 6 groups passed; tests 1418.4 s, whole run 2954 s; the run
    was held for the owner with security@acinq.fr alone, and nothing public changed. A second
    run that day, of channel/publish alone, checked the 1061 kept files, built offline (`-o`) in
    434.7 s, again byte for byte the signed zip, and lost 24 of 152 tests to the same timeouts
    at a load average of 55 to 75. The cause, from scalatest's own output: 19 and 22 failures
    were Akka TestKit timeouts ("timeout (50 seconds) during expectMsgClass") while bitcoind
    mined 144 regtest blocks for ReplaceableTxPublisherSpec, three suites (three bitcoinds) at a
    time; the other 1 and 2 were the next test in the same suite finding the timed out test's
    transactions still in that bitcoind's mempool. So channel/publish now runs one suite at a
    time (`ONE_SUITE_AT_A_TIME`), and a group whose failures are such timeouts and failures that
    each come right after a timed out test in the same suite, in scalatest's recap order
    (`rerunnable`; both earlier runs qualify), runs once more, alone (`heavy --solo`), and counts
    only if that attempt runs every test and passes them all, with both attempts in the run's
    record and the reason on the public test (`rerun`). A failure first in its suite or in a
    suite with no timeout, or any failure on the second attempt, is held as before. A third run that day, of channel/publish alone: built offline in 479 s
    (again byte for byte the signed zip), then 152 of 152 passed in 7 suites one at a time in
    1281 s at a load average of 53 to 60, never more than one of the lab's bitcoinds running
    (sampled every 10 s), no second attempt needed; whole run 1914 s. That one group run was
    not committed to `lab.json`, since it covers one group of six. Every test `eclair.ts`'s
    header names passed. About 2.3 GB under `var/security/lab/` for Eclair in all
    (the checkout and its build output 880 MB). Nothing went to ~/.m2 or ~/.sbt, and no gpg
    agent was left running.
    Done: Core Lightning's newest release (`brain/src/security/cln.ts`), with nothing installed by
    the owner or as root. Its release is checked as its repro.md says: the zip must match
    `SHA256SUMS-v<version>`, no signature over the sums may be bad, and one must be good by a key
    its SECURITY.md lists both at the tag and at the release before it (each key from
    `contrib/keys/` and both keyservers by its fingerprint, only that fingerprint exported). Only
    then are the tools its build needs and the machine lacks fetched, each pinned by SHA-256 in
    `CLN_DEPS` and checked the way its publisher documents, and built into
    `var/security/lab/cln-deps/prefix/` under `heavy`: m4, autoconf, automake, libtool and gettext
    (whose xgettext extracts the wallet's SQL) by their `.sig` against the GNU keyring refreshed by
    fingerprint, libsodium by its minisign signature (checked in Node, `minisignVerify`), SQLite by
    the SHA3-256 sqlite.org lists, zlib by its `.asc` against Mark Adler's key, lowdown 1.4.0 by
    the SHA-512 its site lists; each is kept while its archive and configure stay the same
    (`depsToBuild`). Mako and MarkupSafe come from the verified release's own uv.lock, hashes
    required, into a venv of the release's. The build gets the prefix through a one-word compiler
    script (`clnCompiler`), since configure resets CPATH and libwally's configure runs "$CC" as one
    word. Five groups of its own unit test programs, each one lab test (`cln/penalties`), mapped to
    `old-state` (penalties: the revocation keys from BOLT 3's vectors, the shachain of revealed
    secrets kept across a restart) and `lightning-bugs` (all five); a failing run goes to Core
    Lightning's contact alone. Proves it: on 2026-11-26, Core Lightning 26.06.10 (tag commit
    e8b1609e67; SECURITY.md lists the same 14 keys at v26.06.10 and v26.06.9, all 14 found by
    fingerprint) matched its sums, which carry 6 good signatures and no other: Christian Decker,
    Lagrang3, daywalker90, Níckolas Goline (whose key the 2026-11-24 check found expired in
    `contrib/keys/`; the keyservers' copy is current), jaonoctus and the project's "Core Lightning
    (CLN)" key 616C52F99D0612B2A151B1074129A994AA7E9852. The tools, each signature or listed digest
    good: m4 1.4.21 (Eric Blake) 159.6 s, autoconf 2.73 (Zack Weinberg) 5.9 s, automake 1.20
    (Kamila Szewczyk) 8.3 s, libtool 2.6.2 (Ileana Dumitrescu; the GNU keyring's copy of her key
    has expired, the keyservers' has not) 24.6 s, gettext 1.0 (Bruno Haible) 822.4 s at a box load
    near 100, libsodium 1.0.22 43.3 s, SQLite 3.54.1 67.2 s, zlib 1.4 (Mark Adler) 3.9 s, lowdown
    1.4.0 6.1 s; Python 3.12.3 with mako 1.3.11 and markupsafe 3.0.3. configure 8.4 s, the 20 test
    programs built in 64.3 s at `-j6`, then 5 of 5 passed: channels 3 programs 0.2 s, htlcs 3 in
    0.3 s, onions 8 in 0.1 s, gossip 4 in 0.1 s, penalties 2 in 4 s (`wallet/test/run-wallet` 4.0
    s); tests 4.7 s, whole run 2296 s, mostly gettext's build and `heavy`'s waits. The wallet test
    loads `libsqlite3.so` from the lab's prefix (ldd); libsodium and zlib are linked in. About 530
    MB in all: `cln-deps/` 202 MB (the prefix 172 MB, archives 27 MB), `cln/26.06.10/` 330 MB
    (source and build 297 MB, downloads 33 MB). The run before it stopped on what the lab lacked
    (xgettext; and libwally's configure refuses a CC with flags), and the gate held it as a
    failure in the worktree's own embargo, as it holds any failing run. Pinning, channel jamming
    and replacement cycling stay unmapped for Core Lightning: only its Python integration tests,
    with bitcoind, exercise them (`cln.ts`'s header says why).
41. [x] The node-versions watch no longer depends on one crawler. Done 2026-11-26, without the
    owner's own node: it reads Bitnodes (btcnodes.io) and Luke Dashjr's independent crawl
    (`uainfo.json`, listening nodes per user agent) and reports the lower share, so neither crawl
    alone can raise it; either may be down and the other still reads; a crawl over 7 days old is
    left out (`nodeVersionReading` in `core/src/watch.ts`). Each crawl's share is kept in the
    reading and shown on its line. The first reading: 36.4% of 21,300 Core nodes in Bitnodes,
    47.8% of 4,957 in Luke Dashjr's crawl. Counting peers by connecting to nodes ourselves would
    be scanning, which T9 rules out.
42. [x] Claims linked to threats from the admin. Done 2026-11-24: no code ever added a published
    claim to a threat's `claims` or `mitigations`, so a threat research had explained stayed a gap
    and the task kept asking for it. The admin's Threat map page (`/admin/threats`) lists every
    threat by layer, gaps first, with its claims and code's suggestions (published claims that
    name one of its terms or its id's words, `core/src/threatadmin.ts`); the owner links or
    unlinks with a click (`threat.link`, `threat.unlink`), and the brain edits that one list of
    that one file, checks it and commits it as the owner's. Code suggests and never links. Done
    2026-11-26: research links too, so a threat it explained closes without anyone clicking. It
    names in run.yaml `threats` the threats its claims explain or defend against; `brain check`
    refuses a claim whose statement does not name the threat (by its terms or its id's words, the
    test code's suggestions use), so research repairs it while it can; publishing keeps the links
    privately in `var/security/links.json`; and the hourly tick's "threat links" step links each
    once its claim is published and still names the threat, edits and checks the file exactly as
    the owner's link does, commits them together and deploys at once. A link waits while its claim
    waits for the evaluator and is dropped once it is neither, or when the threat already lists
    the claim, so the owner's link or unlink stands. The 29 published claims code already suggested
    are not left waiting: the gap map carries each gap threat's published claims that name it
    (`named`, at most 8), the task lists them under the threat, and research names those that say
    what it is or what defends against it, so the next run on each topic links them.
43. [x] Sources read at head. Done 2026-11-24: 427 of the store's 571 sources quote a file at a
    pinned GitHub commit, which proves what the code or specification said then and nothing about
    now. The daily `at head` step (`brain/src/athead.ts`, `pnpm brain at-head`) reads each passage
    again at its repository's head (`git ls-remote` for the head, the file fresh from
    raw.githubusercontent.com, never cached) and writes `knowledge/at-head.json`: `current` when
    the quote is still there, `changed` when the file is there without it, `gone` on a 404, and
    nothing new on any other failure, so an outage never reads as a moved source. Each claim
    carries `at_head` (`core/src/athead.ts`) in its page, `GET /api/v1/claims/{id}`, `get_claim`
    and the export, and `/gaps` lists what moved. The first reading: 424 still there, 3 changed
    (Taproot's deployment parameters, removed from `chainparams.cpp` once it was buried).
    A moved passage weighs on its topic's gap score (one per claim) and the research task lists
    each one, so research re-cites a claim about the code as it is now at head, or corrects it,
    and leaves a claim about what happened then on its pinned source. A passage stops counting once
    a daily run on its topic has had it in its task, so history pinned at its commit (Taproot's
    activation) never holds a topic's score up for good; `/gaps` says which research has had.

## Later

- [x] Email digest, built 2026-12-19 (`core/src/digestmail.ts`, `web/lib/subscribe.ts`,
  `brain/src/digest.ts`, `.claude/skills/verify/features/digest.md`). A reader asks on `/digest`
  and confirms from a link whose page has a button, so no scanner confirms; one mail a week after
  that, only when the week published something: corrections in full, then a few lines per topic
  with a link to the rest. The daily tick sends it after the ship, through Resend on the "Xaxis"
  team's sending key, at most 40 mails a day since the team is shared. Unsubscribing is a link in
  every mail or the client's one-click button, and deletes the address.
- [x] More topics, added to the agenda 2026-12-09: `mining-and-pools`, `stratum-v2`, `ecash`,
  `ark`, `sidechains`, `quantum-migration`, `privacy-tools`, `history`. Research reaches each
  as an agenda topic no session has touched (item 30). Regulation was left out: its sources are
  governments', outside the record of code, specifications and the chain that the checks read.
- [-] Translations. Decided 2026-12-09: every sentence a reader sees is a claim whose quote is
  found at its source, and a translated statement would be a model's sentence no check reads.
  Readers who want another language ask their own model through the MCP server (`/connect`),
  which reads the claims and their sources as they are.
