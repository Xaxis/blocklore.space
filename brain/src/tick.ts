// The loop (ARCHITECTURE.md, brain processes): one entry point the devbox timers call, so the
// schedule lives in systemd and what each tick does lives here. Every step runs even when an
// earlier one fails, and each leaves one JSON line in var/loop/<day>.jsonl. The units hold one lock
// (flock), so ticks never overlap.
//
//   hourly    ingest, the BIP index, snapshot proof upgrades, the OrangeCheck records to Nostr, new
//             queued questions, reader reports (each reported claim rechecked, the outcome sent
//             back), the security watches that are due, the Nostr channel's notes (only while the
//             owner has posting on); then ship
//   daily     recheck the stalest claims, read every cited passage at its repository's head,
//             snapshot when claims changed; then ship, and mail the email digest to every reader
//             whose week is over (digest.ts)
//   weekly    the retrieval bench (free), published to knowledge/bench.json; the security lab
//             started in its own unit (each project's own tests on its newest releases, for hours,
//             outside the tick lock: weeklyLab); the review of the loop's week
//             that just ended (brain/src/loopreview.ts), private to var/loop/reviews/; then ship
//   research  one research run on the agenda topic with the most open gaps (brain/src/plan.ts;
//             paid). No timer: the daemon schedules research sessions as the owner set in the
//             admin (ADMIN.md); this tick stays for a run by hand.
//
// Each tick reads the owner's settings first and skips (one "skip" line) when the owner paused
// the brain or turned that tick off; `--force` (a tick the owner starts from the admin) runs anyway.
//
// Ship: commit the wire, push what the steps committed, and deploy when the live site is behind:
// at once when claims, topics or snapshots changed, otherwise at most every 6 hours.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Settings } from "@blocklore/core/control";
import type { Activity } from "@blocklore/core/feed";
import { STALE_TOPIC_DAYS } from "@blocklore/core/loopreview";
import { loadStore } from "@blocklore/core/node";
import { readAtHead } from "./athead.ts";
import { heartbeat } from "./beat.ts";
import { bench } from "./bench.ts";
import { refreshBipList, refreshBips } from "./bips.ts";
import { refreshBolts } from "./bolts.ts";
import { refreshChainparams } from "./chainparams.ts";
import { readSettings } from "./control.ts";
import { sendDigest } from "./digest.ts";
import { KNOWLEDGE, LAB_LOCK, ROOT, SITE, SITE_HEADERS } from "./env.ts";
import { feedDone, feedEvent, feedNow } from "./feed.ts";
import { commitAsOwner, takeInOrigin } from "./git.ts";
import { announceDeploy } from "./indexnow.ts";
import { ingest } from "./ingest.ts";
import { lockHeld } from "./lock.ts";
import { LOOP, recordStep, recordStops } from "./looplog.ts";
import { weeklyReview } from "./loopreview.ts";
import { nostrChannelStep } from "./nostr.ts";
import { nostrStep } from "./orangecheck.ts";
import {
  currentPlanInput,
  pendingClaims,
  planResearch,
  researchTargets,
  skippedTopics,
} from "./plan.ts";
import { markTaken, queue } from "./queue.ts";
import { recheck } from "./recheck.ts";
import { markResearched, runReports } from "./reports.ts";
import { agenda, researchRun } from "./research.ts";
import { settleNow } from "./security/disclosurereview.ts";
import { disclosureContext, liftHolds } from "./security/gate.ts";
import { lab, supersedeLabHolds } from "./security/lab.ts";
import { linkResearch } from "./security/threatlinks.ts";
import { watch } from "./security/watches.ts";
import { publishedIds } from "./session.ts";
import { snapshot } from "./snapshot.ts";

const STATE = path.join(LOOP, "state.json");
const DEPLOY_EVERY_HOURS = 6;
/** Paths whose change sends a deploy at once rather than on the 6-hour cadence. */
const URGENT = [
  "knowledge/claims",
  "knowledge/topics",
  "knowledge/snapshots",
  "knowledge/rechecks.json",
  // A claim newly linked to a threat: the map and the Safety Desk should explain it at once.
  "knowledge/security/threats",
  // The Nostr channel's switch: NIP-05 and the Follow link should follow the owner at once.
  "knowledge/nostr.json",
];

