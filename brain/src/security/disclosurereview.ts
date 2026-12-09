// The disclosure review on the devbox (core/src/disclosurereview.ts; SECURITY.md, T9). No hold in
// the embargo waits for the owner:
//
//   settleEmbargo (hourly, under the tick lock, code only) closes a research hold with nothing to
//   queue, one a newer draft or a published claim has overtaken, and one that cites only code;
//   applies what the review decided (a cleared candidate goes to the review queue as a release
//   would, a refused one closes); refuses one three reviews could not clear; and closes a lab hold
//   no later run answered in LAB_HOLD_DAYS. Nothing it closes is ever published.
//
//   reviewDisclosure (in the evaluator's session) runs the disclosure role (brain/prompts/
//   disclosure.md) on two models, each in its own fresh run folder holding up to DISCLOSURE_BATCH
//   held candidates and DISCLOSURE_TESTS test claims under neutral labels, then confirms each
//   quoted passage at the source it names and appends the outcomes to
//   var/evaluator/disclosure.jsonl. Models never write knowledge/ or the embargo.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  batchLabels,
  type Cited,
  type Claim,
  type DisclosureReview,
  DisclosureVerdict,
  disclosureDecision,
  type ReviewClaim,
  refuseUnread,
  sha256Hex,
  testClaims,
} from "@blocklore/core";
import { loadStore } from "@blocklore/core/node";
import { z } from "zod";
import { prepareContext, type RunResult } from "../agent.ts";
import { EVALUATOR_DIR, KNOWLEDGE } from "../env.ts";
import { resolveLocator } from "../resolve.ts";
import { type Candidate, parseModelYaml, runDir } from "../staging.ts";
import { type Pending, readPending, toYaml } from "../store.ts";
import { findQuote } from "../text.ts";
import { type EmbargoItem, listEmbargo, settle } from "./embargo.ts";
import { queueCleared } from "./gate.ts";

export const DISCLOSURE_TASK =
  "Review every claim in claims/ as your instructions describe, reading the sources each one cites. Write one verdict per claim to verdicts/<claim>.yaml.";

/** Held candidates one review reads, with the test claims: about one evaluator batch's work. */
export const DISCLOSURE_BATCH = 8;
export const DISCLOSURE_TESTS = 2;
/** Batches an evaluator session runs at most: each is two verifier sessions. */
export const DISCLOSURE_BATCHES_PER_SESSION = 2;
/** A held review is tried again after this long, as a held claim is. */
export const DISCLOSURE_RETRY_MS = 12 * 3600_000;
/** The holds after which a candidate is refused: reviews that keep failing to clear it. */
export const DISCLOSURE_MAX_HOLDS = 3;
/** A lab hold no later run of its release answered is closed after this many days. */
export const LAB_HOLD_DAYS = 28;

/** One candidate's outcome in one review, a line of var/evaluator/disclosure.jsonl. */
export const DisclosureLine = z.object({
  at: z.string(),
  /** The embargo item. */
  id: z.string(),
  /** The candidate's claim id. */
  claim: z.string(),
  outcome: z.enum(["clear", "refuse", "hold"]),
  why: z.string(),
  models: z.array(z.string()),
  run: z.string(),
});
export type DisclosureLine = z.infer<typeof DisclosureLine>;

export const disclosureFile = () => path.join(EVALUATOR_DIR, "disclosure.jsonl");

export function disclosureLines(file = disclosureFile()): DisclosureLine[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        const r = DisclosureLine.safeParse(JSON.parse(l));
        return r.success ? [r.data] : [];
      } catch {
        return [];
      }
    });
}

/** What a held research item would queue: the draft its run's verifier stood behind, or null. */
function heldPending(item: EmbargoItem): Pending | null {
  if (item.kind !== "research") return null;
  return (item.detail as { pending?: Pending | null } | null)?.pending ?? null;
}

const reviewClaim = (c: Candidate): ReviewClaim => ({
  statement: c.statement,
  sources: c.sources.map((s) => ({ url: s.url, kind: s.kind, quote: s.quote })),
});

