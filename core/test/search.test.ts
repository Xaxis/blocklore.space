import assert from "node:assert/strict";
import { test } from "node:test";
import type { BundleClaim } from "../src/bundle.ts";
import { buildIndex, byNearness, expandQuery, searchClaims } from "../src/search.ts";
import { claim } from "./fixtures.ts";

const bc = (over: Partial<BundleClaim>): BundleClaim => ({
  ...claim(over),
  hash: "0".repeat(64),
  hashes: ["0".repeat(64)],
  weakSources: false,
  recheck: over.recheck ?? null,
  at_head: over.at_head ?? [],
  shownIn: [],
  withdrawal: null,
  ...over,
});

const claims: Record<string, BundleClaim> = Object.fromEntries(
  [
    bc({
      id: "taproot.key-path",
      topics: ["taproot"],
      depth: "builder",
      statement:
        "A Taproot key path spend reveals no script: its witness carries a single Schnorr signature.",
    }),
    bc({
      id: "segwit.weight",
      topics: ["segwit"],
      depth: "user",
      statement:
        "SegWit counts a block's size in weight units, at most 4 million weight units per block.",
    }),
    bc({
      id: "fees.op-return",
      topics: ["fees-and-mempool"],
      depth: "holder",
      statement:
        "Bitcoin Core 30.0 raised its default OP_RETURN relay limit for data carrier outputs.",
    }),
    bc({
      id: "utxo.change",
      topics: ["utxo-model"],
      depth: "user",
      statement: "A change output returns the leftover value of spent coins to the payer.",
    }),
    bc({
      id: "segwit.old-weight",
      topics: ["segwit"],
      depth: "user",
      status: "superseded",
      statement: "An older wording about weight units that a newer claim replaced in the store.",
    }),
  ].map((c) => [c.id, c]),
);

test("search ranks the matching claim first and drops superseded claims", () => {
  const ix = buildIndex(Object.values(claims));
  assert.equal(searchClaims(ix, claims, "taproot key path")[0]?.id, "taproot.key-path");
  assert.deepEqual(
    searchClaims(ix, claims, "weight units").map((h) => h.id),
    ["segwit.weight"],
  );
});

test("an opcode is one term, and prefixes still match", () => {
  const ix = buildIndex(Object.values(claims));
  assert.deepEqual(
    searchClaims(ix, claims, "OP_RETURN").map((h) => h.id),
    ["fees.op-return"],
    "OP_RETURN must not match a claim that only says returns",
  );
  assert.equal(searchClaims(ix, claims, "schnor")[0]?.id, "taproot.key-path");
});

test("a reader's depth caps what search returns, and stopwords alone find nothing", () => {
  const ix = buildIndex(Object.values(claims));
  assert.deepEqual(searchClaims(ix, claims, "taproot key path", { maxDepth: "holder" }), []);
  assert.deepEqual(searchClaims(ix, claims, "what is the"), []);
  assert.equal(searchClaims(ix, claims, "weight segwit taproot", { limit: 1 }).length, 1);
});

test("a reader's word for something the claims name otherwise still finds the claim", () => {
  const sub = bc({
    id: "halvings.current-subsidy",
    topics: ["halvings"],
    kind: "fact",
    statement: "As of block 976,751 the block subsidy is 3.125 BTC per block.",
  });
  const local = { ...claims, [sub.id]: sub };
  const ix = buildIndex(Object.values(local));
  assert.equal(searchClaims(ix, local, "what is the mining reward now")[0]?.id, sub.id);
  assert.equal(expandQuery("plain words"), "plain words");
  assert.match(expandQuery("What's the block reward?"), /subsidy$/);
});

test("a what-is question puts the definition ahead of claims that only mention the term", () => {
  const def = bc({
    id: "utxo.what-it-is",
    topics: ["utxo-model"],
    kind: "definition",
    statement: "A UTXO is an unspent transaction output: an amount locked to a spending condition.",
  });
  const many = [1, 2, 3].map((i) =>
    bc({
      id: `utxo.fact-${i}`,
      topics: ["utxo-model"],
      kind: "fact",
      statement: `The UTXO set held ${i} hundred million UTXO entries at a UTXO snapshot, UTXO count ${i}.`,
    }),
  );
  const local = Object.fromEntries([def, ...many].map((c) => [c.id, c]));
  const ix = buildIndex(Object.values(local));
  assert.equal(searchClaims(ix, local, "What is a UTXO?")[0]?.id, def.id);
});

