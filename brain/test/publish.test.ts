import assert from "node:assert/strict";
import { test } from "node:test";
import { Claim, claimAtRevision, type Topic } from "@blocklore/core";
import { parse } from "yaml";
import { createClaim, unloadable, updateClaim } from "../src/publish.ts";
import type { Candidate } from "../src/staging.ts";
import { claimYaml, listedFlags, policyFlags, publicTopic } from "../src/store.ts";

const t0 = { time: "2026-11-20T12:00:00Z", height: 976700 };
const t1 = { time: "2026-12-01T12:00:00Z", height: 978300 };
const cand: Candidate = {
  id: "halvings-and-supply.next-halving",
  statement:
    "The fifth halving will cut the block subsidy from 3.125 BTC to 1.5625 BTC at block 1,050,000.",
  kind: "fact",
  topics: ["halvings-and-supply"],
  depth: "user",
  status: "established",
  confidence: "high",
  people: [],
  sources: [
    {
      tier: "T1",
      kind: "code",
      title: "x",
      url: "https://github.com/a/b/blob/0123456789abcdef0123456789abcdef01234567/c",
      locator: "y",
      quote: "zzz",
      accessed: "2026-11-20",
      supports: "direct",
    },
  ],
};

test("a new claim starts its history at publication", () => {
  const c = createClaim(cand, t0, "2026-11-20-seed-x", "quotes 1/1");
  assert.deepEqual(c.first_seen, t0);
  assert.deepEqual(c.revisions, [{ rev: 1, at: t0, run: "2026-11-20-seed-x", change: "created" }]);
  assert.equal(c.last_verified.method, "quotes 1/1");
});

test("an unchanged claim only gets a fresh last_verified", () => {
  const c = createClaim(cand, t0, "r0", "m");
  const u = updateClaim(c, cand, t1, "r1", "m2");
  assert.equal(u.changed, false);
  assert.equal(u.claim.revisions.length, 1);
  assert.deepEqual(u.claim.last_verified, { ...t1, run: "r1", method: "m2" });
});

test("a changed claim needs a reason, and keeps what it said before", () => {
  const c = createClaim(cand, t0, "r0", "m");
  const changed = {
    ...cand,
    statement:
      "The fifth halving will reduce the block subsidy from 3.125 BTC to 1.5625 BTC at block 1,050,000.",
  };
  assert.ok(updateClaim(c, changed, t1, "r1", "m").error);
  const u = updateClaim(c, { ...changed, change: "refined", note: "Plainer verb." }, t1, "r1", "m");
  assert.equal(u.changed, true);
  const rev = u.claim.revisions[1] as Claim["revisions"][number];
  assert.equal(rev.change, "refined");
  assert.deepEqual(rev.before, { statement: cand.statement });
  assert.deepEqual(u.claim.first_seen, t0);
  assert.equal(u.claim.statement, changed.statement);
  assert.equal("change" in u.claim, false);
});

// 2026-12-30: a correction gave software-supply-chain.verify-commits its first checks. The revision
// recorded the claim's missing checks as null, the store's schema refused the file, and every build
// failed until it was fixed.
/** The candidate with a source the store's schema accepts, for tests that read files back. */
const loadable: Candidate = {
  ...cand,
  sources: [
    {
      ...(cand.sources[0] as Candidate["sources"][number]),
      title: "Bitcoin Core validation.cpp",
      locator: "GetBlockSubsidy",
    },
  ],
};

test("a revision that adds checks to a claim without any is written as the store loads it", () => {
  const c = createClaim(loadable, t0, "r0", "quotes 1/1");
  assert.equal("checks" in c, false);
  const u = updateClaim(
    c,
    {
      ...loadable,
      checks: [{ type: "chain.subsidy", height: 1050000, expect_sats: 156250000 }],
      change: "corrected",
      note: "Added a check of the subsidy at the fifth halving.",
    },
    t1,
    "r1",
    "quotes 1/1, chain 1/1",
  );
  assert.equal(u.changed, true);
  const loaded = Claim.safeParse(parse(claimYaml(u.claim)));
  assert.ok(loaded.success, loaded.error?.message);
  assert.deepEqual(loaded.data.revisions[1]?.before, { checks: null });
  // Undone, the revision gives back the claim with no checks field at all, as it was written.
  const was = claimAtRevision(loaded.data, 1);
  assert.equal("checks" in was, false);
  assert.equal(was.statement, cand.statement);
});

test("the publisher names a file the store would refuse, and passes one it would load", () => {
  const good = createClaim(loadable, t0, "r0", "quotes 1/1");
  // A field the claim always has cannot have been absent: the store refuses null for it.
  const bad = {
    ...good,
    revisions: [{ ...good.revisions[0], before: { sources: null } }],
  } as unknown as Claim;
  assert.deepEqual(unloadable([["/x/good.yaml", claimYaml(good), Claim]]), []);
  const found = unloadable([
    ["/x/good.yaml", claimYaml(good), Claim],
    ["/x/bad.yaml", claimYaml(bad), Claim],
    ["/x/broken.yaml", "a: 1\na: 2\n", Claim],
  ]);
  assert.equal(found.length, 2);
  assert.match(found[0] as string, /bad\.yaml {2}revisions\.0\.before\.sources: /);
  assert.match(found[1] as string, /broken\.yaml {2}\(file\): /);
});

test("a topic shows only published claims, and waits when none are", () => {
  const layout: Topic = {
    slug: "covenants",
    title: "Covenant proposals",
    lede: "covenants.what-a-covenant-is",
    group: "governance",
    contested: false,
    safety: false,
    sections: [
      {
        id: "basics",
        title: "Basics",
        depth: "curious",
        claims: ["covenants.what-a-covenant-is", "covenants.b"],
      },
      { id: "ctv", title: "CTV", depth: "builder", claims: ["covenants.c"] },
    ],
  };
  const policy = { topics: { covenants: { contested: true, safety: false } }, contested_terms: [] };
  assert.equal(publicTopic(layout, new Set(), policy), null);
  const t = publicTopic(layout, new Set(["covenants.b"]), policy);
  assert.ok(t);
  assert.equal(t.lede, "covenants.b");
  assert.equal(t.contested, true, "flags come from the policy, not the layout");
  assert.deepEqual(
    t.sections.map((s) => s.claims),
    [["covenants.b"]],
  );
});

test("a topic the policy does not list is checked closely but not called contested in public", () => {
  const layout: Topic = {
    slug: "transactions",
    title: "Transactions",
    lede: "transactions.txid",
    group: "protocol",
    contested: true,
    safety: false,
    sections: [{ id: "basics", title: "Basics", depth: "curious", claims: ["transactions.txid"] }],
  };
  const policy = { topics: { covenants: { contested: true, safety: false } }, contested_terms: [] };
  const t = publicTopic(layout, new Set(["transactions.txid"]), policy);
  assert.equal(
    t?.contested,
    false,
    "no one decided it is contested, so readers are not told it is",
  );
  assert.equal(
    policyFlags(policy, "transactions").contested,
    true,
    "the gate still checks it closely",
  );
  assert.equal(listedFlags(policy, "transactions").contested, false);
  assert.equal(listedFlags(policy, "covenants").contested, true);
});
