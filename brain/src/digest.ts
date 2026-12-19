// The weekly email digest's daily send. The site holds the readers and sends the mail
// (web/lib/subscribe.ts); the brain only says when, once a day after the daily ship has deployed
// the day's store. Its log line is counts, never an address.
import { siteCall } from "./site.ts";

export interface DigestSent {
  readers: number;
  due: number;
  sent: number;
  quiet: number;
  deferred: number;
  failed: number;
}

export function digestLine(r: DigestSent): string {
  const parts = [
    `${r.sent} sent of ${r.due} due`,
    `${r.readers} ${r.readers === 1 ? "reader" : "readers"}`,
    r.quiet ? `${r.quiet} with a quiet week` : "",
    r.deferred ? `${r.deferred} left for tomorrow by the day's cap` : "",
  ].filter(Boolean);
  return parts.join(", ");
}

/** Asks the site to mail every reader whose week is over. A refused batch fails the step. */
export async function sendDigest(): Promise<string> {
  if (!process.env.QUEUE_PULL_TOKEN) return "no token";
  const r = (await siteCall("POST", "/api/v1/digest/send")) as DigestSent;
  if (r.failed > 0)
    throw new Error(`Resend refused ${r.failed} digest mails; they stay due (${digestLine(r)})`);
  return digestLine(r);
}
