// One evaluator session as the daemon runs it (`evaluator.run`, from the research schedule or the
// owner's button; ADMIN.md): batch after batch, each one's model steps without the tick lock and
// its apply under it, then one ship, as a research session does. Also the `pnpm brain evaluate`
// command.
//
// A session used to be one batch. Research drafts 20 to 40 claims a session on a topic the gate
// marks, the evaluator took 8 a session and the two shared the day's slots, so the queue only grew:
// 157 claims waited on 2026-11-26 while the brain sat idle 21 hours of the day. A session now keeps
// going while claims are due and the next batch fits in the minutes the owner gives one session
// (usage.sessionMinutes), so the queue drains inside the owner's own limits, with no setting to
// change. It stops early on anything another batch would only repeat: a verifier that could not
// run, publishing paused by the calibration, a batch that did not apply, the owner pausing.
//
//   pnpm brain evaluate               the evaluator's state, calibration and recent decisions
//   pnpm brain evaluate run           one session now (runs the verifier models)
//   pnpm brain evaluate apply <batch> publish what a batch passed (the job runs it under the lock)

import { batchPublishing, calibration } from "@blocklore/core";
import type { Settings } from "@blocklore/core/control";
import { loadStore } from "@blocklore/core/node";
import { runRole } from "./agent.ts";
import { chainSource } from "./chain.ts";
import { checkClaim } from "./check.ts";
import { type Current, controlStore, readSettings } from "./control.ts";
import { readWaitingDebates } from "./debates.ts";
import { KNOWLEDGE } from "./env.ts";
import {
  applyBatch,
  type BatchOutcome,
  canaryResults,
  defaultDeps,
  type EvaluatorDeps,
  evaluateBatch,
  evaluatorFiles,
  evaluatorView,
  publishDecisions,
  verifierModels,
  WAITING,
} from "./evaluator.ts";
import { feedDone, feedNow } from "./feed.ts";
import { type FramingDeps, framingDue, framingLines, reviewFraming } from "./framing.ts";
import { underLock } from "./lock.ts";
import { reviewDueHolds } from "./security/disclosurereview.ts";
import { runMinutes } from "./session.ts";
import { nowStamp } from "./store.ts";

const last = (out: string) =>
  out
    .trim()
    .split("\n")
    .pop()
    ?.replace(/^RESULT: /, "") ?? "";

/**
 * Why a session stops after the batch it just ran, or null to run another. `elapsed` is the
 * session's minutes so far and `longest` its longest batch, so the next one is expected to finish
 * inside the owner's minutes for a session.
 */
export function stopAfter(i: {
  settings: Settings;
  outcome: BatchOutcome;
  applied: boolean;
  elapsed: number;
  longest: number;
}): string | null {
  const o = i.outcome;
  if (!o.batch) return o.message;
  if (!i.applied) return "the batch did not apply";
  if (o.trouble) return o.trouble;
  if (!o.publishing) return "publishing is paused, so another batch would only hold claims";
  if (i.settings.paused) return "the owner paused the brain";
  if (i.settings.evaluator.decides !== "evaluator") return "the owner now decides gated claims";
  const cap = i.settings.usage.sessionMinutes;
  if (i.elapsed + i.longest > cap)
    return `another batch would not finish inside the ${cap} minutes a session may take`;
  return null;
}

/** What a session runs on: the evaluator's own dependencies, the tick lock, Nostr. */
export interface JobDeps {
  evaluator: (say: (text: string) => void) => EvaluatorDeps;
  /** Runs a brain command under the tick lock (lock.ts's underLock). */
  lock: (args: string[]) => { code: number; out: string };
  decisions: () => Promise<string | undefined>;
  /** Reviews the embargo's held findings due for it (security/disclosurereview.ts). */
  disclosure: (
    settings: Settings,
    say: (text: string) => void,
  ) => Promise<{ decided: number; note: string }>;
  /** Reviews the framing of the debate maps due for it (reviewDueMaps). */
  framing: (
    settings: Settings,
    say: (text: string) => void,
  ) => Promise<{ decided: number; note: string }>;
}

/** Debate maps a session reviews at most: each takes two verifier sessions. */
export const FRAMING_PER_SESSION = 1;

/**
 * Reviews the framing of the debate maps due for it (framing.ts), at most FRAMING_PER_SESSION, and
 * only while the calibration lets the evaluator publish: a verifier that misses test claims is not
 * trusted with a map either. `decided` counts the maps accepted or rejected, for a settle commit.
 */
