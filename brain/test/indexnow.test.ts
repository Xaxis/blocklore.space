import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { announce, CANONICAL, changedPages, INDEXNOW_KEY, requests } from "../src/indexnow.ts";

test("a claim's change sends its page, its topic's and the lists of changes", () => {
  assert.deepEqual(
    changedPages([
      "knowledge/claims/taproot/taproot.key-path-hides-scripts.yaml",
      "knowledge/wire.json",
      "knowledge/security/watches.json",
    ]),
    ["/", "/changes", "/claims/taproot.key-path-hides-scripts", "/topics", "/topics/taproot"],
  );
});

test("topics, debates, run logs and snapshots send their own pages; the wire sends none", () => {
  assert.deepEqual(changedPages(["knowledge/wire.json", "knowledge/bips.json"]), []);
  assert.deepEqual(
    changedPages([
      "knowledge/topics/lightning.yaml",
      "knowledge/debates/op-return-limits.yaml",
      "knowledge/runs/2026/2026-12-31-daily-taproot.yaml",
      "knowledge/snapshots/36.json",
    ]),
    [
      "/",
      "/changes",
      "/debates",
      "/debates/op-return-limits",
      "/log",
      "/log/2026-12-31-daily-taproot",
      "/topics",
      "/topics/lightning",
      "/verify",
    ],
  );
});

test("each request names the canonical host and the key's address, 10,000 pages at most", () => {
  const urls = Array.from({ length: 10_001 }, (_, i) => `${CANONICAL}/claims/x.c${i}`);
  const bodies = requests(urls).map((r) => JSON.parse(r.body));
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].host, "blocklore.space");
  assert.equal(bodies[0].key, INDEXNOW_KEY);
  assert.equal(bodies[0].keyLocation, `https://blocklore.space/${INDEXNOW_KEY}.txt`);
  assert.equal(bodies[0].urlList.length, 10_000);
  assert.deepEqual(bodies[1].urlList, [`${CANONICAL}/claims/x.c10000`]);
});

test("the site serves the key the brain sends", () => {
  const route = readFileSync(
    path.join(import.meta.dirname, `../../web/app/${INDEXNOW_KEY}.txt/route.ts`),
    "utf8",
  );
  assert.match(route, new RegExp(`new Response\\("${INDEXNOW_KEY}"`));
});

test("200 and 202 are taken, anything else is reported with its answer, nothing is no request", async () => {
  const sent: string[] = [];
  const answer = (status: number) =>
    (async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(String(init?.body));
      return new Response(status === 422 ? "url not on host" : "", { status });
    }) as typeof fetch;
  const urls = [`${CANONICAL}/claims/a.b`];
  assert.equal(await announce(urls, answer(202)), "IndexNow took 1 pages");
  assert.equal(await announce(urls, answer(200)), "IndexNow took 1 pages");
  assert.equal(
    await announce(urls, answer(422)),
    "IndexNow refused 1 pages: HTTP 422 url not on host",
  );
  const before = sent.length;
  assert.equal(await announce([], answer(200)), "IndexNow: no page changed");
  assert.equal(sent.length, before);
});
