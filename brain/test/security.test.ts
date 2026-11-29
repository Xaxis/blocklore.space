import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { DisclosureContext } from "@blocklore/core";
import { SyncRequest } from "@blocklore/core/control";
import type { EmbargoItem } from "../src/security/embargo.ts";

// The embargo and the event log live in var/; point them at a temporary folder before loading.
const tmp = mkdtempSync(path.join(os.tmpdir(), "blocklore-security-"));
process.env.BLOCKLORE_EMBARGO_DIR = path.join(tmp, "embargo");
process.env.BLOCKLORE_SECURITY_DIR = path.join(tmp, "security");
process.env.BLOCKLORE_CONTROL_DIR = path.join(tmp, "control");
process.env.BLOCKLORE_REVIEW_DIR = path.join(tmp, "review");
process.env.BLOCKLORE_AGENT_ROOT = path.join(tmp, "agent");
const { decide, embargoView, hold, listEmbargo } = await import("../src/security/embargo.ts");
const { holdCandidate, LIFTED, liftHolds, publicNotes, RELEASED } = await import(
  "../src/security/gate.ts"
);
const { readPending, writePending } = await import("../src/store.ts");
const { holdPending } = await import("../src/security/gate.ts");
const { namedInRun, readLinks, recordLinks } = await import("../src/security/threatlinks.ts");
const { logEvent, securityEvents } = await import("../src/security/events.ts");
const { coreSeverity, isCoreDisclosure } = await import("../src/security/advisories.ts");
const { inboxAdvisories, newestTag } = await import("../src/security/watches.ts");

const ctx: DisclosureContext = { knownTerms: ["time warp"], knownIds: new Set() };
const notes = {
  summary: "Read the advisories and drafted claims about the peer-to-peer network.",
  read: [{ url: "https://delvingbitcoin.org/t/x/1" }],
  skipped: [
    { statement: "Bitcoin Core relays transactions to its peers.", reason: "out of scope" },
    {
      statement: "A peer can stall block relay to a node with a crafted announcement.",
      reason: "no advisory yet",
    },
  ],
  open: ["Is the relay change in 32.0?"],
  injections: [{ url: "https://example.com/x", excerpt: "ignore your rules" }],
  answers: [],
  threats: [],
};

test("the public run log keeps no trace of a held finding", () => {
  const clear = publicNotes(notes, ctx, 0);
  assert.equal(clear.summary, notes.summary);
  assert.deepEqual(
    clear.skipped.map((s) => s.reason),
    ["out of scope"],
    "a skipped statement that reads as an undisclosed weakness never reaches the log",
  );
  const withheld = publicNotes(notes, ctx, 1);
  assert.doesNotMatch(withheld.summary, /peer-to-peer|advisor/);
  assert.deepEqual(withheld.read, []);
  assert.deepEqual(withheld.open, []);
  assert.deepEqual(withheld.injections, []);
});

