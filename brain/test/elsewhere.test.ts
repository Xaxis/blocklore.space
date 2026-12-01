import assert from "node:assert/strict";
import { test } from "node:test";
import { claim } from "../../core/test/fixtures.ts";
import { elsewhereFile, whatExists } from "../src/research.ts";

// Research's context/elsewhere.tsv: the claims other topics have published, nearest the topic's
// scope first, so research finds a claim already said before drafting it again.

const claims = [
  claim({
    id: "lightning.htlc",
    topics: ["lightning"],
    statement: "An HTLC pays on a preimage before a timeout.",
  }),
  claim({
    id: "utxo-model.bip30",
    topics: ["utxo-model"],
    statement: "BIP 30 forbids a block containing a transaction\nwith the txid of an unspent one.",
  }),
  claim({
    id: "consensus-security.bip54-overview",
    topics: ["consensus-security"],
    statement: "BIP 54 proposes the consensus cleanup soft fork.",
  }),
  claim({
    id: "utxo-model.old-bip30",
    topics: ["utxo-model"],
    status: "superseded",
    statement: "An older wording of BIP 30's rule.",
  }),
  claim({
    id: "proof-of-work.bip30-withdrawn",
    topics: ["proof-of-work", "consensus-security"],
    status: "withdrawn",
    statement: "BIP 30 as the owner withdrew it.",
  }),
];

test("the file lists other topics' current claims, nearest the scope first, one a line", () => {
  const f = elsewhereFile(claims, "consensus-security", "Duplicate transactions and BIP 30");
  assert.equal(f.count, 2);
  assert.equal(
    f.text,
    "utxo-model.bip30\tBIP 30 forbids a block containing a transaction with the txid of an unspent one.\n" +
      "lightning.htlc\tAn HTLC pays on a preimage before a timeout.\n",
  );
});

test("nothing elsewhere, an empty file", () => {
  assert.deepEqual(elsewhereFile(claims.slice(1, 2), "utxo-model", "BIP 30"), {
    count: 0,
    text: "",
  });
});

test("the task says how much is already said, in the right number", () => {
  const one = whatExists({ existing: 1, elsewhere: 1, waiting: 1, onTopic: 0 });
  assert.match(one[0] ?? "", /^1 published claim on this topic is in context\/existing\//);
  assert.match(one[1] ?? "", /^1 claim published on another topic is in context\/elsewhere\.tsv/);
  assert.match(one[2] ?? "", /^1 draft is waiting for the evaluator \(0 on this topic\)/);
  const many = whatExists({ existing: 12, elsewhere: 573, waiting: 3, onTopic: 2 });
  assert.match(many[0] ?? "", /^12 published claims on this topic are/);
  assert.match(many[1] ?? "", /^573 claims published on other topics are/);
  assert.match(many[2] ?? "", /^3 drafts are waiting for the evaluator \(2 on this topic\)/);
  assert.deepEqual(whatExists({ existing: 0, elsewhere: 0, waiting: 0, onTopic: 0 }), [
    "Nothing is published on this topic yet.",
  ]);
});