test("asked what a topic is, its own definition beats the definitions of its parts", () => {
  const topic = (id: string, statement: string) =>
    bc({
      id,
      topics: ["lightning"],
      kind: "definition",
      statement,
      shownIn: [{ kind: "topic", slug: "lightning", title: "Lightning Network" }],
    });
  const local = Object.fromEntries(
    [
      topic(
        "lightning.what-it-is",
        "The Lightning Network is a network of payment channels built on Bitcoin.",
      ),
      topic(
        "lightning.custodial-wallets",
        "A custodial Lightning wallet holds Lightning funds for its user; Lightning payments go through its Lightning node.",
      ),
      topic(
        "lightning.watchtowers",
        "A Lightning watchtower watches the chain for a Lightning channel's revoked states.",
      ),
    ].map((c) => [c.id, c]),
  );
  const ix = buildIndex(Object.values(local));
  for (const q of ["What is Lightning?", "what is the lightning network", "What's lightning"])
    assert.equal(searchClaims(ix, local, q)[0]?.id, "lightning.what-it-is", q);
  // A question about a part of the topic is not a question about the topic.
  assert.notEqual(
    searchClaims(ix, local, "what is a lightning watchtower")[0]?.id,
    "lightning.what-it-is",
  );
});

test("readers' words for the supply cap, a majority attack and confirmation time reach the claims", () => {
  const local = Object.fromEntries(
    [
      bc({
        id: "supply.total",
        topics: ["halvings"],
        statement: "The schedule would issue 20,999,999.9769 BTC in total, just under 21 million.",
      }),
      bc({
        id: "pow.majority-limits",
        topics: ["proof-of-work"],
        statement:
          "An attacker who outpaces the honest chain can only try to reverse their own recent payment.",
      }),
      bc({
        id: "pow.ten-minutes",
        topics: ["proof-of-work"],
        statement: "Bitcoin aims for one block about every 10 minutes on average.",
      }),
      bc({
        id: "pools.many",
        topics: ["mining"],
        statement: "Many pools exist, and many miners will ever switch between them.",
      }),
    ].map((c) => [c.id, c]),
  );
  const ix = buildIndex(Object.values(local));
  const first = (q: string) => searchClaims(ix, local, q)[0]?.id;
  assert.equal(first("How many bitcoin will ever exist?"), "supply.total");
  assert.equal(first("what is the max supply"), "supply.total");
  assert.equal(first("51% attack"), "pow.majority-limits");
  assert.equal(
    first("what if miners with the majority of hashrate collude"),
    "pow.majority-limits",
  );
  assert.equal(first("how long does a transaction take to confirm"), "pow.ten-minutes");
});

