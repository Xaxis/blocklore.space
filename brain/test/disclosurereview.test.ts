import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// The embargo, the review queue, the evaluator's logs and run folders: all in a temporary folder.
const tmp = mkdtempSync(path.join(os.tmpdir(), "blocklore-disclosure-"));
process.env.BLOCKLORE_EMBARGO_DIR = path.join(tmp, "embargo");
process.env.BLOCKLORE_REVIEW_DIR = path.join(tmp, "review");
process.env.BLOCKLORE_EVALUATOR_DIR = path.join(tmp, "evaluator");
process.env.BLOCKLORE_SECURITY_DIR = path.join(tmp, "security");
process.env.BLOCKLORE_CONTROL_DIR = path.join(tmp, "control");
process.env.BLOCKLORE_AGENT_ROOT = path.join(tmp, "agent");
const { hold, listEmbargo } = await import("../src/security/embargo.ts");
const { CLEARED, RELEASED } = await import("../src/security/gate.ts");
const { readPending } = await import("../src/store.ts");
const dr = await import("../src/security/disclosurereview.ts");

const NOW = "2026-12-09T12:00:00.000Z";
const QUOTE =
  "a quote from the paper that names the software and describes how the mechanism works in full";
/** A published finding on another topic, whose statement the test claims borrow. */
const FINDING = {
  id: "p2p-network.eclipse",
  statement: "An eclipse attack isolates a node from its honest peers.",
  sources: [] as ReturnType<typeof plain>[],
};
const nowMs = Date.parse(NOW);

const plain = (url: string) => ({
  tier: "T2" as const,
  kind: "paper" as const,
  title: "A paper",
  url,
  locator: "section 1",
  quote:
    "a quote from the paper that names the software and describes how the mechanism works in full",
  accessed: "2026-11-21",
  supports: "direct" as const,
});
const codeSource = {
  ...plain(
    "https://github.com/bitcoin/bitcoin/blob/0123456789abcdef0123456789abcdef01234567/src/net.cpp",
  ),
  kind: "code" as const,
};

function candidate(id: string, statement: string, sources = [plain(`https://example.org/${id}`)]) {
  return {
    id,
    statement,
    kind: "fact" as const,
    topics: [id.split(".")[0] as string],
    depth: "builder" as const,
    status: "established" as const,
    confidence: "medium" as const,
    people: [],
    sources,
  };
}

/** Holds a candidate as the gate does, with the review entry its run's verifier earned. */
function held(
  id: string,
  statement: string,
  at: string,
  o: { sources?: unknown[]; pending?: boolean } = {},
) {
  const c = candidate(id, statement, (o.sources as never) ?? undefined);
  return hold({
    kind: "research",
    key: `${c.id}\n${c.statement}\n${at}`,
    title: `Research candidate ${c.id}`,
    reasons: ["reads as a security finding, and names no advisory or publicly known threat"],
    text: c.statement,
    detail: {
      run: "2026-11-28-daily-x",
      candidate: c,
      verdict: null,
      links: [],
      pending:
        o.pending === false
          ? null
          : {
              candidate: c,
              reasons: [RELEASED],
              run: "2026-11-28-daily-x",
              proposed: { time: at, height: 977000 },
              verdict: { id: c.id, verdict: "accept", reason: "the sources say this" },
              method: "quotes 1/1",
              updates: false,
            },
    },
    at,
  });
}

/** Forgets what a test left held, so the next starts from an empty embargo. */
const reset = () => {
  for (const i of listEmbargo()) rmSync(path.join(tmp, "embargo", `${i.id}.json`));
};

