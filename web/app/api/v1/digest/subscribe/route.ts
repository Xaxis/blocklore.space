import { clientIp } from "@/lib/kv";
import { askDigest, digestReply, readBody, resultPage } from "@/lib/subscribe";

// Asks for the weekly digest: {"email"} as JSON, or a form from /digest. A confirmation link goes to
// the address; nothing else is sent before it is confirmed. The answer is the same whether or not
// the address already reads Blocklore. The address arrives in the body only, never in a URL.

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await readBody(req);
  if (!body) return digestReply({ error: 'Send {"email": ...} as JSON or a form.' }, 400);
  const r = await askDigest({ email: body.fields.email, ip: clientIp(req), now: new Date() });
  if (body.form)
    return resultPage(
      req,
      r.ok
        ? "asked"
        : r.status === 400
          ? r.secret
            ? "secret"
            : "invalid"
          : r.status === 429
            ? "limited"
            : "unavailable",
    );
  if (!r.ok)
    return digestReply({ error: r.error, ...(r.secret ? { secret: true } : {}) }, r.status);
  return digestReply({
    asked: true,
    message:
      "If that address takes mail, a link to confirm it is on its way. Nothing else is sent to it before then.",
  });
}
