// The loop's log: one JSON line per tick step in var/loop/<day>.jsonl, which the admin reads
// (state.ts) and the weekly review counts (loopreview.ts). The ticks write it, and so does the
// security lab in its own unit when it finishes, so the weekly row shows how the lab it started
// went. A run that is stopped says so too (recordStops).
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

/**
 * Writes a failed line for what was running when the process is told to stop, then exits. systemd
 * sends SIGTERM when a unit passes its time limit: on 2026-11-30 it stopped the weekly tick in its
 * lab step after 4 hours, the step never wrote its line, and the admin showed the tick as fine.
 * `current` names the step and when it began. Returns a function that takes the handlers off.
 */
export function recordStops(
  tick: string,
  current: () => { step: string; since: number },
): () => void {
  const stop = (sig: NodeJS.Signals) => {
    const { step, since } = current();
    const ms = Date.now() - since;
    recordStep(
      tick,
      step,
      false,
      ms,
      `stopped by ${sig} after ${Math.round(ms / 60_000)} min: its unit's time limit, or a stop by hand`,
    );
    process.exit(sig === "SIGINT" ? 130 : 143);
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  return () => {
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  };
}
