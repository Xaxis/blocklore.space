import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { sendDigest } from "../src/digest.ts";

const realFetch = globalThis.fetch;
const realToken = process.env.QUEUE_PULL_TOKEN;
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realToken === undefined) delete process.env.QUEUE_PULL_TOKEN;
  else process.env.QUEUE_PULL_TOKEN = realToken;
});

function answer(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return calls;
}

const counts = { readers: 3, due: 2, sent: 2, quiet: 0, deferred: 0, failed: 0 };

test("the daily send posts to the site with the brain's token and logs counts only", async () => {
  process.env.QUEUE_PULL_TOKEN = "brain-token";
  const calls = answer({ ...counts, quiet: 1, deferred: 4 });
  const line = await sendDigest();
  assert.equal(calls.length, 1);
  assert.match(calls[0]?.url ?? "", /\/api\/v1\/digest\/send$/);
  assert.equal(calls[0]?.init?.method, "POST");
  const headers = calls[0]?.init?.headers as Record<string, string> | undefined;
  assert.equal(headers?.Authorization, "Bearer brain-token");
  assert.equal(
    line,
    "2 sent of 2 due, 3 readers, 1 with a quiet week, 4 left for tomorrow by the day's cap",
  );
});

test("a refused batch fails the step, and no token skips it", async () => {
  process.env.QUEUE_PULL_TOKEN = "brain-token";
  answer({ ...counts, sent: 0, failed: 2 });
  await assert.rejects(sendDigest(), /Resend refused 2 digest mails; they stay due/);
  answer({ error: "The digest is not available." }, 503);
  await assert.rejects(sendDigest(), /503 The digest is not available/);
  delete process.env.QUEUE_PULL_TOKEN;
  const calls = answer(counts);
  assert.equal(await sendDigest(), "no token");
  assert.equal(calls.length, 0);
});
