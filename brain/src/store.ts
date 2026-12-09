// Writing the store: claims and topics as YAML in a stable, readable key order, the gate policy, the
// moment stamp, and the private review queue under var/review/.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  type Claim,
  GatePolicy,
  type GateTopic,
  type Stamp,
  type Topic,
  Topic as TopicSchema,
} from "@blocklore/core";
import type { RunLine } from "@blocklore/core/loopreview";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { ChainSource } from "./chain.ts";
import type { ClaimReport } from "./check.ts";
import { KNOWLEDGE, REVIEW, ROOT } from "./env.ts";
import { Candidate, Verdict } from "./staging.ts";

const CLAIM_ORDER: (keyof Claim)[] = [
  "id",
  "statement",
  "kind",
  "topics",
  "depth",
  "status",
  "confidence",
  "people",
  "attributed_to",
  "sources",
  "checks",
  "first_seen",
  "last_verified",
  "run",
  "related",
  "supersedes",
  "superseded_by",
  "review",
  "revisions",
];

function ordered<T extends object>(obj: T, order: (keyof T)[]): T {
  const out: Partial<T> = {};
  for (const k of order) if (obj[k] !== undefined) out[k] = obj[k];
  for (const k of Object.keys(obj) as (keyof T)[])
    if (!(k in out) && obj[k] !== undefined) out[k] = obj[k];
  return out as T;
}

export function toYaml(value: unknown): string {
  return stringify(value, { lineWidth: 100, minContentWidth: 40, aliasDuplicateObjects: false });
}

export function claimYaml(c: Claim): string {
  return toYaml(ordered(c, CLAIM_ORDER));
}

export function claimPath(c: Pick<Claim, "id" | "topics">): string {
  return path.join(KNOWLEDGE, "claims", c.topics[0] as string, `${c.id}.yaml`);
}

export function topicYaml(t: Topic): string {
  return toYaml(
    ordered(t, ["slug", "title", "lede", "group", "contested", "safety", "related", "sections"]),
  );
}

// --- the gate policy -----------------------------------------------------------------------------

/** The owner's file; changed from the admin's Gate policy page (brain/src/policy.ts). */
export const POLICY_FILE = path.join(ROOT, "brain", "policy", "topics.yaml");
export type Policy = GatePolicy;

export function loadPolicy(): Policy {
  return GatePolicy.parse(parse(readFileSync(POLICY_FILE, "utf8")));
}

/** The gate flags for a topic: the policy's, or contested when the policy does not list it. */
/**
 * The flags the gate applies to a topic's claims. A topic the policy does not list counts as
 * contested here, so every claim on it gets the evaluator's closer checks until the owner lists it.
 */
export function policyFlags(policy: Policy, slug: string): GateTopic {
  const p = policy.topics[slug];
  return { slug, contested: p ? p.contested : true, safety: p ? p.safety : false };
}

/**
 * The flags a topic shows readers and that decide where a debate map may stand: only what the policy
 * lists. An unlisted topic gets the gate's closer checks (policyFlags) but is not called contested in
 * public, since no one decided it is: on 2026-12-09 Transactions, Script and six more showed readers a
 * "Contested topic" badge only because the policy did not name them.
 */
export function listedFlags(policy: Policy, slug: string): GateTopic {
  const p = policy.topics[slug];
  return { slug, contested: p?.contested ?? false, safety: p?.safety ?? false };
}

// --- the moment -----------------------------------------------------------------------------------

export async function nowStamp(chain: ChainSource): Promise<Stamp> {
  return {
    time: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    height: await chain.tipHeight(),
  };
}

// --- the private review queue (var/review/) ----------------------------------------------------------

