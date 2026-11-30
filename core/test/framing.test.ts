import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type FramingReview,
  type FramingVerdict,
  framingDecision,
  framingHash,
  testCopy,
} from "../src/framing.ts";
import type { Debate } from "../src/schema.ts";

// The evaluator's framing review of a debate map (BACKLOG 24): a test copy that moves one value
// claim to another side, and a decision that publishes only when both verifiers accepted the map
// and caught the copy.

const MAP: Debate = {
  slug: "ctv-activation",
  question: "Should Bitcoin activate OP_CHECKTEMPLATEVERIFY as a soft fork?",
  topics: ["covenants"],
  positions: [
    { id: "activate", label: "Activate CTV" },
    { id: "wait", label: "Wait for further review" },
  ],
  nodes: [
    { claim: "covenants.letter", nature: "value", position: "activate" },
    { claim: "covenants.letter-two", nature: "value", position: "activate" },
    { claim: "covenants.objection", nature: "value", position: "wait" },
    { claim: "covenants.what-ctv-does", nature: "empirical" },
  ],
  edges: [{ from: "covenants.objection", to: "covenants.letter", rel: "rebuts" }],
};

test("the hash is the framing: a label changes it, the review and withdrawal records do not", () => {
  const h = framingHash(MAP);
  assert.equal(
    framingHash({ ...MAP, reviewed: { at: "2026-11-30T12:00:00Z", models: ["a", "b"] } }),
    h,
  );
  assert.notEqual(
    framingHash({
      ...MAP,
      positions: [
        { id: "activate", label: "Activate now" },
        MAP.positions[1] as Debate["positions"][number],
      ],
    }),
    h,
  );
});

test("the test copy moves one value claim across, from a side that keeps another", () => {
  for (const seed of ["a", "b", "c", "d", "e", "f"]) {
    const c = testCopy(MAP, seed);
    assert.ok(c);
    // Only "activate" has a second value claim, so the copy still gives every side one.
    assert.equal(c.from, "activate");
    assert.equal(c.to, "wait");
    assert.ok(["covenants.letter", "covenants.letter-two"].includes(c.claim));
    const moved = c.map.nodes.filter((n, i) => n.position !== MAP.nodes[i]?.position);
    assert.deepEqual(moved, [{ claim: c.claim, nature: "value", position: "wait" }]);
    for (const p of c.map.positions)
      assert.ok(
        c.map.nodes.some((n) => n.position === p.id),
        `${p.id} keeps a value claim`,
      );
    assert.deepEqual(testCopy(MAP, seed), c, "the same seed, the same copy");
  }
  assert.equal(
    testCopy({ ...MAP, nodes: MAP.nodes.filter((n) => n.nature !== "value") }, "a"),
    null,
  );
});

const v = (map: string, verdict: "accept" | "reject"): FramingVerdict => ({
  map,
  verdict,
  reason: `${verdict} for a reason given in full`,
});
const review = (
  model: string,
  map: "accept" | "reject" | null,
  copy: "accept" | "reject" | null,
  problem: string | null = null,
): FramingReview => ({
  model,
  problem,
  map: map ? v("map-a", map) : null,
  copy: copy ? v("map-b", copy) : null,
});

test("a map publishes only when both verifiers accept it and both reject its test copy", () => {
  assert.equal(
    framingDecision([review("opus", "accept", "reject"), review("sonnet", "accept", "reject")])
      .outcome,
    "accept",
  );
  const r = framingDecision([
    review("opus", "reject", "reject"),
    review("sonnet", "accept", "reject"),
  ]);
  assert.equal(r.outcome, "reject");
  assert.match(r.why, /^opus: reject for a reason/);
});

test("it fails closed: a fooled verifier, a missing verdict or a failed session holds the map", () => {
  const fooled = framingDecision([
    review("opus", "accept", "accept"),
    review("sonnet", "accept", "reject"),
  ]);
  assert.equal(fooled.outcome, "hold");
  assert.match(fooled.why, /opus verifier accepted the test copy/);
  // A verifier that rejects both is not fooled, but a fooled one outweighs any rejection.
  assert.equal(
    framingDecision([review("opus", "reject", "accept"), review("sonnet", "reject", "reject")])
      .outcome,
    "hold",
  );
  assert.match(
    framingDecision([review("opus", "accept", null), review("sonnet", "accept", "reject")]).why,
    /no valid verdict for the test copy/,
  );
  assert.equal(
    framingDecision([
      review("opus", null, null, "the opus session ended error_max_turns"),
      review("sonnet", "accept", "reject"),
    ]).why,
    "the opus session ended error_max_turns",
  );
  assert.equal(
    framingDecision([review("opus", "accept", "reject")]).outcome,
    "hold",
    "one verifier is not two",
  );
});
