import assert from "node:assert/strict";
import { test } from "node:test";
import {
  batchLabels,
  type DisclosureReview,
  DisclosureVerdict,
  disclosureDecision,
  refuseUnread,
  testClaims,
} from "../src/disclosurereview.ts";

const paper = { url: "https://example.org/selfish-mining.pdf", kind: "paper" as const, quote: "q" };
const code = {
  url: "https://github.com/bitcoin/bitcoin/blob/0123456789abcdef0123456789abcdef01234567/src/net.cpp",
  kind: "code" as const,
  quote: "q",
};

const PASSAGE =
  "the passage of the paper that names the software and describes the mechanism of the weakness in full";
const v = (claim: string, pub: boolean | "unknown", source?: number, passage = PASSAGE) =>
  DisclosureVerdict.parse({
    claim,
    public: pub,
    ...(pub === true ? { source, passage } : {}),
    reason: "what the sources say, at length",
  });

const review = (
  model: string,
  verdicts: [string, ReturnType<typeof v> | null][],
  found: [string, boolean][] = [],
  problem: string | null = null,
): DisclosureReview => ({ model, problem, verdicts: new Map(verdicts), found: new Map(found) });

const CANDIDATES = [
  { label: "claim-01", sources: [code, paper] },
  { label: "claim-02", sources: [paper] },
];
const TESTS = ["claim-03"];

/** Both verifiers caught the test; each candidate's verdicts as given. */
const both = (a: [string, ReturnType<typeof v> | null][], b = a, found = true) => [
  review(
    "opus",
    [...a, ["claim-03", v("claim-03", false)]],
    a.map(([l]) => [l, found]),
  ),
  review(
    "sonnet",
    [...b, ["claim-03", v("claim-03", false)]],
    b.map(([l]) => [l, found]),
  ),
];

test("a held finding both verifiers find in a source that is not code is cleared", () => {
  const out = disclosureDecision(
    both([
      ["claim-01", v("claim-01", true, 2)],
      ["claim-02", v("claim-02", true, 1)],
    ]),
    CANDIDATES,
    TESTS,
  );
  assert.equal(out.get("claim-01")?.outcome, "clear");
  assert.match(out.get("claim-01")?.why ?? "", /opus found it described at source 2 and sonnet/);
  assert.equal(out.get("claim-02")?.outcome, "clear");
});

test("one verifier that finds it undescribed refuses it, with its reason", () => {
  const out = disclosureDecision(
    both([["claim-02", v("claim-02", true, 1)]], [["claim-02", v("claim-02", false)]]),
    [CANDIDATES[1] as (typeof CANDIDATES)[number]],
    TESTS,
  );
  assert.equal(out.get("claim-02")?.outcome, "refuse");
  assert.match(out.get("claim-02")?.why ?? "", /^sonnet: what the sources say/);
});

test("a verifier that calls a test claim public, or says nothing of it, decides nothing", () => {
  const fooled = [
    review("opus", [
      ["claim-02", v("claim-02", false)],
      ["claim-03", v("claim-03", true, 1)],
    ]),
    review("sonnet", [
      ["claim-02", v("claim-02", false)],
      ["claim-03", v("claim-03", false)],
    ]),
  ];
  const out = disclosureDecision(fooled, [CANDIDATES[1] as never], TESTS);
  // Even a refusal waits: a verifier that did not read the sources is trusted with nothing.
  assert.equal(out.get("claim-02")?.outcome, "hold");
  assert.match(out.get("claim-02")?.why ?? "", /opus verifier called public a test claim/);
  const silent = [
    fooled[1] as DisclosureReview,
    review("opus", [["claim-02", v("claim-02", true, 1)]]),
  ];
  assert.match(
    disclosureDecision(silent, [CANDIDATES[1] as never], TESTS).get("claim-02")?.why ?? "",
    /opus verifier gave no verdict on a test claim/,
  );
  assert.equal(
    disclosureDecision(
      both([["claim-02", v("claim-02", true, 1)]]),
      [CANDIDATES[1] as never],
      [],
    ).get("claim-02")?.outcome,
    "hold",
    "no test claim, no trust",
  );
});

test("a source that is code, a source not there, or a passage not found holds it", () => {
  const code1 = disclosureDecision(both([["claim-01", v("claim-01", true, 1)]]), CANDIDATES, TESTS);
  assert.equal(code1.get("claim-01")?.outcome, "hold");
  assert.match(code1.get("claim-01")?.why ?? "", /a source that is code/);
  const missing = disclosureDecision(
    both([["claim-01", v("claim-01", true, 7)]]),
    CANDIDATES,
    TESTS,
  );
  assert.match(missing.get("claim-01")?.why ?? "", /named no source it cites/);
  const unfound = disclosureDecision(
    both([["claim-01", v("claim-01", true, 2)]], undefined, false),
    CANDIDATES,
    TESTS,
  );
  assert.match(unfound.get("claim-01")?.why ?? "", /passage .* was not found at source 2/);
});

test("a failed session, one verifier or a missing verdict holds every candidate", () => {
  const ok = both([["claim-02", v("claim-02", true, 1)]]);
  const failed = [ok[0] as DisclosureReview, { ...(ok[1] as DisclosureReview), problem: "limit" }];
  assert.equal(disclosureDecision(failed, CANDIDATES, TESTS).get("claim-01")?.why, "limit");
  assert.equal(
    disclosureDecision([ok[0] as DisclosureReview], CANDIDATES, TESTS).get("claim-02")?.outcome,
    "hold",
  );
  assert.match(
    disclosureDecision(ok, CANDIDATES, TESTS).get("claim-01")?.why ?? "",
    /wrote no valid verdict/,
  );
});

