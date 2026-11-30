import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const tmp = mkdtempSync(path.join(os.tmpdir(), "blocklore-looplog-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const looplog = path.resolve(import.meta.dirname, "../src/looplog.ts");

test("a run told to stop writes a failed line for the step it was in, then exits", async () => {
  // A stand-in for a tick two minutes into its lab step, as systemd stopped one on 2026-11-30.
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { recordStops } = await import(${JSON.stringify(looplog)});
       recordStops("weekly", () => ({ step: "lab", since: Date.now() - 120_000 }));
       console.log("ready");
       setInterval(() => {}, 1000);`,
    ],
    { env: { ...process.env, BLOCKLORE_LOOP_DIR: tmp }, stdio: ["ignore", "pipe", "inherit"] },
  );
  await new Promise<void>((resolve) =>
    child.stdout.on("data", (d) => String(d).includes("ready") && resolve()),
  );
  const exited = new Promise<number | null>((resolve) =>
    child.once("exit", (code) => resolve(code)),
  );
  child.kill("SIGTERM");
  assert.equal(await exited, 143);

  const files = readdirSync(tmp).filter((f) => f.endsWith(".jsonl"));
  assert.equal(files.length, 1);
  const lines = readFileSync(path.join(tmp, files[0] as string), "utf8")
    .trim()
    .split("\n");
  assert.equal(lines.length, 1);
  const line = JSON.parse(lines[0] as string);
  assert.equal(line.tick, "weekly");
  assert.equal(line.step, "lab");
  assert.equal(line.ok, false);
  assert.ok(line.ms >= 120_000);
  assert.equal(
    line.note,
    "stopped by SIGTERM after 2 min: its unit's time limit, or a stop by hand",
  );
});
