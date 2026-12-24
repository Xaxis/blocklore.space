import type { Status } from "@blocklore/core";
import { anyClaim } from "@/lib/asof";
import { getTopic } from "@/lib/data";
import { KIND_LABEL, STATUS_LABEL } from "@/lib/labels";
import { count, fit, OG_SIZE, ogCard, type Tone } from "@/lib/ogcard";

// A shared claim's preview: the statement itself, its status and what it rests on. Drawn on the
// first request (a link preview, never a crawl of every claim) and cached until the next deploy.

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "A claim on Blocklore, with its status and its sources.";
// Drawn on the first share and then kept until the next deploy, like the pages; without this every
// scraper's fetch drew the card again in a function.
export const dynamic = "force-static";
export const dynamicParams = true;
export const generateStaticParams = () => [];

const TONE: Record<Status, Tone> = {
  established: "ok",
  contested: "warn",
  speculative: "muted",
  superseded: "muted",
  withdrawn: "bad",
};

export default async function ClaimCard({ params }: { params: Promise<{ id: string }> }) {
  const c = anyClaim((await params).id);
  if (!c) return new Response("Not found", { status: 404 });
  const slug = c.shownIn.find((s) => s.kind === "topic")?.slug ?? c.topics[0];
  const topic = slug ? getTopic(slug)?.title : undefined;
  const status = c.withdrawal ? "withdrawn" : c.status;
  const { text, size: textSize } = fit(c.statement);
  return ogCard({
    // The kind and the topic, or the topic alone where both would run into the name.
    eyebrow:
      topic && KIND_LABEL[c.kind].length + topic.length > 46
        ? topic
        : [KIND_LABEL[c.kind], topic].filter(Boolean).join(" · "),
    title: text,
    size: textSize,
    badge: { label: STATUS_LABEL[status], tone: TONE[status] },
    facts: [
      count(c.sources.length, "source"),
      `checked at block ${c.last_verified.height.toLocaleString("en-US")}`,
    ],
  });
}