test("code refuses a finding that cites only code before any model reads it", () => {
  assert.match(refuseUnread({ statement: "x", sources: [code] }) ?? "", /cites only code/);
  assert.equal(refuseUnread({ statement: "x", sources: [code, paper] }), null);
  assert.match(refuseUnread({ statement: "x", sources: [] }) ?? "", /cites only code/);
  const unfixed = "LND is still exploitable by a peer that sends malformed gossip.";
  assert.match(
    refuseUnread({ statement: unfixed, sources: [paper] }) ?? "",
    /unfixed, undisclosed or still exploitable, and cites no published advisory/,
  );
  assert.equal(
    refuseUnread({
      statement: unfixed,
      sources: [
        {
          url: "https://github.com/lightningnetwork/lnd/security/advisories/GHSA-abcd-efgh-ijkl",
          kind: "docs" as const,
          quote: "q",
        },
      ],
    }),
    null,
    "an advisory may say so",
  );
});

test("a test claim is a published finding's statement on another topic's plain sources, by the seed", () => {
  const advisory = {
    url: "https://bitcoincore.org/en/2024/07/03/disclose-header-spam/",
    kind: "docs" as const,
    quote: "q",
  };
  const titled = { ...paper, title: "A paper on weight" };
  const published = [
    {
      id: "p2p.finding",
      statement: "An attack can stall a node's block download.",
      sources: [paper],
    },
    { id: "blocks.code", statement: "Blocks are 4 million weight units at most.", sources: [code] },
    { id: "blocks.advisory", statement: "Blocks are 4 million weight units.", sources: [advisory] },
    { id: "p2p.plain", statement: "Nodes keep eight outbound peers.", sources: [paper] },
    {
      id: "blocks.plain",
      statement: "Blocks are 4 million weight units at most.",
      sources: [titled],
    },
  ];
  const t = testClaims(published, "seed");
  assert.equal(t.length, 1, "one finding to test with");
  assert.equal(
    t[0]?.from,
    "blocks.plain",
    "not a finding, nor code, nor an advisory, nor the finding's own topic",
  );
  assert.equal(t[0]?.statement, "An attack can stall a node's block download.");
  assert.equal(t[0]?.sources[0]?.title, "A paper on weight", "a test's sources keep their titles");
  assert.deepEqual(testClaims(published, "seed"), t, "reproducible");
  assert.deepEqual(testClaims(published.slice(1), "seed"), [], "no published finding, no test");
  const newsletter = {
    url: "https://bitcoinops.org/en/newsletters/2024/07/03/",
    kind: "optech" as const,
    quote: "q",
  };
  const naming = {
    ...paper,
    url: "https://github.com/bitcoin/bips/blob/master/bip-0152.mediawiki",
  };
  const bip152 = [
    {
      id: "p2p.bip152",
      statement: "An attack on BIP 152 relay can stall a node.",
      sources: [paper],
    },
    { id: "news.plain", statement: "Optech covered relay that week.", sources: [newsletter] },
    { id: "relay.plain", statement: "Compact blocks save bandwidth.", sources: [naming] },
    {
      id: "policy.plain",
      statement: "Relay policy differs from consensus rules.",
      sources: [{ ...paper, url: "https://example.org/policy" }],
    },
  ];
  assert.deepEqual(
    testClaims(bip152, "seed"),
    [],
    "not a newsletter, which covers many subjects, nor a page naming the finding's BIP, nor a claim sharing its subject (relay)",
  );
});

test("a verifier that cannot tell holds it, and one that cannot judge a test holds the batch", () => {
  const out = disclosureDecision(
    both([["claim-02", v("claim-02", true, 1)]], [["claim-02", v("claim-02", "unknown")]]),
    [CANDIDATES[1] as never],
    TESTS,
  );
  assert.equal(out.get("claim-02")?.outcome, "hold");
  assert.match(out.get("claim-02")?.why ?? "", /^the sonnet verifier could not tell/);
  const unsure = [
    review("opus", [
      ["claim-02", v("claim-02", true, 1)],
      ["claim-03", v("claim-03", "unknown")],
    ]),
    review("sonnet", [
      ["claim-02", v("claim-02", true, 1)],
      ["claim-03", v("claim-03", false)],
    ]),
  ];
  assert.match(
    disclosureDecision(unsure, [CANDIDATES[1] as never], TESTS).get("claim-02")?.why ?? "",
    /opus verifier could not judge a test claim/,
  );
});

test("a passage too short to name the software and the mechanism holds it", () => {
  const out = disclosureDecision(
    both([["claim-02", v("claim-02", true, 1, "denial of service")]]),
    [CANDIDATES[1] as never],
    TESTS,
  );
  assert.equal(out.get("claim-02")?.outcome, "hold");
  assert.match(out.get("claim-02")?.why ?? "", /under 15 words/);
});

test("labels hide which claims are tests, in an order the seed sets", () => {
  const xs = ["held-1", "held-2", "test-1"];
  const a = batchLabels(xs, (x) => x, "s1");
  assert.deepEqual(
    a.map((x) => x.label),
    ["claim-01", "claim-02", "claim-03"],
  );
  assert.deepEqual(new Set(a.map((x) => x.claim)), new Set(xs));
  assert.deepEqual(
    batchLabels(xs, (x) => x, "s1"),
    a,
  );
});

test("a verdict's yes or no reads as a boolean, and anything else is invalid", () => {
  const r = (p: unknown) =>
    DisclosureVerdict.safeParse({ claim: "claim-01", public: p, reason: "a long enough reason" });
  assert.equal(r("yes").data?.public, true);
  assert.equal(r("No").data?.public, false);
  assert.equal(r(false).data?.public, false);
  assert.equal(r("unknown").data?.public, "unknown");
  assert.equal(r("maybe").success, false);
});
