import { digestReply, readBody, resultPage, unsubscribeDigest } from "@/lib/subscribe";

// Ends a reader's digest. Three callers: a mail client's one-click unsubscribe (RFC 8058, a POST
// of "List-Unsubscribe=One-Click" to the URL in the mail's header, token in the query), the button
// on /digest/email (a form with the token), and programs ({"token"} as JSON). Always succeeds: an
// unknown token has nothing left to stop.

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await readBody(req);
  const fromQuery = new URL(req.url).searchParams.get("token");
  const t = fromQuery ?? body?.fields.token;
  if (typeof t === "string") await unsubscribeDigest(t);
  if (body?.fields["List-Unsubscribe"] === "One-Click")
    return new Response("Unsubscribed.\n", {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  if (body?.form) return resultPage(req, "unsubscribed");
  return digestReply({ unsubscribed: true });
}
