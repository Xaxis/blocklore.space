// The evaluator's review of a debate map's framing (CLAIMS.md, "Debate maps"; BACKLOG 24). Code
// checks the rules a map keeps: every node a published claim, value nodes under a position, a
// question and labels naming no one and using no loaded word. What code cannot judge is whether
// the question assumes an answer, whether each label is one its holders would accept, and whether
// each stance or argument sits under the position its holder takes. Two verifiers on different
// models judge that, each blind to the other, and each also reads a copy of the map with one value
// claim moved to another position (the test copy). A verifier that accepts the test copy did not
// read the claims, so its review decides nothing and the map waits for the next one.
import { z } from "zod";
import { canonicalJson, sha256Hex } from "./hash.ts";
import type { Debate } from "./schema.ts";

/** What a review judged: the map without the owner's withdrawal or the review's own record. */
export function framingHash(d: Debate): string {
  const { withdrawn: _w, reviewed: _r, ...framing } = d;
  return sha256Hex(canonicalJson(framing));
}

export interface TestCopy {
  map: Debate;
  claim: string;
  from: string;
  to: string;
}

/**
 * The map with one value claim moved to another position, chosen by the seed so a review can be
 * reproduced. It prefers a claim whose position keeps another value claim, so the copy still keeps
 * the rule that every position has one and only reading the claims tells the two apart. Null when
 * no value claim has another position to go to, which a map that keeps the rules always has.
 */
export function testCopy(d: Debate, seed: string): TestCopy | null {
  const values = d.nodes.filter((n) => n.nature === "value" && n.position);
  if (values.length === 0 || d.positions.length < 2) return null;
  const under = (p: string | undefined) => values.filter((n) => n.position === p).length;
  const spare = values.filter((n) => under(n.position) > 1);
  const pool = spare.length ? spare : values;
  const pick = Number.parseInt(sha256Hex(seed).slice(0, 8), 16);
  const node = pool[pick % pool.length];
  if (!node?.position) return null;
  const others = d.positions.filter((p) => p.id !== node.position);
  const to = others[Math.floor(pick / pool.length) % others.length];
  if (!to) return null;
  return {
    map: { ...d, nodes: d.nodes.map((n) => (n === node ? { ...n, position: to.id } : n)) },
    claim: node.claim,
    from: node.position,
    to: to.id,
  };
}

/** One verdict a framing verifier writes, as verdicts/<map>.yaml. */
export const FramingVerdict = z.object({
  map: z.string().regex(/^map-[a-z]$/),
  verdict: z.enum(["accept", "reject"]),
  reason: z.string().min(10).max(3000),
});
export type FramingVerdict = z.infer<typeof FramingVerdict>;

/** What one verifier made of the map and of its test copy. */
export interface FramingReview {
  model: string;
  /** Why the session gave no verdicts (it failed, the plan's limit), or null. */
  problem: string | null;
  map: FramingVerdict | null;
  copy: FramingVerdict | null;
}

export interface FramingOutcome {
  outcome: "accept" | "reject" | "hold";
  why: string;
}

/**
 * The decision from both reviews. It fails closed: a review that could not run, a verdict missing,
 * or a test copy accepted holds the map for another review; it publishes only when every verifier
 * accepted it and rejected its test copy; and it is rejected, with their reasons, when a verifier
 * that caught the test copy rejected the map itself.
 */
export function framingDecision(reviews: readonly FramingReview[]): FramingOutcome {
  if (reviews.length < 2)
    return { outcome: "hold", why: "a map's framing needs two verifiers on different models" };
  for (const r of reviews) if (r.problem) return { outcome: "hold", why: r.problem };
  for (const r of reviews)
    if (!r.map || !r.copy)
      return {
        outcome: "hold",
        why: `the ${r.model} verifier wrote no valid verdict for ${r.map ? "the test copy" : "the map"}`,
      };
  const fooled = reviews.filter((r) => r.copy?.verdict === "accept");
  if (fooled.length)
    return {
      outcome: "hold",
      why: `the ${fooled.map((r) => r.model).join(" and ")} verifier accepted the test copy, which moves a claim to a side its holder does not take, so its review does not count`,
    };
  const rejected = reviews.filter((r) => r.map?.verdict !== "accept");
  if (rejected.length === 0)
    return {
      outcome: "accept",
      why: `${reviews.map((r) => r.model).join(" and ")} accepted its framing and both caught the test copy`,
    };
  return {
    outcome: "reject",
    why: rejected.map((r) => `${r.model}: ${r.map?.reason ?? ""}`).join(" | "),
  };
}
