// One research session as the daemon runs it (ADMIN.md): pick the topic (the owner's, or the gap
// planner's), run the research and verifier roles without the tick lock, then publish what
// survived and ship under the lock, so an hour of model work never blocks the hourly tick.
//
//   pnpm brain session [--topic <slug>] [--focus "..."]
//
// Exit 0 when the session ran, 1 when it failed, 3 when there was nothing to research (every
// agenda topic waits for review), 4 when the subscription's usage limit stopped it; the daemon backs
// off an hour on 3, and until the reset on 4 (the agent saved it), counting 4 as no session.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { RunSummary } from "@blocklore/core/control";
import { parse } from "yaml";
import { UsageLimited, usageLedger } from "./agent.ts";
import { controlStore, readSettings } from "./control.ts";
import { ROOT } from "./env.ts";
import { feedDone, feedEvent, feedNow, publicTopic } from "./feed.ts";
import { underLock } from "./lock.ts";
import {
  type AskedQuestion,
  currentPlanInput,
  pendingClaims,
  planResearch,
  researchTargets,
  researchTask,
  skippedTopics,
} from "./plan.ts";
import { markTaken } from "./queue.ts";
import { markResearched, type ReportTarget } from "./reports.ts";
import { agenda, researchRun } from "./research.ts";

export const NOTHING_TO_RESEARCH = 3;
export const USAGE_LIMITED = 4;

/** The ids of the claims a published run log says it published or revised. */
export function publishedIds(runId: string): string[] {
  const file = path.join(ROOT, "knowledge", "runs", runId.slice(0, 4), `${runId}.yaml`);
  if (!existsSync(file)) return [];
  const log = parse(readFileSync(file, "utf8")) as {
    published?: Array<{ id?: string } | string>;
    revised?: Array<{ id?: string } | string>;
  };
  return [...(log.published ?? []), ...(log.revised ?? [])].flatMap((x) =>
    typeof x === "string" ? [x] : x?.id ? [x.id] : [],
  );
}

/** What a published run log says it did, for the run list. */
export function runCounts(runId: string): { published: number; gated: number; rejected: number } {
  const file = path.join(ROOT, "knowledge", "runs", runId.slice(0, 4), `${runId}.yaml`);
  if (!existsSync(file)) return { published: 0, gated: 0, rejected: 0 };
  const log = parse(readFileSync(file, "utf8")) as {
    published?: unknown[];
    revised?: unknown[];
    gated?: Array<{ count?: number }>;
    rejected?: unknown[];
  };
  return {
    published: (log.published?.length ?? 0) + (log.revised?.length ?? 0),
    gated: (log.gated ?? []).reduce((n, g) => n + (g.count ?? 0), 0),
    rejected: log.rejected?.length ?? 0,
  };
}

/** Minutes a run's model sessions took, from the runner's usage ledger. */
export function runMinutes(runId: string): number {
  return usageLedger()
    .filter((l) => l.dir?.endsWith(`/${runId}`) || l.dir === runId)
    .reduce((n, l) => n + (l.minutes ?? 0), 0);
}