export const TICKS = ["hourly", "daily", "weekly", "research"] as const;
export type Tick = (typeof TICKS)[number];

interface State {
  deployedAt?: string;
}

const readState = (): State => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {});
const writeState = (s: State) => {
  mkdirSync(LOOP, { recursive: true });
  writeFileSync(STATE, `${JSON.stringify(s, null, 2)}\n`);
};

const record = (tick: Tick, step: string, ok: boolean, ms: number, note = "") =>
  recordStep(tick, step, ok, ms, note);

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf8", timeout: 120_000 }).trim();

/** The commit the live site was built from, as its API reports it. */
async function liveBuild(): Promise<string> {
  const res = await fetch(`${SITE}/api/v1`, {
    headers: SITE_HEADERS,
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json()) as { edition?: { build?: string } };
  const build = body.edition?.build;
  if (!res.ok || !build) throw new Error(`${SITE}/api/v1 did not report a build`);
  return build;
}

/** Whether the deploy should go now, and why; pure so the rule is tested. */
export function deployDecision(opts: {
  head: string;
  live: string;
  urgentChanged: boolean;
  deployedAt?: string;
  now: Date;
}): { deploy: boolean; why: string } {
  if (opts.head.startsWith(opts.live) || opts.live.startsWith(opts.head))
    return { deploy: false, why: `live is ${opts.live}, HEAD` };
  if (opts.urgentChanged) return { deploy: true, why: "claims, topics or snapshots changed" };
  const since = opts.deployedAt
    ? (opts.now.getTime() - Date.parse(opts.deployedAt)) / 3_600_000
    : Number.POSITIVE_INFINITY;
  return since >= DEPLOY_EVERY_HOURS
    ? { deploy: true, why: `${DEPLOY_EVERY_HOURS} hours since the last deploy` }
    : {
        deploy: false,
        why: `only the wire or the index changed, ${since.toFixed(1)} h since the last deploy`,
      };
}

/** Commits the wire, pushes, and deploys when the live site is behind (the `ship` command too). */
export async function ship(): Promise<string> {
  // Ship pushes HEAD to main; from any other branch (a worktree, a session at work) it would push
  // that branch over main, so it refuses, as the ticks do.
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  if (branch !== "main") return `not shipped: the checkout is on ${branch}, not main`;
  commitAsOwner(
    ["knowledge/wire.json"],
    "Refresh the wire, so the Pulse shows what the brain's feeds saw upstream since the last deploy.",
    false,
  );
  git("fetch", "-q", "origin", "main");
  const taken = takeInOrigin();
  if (taken.error)
    return `not shipped: ${taken.behind} commits on GitHub do not merge into this checkout (${taken.error}); a person merges them`;
  const ahead = Number(git("rev-list", "--count", "origin/main..HEAD"));
  if (ahead > 0) git("push", "-q", "origin", "HEAD:main");
  const head = git("rev-parse", "HEAD");
  const live = await liveBuild();
  let urgentChanged = true;
  try {
    urgentChanged = git("diff", "--name-only", `${live}..${head}`, "--", ...URGENT) !== "";
  } catch {
    // The live build is not in this history (a fresh clone); treat it as urgent.
  }
  const state = readState();
  const d = deployDecision({
    head,
    live,
    urgentChanged,
    deployedAt: state.deployedAt,
    now: new Date(),
  });
  if (!d.deploy) return `pushed ${ahead}; no deploy (${d.why})`;
  const r = spawnSync(path.join(ROOT, "tools", "deploy.sh"), [], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: DEPLOY_LIMIT_MIN * 60_000,
  });
  const err = deployError(r);
  if (err) throw new Error(err);
  writeState({ ...state, deployedAt: new Date().toISOString() });
  // The pages this deploy changed, to the search engines that share IndexNow (indexnow.ts).
  const indexed = await announceDeploy(live, head);
  return `pushed ${ahead}; deployed ${head.slice(0, 7)} (${d.why}); ${indexed}`;
}

