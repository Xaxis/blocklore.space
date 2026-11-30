// The loop's log: one JSON line per tick step in var/loop/<day>.jsonl, which the admin reads
// (state.ts). The ticks write it, and so does the security lab in its own unit when it finishes,
// so the weekly row shows how the lab it started went.
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { VAR } from "./env.ts";

export const LOOP = process.env.BLOCKLORE_LOOP_DIR || path.join(VAR, "loop");

export function recordStep(tick: string, step: string, ok: boolean, ms: number, note = ""): void {
  mkdirSync(LOOP, { recursive: true });
  const at = new Date().toISOString();
  const line = { at, tick, step, ok, ms, note: note.slice(0, 500) };
  appendFileSync(path.join(LOOP, `${at.slice(0, 10)}.jsonl`), `${JSON.stringify(line)}\n`);
  console.log(`[${tick}] ${ok ? "ok  " : "FAIL"} ${step} (${ms} ms)${note ? `: ${note}` : ""}`);
}
