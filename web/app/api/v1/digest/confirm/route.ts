import { PRODUCTION } from "@/lib/kv";
import { confirmDigest, digestReply, readBody, resultPage } from "@/lib/subscribe";

// Confirms an address from the link in its mail: {"token"} as JSON, or the button's form on
// /digest/email. Opening the link only shows the button, so a mail scanner that follows links
// confirms nothing. Under next dev only, {"today": "YYYY-MM-DD"} backdates the confirmation, so a
// reader can be made due and the whole loop driven locally (.claude/skills/verify/features/
// digest.md); production always uses the clock.

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await readBody(req);
  const t = body?.fields.token;
  const today = PRODUCTION ? undefined : body?.fields.today;
  const now =
    typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today)
      ? new Date(`${today}T12:00:00Z`)
      : new Date();
  const ok = typeof t === "string" && (await confirmDigest(t, now));
  if (body?.form) return resultPage(req, ok ? "confirmed" : "expired");
  return ok
    ? digestReply({ confirmed: true })
    : digestReply({ error: "That link was used or has expired. Ask again at /digest." }, 404);
}