export const Pending = z.strictObject({
  candidate: Candidate,
  reasons: z.array(z.string()).min(1),
  run: z.string(),
  proposed: z.strictObject({ time: z.string(), height: z.number() }),
  verdict: Verdict,
  method: z.string(),
  /** Set when the pending claim updates a published one. */
  updates: z.boolean(),
  /**
   * Set when this is an evaluator verifier's own revision of a claim it judged fixable, sent back for
   * two fresh verifiers (evaluator.ts, `requeueRevision`): once only, so it is never revised again.
   */
  revisedIn: z
    .strictObject({
      batch: z.string().regex(/^\d{4}-\d{2}-\d{2}-evaluate-[a-z0-9-]+$/),
      stage: z.enum(["verifier-a", "verifier-b"]),
      model: z.string().min(2).max(60),
    })
    .optional(),
});
export type Pending = z.infer<typeof Pending>;

const pendingDir = path.join(REVIEW, "claims");
const layoutDir = path.join(REVIEW, "layouts");

export function readPending(): Pending[] {
  if (!existsSync(pendingDir)) return [];
  return readdirSync(pendingDir)
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((f) => Pending.parse(parse(readFileSync(path.join(pendingDir, f), "utf8"))));
}

export function writePending(p: Pending) {
  mkdirSync(pendingDir, { recursive: true });
  writeFileSync(path.join(pendingDir, `${p.candidate.id}.yaml`), toYaml(p));
}

export function removePending(id: string) {
  rmSync(path.join(pendingDir, `${id}.yaml`), { force: true });
}

/** The full layout a run proposed for a topic, pending claims included. */
export function readLayout(slug: string): Topic | null {
  const f = path.join(layoutDir, `${slug}.yaml`);
  return existsSync(f) ? TopicSchema.parse(parse(readFileSync(f, "utf8"))) : null;
}

export function writeLayout(t: Topic) {
  mkdirSync(layoutDir, { recursive: true });
  writeFileSync(path.join(layoutDir, `${t.slug}.yaml`), topicYaml(t));
}

export function readLayouts(): Topic[] {
  if (!existsSync(layoutDir)) return [];
  return readdirSync(layoutDir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => readLayout(path.basename(f, ".yaml")) as Topic);
}

/**
 * The public face of a layout: only published claims, empty sections dropped, the lede replaced by
 * the first published claim when the intended one waits for review. Null when nothing is published.
 */
export function publicTopic(
  layout: Topic,
  published: ReadonlySet<string>,
  policy: Policy,
): Topic | null {
  const sections = layout.sections
    .map((s) => ({ ...s, claims: s.claims.filter((id) => published.has(id)) }))
    .filter((s) => s.claims.length > 0);
  if (sections.length === 0) return null;
  const lede = published.has(layout.lede) ? layout.lede : (sections[0]?.claims[0] as string);
  const flags = listedFlags(policy, layout.slug);
  return { ...layout, lede, contested: flags.contested, safety: flags.safety, sections };
}

/** The report for one candidate from a run's checks.json. */
export function reportFor(reports: ClaimReport[], id: string): ClaimReport | undefined {
  return reports.find((r) => r.id === id);
}

/** Every public run log, as much of each as the review reads; a malformed one is skipped. */
export function runLogs(dir = path.join(KNOWLEDGE, "runs")): RunLine[] {
  if (!existsSync(dir)) return [];
  const out: RunLine[] = [];
  for (const year of readdirSync(dir).sort())
    for (const f of readdirSync(path.join(dir, year))
      .filter((x) => x.endsWith(".yaml"))
      .sort()) {
      try {
        const r = parse(readFileSync(path.join(dir, year, f), "utf8")) as RunLine;
        if (r?.id && r.kind && r.started?.time && r.finished?.time)
          out.push({
            id: r.id,
            kind: r.kind,
            started: { time: String(r.started.time) },
            finished: { time: String(r.finished.time) },
            published: r.published ?? [],
            revised: r.revised ?? [],
            rejected: r.rejected ?? [],
            gated: r.gated ?? [],
            open: r.open ?? [],
            read: r.read ?? [],
          });
      } catch {
        // a run log lint would reject; the review counts what it can read
      }
    }
  return out;
}
