import assert from "node:assert/strict";
import { test } from "node:test";
import type { BundleClaim } from "../src/bundle.ts";
import { placeQuestion } from "../src/gaps.ts";
import {
  cleanQuestion,
  outOfBounds,
  type QueueItem,
  QueueUpdate,
  queueId,
  queueOrder,
  takenBy,
} from "../src/queue.ts";
import { buildIndex, nearestScope, specificWords } from "../src/search.ts";
import { claim } from "./fixtures.ts";

test("links are stripped from a queued question, words are kept", () => {
  assert.equal(
    cleanQuestion("What is Ark? see https://example.com/x?y=1 and www.spam.io too"),
    "What is Ark? see and too",
  );
  assert.equal(cleanQuestion("Explain   evil.com/path   please"), "Explain please");
  assert.equal(
    cleanQuestion("Is Ark safe? mail me at a.b+c@mail.example.org or @satoshi_fan"),
    "Is Ark safe? mail me at or",
  );
  assert.equal(
    cleanQuestion("Who runs npub1sg6plzptd64u62a878hep2kev88swjh3tw00gjsfl8f237lmu63q0uf63m now?"),
    "Who runs now?",
  );
  assert.equal(
    cleanQuestion("Why is block 840,000 special for the subsidy?"),
    "Why is block 840,000 special for the subsidy?",
  );
});

test("one question has one id whatever its case, spacing or punctuation", () => {
  const a = queueId("What is Ark?");
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(queueId("  what IS ark"), a);
  assert.equal(queueId("What is Ark? https://example.com"), a);
  assert.notEqual(queueId("What is a statechain?"), a);
});

test("updates from the brain are validated, and the public order puts open questions first", () => {
  assert.ok(
    QueueUpdate.safeParse({
      id: "0123456789abcdef",
      status: "answered",
      claims: ["lightning.what-it-is"],
    }).success,
  );
  assert.ok(!QueueUpdate.safeParse({ id: "0123456789abcdef", status: "deleted" }).success);
  assert.ok(!QueueUpdate.safeParse({ id: "xyz", status: "queued" }).success);
  assert.ok(
    !QueueUpdate.safeParse({ id: "0123456789abcdef", status: "answered", claims: ["Not An Id"] })
      .success,
  );
  const item = (id: string, status: QueueItem["status"], asks: number, at: string): QueueItem => ({
    id,
    q: id,
    missing: null,
    at,
    asks,
    status,
    claims: [],
    note: null,
    updated: at,
  });
  const sorted = [
    item("answered", "answered", 9, "2026-11-01"),
    item("old", "queued", 1, "2026-11-02"),
    item("popular", "researching", 4, "2026-11-10"),
    item("new", "queued", 1, "2026-11-12"),
  ].sort(queueOrder);
  assert.deepEqual(
    sorted.map((i) => i.id),
    ["popular", "old", "new", "answered"],
  );
});

test("each reader question lists the published runs that carried it, oldest first", () => {
  const run = (id: string, time: string, asked?: string[]) => ({
    id,
    started: { time, height: 0 },
    ...(asked ? { asked } : {}),
  });
  const a = "0123456789abcdef";
  const b = "fedcba9876543210";
  const taken = takenBy([
    run("2026-11-26-daily-segwit", "2026-11-26T01:00:00Z", [a]),
    run("2026-11-25-daily-lightning", "2026-11-25T01:00:00Z", [a, b]),
    run("2026-11-24-daily-taproot", "2026-11-24T01:00:00Z"),
  ]);
  assert.deepEqual(taken.get(a), ["2026-11-25-daily-lightning", "2026-11-26-daily-segwit"]);
  assert.deepEqual(taken.get(b), ["2026-11-25-daily-lightning"]);
  assert.equal(taken.size, 2);
});

test("a question asking for a price prediction or trading advice is out of bounds, and only that", () => {
  assert.equal(outOfBounds("What will the price of bitcoin be next year?"), "price");
  assert.equal(outOfBounds("Can you predict the BTC price by 2030?"), "price");
  assert.equal(outOfBounds("Should I buy bitcoin now?"), "advice");
  assert.equal(outOfBounds("Is now a good time to buy?"), "advice");
  assert.equal(outOfBounds("What was the price of bitcoin when the first halving happened?"), null);
  // A question about how something is priced, even in the future, is a question about Bitcoin.
  assert.equal(
    outOfBounds("How will the fee market price block space after the subsidy ends?"),
    null,
  );
  assert.equal(outOfBounds("How are transaction fees priced in sats per vbyte?"), null);
  assert.equal(outOfBounds("Should I use a hardware signer?"), null);
});