export async function reviewDueMaps(o: {
  settings: Settings;
  say: (text: string) => void;
  verify: FramingDeps["verify"];
  nowMs: number;
  outcomes: () => ReturnType<ReturnType<typeof evaluatorFiles>["outcomes"]>;
  claims: () => FramingDeps["claims"];
  file?: string;
}): Promise<{ decided: number; note: string }> {
  const due = framingDue(readWaitingDebates(), framingLines(o.file), o.nowMs);
  if (due.length === 0) return { decided: 0, note: "" };
  const pub = batchPublishing(calibration(canaryResults(o.outcomes()), o.settings.evaluator), 0);
  if (!pub.allowed)
    return {
      decided: 0,
      note: `the framing review of ${due.length} debate map(s) waits: ${pub.why}`,
    };
  const claims = o.claims();
  let decided = 0;
  const notes: string[] = [];
  for (const w of due.slice(0, FRAMING_PER_SESSION)) {
    o.say(`framing: two verifiers review the debate map ${w.debate.slug}, each with a test copy`);
    const l = await reviewFraming(
      {
        verify: o.verify,
        models: verifierModels(o.settings),
        claims,
        now: new Date(o.nowMs).toISOString(),
        file: o.file,
      },
      w.debate,
    );
    o.say(`framing ${w.debate.slug}: ${l.outcome}, ${l.why}`);
    notes.push(`debate map ${w.debate.slug}: framing ${l.outcome}`);
    if (l.outcome !== "hold") decided++;
  }
  return { decided, note: notes.join("; ") };
}

function jobDeps(): JobDeps {
  const chain = chainSource();
  return {
    evaluator: (say) =>
      defaultDeps(
        (c) => checkClaim(c, chain),
        () => nowStamp(chain),
        readSettings,
        say,
      ),
    lock: underLock,
    decisions: () => publishDecisions(),
    disclosure: (settings, say) =>
      reviewDueHolds({
        verify: (dir, task, model) => runRole("disclosure", dir, task, { model }),
        models: verifierModels(settings),
        published: () => loadStore(KNOWLEDGE).store.claims,
        say,
        nowMs: Date.now(),
      }),
    framing: (settings, say) =>
      reviewDueMaps({
        settings,
        say,
        verify: (dir, task, model) => runRole("framing", dir, task, { model }),
        nowMs: Date.now(),
        outcomes: () => evaluatorFiles().outcomes(),
        claims: () => new Map(loadStore(KNOWLEDGE).store.claims.map((c) => [c.id, c])),
      }),
  };
}