/** The review's last word on an item: its decision, and how many times it held it. */
function verdictOf(id: string, lines: readonly DisclosureLine[]) {
  const mine = lines.filter((l) => l.id === id);
  const decided = mine.filter((l) => l.outcome !== "hold").pop() ?? null;
  const holds = mine.filter((l) => l.outcome === "hold");
  return { decided, holds: holds.length, last: holds[holds.length - 1] ?? null };
}

/**
 * The held research candidates due for a review: with a draft to queue and a source that is not
 * code, not decided, under DISCLOSURE_MAX_HOLDS holds, and none within DISCLOSURE_RETRY_MS.
 */
export function disclosureDue(
  items: readonly EmbargoItem[],
  lines: readonly DisclosureLine[],
  nowMs: number,
): EmbargoItem[] {
  return items.filter((item) => {
    const p = heldPending(item);
    if (!p || refuseUnread(reviewClaim(p.candidate))) return false;
    const v = verdictOf(item.id, lines);
    if (v.decided || v.holds >= DISCLOSURE_MAX_HOLDS) return false;
    return !v.last || nowMs - Date.parse(v.last.at) >= DISCLOSURE_RETRY_MS;
  });
}

/**
 * Closes or settles every hold the rules decide, without the owner. `published` are the store's
 * claim ids, `waiting` those in the review queue. Returns a note per item it closed.
 */
export function settleEmbargo(o: {
  published: ReadonlySet<string>;
  waiting: ReadonlySet<string>;
  at: string;
  lines?: readonly DisclosureLine[];
  items?: readonly EmbargoItem[];
}): string[] {
  const lines = o.lines ?? disclosureLines();
  const items = o.items ?? listEmbargo();
  const notes: string[] = [];
  const done = (item: EmbargoItem, how: "cleared" | "refused" | "closed", note: string) => {
    settle(item, how, o.at, note);
    notes.push(`${item.title}: ${how}, ${note}`);
    console.log(`disclosure: ${item.title}: ${how}, ${note}`);
  };
  const waiting = new Set(o.waiting);
  // The newest hold of each claim: an older draft of the same claim is closed for it.
  const newest = new Map<string, EmbargoItem>();
  for (const item of items) {
    const id = heldPending(item)?.candidate.id;
    const prev = id ? newest.get(id) : undefined;
    if (id && (!prev || item.at > prev.at || (item.at === prev.at && item.id > prev.id)))
      newest.set(id, item);
  }
  for (const item of items) {
    if (item.kind === "lab") {
      const days = (Date.parse(o.at) - Date.parse(item.at)) / 86_400_000;
      if (days >= LAB_HOLD_DAYS)
        done(
          item,
          "closed",
          `no later run of this release passed what it failed within ${LAB_HOLD_DAYS} days; nothing was published, and the lab tries the release again on its schedule`,
        );
      continue;
    }
    const p = heldPending(item);
    if (!p) {
      done(
        item,
        "closed",
        "its run's verifier or checks did not pass it, so there is nothing to queue",
      );
      continue;
    }
    const id = p.candidate.id;
    if (newest.get(id) !== item) {
      done(item, "closed", `a newer draft of ${id} is held`);
      continue;
    }
    if (waiting.has(id)) {
      done(item, "closed", `a newer draft of ${id} already waits for review`);
      continue;
    }
    if (!p.updates && o.published.has(id)) {
      done(item, "closed", `${id} has published since from a later draft`);
      continue;
    }
    const unread = refuseUnread(reviewClaim(p.candidate));
    if (unread) {
      done(item, "refused", unread);
      continue;
    }
    const v = verdictOf(item.id, lines);
    if (v.decided?.outcome === "clear") {
      const q = queueCleared(item);
      if (q) waiting.add(id);
      done(item, q ? "cleared" : "closed", q ? `${v.decided.why}; ${q}` : "nothing to queue");
    } else if (v.decided?.outcome === "refuse") done(item, "refused", v.decided.why);
    else if (v.holds >= DISCLOSURE_MAX_HOLDS)
      done(
        item,
        "refused",
        `${v.holds} reviews could not clear it; the last: ${v.last?.why ?? "held"}`,
      );
  }
  return notes;
}

