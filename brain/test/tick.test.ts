import assert from "node:assert/strict";
import { test } from "node:test";
import { DEPLOY_LIMIT_MIN, deployDecision, deployError, endedLine } from "../src/tick.ts";

const now = new Date("2026-11-21T12:00:00Z");
const head = "677879c0123456789abcdef0123456789abcdef0";

test("the live site is redeployed at once for claims, otherwise at most every six hours", () => {
  assert.equal(deployDecision({ head, live: "677879c", urgentChanged: true, now }).deploy, false);
  assert.equal(deployDecision({ head, live: "bb06815", urgentChanged: true, now }).deploy, true);
  const wireOnly = { head, live: "bb06815", urgentChanged: false, now };
  assert.equal(deployDecision({ ...wireOnly, deployedAt: "2026-11-21T09:00:00Z" }).deploy, false);
  assert.equal(deployDecision({ ...wireOnly, deployedAt: "2026-11-21T06:00:00Z" }).deploy, true);
  assert.equal(deployDecision(wireOnly).deploy, true);
});

test("a tick that waited out the lock, or was killed for memory, gets the line it could not write", () => {
  // flock's -E 75 in the unit: the hour passed with the lock held (06 to 08 UTC on 2026-11-30).
  assert.deepEqual(endedLine({ SERVICE_RESULT: "exit-code", EXIT_STATUS: "75" }), {
    step: "skip",
    ms: 3_600_000,
    note: "did not run: the tick lock stayed held for the hour it waited",
  });
  assert.equal(endedLine({ SERVICE_RESULT: "oom-kill", EXIT_STATUS: "KILL" })?.step, "ended");
  // A tick that ran wrote its own lines, failed steps included, and a stopped one wrote its own too.
  assert.equal(endedLine({ SERVICE_RESULT: "success", EXIT_STATUS: "0" }), null);
  assert.equal(endedLine({ SERVICE_RESULT: "exit-code", EXIT_STATUS: "1" }), null);
  assert.equal(endedLine({ SERVICE_RESULT: "timeout", EXIT_STATUS: "TERM" }), null);
  assert.equal(endedLine({}), null);
});

test("a deploy the limit stopped says so, not that it failed", () => {
  assert.equal(deployError({ status: 0, stdout: "site ok" }), null);
  assert.equal(
    deployError({ status: 1, stdout: "  ok  a", stderr: "deploy FAILED: https://x/ returned 500" }),
    "deploy failed: deploy FAILED: https://x/ returned 500",
  );
  const stopped = deployError({
    status: null,
    signal: "SIGTERM",
    stdout: "checking https://blocklore.space\n  ok  https://blocklore.space/rss.xml (200)",
    stderr: "",
  });
  assert.equal(
    stopped,
    `deploy stopped after ${DEPLOY_LIMIT_MIN} minutes without finishing (SIGTERM); it had printed: checking https://blocklore.space |   ok  https://blocklore.space/rss.xml (200)`,
  );
});
