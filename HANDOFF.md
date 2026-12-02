# Handoff

Where Blocklore stands, for whoever picks it up next. BACKLOG.md is the plan and its history; this
file is the state. Updated 2026-12-02.

## What runs on its own

- **The site**, blocklore.space on Vercel. The hourly tick deploys it whenever claims, topics or
  snapshots change, and at least every 6 hours (`deployDecision` in `brain/src/tick.ts`).
- **The brain on the devbox**, as systemd user units (`tools/timers.sh`):
  - the daemon (`blocklore-brain.service`), always on, syncing with the site every 20 s;
  - ticks hourly, daily at 04:20 UTC and weekly on Monday at 05:10 UTC;
  - the lab in its own unit (`blocklore-lab.service`), which the weekly tick starts.

  Research runs up to 4 sessions a day and the evaluator nightly, all on the owner's Claude
  subscription. Every tick commits, pushes and ships.
- **The owner's Overlook** (project `blocklore`) watches:
  - uptime, deploys and page counts;
  - the daemon, through `/api/v1/brain`'s `online`;
  - a heartbeat from each tick and from the weekly lab (`brain/src/beat.ts`, URLs in `.env`).

  On 2026-12-02 the daemon, hourly and daily heartbeats read up. The weekly tick and the lab beat
  for the first time on 2026-12-07.

## Open

1. **A usage limit is read as a failed session.** `usageLimit` in `brain/src/agent.ts` matches
   `usage limit|limit reached|hit your limit|rate.?limit`. The CLI now says "You've hit your
   weekly limit · resets Dec 3, 12am (America/Juneau)", which none of those match.
   - **What happened:** on 2026-12-02 two research sessions on proof-of-work ended within seconds
     and were recorded as failed ("no candidate passed the checks") instead of waiting for the
     reset. Nothing wrong was published, but session slots were spent.
   - **The fix:** match "hit your … limit" with any word between, and parse that reset line,
     time zone included. Test it with the exact text. Record the session as waiting, not failed.
2. **Monday 2026-12-07** is the first weekly tick that starts the lab in its own unit. Check:
   - `journalctl --user -u blocklore-lab.service` for a start after 05:10 UTC;
   - a "lab finished" line in `var/loop/2026-12-07.jsonl`;
   - the "Weekly tick" and "Weekly lab" heartbeats in Overlook.
3. **The owner's by design:**
   - prompt PRs #1 (research writes debate maps) and #2 (the framing review's instructions);
   - BACKLOG item 37, the flags for the agenda topics `brain/policy/topics.yaml` does not list.

## Done since 2026-11-30

- Verdicts that break YAML on an unquoted colon or hash are repaired and read (`parseModelYaml`).
  One claim had been held four nights by this.
- Research takes an agenda topic with no session in 14 days before the gap ranking
  (`planResearch`). Its task lists the published claims on other topics (`context/elsewhere.tsv`)
  and the drafts that wait.
- The weekly review counts drafts rejected for restating a published claim.
- Overlook heartbeats and the daemon check, above.
- A deploy's proof asks the sitemap's 1,075 pages 8 at a time: 4 minutes. One at a time it took
  19, and the tick's 20-minute limit stopped two deploys on 2026-12-01.

## Working here

- Change `brain/` and `core/` only in a worktree: the ticks run the main checkout's working tree
  and ship HEAD.
- Merge fast-forward only, between :15 and :50 UTC, when all of these hold:
  - `var/control/jobs.json` is `[]`;
  - `flock -n var/loop/tick.lock` succeeds;
  - you have just rebased and run `pnpm lint` and `pnpm test`.
- Deploy with `tools/deploy.sh`; `.claude/skills/verify/` says how to prove each feature.