test("code settles what needs no model: nothing to queue, overtaken drafts, code only, stale lab runs", () => {
  const none = held("p2p-network.anchors", "An attack on anchors.", "2026-11-24T00:00:00Z", {
    pending: false,
  });
  const old = held("script.dummy", "An attack with the dummy element.", "2026-11-30T00:00:00Z");
  const fresh = held(
    "script.dummy",
    "An attack with the extra dummy element.",
    "2026-12-01T00:00:00Z",
  );
  const waiting = held("p2p-network.relay", "A stall attack on relay.", "2026-11-25T00:00:00Z");
  const published = held("pow.selfish", "Selfish mining is an attack.", "2026-11-23T00:00:00Z");
  const onlyCode = held(
    "p2p-network.evict",
    "Eviction resists an eclipse attack.",
    "2026-11-24T00:00:00Z",
    {
      sources: [codeSource],
    },
  );
  const labOld = hold({
    kind: "lab",
    key: "lab-old",
    title: "Bitcoin Core 30.0",
    reasons: ["failed: x"],
    text: "",
    detail: {},
    at: "2026-11-01T00:00:00Z",
  });
  const labNew = hold({
    kind: "lab",
    key: "lab-new",
    title: "Bitcoin Core 31.0",
    reasons: ["failed: y"],
    text: "",
    detail: {},
    at: "2026-12-01T00:00:00Z",
  });
  const notes = dr.settleEmbargo({
    published: new Set(["pow.selfish"]),
    waiting: new Set(["p2p-network.relay"]),
    at: NOW,
    lines: [],
  });
  const left = new Set(listEmbargo().map((i) => i.id));
  assert.deepEqual(
    [none, old, waiting, published, onlyCode, labOld].map((i) => left.has(i.id)),
    [false, false, false, false, false, false],
    notes.join("\n"),
  );
  assert.ok(left.has(fresh.id), "the newest draft waits for its review");
  assert.ok(left.has(labNew.id), "a lab hold younger than the limit waits for a later run");
  const closed = readFileSync(path.join(tmp, "embargo", "closed.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { title: string; decision: string; note: string });
  const how = (t: string) => closed.filter((c) => c.title.endsWith(t)).map((c) => c.decision);
  assert.deepEqual(how("p2p-network.evict"), ["refused"]);
  const evict = closed.find((c) => c.title.endsWith("p2p-network.evict")) as unknown as {
    claim: string;
    topic: string;
    statement: string;
  };
  assert.deepEqual(
    [evict.claim, evict.topic, evict.statement],
    ["p2p-network.evict", "p2p-network", "Eviction resists an eclipse attack."],
    "a refused draft is kept for the next run on its topic",
  );
  assert.deepEqual(how("p2p-network.anchors"), ["closed"]);
  assert.deepEqual(how("Bitcoin Core 30.0"), ["closed"]);
  assert.deepEqual(readPending(), [], "nothing it closed reached the queue");
  reset();
});

test("the review clears what both verifiers find described, refuses the rest, and settling queues it", async () => {
  const a = held(
    "pow.selfish",
    "Selfish mining is an attack that lets a minority pool earn more.",
    "2026-11-23T00:00:00Z",
  );
  const b = held(
    "p2p.stall",
    "A peer can stall a node's block download in an attack.",
    "2026-11-24T00:00:00Z",
  );
  const due = dr.disclosureDue(listEmbargo(), [], nowMs);
  assert.deepEqual(due.map((i) => i.id).sort(), [a.id, b.id].sort());
  const published = [
    { ...FINDING, sources: [plain("https://example.org/eclipse")] },
    {
      id: "blocks.weight",
      statement: "A block may weigh 4 million weight units at most.",
      sources: [plain("https://example.org/weight")],
    },
    {
      id: "blocks.interval",
      statement: "Blocks come about every ten minutes on average.",
      sources: [plain("https://example.org/interval")],
    },
  ];
  const folders: string[] = [];
  // A verifier that reads each claim's sources: public when they are the claim's own, the test
  // claims' borrowed ones describe nothing. The stall claim's sources do not describe it either.
  const verify = async (dir: string) => {
    folders.push(dir);
    for (const f of readdirSync(path.join(dir, "claims"))) {
      const text = readFileSync(path.join(dir, "claims", f), "utf8");
      const label = f.replace(/\.yaml$/, "");
      const own = text.includes("example.org/pow.selfish");
      writeFileSync(
        path.join(dir, "verdicts", `${label}.yaml`),
        own
          ? `claim: ${label}\npublic: yes\nsource: 1\npassage: ${QUOTE}\nreason: the paper describes selfish mining\n`
          : `claim: ${label}\npublic: no\nreason: the sources describe something else\n`,
      );
    }
    return { ok: true, result: "", turns: 3, denials: 0, subtype: "success" };
  };
  const found: string[] = [];
  const lines = await dr.reviewDisclosure(
    {
      verify,
      models: ["opus", "sonnet"],
      published,
      now: NOW,
      find: async (url, passage) => {
        found.push(url);
        return passage === QUOTE;
      },
    },
    due,
  );
  assert.equal(folders.length, 2, "one fresh folder per model");
  const files = readdirSync(path.join(folders[0] as string, "claims"));
  assert.equal(
    files.length,
    3,
    "two held claims and one test claim, from the one published finding",
  );
  const shown = files
    .map((f) => readFileSync(path.join(folders[0] as string, "claims", f), "utf8"))
    .join("\n");
  assert.doesNotMatch(shown, /^id:|blocks\.weight|blocks\.interval/m, "no id says which is a test");
  assert.match(shown, /An eclipse attack isolates/, "a test states a published finding");
  assert.equal(
    (shown.match(/Selfish mining is an attack/g) ?? []).length,
    1,
    "no test repeats a held claim's words",
  );
  assert.deepEqual(found, ["https://example.org/pow.selfish", "https://example.org/pow.selfish"]);
  const by = Object.fromEntries(lines.map((l) => [l.claim, l.outcome]));
  assert.deepEqual(by, { "pow.selfish": "clear", "p2p.stall": "refuse" });
  assert.equal(dr.disclosureDue(listEmbargo(), dr.disclosureLines(), nowMs).length, 0, "decided");
  dr.settleEmbargo({ published: new Set(), waiting: new Set(), at: NOW });
  assert.equal(listEmbargo().length, 0);
  const queued = readPending();
  assert.deepEqual(
    queued.map((p) => p.candidate.id),
    ["pow.selfish"],
  );
  assert.deepEqual(queued[0]?.reasons, [CLEARED], "cleared, not released by the owner");
});

test("a verifier that calls a test claim public holds the batch; the third hold refuses", async () => {
  const c = held(
    "pow.majority",
    "A majority attack lets a miner reverse payments.",
    "2026-11-25T00:00:00Z",
  );
  const published = [
    { ...FINDING, sources: [plain("https://example.org/eclipse")] },
    {
      id: "blocks.weight",
      statement: "A block may weigh 4 million weight units at most.",
      sources: [plain("https://example.org/weight")],
    },
  ];
  // Fooled: everything is public.
  const verify = async (dir: string) => {
    for (const f of readdirSync(path.join(dir, "claims"))) {
      const label = f.replace(/\.yaml$/, "");
      writeFileSync(
        path.join(dir, "verdicts", `${label}.yaml`),
        `claim: ${label}\npublic: true\nsource: 1\npassage: ${QUOTE}\nreason: it is all described there\n`,
      );
    }
    return { ok: true, result: "", turns: 3, denials: 0, subtype: "success" };
  };
  const deps = { verify, models: ["opus", "sonnet"] as const, published, find: async () => true };
  let t = nowMs;
  for (let i = 0; i < dr.DISCLOSURE_MAX_HOLDS; i++) {
    const due = dr.disclosureDue(listEmbargo(), dr.disclosureLines(), t);
    assert.deepEqual(
      due.map((x) => x.id),
      [c.id],
      `due for review ${i + 1}`,
    );
    const [l] = await dr.reviewDisclosure({ ...deps, now: new Date(t).toISOString() }, due);
    assert.equal(l?.outcome, "hold");
    assert.match(l?.why ?? "", /called public a test claim/);
    assert.equal(
      dr.disclosureDue(listEmbargo(), dr.disclosureLines(), t + 3600_000).length,
      0,
      "not again within the retry",
    );
    t += dr.DISCLOSURE_RETRY_MS;
  }
  assert.equal(
    dr.disclosureDue(listEmbargo(), dr.disclosureLines(), t).length,
    0,
    "no fourth review",
  );
  dr.settleEmbargo({ published: new Set(), waiting: new Set(), at: NOW });
  assert.equal(listEmbargo().length, 0);
  assert.equal(
    readPending().some((p) => p.candidate.id === "pow.majority"),
    false,
  );
  const last =
    readFileSync(path.join(tmp, "embargo", "closed.jsonl"), "utf8")
      .trim()
      .split("\n")
      .pop() ?? "";
  assert.match(last, /"decision":"refused".*3 reviews could not clear it/);
  assert.ok(existsSync(dr.disclosureFile()));
});
