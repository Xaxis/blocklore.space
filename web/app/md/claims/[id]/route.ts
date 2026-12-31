import { getClaim, getWithdrawn } from "@/lib/data";
import { claimMarkdown, markdownReply } from "@/lib/markdown";

// A claim as Markdown, at /claims/<id>.md (next.config.ts rewrites it here). Drawn on its first
// request and kept until the next deploy, like the claim's share card.
export const dynamic = "force-static";
export const dynamicParams = true;

export async function GET(_req: Request, ctx: RouteContext<"/md/claims/[id]">) {
  const { id } = await ctx.params;
  const c = getClaim(id) ?? getWithdrawn(id);
  return markdownReply(c ? claimMarkdown(c) : null, `/claims/${id}`);
}
