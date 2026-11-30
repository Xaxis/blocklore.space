// Verdict files from a verifier, which has no shell to check its YAML: the unquoted value that
// breaks on ": " or " #" is quoted by code, and nothing else changes (brain/src/staging.ts).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const ROOT = mkdtempSync(path.join(tmpdir(), "bl-modelyaml-"));
process.env.BLOCKLORE_AGENT_ROOT = ROOT;
const { loadRun, parseModelYaml, REASON_MAX } = await import("../src/staging.ts");
const { VERIFY_TASK } = await import("../src/evaluator.ts");

// The shape both verifiers wrote for bitcoin-core-development.latest-version, three nights running.
const colon = `id: core.latest-version
verdict: revise
reason: >-
  The download page reads "Latest version: 32.1". The height is the problem:
  no source ties it to the date.
sources:
  - index: 0
    supports: yes
    why: The download page header reads "Latest version: 32.1".
revised:
  id: core.latest-version
  statement: BIP 342 renames opcode numbers 80 and 98 as OP_SUCCESSx: if a Tapscript contains any
    of them, validation succeeds.
  kind: fact
`;

// A hash after a space starts a comment, so "PR #9049" cut the statement short.
const hash = `id: cs.origin
verdict: revise
reason: The longer quote fixes this.
revised:
  id: cs.origin
  statement: Bitcoin Core 0.14 added an optimization
    (Bitcoin Core PR #9049) that avoided a costly check for a transaction spending the same input
    twice.

    A second paragraph.
  kind: trace
`;

test("a verdict that breaks on an unquoted colon or hash reads as the verifier wrote it", () => {
  assert.throws(() => parse(colon), /Nested mappings/);
  assert.deepEqual(parseModelYaml(colon), {
    id: "core.latest-version",
    verdict: "revise",
    reason:
      'The download page reads "Latest version: 32.1". The height is the problem: no source ties it to the date.',
    sources: [
      { index: 0, supports: "yes", why: 'The download page header reads "Latest version: 32.1".' },
    ],
    revised: {
      id: "core.latest-version",
      statement:
        "BIP 342 renames opcode numbers 80 and 98 as OP_SUCCESSx: if a Tapscript contains any of them, validation succeeds.",
      kind: "fact",
    },
  });
  assert.throws(() => parse(hash), /same column/);
  assert.deepEqual(parseModelYaml(hash), {
    id: "cs.origin",
    verdict: "revise",
    reason: "The longer quote fixes this.",
    revised: {
      id: "cs.origin",
      statement:
        "Bitcoin Core 0.14 added an optimization (Bitcoin Core PR #9049) that avoided a costly check for a transaction spending the same input twice.\nA second paragraph.",
      kind: "trace",
    },
  });
});

test("valid YAML is parsed as is, and what the repair cannot place still throws", () => {
  const valid = "id: a.b\nverdict: accept\nreason: fine # a comment\nsources:\n  - index: 0\n";
  assert.deepEqual(parseModelYaml(valid), parse(valid));
  assert.deepEqual(parseModelYaml(valid), {
    id: "a.b",
    verdict: "accept",
    reason: "fine",
    sources: [{ index: 0 }],
  });
  // A key written twice, and a quoted value with text after it, are not a plain value's fault.
  assert.throws(() => parseModelYaml("id: a.b\nid: a.c\n"), /Map keys must be unique/);
  assert.throws(() => parseModelYaml('id: a.b\nwhy: "quoted" then: more\n'));
});

test("a run's verdicts are read through the repair, its candidates are not", () => {
  const run = "2026-11-30-evaluate-0000000000-a";
  const dir = path.join(ROOT, "staging", run);
  mkdirSync(path.join(dir, "verdicts"), { recursive: true });
  mkdirSync(path.join(dir, "claims"), { recursive: true });
  const accept = colon
    .slice(0, colon.indexOf("revised:"))
    .replace("verdict: revise", "verdict: accept");
  writeFileSync(path.join(dir, "verdicts", "core.latest-version.yaml"), accept);
  writeFileSync(path.join(dir, "claims", "core.latest-version.yaml"), colon);
  const r = loadRun(run);
  assert.deepEqual(r.verdicts[0]?.errors, []);
  assert.equal(
    r.verdicts[0]?.value?.sources?.[0]?.why,
    'The download page header reads "Latest version: 32.1".',
  );
  assert.match(r.candidates[0]?.errors[0] ?? "", /not parseable YAML/);
});

test("the verifier is told the longest reason a verdict may give, and a longer one is not read", () => {
  assert.match(VERIFY_TASK, /each reason under 1,200 characters\.$/);
  assert.equal(REASON_MAX, 1200);
  const run = "2026-11-30-evaluate-0000000001-a";
  const dir = path.join(ROOT, "staging", run, "verdicts");
  mkdirSync(dir, { recursive: true });
  const verdict = (reason: string) => `id: a.b\nverdict: reject\nreason: ${reason}\n`;
  writeFileSync(path.join(dir, "a.b.yaml"), verdict("x".repeat(REASON_MAX)));
  assert.deepEqual(loadRun(run).verdicts[0]?.errors, []);
  writeFileSync(path.join(dir, "a.b.yaml"), verdict("x".repeat(REASON_MAX + 1)));
  assert.match(loadRun(run).verdicts[0]?.errors[0] ?? "", /^reason: Too big/);
});
