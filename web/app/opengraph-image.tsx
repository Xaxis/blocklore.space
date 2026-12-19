import { bundle } from "@/lib/data";
import { count, OG_SIZE, ogCard } from "@/lib/ogcard";
import { SITE } from "@/lib/site";

// The card every page without its own shows: what Blocklore is and how much it holds.

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Blocklore: a library of Bitcoin facts that checks itself.";

export default function OpenGraph() {
  const s = bundle.stats;
  return ogCard({
    title: SITE.promise,
    size: 76,
    weight: 600,
    sub: "Every fact shows its source and the exact quote.",
    facts: [
      count(s.claims, "claim"),
      count(s.sources, "source"),
      `block ${bundle.generated.height.toLocaleString("en-US")}`,
    ],
  });
}