/** Tells the reports behind a session's targets what it did; a failure here never fails the session. */
async function reported(targets: ReportTarget[], runId: string, published: boolean, ids: string[]) {
  if (!targets.length) return;
  try {
    const said = await markResearched(targets, {
      id: runId,
      published,
      changed: new Set(ids),
      pending: pendingClaims(),
    });
    console.log(`reports: ${said}`);
  } catch (e) {
    console.error(`reports: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export async function session(opts: { topic: string | null; focus?: string }): Promise<number> {
  const control = controlStore();
  const settings = readSettings();
  const topics = agenda();
  const { gaps, asked: questions, history } = currentPlanInput();
  let slug = opts.topic;
  let task: string | undefined;
  let targets: ReportTarget[] = [];
  let asked: AskedQuestion[] = [];
  if (slug) {
    const entry = topics.find((t) => t.slug === slug);
    if (!entry) throw new Error(`${slug} is not on the research agenda`);
    targets = researchTargets().filter((t) => t.topic === slug);
    asked = questions.filter((a) => a.topic === slug && !a.held);
    task = researchTask(
      entry.scope,
      gaps.topics.find((t) => t.slug === slug),
      targets,
      asked,
    );
  } else {
    const plan = planResearch(
      gaps,
      topics,
      skippedTopics(settings),
      researchTargets(),
      questions,
      history,
    );
    if (!plan) {
      console.log(
        "RESULT: nothing to research: every agenda topic has claims waiting for review (approve or reject them, or let research work on them in settings)",
      );
      return NOTHING_TO_RESEARCH;
    }
    slug = plan.slug;
    task = plan.task;
    targets = plan.targets;
    asked = plan.asked;
  }

  const started = new Date().toISOString();
  let runId = "";
  const topic = publicTopic(slug);
  const about = topic ? `on ${topic.replace(/-/g, " ")}` : "on a new topic";
  feedNow("research", `Researching ${about}: reading primary sources, drafting facts`, topic);
  feedEvent({ kind: "research", text: `Started a research session ${about}`, topic });
  const summary = (status: RunSummary["status"], note: string): RunSummary => ({
    id: runId,
    kind: "daily",
    topic: slug as string,
    started,
    finished: new Date().toISOString(),
    status,
    minutes: runMinutes(runId),
    ...runCounts(runId),
    note: note.slice(0, 500),
  });
  try {
    const r = await researchRun(slug, {
      kind: "daily",
      task,
      focus: opts.focus,
      asked: asked.map((a) => a.id),
      verify: true,
      publish: false,
    });
    runId = r.runId;
    markTaken(
      asked.map((a) => a.id),
      runId,
    );
    feedEvent({
      kind: "verify",
      text: `Code checked every quote; the verifier tried to falsify what survived: ${r.passing} left`,
      topic,
      n: r.passing,
    });
    if (r.code !== 0 || r.passing === 0) {
      feedEvent({
        kind: "research",
        text: `Finished the session ${about}: nothing passed the checks, so nothing publishes`,
        topic,
        outcome: "failed",
      });
      feedDone();
      await reported(targets, runId, false, []);
      control.addSession(summary("failed", "no candidate passed the checks"));
      console.log(`RESULT: ${runId}: no candidate passed the checks; nothing to publish`);
      return 1;
    }
    const current = control.current();
    if (current) control.saveCurrent({ ...current, phase: "publishing" });
    control.addLive({
      at: new Date().toISOString(),
      run: runId,
      role: "pipeline",
      kind: "phase",
      text: "waiting for the lock, then publishing what survived; the gate holds what needs the owner",
    });
    const pub = underLock(["publish", runId]);
    const shipped = pub.code === 0 ? underLock(["ship"]) : { code: 1, out: "" };
    const counts = runCounts(runId);
    const note =
      pub.code !== 0
        ? `publish failed: ${pub.out.split("\n").slice(-3).join(" | ")}`
        : `${counts.published} published, ${counts.gated} held for review, ${counts.rejected} rejected; ${shipped.code === 0 ? shipped.out.split("\n").pop() : "ship failed"}`;
    control.addLive({
      at: new Date().toISOString(),
      run: runId,
      role: "pipeline",
      kind: "phase",
      text: note,
    });
    if (current) control.saveCurrent({ ...current, phase: pub.code === 0 ? "done" : "failed" });
    const ids = publishedIds(runId);
    if (ids.length)
      feedEvent({
        kind: "publish",
        text: `Published ${ids.length} new or revised fact${ids.length === 1 ? "" : "s"} ${about}`,
        topic,
        n: ids.length,
        claims: ids.slice(0, 40),
        outcome: "ok",
      });
    feedEvent({
      kind: "research",
      text: `Finished the session ${about}: ${counts.published} published, ${counts.gated} held for evaluation, ${counts.rejected} rejected`,
      topic,
      outcome: pub.code === 0 ? "ok" : "failed",
    });
    feedDone();
    await reported(targets, runId, pub.code === 0, ids);
    control.addSession(summary(pub.code === 0 ? "done" : "failed", note));
    console.log(`RESULT: ${runId}: ${note}`);
    return pub.code === 0 ? 0 : 1;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const cur = control.current();
    if (!runId && cur && cur.started >= started) runId = cur.run;
    // The limit is a wait, not a failure: no question counts as taken, no report as researched,
    // and the session is not one of the day's.
    const limited = e instanceof UsageLimited;
    if (runId) control.addSession(summary(limited ? "limited" : "failed", msg));
    if (limited)
      feedEvent({
        kind: "research",
        text: `Paused the session ${about}: the subscription's usage limit was reached, and research resumes once it resets`,
        topic,
      });
    feedDone();
    console.log(`RESULT: ${runId || slug}: ${msg}`);
    return limited ? USAGE_LIMITED : 1;
  }
}
