// The framing review of debate maps (core/src/framing.ts; CLAIMS.md, "Debate maps"). A map that
// keeps every rule against the published claims still waits in var/review/debates/ until two
// verifiers on different models accept its framing. Each review runs the framing role
// (brain/prompts/framing.md, which only the owner changes) twice, in fresh run folders that share
// nothing: each holds the map and its test copy under neutral names in maps/, every claim the map
// uses in claims/, and the editorial rules, and the role writes verdicts/<map>.yaml. The outcome
// goes to var/evaluator/framing.jsonl. Deterministic code under the tick lock then publishes a map
// accepted exactly as it stands and drops one rejected, with the verifiers' reasons
// (brain/src/debates.ts). Models never write knowledge/.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  type Claim,
  type Debate,
  type FramingReview,
  FramingVerdict,
  framingDecision,
  framingHash,
  sha256Hex,
  testCopy,
} from "@blocklore/core";
import type { WaitingMap } from "@blocklore/core/control";
import { parse } from "yaml";
import { z } from "zod";
import { prepareContext, type RunResult } from "./agent.ts";
import type { WaitingDebate } from "./debates.ts";
import { EVALUATOR_DIR } from "./env.ts";
import { runDir } from "./staging.ts";
import { claimYaml, toYaml } from "./store.ts";

export const FRAMING_TASK =
  "Review every map in maps/ as your instructions describe, reading every claim it uses in claims/. Write one verdict per map to verdicts/<map>.yaml.";

/** A held review is tried again after this long, as a held claim is. */
export const FRAMING_RETRY_MS = 12 * 3600_000;

/** One review's outcome, a line of var/evaluator/framing.jsonl. */
export const FramingLine = z.object({
  at: z.string(),
  slug: z.string(),
  /** framingHash of the map reviewed: a changed map is a new review. */
  hash: z.string(),
  outcome: z.enum(["accept", "reject", "hold"]),
  why: z.string(),
  models: z.array(z.string()),
  run: z.string(),
  /** What the test copy moved, so the record shows what each verifier had to catch. */
  copy: z.object({ claim: z.string(), from: z.string(), to: z.string() }).nullable(),
});
export type FramingLine = z.infer<typeof FramingLine>;

export const framingFile = () => path.join(EVALUATOR_DIR, "framing.jsonl");

export function framingLines(file = framingFile()): FramingLine[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      const r = FramingLine.safeParse(JSON.parse(l));
      return r.success ? [r.data] : [];
    });
}

/** The review that decided this map exactly as it stands, or null while none has. */
export function framingFor(
  d: Debate,
  lines: readonly FramingLine[],
): { outcome: "accept" | "reject"; why: string; at: string; models: string[] } | null {
  const hash = framingHash(d);
  const decided = lines.filter((l) => l.slug === d.slug && l.hash === hash && l.outcome !== "hold");
  const last = decided[decided.length - 1];
  return last ? { ...last, outcome: last.outcome as "accept" | "reject" } : null;
}

/** The waiting maps as the admin shows them (WaitingMap): what each waits for, and its last review. */
export function waitingMaps(
  waiting: readonly WaitingDebate[],
  lines: readonly FramingLine[],
): WaitingMap[] {
  return waiting.map((w) => {
    const hash = framingHash(w.debate);
    const last = lines.filter((l) => l.slug === w.debate.slug && l.hash === hash).pop();
    return {
      slug: w.debate.slug,
      question: w.debate.question,
      run: w.run,
      claims: w.waiting.length,
      framing: last ? { outcome: last.outcome, why: last.why, at: last.at } : null,
    };
  });
}

/**
 * The waiting maps due for a review: every claim published (they wait for nothing else), no review
 * has decided them as they stand, and none held them within FRAMING_RETRY_MS.
 */