/** How long a tick lets tools/deploy.sh run; its checks took 3.5 minutes on 2026-12-01. */
export const DEPLOY_LIMIT_MIN = 20;

/**
 * Why a deploy did not succeed, or null when it did. A deploy the limit stopped says so: on
 * 2026-12-01 one was stopped while its checks were still passing, and "deploy failed" over a tail
 * of "ok" lines hid what had happened.
 */
export function deployError(r: {
  status: number | null;
  signal?: NodeJS.Signals | null;
  error?: Error;
  stdout?: string | null;
  stderr?: string | null;
}): string | null {
  if (r.status === 0) return null;
  const tail = (r.stderr || r.stdout || "").trim().split("\n").slice(-3).join(" | ");
  if (r.status === null)
    return `deploy stopped after ${DEPLOY_LIMIT_MIN} minutes without finishing (${r.signal ?? r.error?.message ?? "no exit status"}); it had printed: ${tail}`;
  return `deploy failed: ${tail}`;
}

type Step = [name: string, run: () => Promise<number | string | undefined>];

/** What each step looks like on the public feed while it runs (brain/src/feed.ts). */
const STEP_FEED: Record<string, { kind: Activity; now: string }> = {
  ingest: { kind: "ingest", now: "Reading the upstream feeds: code, mailing lists, forums, BIPs" },
  bips: { kind: "ingest", now: "Reading the BIP index for status changes" },
  "core bips": { kind: "ingest", now: "Reading which BIPs Bitcoin Core says it implements" },
  "knots bips": { kind: "ingest", now: "Reading which BIPs Bitcoin Knots says it implements" },
  chainparams: {
    kind: "ingest",
    now: "Reading the soft fork deployments in Bitcoin Core's newest release",
  },
  bolts: { kind: "ingest", now: "Reading the Lightning specification's index and texts" },
  "snapshot upgrade": {
    kind: "snapshot",
    now: "Completing the Bitcoin timestamps of past editions",
  },
  "queue pull": { kind: "ingest", now: "Collecting the questions readers suggested" },
  "threat links": {
    kind: "ingest",
    now: "Linking published claims to the threats research wrote them for",
  },
  "queue triage": {
    kind: "ingest",
    now: "Accepting readers' questions and answering the ones research has answered",
  },
  reports: { kind: "recheck", now: "Rechecking the claims readers reported against their sources" },
  recheck: {
    kind: "recheck",
    now: "Checking the least recently verified facts against their sources",
  },
  "at head": {
    kind: "recheck",
    now: "Reading every cited passage again at its repository's head",
  },
  snapshot: { kind: "snapshot", now: "Sealing this edition of the store in a Bitcoin block" },
  bench: { kind: "recheck", now: "Measuring how well search finds what the store knows" },
  research: { kind: "research", now: "Researching the topic with the most open gaps" },
  watch: {
    kind: "watch",
    now: "Reading the security watches: pools, block times, difficulty, reorgs",
  },
  lab: {
    kind: "lab",
    now: "Replaying known attacks against each maintained Bitcoin Core release, testing the libsecp256k1 it ships, and running LND's, LDK's, Eclair's and Core Lightning's own tests of their newest releases",
  },
  ship: { kind: "publish", now: "Publishing the new edition" },
};

/** The newest snapshot's number and block, to tell when a step sealed a new edition. */
function latestSnapshot(): { n: number; height: number } | null {
  try {
    const dir = path.join(KNOWLEDGE, "snapshots");
    const n = Math.max(
      0,
      ...readdirSync(dir)
        .map((f) => /^(\d+)\.json$/.exec(f)?.[1])
        .filter((x): x is string => !!x)
        .map(Number),
    );
    if (!n) return null;
    const j = JSON.parse(readFileSync(path.join(dir, `${n}.json`), "utf8")) as {
      at?: { height?: number };
    };
    return { n, height: j.at?.height ?? 0 };
  } catch {
    return null;
  }
}

