import { brainAuthorized } from "@/lib/kv";
import { digestReply, sendDigests } from "@/lib/subscribe";

// The brain's daily call (bearer QUEUE_PULL_TOKEN): mails every reader whose week is over, up to
// the day's cap, and says how many were due, sent, quiet, deferred and failed. Never an address.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!brainAuthorized(req)) return digestReply({ error: "Not authorized." }, 401);
  const r = await sendDigests(new Date());
  if (!r) return digestReply({ error: "The digest is not available." }, 503);
  return digestReply(r);
}
