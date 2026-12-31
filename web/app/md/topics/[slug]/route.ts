import { getTopic } from "@/lib/data";
import { markdownReply, topicMarkdown } from "@/lib/markdown";

// A topic as Markdown, at /topics/<slug>.md (next.config.ts rewrites it here).
export const dynamic = "force-static";
export const dynamicParams = true;

export async function GET(_req: Request, ctx: RouteContext<"/md/topics/[slug]">) {
  const { slug } = await ctx.params;
  const t = getTopic(slug);
  return markdownReply(t ? topicMarkdown(t) : null, `/topics/${slug}`);
}