/** Feed events for the steps that do not record their own (ingest and recheck do). */
function stepEvent(name: string, note: string, before: { n: number } | null) {
  if (name === "snapshot") {
    const after = latestSnapshot();
    if (after && after.n !== before?.n)
      feedEvent({
        kind: "snapshot",
        text: `Sealed edition ${after.n} of the store in Bitcoin block ${after.height}`,
        outcome: "ok",
      });
  } else if (name === "ship" && note.includes("deployed")) {
    feedEvent({ kind: "publish", text: "Published a new edition of the site", outcome: "ok" });
  } else if (name === "bench") {
    feedEvent({
      kind: "recheck",
      text: "Measured how well search finds the facts behind 200 known questions",
      outcome: "ok",
    });
  }
}

/**
 * Lifts the holds the gate no longer makes, against the store as it stands now, closes the lab
 * runs a later run of the same release has answered, and settles what the disclosure review and
 * its rules decided, so no hold waits for the owner.
 */
function liftStale(): void {
  const { store } = loadStore(KNOWLEDGE);
  const at = new Date().toISOString();
  liftHolds(disclosureContext(store), new Set(store.claims.map((c) => c.id)), at);
  supersedeLabHolds(at);
  settleNow(at);
}

function steps(tick: Tick): Step[] {
  const quiet = (n: number) => (n === 0 ? undefined : `exit ${n}`);
  switch (tick) {
    case "hourly":
      return [
        ["ingest", async () => quiet(await ingest({ force: false }))],
        ["bips", async () => quiet(await refreshBips({ commit: true, push: false }))],
        [
          "core bips",
          async () => quiet(await refreshBipList("core", { commit: true, push: false })),
        ],
        [
          "knots bips",
          async () => quiet(await refreshBipList("knots", { commit: true, push: false })),
        ],
        ["chainparams", async () => quiet(await refreshChainparams({ commit: true, push: false }))],
        ["bolts", async () => quiet(await refreshBolts({ commit: true, push: false }))],
        [
          "snapshot upgrade",
          async () => quiet(await snapshot({ commit: true, push: false, upgrade: true })),
        ],
        ["nostr", nostrStep],
        [
          "queue pull",
          // Every question, so what the owner triaged in the admin reaches the planner.
          async () =>
            process.env.QUEUE_PULL_TOKEN ? quiet(await queue(["pull", "--all"])) : "no token",
        ],
        [
          "queue triage",
          // The brain's own hand (brain/src/answers.ts): accept what it can place, answer what
          // published.
          async () => (process.env.QUEUE_PULL_TOKEN ? quiet(await queue(["auto"])) : "no token"),
        ],
        [
          "reports",
          async () =>
            process.env.QUEUE_PULL_TOKEN
              ? await runReports({ limit: 10, commit: true, push: false })
              : "no token",
        ],
        // Research's links to the security map, for claims that have published since (threatlinks.ts).
        ["threat links", async () => linkResearch({ commit: true })],
        ["watch", async () => quiet(await watch({ force: false, commit: true, push: false }))],
        // The holds the disclosure gate no longer makes, now that the watch has read what is public
        // (security/gate.ts). It says nothing here: what was held leaves no public trace, lifted or not.
        ["disclosure", async () => void liftStale()],
        ["nostr channel", nostrChannelStep],
        ["ship", ship],
      ];
    case "daily":
      return [
        [
          "recheck",
          async () => {
            const n = await recheck({ limit: 30, commit: true, push: false });
            return n
              ? "some claims no longer hold as cited (see knowledge/rechecks.json)"
              : undefined;
          },
        ],
        [
          "at head",
          async () => {
            const n = await readAtHead({ commit: true, push: false });
            return n
              ? `${n} cited passages are no longer at their repository's head (see knowledge/at-head.json)`
              : undefined;
          },
        ],
        [
          "snapshot",
          async () => quiet(await snapshot({ commit: true, push: false, upgrade: false })),
        ],
        ["ship", ship],
        // After the ship, so the deployed store holds all of yesterday (web/lib/subscribe.ts).
        ["digest", sendDigest],
      ];
    case "weekly":
      return [
        ["bench", async () => quiet(await bench({ publish: true, commit: true }))],
        ["lab", weeklyLab],
        ["review", async () => weeklyReview()],
        ["ship", ship],
      ];
    case "research":
      return [
        [
          "research",
          async () => {
            const { gaps, asked, history } = currentPlanInput();
            const plan = planResearch(
              gaps,
              agenda(),
              skippedTopics(),
              researchTargets(),
              asked,
              history,
            );
            if (!plan) return "every agenda topic has claims waiting for the owner";
            const ids = plan.asked.map((a) => a.id);
            const r = await researchRun(plan.slug, {
              kind: "daily",
              task: plan.task,
              asked: ids,
              verify: true,
              publish: true,
            });
            markTaken(ids, r.runId);
            const said = plan.targets.length
              ? `; ${await markResearched(plan.targets, {
                  id: r.runId,
                  published: r.code === 0 && r.passing > 0,
                  changed: new Set(publishedIds(r.runId)),
                  pending: pendingClaims(),
                })}`
              : "";
            const why = plan.why === "stale" ? `, no session in ${STALE_TOPIC_DAYS} days` : "";
            return `${plan.slug} (gap score ${plan.score}${why}): ${quiet(r.code) ?? "done"}${said}`;
          },
        ],
        ["ship", ship],
      ];
  }
}

