// The brain's heartbeats to the owner's Overlook (overlook.technology, its docs/sources.md,
// "Heartbeats"). Each job on a timer calls its own ping URL when it ends, saying it ran or why it
// failed, so Overlook alerts when the calls stop or one says the job failed. A checkout without the
// URL in its environment (a fresh clone, a test) beats nothing.
//
// The URLs are secrets in .env (OVERLOOK_BEAT_HOURLY, _DAILY, _WEEKLY and _LAB): anyone holding one
// could fake that job's health. They never reach a model's environment (agent.ts passes PATH, HOME,
// LANG and the subscription token only), and nothing here prints one.
import { detectSecrets } from "@blocklore/core";
import { USER_AGENT } from "./env.ts";

/** Overlook keeps the first 200 characters of a failure's message, on one line. */
export const BEAT_MESSAGE_MAX = 200;
const NOT_SENT = "heartbeat not sent";

/** The job's ping URL from the environment, or null when it has none. */
export function beatUrl(
  job: string,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const v = env[`OVERLOOK_BEAT_${job.toUpperCase()}`]?.trim();
  return v?.startsWith("https://") ? v.replace(/\/+$/, "") : null;
}

/** Environment variables whose values are this box's secrets, cut out of anything sent. */
const SECRET_NAME = /TOKEN|KEY|SECRET|COOKIE|PASSWORD|OVERLOOK_BEAT/;
export const WITHHELD =
  "its error was withheld: it looked like it held a secret (the loop log has it)";

/**
 * A failure's message as Overlook keeps it: one line of at most 200 characters, every secret this
 * box holds cut out, and withheld whole when it still looks like it holds one (detectSecrets).
 */
export function beatMessage(
  text: string,
  env: Record<string, string | undefined> = process.env,
): string {
  let one = text.replace(/\s+/g, " ").trim();
  for (const [k, v] of Object.entries(env))
    if (v && v.trim().length >= 8 && SECRET_NAME.test(k))
      one = one.split(v.trim()).join("(secret)");
  if (detectSecrets(one).length) return WITHHELD;
  return one.length <= BEAT_MESSAGE_MAX ? one : `${one.slice(0, BEAT_MESSAGE_MAX - 3)}...`;
}

/**
 * One beat: the job ran (failure null), or it failed and why. Three tries of 10 seconds, and it
 * never throws, so a job never fails because its heartbeat did. Says what happened, never the URL.
 */
export async function beat(
  job: string,
  failure: string | null,
  opts: {
    env?: Record<string, string | undefined>;
    tries?: number;
    waitMs?: number;
    fetch?: typeof fetch;
  } = {},
): Promise<string> {
  const url = beatUrl(job, opts.env);
  if (!url) return "no heartbeat configured";
  const tries = opts.tries ?? 3;
  let last = "";
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, opts.waitMs ?? 2000));
    try {
      const res = await (opts.fetch ?? fetch)(failure === null ? url : `${url}/fail`, {
        method: "POST",
        headers: { "content-type": "text/plain; charset=utf-8", "user-agent": USER_AGENT },
        body: failure === null ? "" : beatMessage(failure, opts.env),
        signal: AbortSignal.timeout(10_000),
      });
      await res.body?.cancel();
      if (res.ok) return failure === null ? "beat" : "beat, failed";
      last = `Overlook answered ${res.status}`;
      // A 404 is a deleted or mistyped heartbeat: asking again cannot help.
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      const err = e as Error;
      last =
        err.name === "TimeoutError"
          ? "timed out"
          : String(err.message).split(url).join("the ping URL");
    }
  }
  return `${NOT_SENT}: ${last}`;
}

/** beat(), saying in the unit's journal when it could not reach Overlook. */
export async function heartbeat(job: string, failure: string | null): Promise<void> {
  const said = await beat(job, failure);
  if (said.startsWith(NOT_SENT)) console.error(`${job}: ${said}`);
}