export async function evaluateJob(
  j: JobDeps = jobDeps(),
): Promise<{ code: number; message: string }> {
  const settings = readSettings();
  if (settings.evaluator.decides === "owner")
    return { code: 0, message: "the owner decides gated claims; nothing was evaluated" };
  const control = controlStore();
  const started = new Date().toISOString();
  const run = `evaluator-${started.slice(0, 19).replace(/[^0-9]/g, "")}`;
  const say = (text: string) =>
    control.addLive({ at: new Date().toISOString(), run, role: "evaluator", kind: "phase", text });
  const deps = j.evaluator(say);
  if (!deps.modelReady()) return { code: 0, message: WAITING };
  control.resetLive();
  const current: Current = {
    run,
    topic: "the evaluator",
    started,
    phase: "verify",
    pid: process.pid,
  };
  control.saveCurrent(current);
  const notes: string[] = [];
  const batches: string[] = [];
  let applied = 0;
  let code = 0;
  let stop = "";
  /** Set when a batch shows the verifiers cannot be trusted or run now: no framing review then. */
  let halted = false;
  feedNow(
    "evaluate",
    "The evaluator is checking waiting claims: sources again, the rules, two verifiers",
  );
  try {
    // Held findings first: one the review clears joins the queue this session's batches decide.
    const disclosed = await j.disclosure(readSettings(), say);
    if (disclosed.note) notes.push(disclosed.note);
    if (disclosed.decided > 0) {
      const s = j.lock(["embargo", "settle"]);
      if (s.code !== 0) notes.push(`the embargo was not settled: ${last(s.out)}`);
    }
    let longest = 0;
    for (;;) {
      const t0 = Date.now();
      control.saveCurrent({ ...current, phase: "verify" });
      const r = await evaluateBatch(deps);
      say(r.message);
      if (r.batch && (r.trouble || !r.publishing)) halted = true;
      let ok = false;
      if (r.batch) {
        batches.push(r.batch);
        control.saveCurrent({ ...current, phase: "publishing" });
        say("applying the batch under the lock: deterministic code publishes what passed");
        const a = j.lock(["evaluate", "apply", r.batch]);
        ok = a.code === 0;
        if (ok) applied++;
        else {
          code = a.code;
          notes.push(`${r.batch} apply failed: ${last(a.out)}`);
        }
      }
      longest = Math.max(longest, (Date.now() - t0) / 60_000);
      const why = stopAfter({
        settings: readSettings(),
        outcome: r,
        applied: ok,
        elapsed: (Date.now() - Date.parse(started)) / 60_000,
        longest,
      });
      if (why) {
        stop = why;
        break;
      }
      say(`another batch: claims are still due and one fits in this session's minutes`);
    }
    const now = readSettings();
    const framed = halted || now.paused ? { decided: 0, note: "" } : await j.framing(now, say);
    if (framed.note) notes.push(framed.note);
    if (framed.decided > 0) {
      control.saveCurrent({ ...current, phase: "publishing" });
      const s = j.lock(["debates", "settle"]);
      if (s.code === 0) applied++;
      else {
        code = s.code;
        notes.push(`debate maps not settled: ${last(s.out)}`);
      }
    }
    if (applied > 0) {
      control.saveCurrent({ ...current, phase: "publishing" });
      const shipped = j.lock(["ship"]);
      notes.push(last(shipped.out));
      const nostr = await j
        .decisions()
        .catch((e) => `decisions not on Nostr: ${e instanceof Error ? e.message : String(e)}`);
      if (nostr) notes.push(nostr);
    }
  } catch (e) {
    code = 1;
    stop = `the evaluator failed: ${e instanceof Error ? e.message : String(e)}`;
  }
  feedDone();
  control.saveCurrent({ ...current, phase: code === 0 ? "done" : "failed" });
  const files = evaluatorFiles();
  const items = batches.flatMap((b) => files.readBatch(b).items);
  const count = (o: string) => items.filter((i) => i.outcome === o).length;
  const note = batches.length
    ? [
        `${batches.length} ${batches.length === 1 ? "batch" : "batches"} (${batches.join(", ")}): ${count("publish")} to publish, ${count("hold")} held, ${count("reject")} rejected`,
        `stopped: ${stop}`,
        ...notes,
      ].join("; ")
    : stop;
  say(note);
  const first = batches[0];
  if (first)
    control.addSession({
      id: first,
      kind: "evaluate",
      topic: "the evaluator",
      started,
      finished: new Date().toISOString(),
      status: code === 0 ? "done" : "failed",
      minutes:
        Math.round(
          batches.reduce((m, b) => m + runMinutes(`${b}-a`) + runMinutes(`${b}-b`), 0) * 10,
        ) / 10,
      published: count("publish"),
      gated: count("hold"),
      rejected: count("reject"),
      note: note.slice(0, 500),
    });
  return { code, message: note };
}

export async function evaluateCli(args: string[]): Promise<number> {
  const [sub, id] = args;
  if (sub === "apply") {
    if (!id) throw new Error("usage: brain evaluate apply <batch>");
    const r = applyBatch(
      id,
      await nowStamp(chainSource()),
      { commit: true, push: false },
      readSettings(),
    );
    console.log(`RESULT: ${r.message}`);
    return r.code;
  }
  if (sub === "run") {
    const r = await evaluateJob();
    console.log(`RESULT: ${r.message}`);
    return r.code;
  }
  const v = evaluatorView(readSettings(), new Date().toISOString());
  console.log(`${v.state}: ${v.why}`);
  console.log(`${v.backlog} waiting, ${v.due} due now`);
  const c = v.calibration;
  console.log(
    `canaries: ${c.recentCaught} of ${c.recent} recent caught (threshold ${Math.round(c.threshold * 100)} percent), ${c.caught} of ${c.total} in all`,
  );
  for (const d of v.decisions.slice(0, 20))
    console.log(`${d.at}  ${d.outcome.padEnd(7)} ${d.canary ? "[canary] " : ""}${d.id}  ${d.why}`);
  return 0;
}