/** settleEmbargo against the store and the review queue as they stand now. */
export function settleNow(at: string): string[] {
  const { store } = loadStore(KNOWLEDGE);
  return settleEmbargo({
    published: new Set(store.claims.map((c) => c.id)),
    waiting: new Set(readPending().map((p) => p.candidate.id)),
    at,
  });
}

/**
 * Reviews the holds due, at most DISCLOSURE_BATCHES_PER_SESSION batches. `decided` counts the
 * candidates cleared or refused, for a settle under the lock.
 */
export async function reviewDueHolds(o: {
  verify: DisclosureDeps["verify"];
  models: DisclosureDeps["models"];
  published: () => DisclosureDeps["published"];
  say: (text: string) => void;
  nowMs: number;
  file?: string;
}): Promise<{ decided: number; note: string }> {
  const due = disclosureDue(listEmbargo(), disclosureLines(o.file), o.nowMs);
  if (due.length === 0) return { decided: 0, note: "" };
  const published = o.published();
  let decided = 0;
  const counts = { clear: 0, refuse: 0, hold: 0 };
  for (let b = 0; b < DISCLOSURE_BATCHES_PER_SESSION; b++) {
    const batch = due.slice(b * DISCLOSURE_BATCH, (b + 1) * DISCLOSURE_BATCH);
    if (batch.length === 0) break;
    o.say(
      `disclosure: two verifiers read ${batch.length} held findings against their own sources, with test claims`,
    );
    const lines = await reviewDisclosure(
      {
        verify: o.verify,
        models: o.models,
        published,
        now: new Date(o.nowMs).toISOString(),
        file: o.file,
      },
      batch,
    );
    for (const l of lines) counts[l.outcome]++;
    decided += lines.filter((l) => l.outcome !== "hold").length;
    // A batch that held everything (a verifier fooled or silent) would only repeat.
    if (lines.every((l) => l.outcome === "hold")) break;
  }
  const note = `disclosure review: ${counts.clear} cleared, ${counts.refuse} refused, ${counts.hold} held`;
  o.say(note);
  return { decided, note };
}

/** A claim as a disclosure verifier sees it: a label, the statement and its numbered sources. */
function claimFile(label: string, c: ReviewClaim & { titles?: (string | undefined)[] }): string {
  return toYaml({
    claim: label,
    statement: c.statement,
    sources: c.sources.map((s, i) => ({
      number: i + 1,
      ...(c.titles?.[i] ? { title: c.titles[i] } : {}),
      kind: s.kind ?? "unknown",
      url: s.url ?? null,
      quote: s.quote ?? null,
    })),
  });
}

function readVerdict(dir: string, label: string): DisclosureVerdict | null {
  const f = path.join(dir, "verdicts", `${label}.yaml`);
  if (!existsSync(f)) return null;
  try {
    const v = DisclosureVerdict.safeParse(parseModelYaml(readFileSync(f, "utf8")));
    return v.success && v.data.claim === label ? v.data : null;
  } catch {
    return null;
  }
}

/** Whether a passage is on the page at a URL, read as the checks read every source. */
export async function passageAt(url: string, passage: string): Promise<boolean> {
  const r = await resolveLocator(url);
  return r.ok && findQuote(r.text, passage).found;
}

export interface DisclosureDeps {
  verify: (dir: string, task: string, model: string) => Promise<RunResult | undefined>;
  /** The evaluator's two models (verifierModels). */
  models: readonly [string, string];
  /** The published claims, for the test claims' sources. */
  published: readonly Pick<Claim, "id" | "statement" | "sources">[];
  /** ISO time of the review. */
  now: string;
  find?: (url: string, passage: string) => Promise<boolean>;
  file?: string;
}

/**
 * Reviews one batch of held candidates (at most DISCLOSURE_BATCH): both verifiers, blind to each
 * other, each on the candidates and the test claims under labels that do not say which is which.
 * Appends each candidate's outcome and returns the lines.
 */