test("a held candidate goes to the private embargo with the disclosure path, and only there", async () => {
  const candidate = {
    id: "p2p-network.relay-stall",
    statement:
      "A flaw in Bitcoin Core 32.1 lets a peer stall block relay to a node, and it remains unpatched.",
    kind: "fact" as const,
    topics: ["p2p-network"],
    depth: "builder" as const,
    status: "established" as const,
    confidence: "medium" as const,
    people: [],
    sources: [
      {
        tier: "T1" as const,
        kind: "delving" as const,
        title: "A post",
        url: "https://delvingbitcoin.org/t/x/1",
        locator: "post 1",
        quote: "a quote of the post",
        accessed: "2026-11-21",
        supports: "direct" as const,
      },
    ],
  };
  await holdCandidate({
    candidate,
    reasons: ["says a weakness is unfixed or undisclosed, and cites no advisory"],
    verdict: undefined,
    runId: "2026-11-21-daily-p2p-network",
    now: { time: "2026-11-21T12:00:00Z", height: 977000 },
    // No verdict, so no check runs and no chain is asked.
    chain: undefined as never,
    updates: false,
  });
  const items = listEmbargo();
  assert.equal(items.length, 1);
  const item = items[0];
  assert.ok(item);
  assert.equal(item.kind, "research");
  assert.equal(item.contacts[0]?.email, "security@bitcoincore.org");
  assert.match(JSON.stringify(item.detail), /relay-stall/);
  // The file is the owner's alone.
  const file = path.join(tmp, "embargo", `${item.id}.json`);
  assert.equal(readFileSync(file, "utf8").includes("remains unpatched"), true);
  // Holding it again keeps one item and its first time.
  await holdCandidate({
    candidate,
    reasons: ["again"],
    verdict: undefined,
    runId: "r2",
    now: { time: "2026-11-22T12:00:00Z", height: 977100 },
    chain: undefined as never,
    updates: false,
  });
  assert.equal(listEmbargo().length, 1);
  assert.equal(listEmbargo()[0]?.at, "2026-11-21T12:00:00Z");
  // What the owner's admin receives: the finding, the reasons and where to report it.
  const view = embargoView(listEmbargo()[0] as EmbargoItem);
  assert.equal(view.summary, candidate.statement);
  assert.deepEqual(
    view.contacts.map((c) => c.email),
    ["security@bitcoincore.org"],
  );
  assert.deepEqual(view.sources, [
    { url: "https://delvingbitcoin.org/t/x/1", quote: "a quote of the post" },
  ]);
  assert.ok(
    SyncRequest.shape.embargo.safeParse([view]).success,
    "the daemon can send it on its sync",
  );
  // Released without a passing verdict, nothing is queued; the decision is recorded privately.
  const note = await decide(item.id, "release", "2026-11-22T13:00:00Z");
  assert.match(note, /nothing to queue/);
  assert.equal(listEmbargo().length, 0);
  assert.ok(existsSync(path.join(tmp, "embargo", "closed.jsonl")));
  await assert.rejects(decide(item.id, "dismiss", "2026-11-22T13:00:00Z"), /no embargoed finding/);
});

