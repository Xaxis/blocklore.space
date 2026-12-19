import assert from "node:assert/strict";
import { test } from "node:test";
import { digestDays } from "../src/digest.ts";
import {
  confirmMail,
  DIGEST_EVERY_DAYS,
  daysIn,
  digestMail,
  dueWindow,
  MAIL_LINES,
  readAddress,
  TOPIC_LINES,
} from "../src/digestmail.ts";
import type { ChangeEvent } from "../src/replay.ts";
import type { BipChange } from "../src/schema.ts";

const ev = (
  claim: string,
  topic: string,
  change: ChangeEvent["change"],
  time: string,
  rev = 1,
): ChangeEvent => ({
  claim,
  topics: [topic],
  rev,
  change,
  at: { time, height: 900_000 },
  run: "2026-12-01-daily-x",
  statement: `${claim} says something <true>.`,
});

const bip: BipChange = {
  n: 345,
  title: "OP_VAULT",
  field: "status",
  before: "Draft",
  after: "Withdrawn",
  commit: "0123456789abcdef0123456789abcdef01234567",
  at: { time: "2026-12-04T10:00:00Z", height: 900_100 },
};

const links = {
  site: "https://blocklore.space",
  unsubscribe: "https://blocklore.space/digest/email?unsubscribe=abc",
  topicTitle: (s: string) => (s === "segwit" ? "Segregated Witness" : s),
};

test("an address is lowercased and checked, and a secret is refused before anything else", () => {
  assert.deepEqual(readAddress("  Reader@Example.ORG "), { address: "reader@example.org" });
  for (const bad of [
    "",
    "no-at-sign",
    "a@b",
    "a b@example.org",
    `${"x".repeat(65)}@example.org`,
    7,
  ])
    assert.ok("error" in readAddress(bad), String(bad));
  const seed =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  const r = readAddress(seed);
  assert.ok(
    "secret" in r && r.secret,
    "a seed phrase is refused as a secret, not as a bad address",
  );
});

test("a reader is due once a week of whole days has passed since the last mail", () => {
  assert.equal(DIGEST_EVERY_DAYS, 7);
  // Confirmed on the 2nd: through is the 1st, so the 2nd to the 8th are the first week.
  assert.equal(dueWindow("2026-12-01", "2026-12-08"), null, "the 8th is not over yet");
  assert.deepEqual(dueWindow("2026-12-01", "2026-12-09"), {
    after: "2026-12-01",
    through: "2026-12-08",
  });
  // A late send covers every day since, not only seven.
  assert.deepEqual(dueWindow("2026-12-01", "2026-12-20"), {
    after: "2026-12-01",
    through: "2026-12-19",
  });
});

test("the mail lists corrections first, then new claims by topic, revisions and the BIP index", () => {
  const days = digestDays(
    [
      ev("segwit.a", "segwit", "created", "2026-12-03T10:00:00Z"),
      ev("segwit.b", "segwit", "created", "2026-12-05T10:00:00Z"),
      ev("taproot.c", "taproot", "created", "2026-12-05T11:00:00Z"),
      ev("segwit.a", "segwit", "corrected", "2026-12-06T10:00:00Z", 2),
      ev("taproot.c", "taproot", "refined", "2026-12-07T10:00:00Z", 2),
      ev("segwit.old", "segwit", "created", "2026-11-20T10:00:00Z"),
    ],
    [],
    [bip],
    ["segwit", "taproot"],
  );
  const week = daysIn(days, { after: "2026-12-01", through: "2026-12-08" });
  assert.equal(week.length, 5, "the day before the window is left out");
  const m = digestMail(week, links);
  assert.ok(m);
  assert.equal(
    m.subject,
    "Blocklore: 1 correction, 3 new claims, 1 revision, 3 December 2026 to 7 December 2026",
  );
  const order = [
    "Corrections",
    "New on Segregated Witness",
    "New on taproot",
    "Revised",
    "The BIP index",
  ];
  const at = order.map((t) => m.text.indexOf(`\n${t}\n`));
  assert.ok(
    at.every((i, k) => i > 0 && (k === 0 || i > (at[k - 1] as number))),
    m.text,
  );
  assert.match(
    m.text,
    /- segwit\.a says something <true>\.\n {2}https:\/\/blocklore\.space\/claims\/segwit\.a/,
  );
  assert.match(m.text, /BIP 345 \(OP_VAULT\): status changed from Draft to Withdrawn\./);
  assert.doesNotMatch(m.text, /segwit\.old/);
  assert.match(m.text, /Unsubscribe: https:\/\/blocklore\.space\/digest\/email\?unsubscribe=abc$/);
  assert.match(m.html, /says something &lt;true&gt;\./, "statements are escaped in HTML");
  assert.doesNotMatch(m.html, /<true>/);
  assert.equal(
    digestMail(daysIn(days, { after: "2026-12-10", through: "2026-12-17" }), links),
    null,
  );
});

test("a busy topic shows a few lines and links the rest, busiest topic first", () => {
  const many = [
    ev("taproot.only", "taproot", "created", "2026-12-03T09:00:00Z"),
    ...Array.from({ length: 45 }, (_, i) =>
      ev(`segwit.n${String(i).padStart(2, "0")}`, "segwit", "created", "2026-12-03T10:00:00Z"),
    ),
  ];
  const m = digestMail(digestDays(many, [], [], ["taproot", "segwit"]), links);
  assert.ok(m);
  assert.equal((m.text.match(/^- /gm) ?? []).length, TOPIC_LINES + 1);
  assert.ok(m.text.indexOf("New on Segregated Witness") < m.text.indexOf("New on taproot"));
  assert.match(
    m.text,
    /And 42 more on Segregated Witness: https:\/\/blocklore\.space\/topics\/segwit/,
  );
  assert.doesNotMatch(m.text, /more on taproot/);
});

test("past the mail's lines, the remaining topics are named with their counts", () => {
  const slugs = Array.from({ length: 25 }, (_, i) => `t${String(i).padStart(2, "0")}`);
  const evs = slugs.flatMap((t) =>
    [0, 1].map((k) => ev(`${t}.c${k}`, t, "created", "2026-12-03T10:00:00Z")),
  );
  const m = digestMail(digestDays(evs, [], [], slugs), links);
  assert.ok(m);
  assert.equal((m.text.match(/^- /gm) ?? []).length, MAIL_LINES);
  assert.match(m.text, /Also new: t20 \(2\), t21 \(2\), t22 \(2\), t23 \(2\), t24 \(2\)\./);
  assert.match(m.html, /href="https:\/\/blocklore\.space\/topics\/t24"/);
});

test("the confirmation mail carries the link and says nothing more is sent without it", () => {
  const m = confirmMail("https://blocklore.space/digest/email?confirm=t&x=1");
  assert.match(m.text, /https:\/\/blocklore\.space\/digest\/email\?confirm=t&x=1/);
  assert.match(m.html, /confirm=t&amp;x=1/);
  assert.match(m.text, /nothing more is sent unless the link is opened and confirmed/);
});