test("a newcomer's words for change, fresh addresses, coin control, activation and energy reach the claims", () => {
  const c = (id: string, statement: string) =>
    bc({ id, topics: [id.slice(0, id.indexOf("."))], statement });
  const local = Object.fromEntries(
    [
      c(
        "utxo.change",
        "A payment usually creates two outputs; one, called change, returns the remainder.",
      ),
      c("utxo.new-key", "The white paper recommends a new key pair for each transaction."),
      c("utxo.set", "The UTXO set held 184 million unspent outputs at block 880,000."),
      c(
        "utxo.coin-control",
        "Bitcoin Core's wallet supports coin control over the outputs it spends.",
      ),
      c("pow.sha", "A block's hash is the double SHA-256 of its serialized header."),
      c("pow.mtp", "A block's timestamp must be later than the median time past."),
      c("fees.space", "Blocks have limited space, so fees compete for inclusion."),
      c("taproot.lock-in", "Taproot locked in during June 2021, months before it activated."),
      c(
        "taproot.hides",
        "A key path spend does not reveal whether alternative script conditions existed.",
      ),
      c("pow.energy", "Mining costs real resources: miners spend computer time and electricity."),
      // Decoys share the reader's own words, not the store's.
      c("wallet.payment", "A wallet shows every payment it sent and every address it received to."),
      c(
        "core.versions",
        "An older version of Bitcoin Core can read a wallet made by a newer one only sometimes.",
      ),
      c(
        "mining.miners",
        "Miners use specialised hardware, and a block's miner picks its timestamp.",
      ),
      c("wallet.waste", "The wallet compares coin selections with a waste metric."),
    ].map((x) => [x.id, x]),
  );
  const ix = buildIndex(Object.values(local));
  const first = (q: string) => searchClaims(ix, local, q)[0]?.id;
  assert.equal(first("I paid 0.1 BTC and part of it is coming back to me, why?"), "utxo.change");
  assert.equal(first("Why is my receiving address different every time?"), "utxo.new-key");
  assert.equal(first("how big is the set of unspent transaction outputs"), "utxo.set");
  assert.equal(first("can I choose which coins my wallet spends"), "utxo.coin-control");
  assert.equal(first("what hashing algorithm do miners use"), "pow.sha");
  assert.equal(first("can a miner backdate a block"), "pow.mtp");
  assert.equal(first("why are fees so high"), "fees.space");
  assert.equal(first("when did taproot lock in"), "taproot.lock-in");
  assert.equal(first("can anyone see my taproot recovery script"), "taproot.hides");
  assert.equal(first("isn't bitcoin's energy consumption a waste"), "pow.energy");
  // Going back to an older release is not change coming back to the payer.
  assert.equal(first("can I go back to an older version of Bitcoin Core"), "core.versions");
});

test("a reader's plain words bring the store's terms, and their other senses do not", () => {
  const added = (q: string) => expandQuery(q).slice(q.length);
  const cases: [string, string][] = [
    ["is the halving reward 3.125 at the moment?", "current"],
    ["has segwit gone live yet", "activated activation enforced"],
    ["when was segwit enforced", "activated mainnet at block mined on"],
    ["can the block zero coins be moved", "genesis"],
    ["how far apart were the past halvings", "halving first second third fourth"],
    ["I misspelled one letter of a bech32 address", "error detection checksum"],
    ["is a pay to taproot output private", "p2tr bc1p"],
    ["what share of a miner\u2019s income is fees", "miner revenue"],
    ["is a proposal that went inactive ever revived", "stalled closed status"],
    ["do routing nodes earn anything", "routing fee base fee"],
    ["my wallet says I cannot receive over lightning", "inbound liquidity"],
    ["could an attacker mutate the transaction id", "malleability txid"],
    ["an unknown deposit showed up in my wallet", "dust attack"],
    ["what is the cheapest fee rate I can use", "minimum relay fee"],
    ["my payment was dropped by my node", "mempool evicts expiry"],
    ["how do nodes know the valid chain", "most accumulated proof of work"],
    ["how many confirmations does an exchange want", "confirmation redoing proof of work"],
    ["how does a spend identify the previous output", "outpoint"],
    ["could miners print extra coins", "coinbase claim at most subsidy"],
    ["what if miners went offline for a week", "difficulty fixed blocks arrive slower"],
    ["what does mining really do", "mining guessing search hash target"],
  ];
  for (const [q, terms] of cases) assert.ok(added(q).includes(terms), `${q} adds ${terms}`);
  // The same words in their other senses bring nothing of the kind.
  const not: [string, string][] = [
    ["how does lightning find a route", "routing fee"],
    ["what does a halving cut", "first second third"],
    ["what changed in the first block after genesis was mined", "error detection"],
    ["is coinjoin a dead idea", "stalled closed"],
    ["can I print my seed words on paper", "coinbase claim"],
    ["what do miners do with transaction fees", "difficulty fixed"],
    ["which addresses does my wallet reuse", "dust attack"],
  ];
  for (const [q, terms] of not) assert.ok(!added(q).includes(terms), `${q} adds no ${terms}`);
});

