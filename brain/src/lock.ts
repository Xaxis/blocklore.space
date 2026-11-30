// The brain's locks (env.ts). Every tick holds the tick lock for its whole run (tools/systemd), so
// git work never overlaps. Work that takes an hour or more runs without it and takes it only to
// publish: a research session's model steps (session.ts), the evaluator's (evaljob.ts), and the
// security lab in its own unit (security/lab.ts), so the hourly tick never waits on them.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { ROOT, TICK_LOCK } from "./env.ts";

/** Runs a brain command under the tick lock, waiting up to an hour for it, as the timers do. */
export function underLock(args: string[]): { code: number; out: string } {
  mkdirSync(path.dirname(TICK_LOCK), { recursive: true });
  const r = spawnSync(
    "flock",
    [
      "-w",
      "3600",
      TICK_LOCK,
      process.execPath,
      "--env-file-if-exists=.env",
      "brain/cli.ts",
      ...args,
    ],
    { cwd: ROOT, encoding: "utf8", timeout: 2 * 3600_000, env: process.env },
  );
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

/** Whether another process holds the lock `file` now. */
export function lockHeld(file: string): boolean {
  mkdirSync(path.dirname(file), { recursive: true });
  return spawnSync("flock", ["-n", "-E", "75", file, "true"], { timeout: 3000 }).status === 75;
}