/**
 * Why a tick should not run under the owner's settings, or null when it should. A tick the owner
 * starts from the admin (force) runs even when its timer is off or the brain is paused.
 */
export function tickSkip(t: Tick, s: Settings, force: boolean): string | null {
  if (force) return null;
  if (s.paused) return "the owner paused the brain";
  if (t !== "research" && !s.ticks[t]) return `the owner turned the ${t} tick off`;
  return null;
}

/** The exit status flock gives when a tick waited its hour and never got the lock (the unit's -E). */
export const LOCK_WAITED = "75";

/**
 * The line a tick could not write itself, from what systemd tells the unit's ExecStopPost
 * (SERVICE_RESULT, EXIT_STATUS); null when the tick ran, or wrote its own (recordStops). On
 * 2026-11-30 three hourly ticks waited out the lock behind the lab and left no trace.
 */
export function endedLine(env: {
  SERVICE_RESULT?: string;
  EXIT_STATUS?: string;
}): { step: string; ms: number; note: string } | null {
  if (env.EXIT_STATUS === LOCK_WAITED)
    return {
      step: "skip",
      ms: 3_600_000,
      note: "did not run: the tick lock stayed held for the hour it waited",
    };
  if (env.SERVICE_RESULT === "oom-kill")
    return { step: "ended", ms: 0, note: "killed for memory before it could say in which step" };
  return null;
}

/**
 * Why a tick's unit ended without the tick telling Overlook itself, or null when it did: a tick
 * that exits on its own always has (tick), so only one that never ran or that systemd stopped.
 */
export function unbeatenEnd(env: { SERVICE_RESULT?: string; EXIT_STATUS?: string }): string | null {
  const line = endedLine(env);
  if (line) return line.note;
  const r = env.SERVICE_RESULT;
  if (!r || r === "success" || r === "exit-code") return null;
  return `stopped by systemd: ${r}${env.EXIT_STATUS ? ` (${env.EXIT_STATUS})` : ""}`;
}

/** `brain tick-ended <kind>`, the unit's ExecStopPost: records and reports what the tick could not. */
export async function tickEnded(kind: string | undefined): Promise<number> {
  if (!TICKS.includes(kind as Tick))
    throw new Error(`usage: brain tick-ended <${TICKS.join(" | ")}>`);
  const line = endedLine(process.env);
  if (line) record(kind as Tick, line.step, false, line.ms, line.note);
  const unbeaten = unbeatenEnd(process.env);
  if (unbeaten) await heartbeat(kind as Tick, unbeaten);
  return 0;
}