export function framingDue(
  waiting: readonly WaitingDebate[],
  lines: readonly FramingLine[],
  nowMs: number,
): WaitingDebate[] {
  return waiting.filter((w) => {
    if (w.waiting.length > 0 || framingFor(w.debate, lines)) return false;
    const hash = framingHash(w.debate);
    const held = lines.filter((l) => l.slug === w.debate.slug && l.hash === hash);
    const last = held[held.length - 1];
    return !last || nowMs - Date.parse(last.at) >= FRAMING_RETRY_MS;
  });
}

function framingFolder(name: string, maps: [string, Debate][], claims: readonly Claim[]): string {
  const dir = runDir(name);
  for (const d of ["maps", "claims", "verdicts"]) mkdirSync(path.join(dir, d), { recursive: true });
  prepareContext(dir);
  for (const [label, d] of maps) {
    const { withdrawn: _w, reviewed: _r, ...map } = d;
    writeFileSync(path.join(dir, "maps", `${label}.yaml`), toYaml(map));
  }
  for (const c of claims) writeFileSync(path.join(dir, "claims", `${c.id}.yaml`), claimYaml(c));
  return dir;
}

function readVerdict(dir: string, label: string): FramingVerdict | null {
  const f = path.join(dir, "verdicts", `${label}.yaml`);
  if (!existsSync(f)) return null;
  try {
    const v = FramingVerdict.safeParse(parse(readFileSync(f, "utf8")));
    return v.success && v.data.map === label ? v.data : null;
  } catch {
    return null;
  }
}

export interface FramingDeps {
  verify: (dir: string, task: string, model: string) => Promise<RunResult | undefined>;
  /** The evaluator's two models (verifierModels). */
  models: readonly [string, string];
  /** The published claims, by id. */
  claims: ReadonlyMap<string, Claim>;
  /** ISO time of the review. */
  now: string;
  file?: string;
}

/**
 * Reviews one map: both verifiers, blind to each other, each on the map and its test copy under
 * names that do not say which is which. Appends the outcome and returns it.
 */
export async function reviewFraming(deps: FramingDeps, map: Debate): Promise<FramingLine> {
  const run = `${deps.now.slice(0, 10)}-framing-${sha256Hex(`${deps.now} ${map.slug}`).slice(0, 10)}`;
  const copy = testCopy(map, run);
  const line = (o: { outcome: FramingLine["outcome"]; why: string }): FramingLine => ({
    at: deps.now,
    slug: map.slug,
    hash: framingHash(map),
    ...o,
    models: [...deps.models],
    run,
    copy: copy ? { claim: copy.claim, from: copy.from, to: copy.to } : null,
  });
  let out: FramingLine;
  if (!copy) out = line({ outcome: "hold", why: "no test copy could be made of this map" });
  else {
    const mapFirst = Number.parseInt(sha256Hex(`${run} order`).slice(0, 2), 16) % 2 === 0;
    const [mapLabel, copyLabel] = mapFirst ? ["map-a", "map-b"] : ["map-b", "map-a"];
    const maps: [string, Debate][] = [
      [mapLabel, map],
      [copyLabel, copy.map],
    ];
    maps.sort((a, b) => a[0].localeCompare(b[0]));
    const claims = map.nodes.flatMap((n) => {
      const c = deps.claims.get(n.claim);
      return c ? [c] : [];
    });
    const reviews: FramingReview[] = [];
    for (const [model, suffix] of [
      [deps.models[0], "a"],
      [deps.models[1], "b"],
    ] as const) {
      let problem: string | null = null;
      let dir = "";
      try {
        dir = framingFolder(`${run}-${suffix}`, maps, claims);
        const r = await deps.verify(dir, FRAMING_TASK, model);
        if (r && !r.ok) problem = `the ${model} session ended ${r.subtype}`;
      } catch (e) {
        problem = `the ${model} verifier could not run: ${e instanceof Error ? e.message : String(e)}`;
      }
      reviews.push({
        model,
        problem,
        map: dir ? readVerdict(dir, mapLabel) : null,
        copy: dir ? readVerdict(dir, copyLabel) : null,
      });
    }
    out = line(framingDecision(reviews));
  }
  const file = deps.file ?? framingFile();
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(out)}\n`);
  return out;
}
