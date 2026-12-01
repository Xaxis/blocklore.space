import assert from "node:assert/strict";
import test from "node:test";
import { BEAT_MESSAGE_MAX, beat, beatMessage, beatUrl, WITHHELD } from "../src/beat.ts";
import { stepFailure, unbeatenEnd } from "../src/tick.ts";

const URL = "https://overlook.example/api/beat/k3y";
const env = { OVERLOOK_BEAT_HOURLY: `${URL}/` };

/** A fetch that answers each call with the next status (an Error is thrown), recording calls. */
function fake(answers: (number | Error)[]) {
  const calls: { url: string; method?: string; body: string }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method, body: String(init?.body ?? "") });
    const a = answers.shift() ?? 200;
    if (a instanceof Error) throw a;
    return new Response("OK", { status: a });
  }) as typeof fetch;
  return { f, calls };
}

test("each job's ping URL comes from its own key, https only", () => {
  assert.equal(beatUrl("hourly", env), URL);
  assert.equal(beatUrl("lab", { OVERLOOK_BEAT_LAB: URL }), URL);
  assert.equal(beatUrl("daily", env), null);
  assert.equal(beatUrl("hourly", { OVERLOOK_BEAT_HOURLY: "http://overlook.example/x" }), null);
  assert.equal(beatUrl("hourly", { OVERLOOK_BEAT_HOURLY: " " }), null);
});

test("no URL, no request", async () => {
  const { f, calls } = fake([]);
  assert.equal(await beat("daily", null, { env, fetch: f }), "no heartbeat configured");
  assert.equal(calls.length, 0);
});

test("a run that worked posts to the URL, a failure to /fail with its one-line message", async () => {
  const ok = fake([200]);
  assert.equal(await beat("hourly", null, { env, fetch: ok.f }), "beat");
  assert.deepEqual(ok.calls, [{ url: URL, method: "POST", body: "" }]);
  const bad = fake([200]);
  const said = await beat("hourly", "1 step failed (ship):\n  deploy\tfailed", {
    env,
    fetch: bad.f,
  });
  assert.equal(said, "beat, failed");
  assert.deepEqual(bad.calls, [
    { url: `${URL}/fail`, method: "POST", body: "1 step failed (ship): deploy failed" },
  ]);
});

test("a long failure is cut to what Overlook keeps", () => {
  const m = beatMessage("x".repeat(500));
  assert.equal(m.length, BEAT_MESSAGE_MAX);
  assert.ok(m.endsWith("..."));
  assert.equal(beatMessage("short"), "short");
});

test("no secret leaves in a failure's message", () => {
  const box = { VERCEL_TOKEN: "vcp_0123456789abcdef", OVERLOOK_BEAT_DAILY: URL, PATH: "/usr/bin" };
  assert.equal(
    beatMessage("deploy failed: bad token vcp_0123456789abcdef at /usr/bin/vercel", box),
    "deploy failed: bad token (secret) at /usr/bin/vercel",
  );
  assert.equal(beatMessage(`ping ${URL} refused`, box), "ping (secret) refused");
  assert.equal(beatMessage("commit by someone@example.com was refused", {}), WITHHELD);
});

test("a server error is tried again, a missing heartbeat is not", async () => {
  const flaky = fake([503, 200]);
  assert.equal(await beat("hourly", null, { env, fetch: flaky.f, waitMs: 0 }), "beat");
  assert.equal(flaky.calls.length, 2);
  const gone = fake([404, 200]);
  assert.equal(
    await beat("hourly", null, { env, fetch: gone.f, waitMs: 0 }),
    "heartbeat not sent: Overlook answered 404",
  );
  assert.equal(gone.calls.length, 1);
});

test("an unreachable Overlook never fails the job and never shows the URL", async () => {
  const down = fake([1, 2, 3].map(() => new Error(`connect ECONNREFUSED ${URL}`)));
  const said = await beat("hourly", null, { env, fetch: down.f, waitMs: 0 });
  assert.equal(down.calls.length, 3);
  assert.ok(said.startsWith("heartbeat not sent: connect ECONNREFUSED"), said);
  assert.ok(!said.includes("k3y"), said);
});

test("a tick names its failed steps and the first error", () => {
  assert.equal(stepFailure([]), null);
  assert.equal(
    stepFailure([{ step: "ship", note: "push rejected" }]),
    "1 step failed (ship): push rejected",
  );
  assert.equal(
    stepFailure([
      { step: "ingest", note: "feed timed out" },
      { step: "ship", note: "push rejected" },
    ]),
    "2 steps failed (ingest, ship): feed timed out",
  );
});

test("tick-ended reports only the endings a tick could not report itself", () => {
  assert.equal(unbeatenEnd({ SERVICE_RESULT: "success", EXIT_STATUS: "0" }), null);
  assert.equal(unbeatenEnd({ SERVICE_RESULT: "exit-code", EXIT_STATUS: "1" }), null);
  assert.equal(unbeatenEnd({}), null);
  assert.match(
    unbeatenEnd({ SERVICE_RESULT: "exit-code", EXIT_STATUS: "75" }) ?? "",
    /lock stayed held/,
  );
  assert.match(unbeatenEnd({ SERVICE_RESULT: "oom-kill", EXIT_STATUS: "KILL" }) ?? "", /memory/);
  assert.equal(
    unbeatenEnd({ SERVICE_RESULT: "timeout", EXIT_STATUS: "TERM" }),
    "stopped by systemd: timeout (TERM)",
  );
});
