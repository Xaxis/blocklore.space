import assert from "node:assert/strict";
import { test } from "node:test";
import { addressWords, editDistance, nearest, tidyPath } from "../src/address.ts";

test("a link that took the sentence's punctuation along goes to the address it meant", () => {
  // Both seen in production's 404s on 2026-12-23.
  assert.equal(
    tidyPath("/claims/history.argument-bip103-gradual,"),
    "/claims/history.argument-bip103-gradual",
  );
  assert.equal(
    tidyPath("/claims/history.bip32-bip39-assigned,"),
    "/claims/history.bip32-bip39-assigned",
  );
  assert.equal(tidyPath("/claims/segwit.activation-height)."), "/claims/segwit.activation-height");
  assert.equal(tidyPath("/topics/lightning%22"), "/topics/lightning");
  assert.equal(tidyPath("/topics/lightning%E2%80%9D"), "/topics/lightning");
  assert.equal(tidyPath("/topics/lightning%2C"), "/topics/lightning");
  assert.equal(tidyPath("/proposals/341]"), "/proposals/341");
});

test("an address that ends cleanly, or is only punctuation, is left alone", () => {
  for (const p of [
    "/claims/segwit.activation-height",
    "/llms.txt",
    "/",
    "/topics/lightning/changes.xml",
  ])
    assert.equal(tidyPath(p), null, p);
  assert.equal(tidyPath("/."), null);
  assert.equal(tidyPath("/,,"), null);
});

test("a mistyped claim id is searched as words and its nearest claim comes first", () => {
  assert.equal(addressWords("lightning.chanel"), "lightning chanel");
  assert.equal(addressWords("segwit.activaton-height"), "segwit activaton height");
  assert.equal(addressWords("taproot%20schnorr"), "taproot schnorr");
  assert.equal(addressWords("bad%E0%A4%A"), "bad%E0%A4%A");
  assert.equal(editDistance("chanel", "channel"), 1);
  assert.equal(editDistance("", "abc"), 3);
  assert.equal(editDistance("kitten", "sitting"), 3);
  // Search's own order for "segwit activaton height" on production, 2026-12-24.
  const hits = [
    "segwit.buried-deployment",
    "segwit.activation-height",
    "history.soft-fork-sequence",
    "bip-process.buried-deployments",
  ];
  assert.deepEqual(nearest("segwit.activaton-height", hits, 2), [
    "segwit.activation-height",
    "segwit.buried-deployment",
  ]);
  // Equally near candidates keep search's ranking.
  assert.deepEqual(nearest("x", ["ab", "cd", "ef"], 3), ["ab", "cd", "ef"]);
  assert.deepEqual(
    nearest("Lightning.Channel", ["lightning.channel-jamming", "lightning.channel"], 1),
    ["lightning.channel"],
  );
});
