import { bundle, GROUPS, getTopic, topicClaims } from "@/lib/data";
import { count, OG_SIZE, ogCard } from "@/lib/ogcard";

// A shared topic's preview: its title, how many claims it holds and from how many sources. Drawn
// on the first request and cached until the next deploy.

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "A topic on Blocklore: its claims, each with its sources.";
// Drawn on the first share and then kept until the next deploy, like the pages; without this every
// scraper's fetch drew the card again in a function.
export const dynamic = "force-static";
export const dynamicParams = true;
export const generateStaticParams = () => [];

export default async function TopicCard({ params }: { params: Promise<{ slug: string }> }) {
  const t = getTopic((await params).slug);
  if (!t) return new Response("Not found", { status: 404 });
  const claims = topicClaims(t);
  const sources = new Set(claims.flatMap((c) => c.sources.map((s) => s.url ?? `${c.id}:chain`)));
  const contested = claims.filter((c) => c.status === "contested").length;
  const group = GROUPS.find((g) => g.id === t.group)?.label;
  return ogCard({
    eyebrow: ["Topic", group].filter(Boolean).join(" · "),
    title: t.title,
    size: t.title.length <= 28 ? 80 : 68,
    weight: 600,
    sub: `${count(claims.length, "claim")} from ${count(sources.size, "source")}`,
    facts: [
      count(claims.filter((c) => c.status === "established").length, "established", "established"),
      ...(contested ? [count(contested, "contested", "contested")] : []),
      `block ${bundle.generated.height.toLocaleString("en-US")}`,
    ],
  });
}