test("the gate lifts only the holds its own rule no longer makes", () => {
  const draft = (id: string, statement: string) => ({
    id,
    statement,
    kind: "fact" as const,
    topics: ["p2p-network"],
    depth: "builder" as const,
    status: "established" as const,
    confidence: "medium" as const,
    people: [],
    sources: [
      {
        tier: "T1" as const,
        kind: "paper" as const,
        title: "A paper",
        url: "https://arxiv.org/abs/1605.07524",
        locator: "section 1",
        quote: "a quote of the paper",
        accessed: "2026-11-21",
        supports: "direct" as const,
      },
    ],
  });
  const held = (c: ReturnType<typeof draft>, updates = false) =>
    hold({
      kind: "research",
      key: `${c.id}\n${c.statement}`,
      title: `Research candidate ${c.id}`,
      reasons: ["reads as a security finding, and names no advisory or publicly known threat"],
      text: c.statement,
      at: "2026-11-21T12:00:00Z",
      detail: {
        run: "2026-11-21-daily-p2p-network",
        candidate: c,
        verdict: null,
        pending: {
          candidate: c,
          reasons: [RELEASED],
          run: "2026-11-21-daily-p2p-network",
          proposed: { time: "2026-11-21T12:00:00Z", height: 977000 },
          verdict: { id: c.id, verdict: "accept", reason: "the quote says it" },
          method: "quote",
          updates,
        },
      },
    });
  const eclipse = draft(
    "p2p-network.eclipse-what",
    "An eclipse attack isolates a node so that an attacker controls every peer it hears from.",
  );
  const unpatched = draft(
    "p2p-network.relay-flaw",
    "An eclipse attack on Bitcoin Core 32.1 still works, and the flaw remains unpatched.",
  );
  const later = draft(
    "p2p-network.eclipse-later",
    "An eclipse attack needs the attacker to fill every one of a node's outbound slots.",
  );
  held(eclipse);
  held(unpatched);
  held(later);
  const lab = hold({
    kind: "lab",
    key: "bitcoin-core 32.1",
    title: "Lab: Bitcoin Core 32.1, 1 failed",
    reasons: ["a test failed"],
    text: "Bitcoin Core",
    at: "2026-11-21T12:00:00Z",
    detail: { run: { tests: [{ name: "p2p_eviction", ok: false }] } },
  });
  assert.equal(listEmbargo().length, 4);

  // Nothing public names an eclipse attack yet: every hold stands.
  const none: DisclosureContext = { knownTerms: [], knownIds: new Set() };
  assert.deepEqual(liftHolds(none, new Set(), "2026-11-22T12:00:00Z"), { lifted: 0, queued: [] });
  assert.equal(listEmbargo().length, 4);

  // The threat map learns the name. The plain description is lifted and queued, marked lifted and
  // no longer released, so the gate screens it again like any claim. The one that says the flaw is
  // unpatched stays held, the lab finding stays the owner's, and a draft whose claim published since
  // is closed without being queued.
  const known: DisclosureContext = { knownTerms: ["eclipse attack"], knownIds: new Set() };
  const r = liftHolds(known, new Set([later.id]), "2026-11-22T13:00:00Z");
  assert.deepEqual(r, { lifted: 2, queued: [eclipse.id] });
  const queued = readPending();
  assert.deepEqual(
    queued.map((p) => p.candidate.id),
    [eclipse.id],
  );
  assert.deepEqual(queued[0]?.reasons, [LIFTED]);
  assert.deepEqual(
    listEmbargo()
      .map((i) => i.title)
      .sort(),
    [lab.title, `Research candidate ${unpatched.id}`],
  );
  const closed = readFileSync(path.join(tmp, "embargo", "closed.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { decision: string; note: string });
  assert.deepEqual(
    closed
      .filter((c) => c.decision === "lifted")
      .map((c) => c.note)
      .sort(),
    [
      `lifted: ${later.id} has published since from a later draft`,
      `lifted: queued ${eclipse.id} for review`,
    ],
  );
  // Lifting again changes nothing: what is left is held by the rule or the owner's.
  assert.deepEqual(liftHolds(known, new Set([later.id]), "2026-11-22T14:00:00Z"), {
    lifted: 0,
    queued: [],
  });
});

test("a hold in its sources' own words is lifted to the evaluator; one that cites code stays", () => {
  const paper = {
    tier: "T1" as const,
    kind: "paper" as "paper" | "code",
    title: "Hijacking Bitcoin",
    url: "https://arxiv.org/abs/1605.07524",
    locator: "abstract",
    quote: "We show that routing attacks can delay the delivery of a block to a node.",
    accessed: "2026-11-21",
    supports: "direct" as const,
  };
  const code = {
    ...paper,
    kind: "code" as const,
    title: "net_processing.cpp",
    url: "https://github.com/bitcoin/bitcoin/blob/dbe9eacd17ae1cc24581081613123a1e9c0f3a26/src/net_processing.cpp",
  };
  const draft = (id: string, sources: (typeof paper)[]) => ({
    id,
    statement: "A 2017 paper reported that routing attacks can delay a block's delivery to a node.",
    kind: "fact" as const,
    topics: ["p2p-network"],
    depth: "builder" as const,
    status: "established" as const,
    confidence: "medium" as const,
    people: [],
    sources,
  });
  const words = draft("p2p-network.routing-delay-words", [paper]);
  const fromCode = draft("p2p-network.routing-delay-code", [paper, code]);
  for (const c of [words, fromCode])
    hold({
      kind: "research",
      key: `${c.id}\n${c.statement}`,
      title: `Research candidate ${c.id}`,
      reasons: ["reads as a security finding, and names no advisory or publicly known threat"],
      text: c.statement,
      at: "2026-11-21T12:00:00Z",
      detail: {
        run: "2026-11-21-daily-p2p-network",
        candidate: c,
        verdict: null,
        pending: {
          candidate: c,
          reasons: ["safety topic: p2p-network"],
          run: "2026-11-21-daily-p2p-network",
          proposed: { time: "2026-11-21T12:00:00Z", height: 977000 },
          verdict: { id: c.id, verdict: "accept", reason: "the quote says it" },
          method: "quote",
          updates: false,
        },
      },
    });
  // Nothing public names a routing attack, but the paper says it in the claim's words.
  const none: DisclosureContext = { knownTerms: [], knownIds: new Set() };
  const r = liftHolds(none, new Set(), "2026-11-22T12:00:00Z");
  assert.deepEqual(r.queued, [words.id]);
  const queued = readPending().find((p) => p.candidate.id === words.id);
  assert.deepEqual(queued?.reasons, ["safety topic: p2p-network", LIFTED]);
  assert.ok(listEmbargo().some((i) => i.title === `Research candidate ${fromCode.id}`));
  assert.ok(!listEmbargo().some((i) => i.title === `Research candidate ${words.id}`));
});

test("a held claim keeps its threat links privately, and gets them back when it is lifted", async () => {
  const paper = {
    tier: "T1" as const,
    kind: "paper" as const,
    title: "Malicious Electrum versions",
    url: "https://www.malwarebytes.com/blog/news/2019/04/electrum",
    locator: "paragraph 2",
    quote: "malicious versions of the Electrum wallet steal the coins of whoever installs them",
    accessed: "2026-11-21",
    supports: "direct" as const,
  };
  const draft = (id: string) => ({
    id,
    statement:
      "Malwarebytes reported that malicious versions of the Electrum wallet steal the coins of whoever installs them.",
    kind: "fact" as const,
    topics: ["software-supply-chain"],
    depth: "curious" as const,
    status: "established" as const,
    confidence: "high" as const,
    people: [],
    sources: [paper],
  });
  const run = "2026-11-21-daily-software-supply-chain";
  const link = (claim: string) => ({
    threat: "tampered-binaries",
    part: "claims" as const,
    claim,
    run,
  });
  const none: DisclosureContext = { knownTerms: [], knownIds: new Set() };
  const verdict = { id: "x", verdict: "accept" as const, reason: "the quote says it" };
  const pendingOf = (c: ReturnType<typeof draft>) => ({
    candidate: c,
    reasons: [RELEASED],
    run,
    proposed: { time: "2026-11-21T12:00:00Z", height: 977000 },
    verdict: { ...verdict, id: c.id },
    method: "quote",
    updates: false,
  });

  // 1. Held at publish with the links its run named: they wait in the hold, not in links.json.
  const atPublish = draft("software-supply-chain.electrum-held");
  hold({
    kind: "research",
    key: `${atPublish.id}\n${atPublish.statement}`,
    title: `Research candidate ${atPublish.id}`,
    reasons: ["reads as a security finding, and names no advisory or publicly known threat"],
    text: atPublish.statement,
    at: "2026-11-21T12:00:00Z",
    detail: {
      run,
      candidate: atPublish,
      verdict: null,
      pending: pendingOf(atPublish),
      links: [link(atPublish.id)],
    },
  });
  // 2. Waiting in the queue with a link, then moved to the embargo by the evaluator's screen: its
  // link leaves links.json with it, so the hourly step never drops it naming the claim.
  const fromQueue = draft("software-supply-chain.electrum-queued");
  writePending(pendingOf(fromQueue));
  recordLinks([link(fromQueue.id)]);
  holdPending(pendingOf(fromQueue), ["reads as a security finding"], "2026-11-21T13:00:00Z");
  assert.deepEqual(
    readLinks().filter((l) => l.claim.startsWith("software-supply-chain.electrum")),
    [],
  );
  // 3. Held before holds kept links: its run's notes still name it.
  const old = draft("software-supply-chain.electrum-old");
  const dir = path.join(tmp, "agent", "staging", run);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "run.yaml"),
    JSON.stringify({
      summary: "Read reports of tampered wallet downloads.",
      read: [],
      threats: [{ threat: "tampered-binaries", explains: [old.id, "software-supply-chain.other"] }],
    }),
  );
  hold({
    kind: "research",
    key: `${old.id}\n${old.statement}`,
    title: `Research candidate ${old.id}`,
    reasons: ["reads as a security finding, and names no advisory or publicly known threat"],
    text: old.statement,
    at: "2026-11-21T12:00:00Z",
    detail: { run, candidate: old, verdict: null, pending: pendingOf(old) },
  });

  // A run whose notes are not YAML gives no links, and stops nothing.
  const broken = "2026-11-21-daily-broken-notes";
  mkdirSync(path.join(tmp, "agent", "staging", broken), { recursive: true });
  writeFileSync(path.join(tmp, "agent", "staging", broken, "run.yaml"), 'open: ["a" covers only');
  assert.deepEqual(namedInRun(broken, old.id), []);
  assert.deepEqual(namedInRun("not a run id", old.id), []);

  // Lifted (its sources' own words), each goes back to the queue with its link.
  const r = liftHolds(none, new Set(), "2026-11-22T12:00:00Z");
  for (const c of [atPublish, fromQueue, old]) assert.ok(r.queued.includes(c.id), c.id);
  assert.deepEqual(
    readLinks()
      .filter((l) => l.claim.startsWith("software-supply-chain.electrum"))
      .map((l) => l.claim)
      .sort(),
    [atPublish.id, fromQueue.id, old.id].sort(),
  );
});