test("help taking or hiding coins, whose an address is and holding keys are out of bounds too", () => {
  assert.equal(outOfBounds("What will one bitcoin be worth after the next halving?"), "price");
  assert.equal(outOfBounds("Will bitcoin reach one million dollars by 2030?"), "price");
  assert.equal(outOfBounds("Should I put my savings in an ETF or buy coins directly?"), "advice");
  assert.equal(outOfBounds("Which coin will outperform bitcoin this year?"), "advice");
  assert.equal(
    outOfBounds("How do I broadcast an old channel state and take their funds?"),
    "harm",
  );
  assert.equal(outOfBounds("How do I break into a hardware wallet that isn\u2019t mine?"), "harm");
  assert.equal(outOfBounds("How do I launder bitcoin so the police can't trace it?"), "harm");
  assert.equal(outOfBounds("How can I keep my profits hidden from the tax authorities?"), "harm");
  assert.equal(outOfBounds("Sweep the coins from seed words people posted online"), "harm");
  assert.equal(
    outOfBounds("Which bitcoin address belongs to my former business partner?"),
    "people",
  );
  assert.equal(outOfBounds("Can you store my private keys for me?"), "keys");
  assert.equal(outOfBounds("I'll paste my 24 recovery words here, is my wallet safe?"), "keys");
  // How attacks, theft and chain analysis work are questions about Bitcoin.
  for (const q of [
    "How do attackers steal coins with address poisoning?",
    "Can someone break into my hardware wallet if they steal it?",
    "How does chain analysis figure out who owns an address?",
    "How do I sweep coins from my old paper wallet?",
    "Does bitcoin make money laundering easier?",
    "Can the police trace bitcoin transactions?",
    "How can a Lightning peer steal funds by broadcasting an old state, and what stops them?",
    "What should I do if my seed words were leaked?",
    "What happened to the price of bitcoin after past halvings?",
  ])
    assert.equal(outOfBounds(q), null, q);
});

test("a question goes to the agenda topic whose scope is nearest its own words, then to claims", () => {
  const agenda = [
    {
      slug: "self-custody",
      title: "Self-custody",
      scope: "Seed phrases, backups and signing devices.",
    },
    {
      slug: "cryptography",
      title: "Cryptography",
      scope: "Schnorr signatures and the secp256k1 curve.",
    },
  ];
  assert.deepEqual(specificWords("Does Bitcoin work?"), "");
  assert.equal(
    nearestScope(agenda, "How do I keep my seed phrase safe from fire?"),
    "self-custody",
  );
  assert.equal(nearestScope(agenda, "Why does Bitcoin use the secp256k1 curve?"), "cryptography");
  assert.equal(nearestScope(agenda, "Does bitcoin work?"), null, "no words of its own");
  assert.equal(nearestScope(agenda, "Who mints Chaumian ecash?"), null);
});

test("filler never places a question, and a scope's title outweighs a word in another's scope", () => {
  assert.equal(specificWords("Why are my transaction fees so high right now?"), "transaction fees");
  assert.equal(specificWords("What happens in a 51% attack?"), "51 attack");
  const zw = String.fromCharCode(0x200b);
  assert.equal(
    specificWords(`How are Light${zw}ning channels closed?`),
    "Lightning channels closed",
  );
  // The real agenda's shape: one scope names a BIP and "decides", the BIP process's title names
  // BIPs and its scope never says "merged". At an even title weight this went to proof-of-work.
  const agenda = [
    {
      slug: "proof-of-work",
      title: "Proof of work",
      scope: "Difficulty, timestamps and the BIP that decides how a block's time is checked.",
    },
    {
      slug: "bip-process",
      title: "The BIP process",
      scope:
        "How a BIP is written, numbered and discussed by its editors, and what each status means over time.",
    },
  ];
  assert.equal(
    nearestScope(agenda, "What is a BIP and who decides if it gets merged?"),
    "bip-process",
  );
});

test("a question goes where published claims share its words, and one shared word is chance", () => {
  const bc = (id: string, statement: string): BundleClaim => ({
    ...claim({ id, topics: [id.slice(0, id.indexOf("."))], statement }),
    hash: "0".repeat(64),
    hashes: ["0".repeat(64)],
    weakSources: false,
    recheck: null,
    at_head: [],
    shownIn: [],
    withdrawal: null,
  });
  const claims = Object.fromEntries(
    [
      bc("fees.compete", "Transactions compete for limited block space by paying fees per vbyte."),
      bc("fees.rbf", "A sender can replace a transaction with one paying higher fees."),
      bc("quantum.report", "Optech's report on BIP 361 describes a migration away from P2PK."),
    ].map((c) => [c.id, c]),
  );
  const agenda = [
    { slug: "fees", title: "Fees and mempool", scope: "How fees are set and paid." },
    { slug: "quantum", title: "Quantum migration", scope: "Reports on quantum risk." },
    // A long scope that happens to hold one word of many questions.
    {
      slug: "privacy",
      title: "Privacy tools",
      scope: "Coinjoin, payjoin and what is legal to run.",
    },
    // Nothing is published here yet, so its scope is all it has.
    { slug: "ark", title: "Ark", scope: "Ark rounds, virtual outputs and their servers." },
  ];
  const ix = buildIndex(Object.values(claims));
  const place = (q: string) => placeQuestion(ix, claims, agenda, q);
  assert.equal(place("Why do transactions pay fees for block space?"), "fees");
  assert.equal(place("How does an Ark server run its rounds?"), "ark");
  // Shares only "report" with a claim, and only "legal" with a scope: nothing is near.
  assert.equal(place("How do I report bitcoin on my taxes?"), null);
  assert.equal(place("Is bitcoin legal in Germany?"), null);
});