export async function reviewDisclosure(
  deps: DisclosureDeps,
  items: readonly EmbargoItem[],
): Promise<DisclosureLine[]> {
  const held = items.slice(0, DISCLOSURE_BATCH).flatMap((item) => {
    const p = heldPending(item);
    return p ? [{ item, c: p.candidate }] : [];
  });
  if (held.length === 0) return [];
  const run = `${deps.now.slice(0, 10)}-disclosure-${sha256Hex(`${deps.now} ${held.map((h) => h.item.id).join(" ")}`).slice(0, 10)}`;
  const tests = testClaims(
    held.map((h) => reviewClaim(h.c)),
    deps.published.map((c) => ({
      id: c.id,
      statement: c.statement,
      sources: c.sources.map((s): Cited => ({ url: s.url, kind: s.kind, quote: s.quote })),
    })),
    run,
    DISCLOSURE_TESTS,
  );
  type Entry =
    | { kind: "held"; item: EmbargoItem; c: Candidate }
    | { kind: "test"; t: (typeof tests)[number] };
  const entries: Entry[] = [
    ...held.map((h): Entry => ({ kind: "held", ...h })),
    ...tests.map((t): Entry => ({ kind: "test", t })),
  ];
  const labeled = batchLabels(
    entries,
    (e, i) => (e.kind === "held" ? e.item.id : `test ${i} ${e.t.from}`),
    run,
  );
  const candidates = labeled.flatMap(({ label, claim: e }) =>
    e.kind === "held" ? [{ label, item: e.item, c: e.c, sources: reviewClaim(e.c).sources }] : [],
  );
  const testLabels = labeled.flatMap(({ label, claim: e }) => (e.kind === "test" ? [label] : []));
  const find = deps.find ?? passageAt;
  const reviews: DisclosureReview[] = [];
  for (const [model, suffix] of [
    [deps.models[0], "a"],
    [deps.models[1], "b"],
  ] as const) {
    let problem: string | null = null;
    let dir = "";
    try {
      dir = runDir(`${run}-${suffix}`);
      for (const d of ["claims", "verdicts"]) mkdirSync(path.join(dir, d), { recursive: true });
      prepareContext(dir);
      for (const { label, claim: e } of labeled)
        writeFileSync(
          path.join(dir, "claims", `${label}.yaml`),
          e.kind === "held"
            ? claimFile(label, { ...reviewClaim(e.c), titles: e.c.sources.map((s) => s.title) })
            : claimFile(label, e.t),
        );
      const r = await deps.verify(dir, DISCLOSURE_TASK, model);
      if (r && !r.ok) problem = `the ${model} session ended ${r.subtype}`;
    } catch (e) {
      problem = `the ${model} verifier could not run: ${e instanceof Error ? e.message : String(e)}`;
    }
    const verdicts = new Map(
      labeled.map(({ label }) => [label, dir ? readVerdict(dir, label) : null] as const),
    );
    const found = new Map<string, boolean>();
    for (const c of candidates) {
      const v = verdicts.get(c.label);
      const s = v?.public && v.source ? c.sources[v.source - 1] : undefined;
      if (!s?.url || !v?.passage) continue;
      try {
        found.set(c.label, await find(s.url, v.passage));
      } catch {
        found.set(c.label, false);
      }
    }
    reviews.push({ model, problem, verdicts, found });
  }
  const decision = disclosureDecision(reviews, candidates, testLabels);
  const lines = candidates.map(
    (c): DisclosureLine => ({
      at: deps.now,
      id: c.item.id,
      claim: c.c.id,
      ...(decision.get(c.label) ?? { outcome: "hold", why: "no decision" }),
      models: [...deps.models],
      run,
    }),
  );
  const file = deps.file ?? disclosureFile();
  mkdirSync(path.dirname(file), { recursive: true });
  for (const l of lines) appendFileSync(file, `${JSON.stringify(l)}\n`);
  return lines;
}