export const LAB_UNIT = "blocklore-lab.service";

/**
 * Starts the week's lab in its own unit (tools/systemd/blocklore-lab.service). It tests releases
 * for hours: run in this tick it held the tick lock all that time, so the hourly ticks waited, and
 * on 2026-11-30 the unit's 4-hour limit killed it before it committed what had passed. In its own
 * unit it takes the tick lock only to gate and commit each release (lab.ts, gateFinished), and
 * logs "lab finished" on this tick's row. A checkout without that unit runs it here, as before.
 */
async function weeklyLab(): Promise<string> {
  if (lockHeld(LAB_LOCK)) return "last week's lab is still running; it goes on";
  const loaded = spawnSync(
    "systemctl",
    ["--user", "show", "-p", "LoadState", "--value", LAB_UNIT],
    {
      encoding: "utf8",
      timeout: 10_000,
    },
  );
  if (loaded.error || loaded.stdout.trim() !== "loaded")
    return lab({ publish: true, commit: true, push: false });
  const r = spawnSync("systemctl", ["--user", "start", "--no-block", LAB_UNIT], {
    encoding: "utf8",
    timeout: 30_000,
  });
  if (r.status !== 0)
    throw new Error(`could not start ${LAB_UNIT}: ${(r.stderr ?? "").trim().slice(0, 300)}`);
  return `started in ${LAB_UNIT}, outside the tick lock; each release publishes as it finishes`;
}

export async function tick(kind: string | undefined, force = false): Promise<number> {
  if (!TICKS.includes(kind as Tick)) throw new Error(`usage: brain tick <${TICKS.join(" | ")}>`);
  const t = kind as Tick;
  // However it ends, the tick tells the owner's Overlook how it went (beat.ts). One that never ran
  // or that systemd stopped cannot, and tickEnded says so instead.
  let failure: string | null = null;
  try {
    const r = await runTick(t, force);
    failure = r.failure;
    return r.code;
  } catch (e) {
    failure = `the tick stopped: ${e instanceof Error ? e.message : String(e)}`;
    throw e;
  } finally {
    await heartbeat(t, failure);
  }
}

/** One tick's steps, and why it failed (null when it did not). */
async function runTick(t: Tick, force: boolean): Promise<{ code: number; failure: string | null }> {
  const skip = tickSkip(t, readSettings(), force);
  if (skip) {
    record(t, "skip", true, 0, skip);
    return { code: 0, failure: null };
  }
  // The steps commit and push main. A checkout on another branch (a session at work) is left alone.
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  if (branch !== "main") {
    const note = `the checkout is on ${branch}, not main`;
    record(t, "skip", true, 0, note);
    // Nothing ships while it stays so, which Overlook says until a tick runs on main again.
    return { code: 0, failure: `skipped: ${note}` };
  }
  const failed: { step: string; note: string }[] = [];
  let current = { step: "start", since: Date.now() };
  const unstop = recordStops(t, () => current);
  for (const [name, run] of steps(t)) {
    const started = Date.now();
    current = { step: name, since: started };
    const step = STEP_FEED[name];
    if (step) feedNow(step.kind, step.now);
    const before = latestSnapshot();
    try {
      const note = await run();
      record(t, name, true, Date.now() - started, typeof note === "string" ? note : "");
      stepEvent(name, typeof note === "string" ? note : "", before);
    } catch (e) {
      const note = e instanceof Error ? e.message : String(e);
      failed.push({ step: name, note });
      record(t, name, false, Date.now() - started, note);
    }
  }
  unstop();
  feedDone();
  return { code: failed.length ? 1 : 0, failure: stepFailure(failed) };
}

/** What a tick whose steps failed tells Overlook: how many, which, and the first one's error. */
export function stepFailure(failed: readonly { step: string; note: string }[]): string | null {
  const [first] = failed;
  if (!first) return null;
  const n = failed.length === 1 ? "1 step" : `${failed.length} steps`;
  return `${n} failed (${failed.map((f) => f.step).join(", ")}): ${first.note}`;
}
