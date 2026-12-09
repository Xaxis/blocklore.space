# Handoff

Where Blocklore stands, for whoever picks it up next. BACKLOG.md is the plan and its history; this
file is the state. Updated 2026-12-09.

## What runs on its own

- **The site**, blocklore.space on Vercel. The hourly tick deploys it whenever claims, topics or
  snapshots change, and at least every 6 hours (`deployDecision` in `brain/src/tick.ts`).
- **The brain on the devbox**, as systemd user units (`tools/timers.sh`):
  - the daemon (`blocklore-brain.service`), always on, syncing with the site every 20 s, and
    restarting itself when the brain's code changes at HEAD;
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

1. **Prove the rest of the 2026-12-09 changes on real data.** Landed and proven so far: the three
   commits are on main, the daemon restarted on them, and the 15:00 UTC tick settled 11 of the 23
   holds with no one: 4 closed (2 published since from a later draft, 1 superseded by a newer
   draft, 1 with nothing to queue) and 7 refused (4 cite only code, 3 say a weakness is unfixed
   with no advisory). Each refused draft goes back to research on its topic. Still to see:
   - The evaluator's next nightly session reviews the 12 left (`pnpm brain embargo list`). Check
     `var/evaluator/disclosure.jsonl` (clear, refuse, hold with reasons), `cleared` and `refused`
     in `closed.jsonl`, and the cleared ones in `var/review/` with the reason `CLEARED`, then
     published or rejected by the evaluator as any claim.
   - The "Contested topic" badge leaves Transactions, Script and the six other unlisted topics on
     the next commit to the store (publish, evaluator apply or revoke rewrites every topic's
     flags). Check `contested: false` in `knowledge/topics/transactions.yaml`, then the live page.
   - The site goes live at HEAD on the tick's next deploy (at least every 6 hours); nothing a
     reader sees changes until then except through the store.
   - Research reaches the 8 new agenda topics (`mining-and-pools`, `stratum-v2`, `ecash`, `ark`,
     `sidechains`, `quantum-migration`, `privacy-tools`, `history`) as topics no session has
     touched; `pnpm brain gaps` names the next run.
2. **The email digest**, the one Later item left. Its pure core is on the pushed branch `digest`
   (7846b8b, `core/src/digestmail.ts`, tested): `readAddress` (detectSecrets first), `dueWindow`
   (once a week of whole UTC days), `digestMail` (corrections first, at most 40 lines, escaped
   HTML) and `confirmMail`. Still to build:
   - `web/lib/subscribe.ts` on the site's Redis (`kv()`, `devMemory` without one): a pending token
     per address for two days, then the subscriber under a hash of the address with an unsubscribe
     token and `through` (the last day a mail covered);
   - `POST /api/v1/digest/subscribe` (the same answer whether or not the address is known; caps
     of 3 a day per visitor and 30 for the site), `confirm` and `unsubscribe` taking a button's
     POST so a link scanner cannot act, and `List-Unsubscribe` with one-click POST;
   - a bearer `POST /api/v1/digest/send` (`brainAuthorized`) that mails at most 50 due readers a
     day through Resend's batch API from `digest@blocklore.space`, with the existing
     `RESEND_API_KEY` (a sending key for blocklore.space on the shared Xaxis team, so keep volume
     low), called by a daily tick step through `brain/src/site.ts`;
   - a form on `/digest`, a page at `/digest/email` for confirm, unsubscribe and their results,
     the privacy text on `/about` (only the address, when it was confirmed and the last day
     mailed; never shared; gone on unsubscribe), the verify recipe, and BACKLOG's Later item.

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