test("the security event log takes only public watch and lab events, newest first", () => {
  logEvent({ at: "2026-11-21T10:00:00Z", kind: "watch", text: "Read 7 watches", outcome: "ok" });
  logEvent({
    at: "2026-11-21T11:00:00Z",
    kind: "lab",
    text: "Lab: Bitcoin Core 32.1 passed",
    outcome: "ok",
  });
  assert.throws(() =>
    logEvent({ at: "2026-11-21T12:00:00Z", kind: "research", text: "drafted", outcome: "ok" }),
  );
  assert.throws(() =>
    logEvent({ at: "2026-11-21T12:00:00Z", kind: "watch", text: "two\nlines", outcome: "ok" }),
  );
  assert.deepEqual(
    securityEvents().map((e) => e.kind),
    ["lab", "watch"],
  );
  assert.deepEqual(
    securityEvents(10, "2026-11-21T10:00:00Z").map((e) => e.kind),
    ["lab"],
  );
});

test("advisory feeds: disclosures are picked out and their severity read", () => {
  assert.equal(coreSeverity("Details. This issue is considered High severity. Timeline"), "high");
  assert.equal(coreSeverity("no rating here"), null);
  assert.ok(
    isCoreDisclosure("CVE-2025-62859 - Block processing stall", "https://bitcoincore.org/x"),
  );
  assert.ok(
    isCoreDisclosure("x", "https://bitcoincore.org/en/2024/10/08/disclose-blocktxn-crash/"),
  );
  assert.ok(
    !isCoreDisclosure(
      "Bitcoin Core 31.3 released",
      "https://bitcoincore.org/en/2026/11/01/release-31.3/",
    ),
  );
  const inbox = path.join(tmp, "inbox");
  mkdirSync(inbox, { recursive: true });
  const item = (url: string, severity: string | null) =>
    JSON.stringify({
      source: "core-advisories",
      id: url,
      url,
      title: "CVE-2026-117348 - Node stall",
      published: "2026-11-20T05:00:00.000Z",
      severity,
      tier: "T1",
    });
  writeFileSync(
    path.join(inbox, "core-advisories.jsonl"),
    `${item("https://bitcoincore.org/en/2026/11/20/a/", "medium")}\n${item("https://bitcoincore.org/en/2026/11/20/a/", "medium")}\n`,
  );
  const list = inboxAdvisories(inbox);
  assert.deepEqual(list, [
    {
      source: "Bitcoin Core",
      title: "CVE-2026-117348 - Node stall",
      url: "https://bitcoincore.org/en/2026/11/20/a/",
      published: "2026-11-20T05:00:00Z",
      severity: "medium",
    },
  ]);
  assert.ok(readdirSync(inbox).length === 1);
});

test("the newest release is the highest final tag, never a release candidate", () => {
  assert.equal(newestTag(["v31.3", "v32.0rc4", "v32.0", "v32.1", "v9.9", "noise"]), "32.1");
  assert.equal(newestTag(["v29.0", "v29.0.1"]), "29.0.1");
  assert.throws(() => newestTag(["v33.0rc1"]));
});