test("a question's filler and the first block's other name reach the claims a reader means", () => {
  const local = Object.fromEntries(
    [
      bc({
        id: "bips.what",
        topics: ["bips"],
        kind: "definition",
        statement: "A Bitcoin Improvement Proposal (BIP) is a design document for one new feature.",
      }),
      bc({
        id: "supply.genesis",
        topics: ["supply"],
        statement: "The genesis block's 50 BTC coinbase output can never be spent.",
      }),
      // Decoys share the reader's own words, not the store's.
      bc({ id: "words.english", topics: ["words"], statement: "BIP 39 has an English word list." }),
      bc({
        id: "wallet.test",
        topics: ["wallet"],
        statement: "Sending a small first amount tests a new address before the coins are moved.",
      }),
    ].map((x) => [x.id, x]),
  );
  const ix = buildIndex(Object.values(local));
  const first = (q: string) => searchClaims(ix, local, q)[0]?.id;
  assert.equal(first("in plain english, what is a BIP?"), "bips.what");
  assert.equal(first("are the coins in the very first block spendable?"), "supply.genesis");
  assert.equal(first("which bip has the english word list"), "words.english");
});

test("a definition gets the what-is lift only as far as the question names what it defines", () => {
  const local = Object.fromEntries(
    [
      bc({
        id: "lightning.channel",
        topics: ["lightning"],
        kind: "definition",
        statement: "A payment channel is shared between two peers, who move funds off-chain.",
      }),
      // Defines channel jamming, saying "channel" more often than the channel's own definition.
      bc({
        id: "lightning.channel-jamming",
        topics: ["lightning"],
        kind: "definition",
        statement:
          "Channel jamming fills a channel's payment slots, so the jammed channel cannot forward payments for another channel.",
      }),
      // Defines something else and only mentions Schnorr signatures.
      bc({
        id: "quantum.what-it-is",
        topics: ["quantum"],
        kind: "definition",
        statement:
          "Quantum migration moves coins out of outputs secured by ECDSA and Schnorr signatures, which a quantum computer could break.",
      }),
      bc({
        id: "taproot.bip340-schnorr",
        topics: ["taproot"],
        kind: "fact",
        statement: "BIP 340 specifies the Schnorr signatures Taproot uses: 64-byte signatures.",
      }),
      // Named in part by the question ("limited", "block"): today's limit.
      bc({
        id: "fees.limited-block-space",
        topics: ["fees"],
        kind: "definition",
        statement:
          "Bitcoin blocks have limited space: a consensus rule caps each block at 4,000,000 weight units.",
      }),
      bc({
        id: "history.max-block-size-2010",
        topics: ["history"],
        kind: "trace",
        statement:
          "From 2010 Bitcoin's CheckBlock rejected any block whose serialized size exceeded MAX_BLOCK_SIZE, 1,000,000 bytes.",
      }),
    ].map((x) => [x.id, x]),
  );
  const ix = buildIndex(Object.values(local));
  const first = (q: string) => searchClaims(ix, local, q)[0]?.id;
  assert.equal(first("What is a channel?"), "lightning.channel");
  assert.equal(first("What are Schnorr signatures?"), "taproot.bip340-schnorr");
  assert.equal(first("What is the block size limit?"), "fees.limited-block-space");
});

test("byNearness puts the claims nearest a scope first and keeps every claim", () => {
  const list = [
    {
      id: "utxo-model.bip30",
      statement: "BIP 30 forbids a transaction with the txid of an unspent one.",
    },
    { id: "lightning.htlc", statement: "An HTLC pays on a preimage before a timeout." },
    {
      id: "utxo-model.bip34-limit",
      statement: "BIP 34 puts the height in the coinbase until block 1,983,702.",
    },
    { id: "cryptography.hash", statement: "A hash is a fixed-length fingerprint of data." },
  ];
  const scope =
    "Consensus bugs and their fixes: duplicate transactions under BIP 30 and BIP 34, the coinbase height.";
  const ids = byNearness(list, scope).map((c) => c.id);
  assert.deepEqual(ids.slice(0, 2).sort(), ["utxo-model.bip30", "utxo-model.bip34-limit"]);
  assert.equal(ids.length, 4, "nothing is dropped");
  // The ones sharing no word follow in id order, the same on every run.
  assert.deepEqual(ids.slice(2), ["cryptography.hash", "lightning.htlc"]);
  assert.deepEqual(
    byNearness(list, "the of and").map((c) => c.id),
    [...list.map((c) => c.id)].sort(),
  );
});
