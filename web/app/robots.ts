import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

// The time machine is kept out of crawls: every claim and topic at every past height is a page
// (snapshots alone link 25 heights, times 1,200 claims), none is indexed, and each costs a render.
// Each rule ends at a slash or the form's query, so a topic named "attacks" is still crawled.
const TIME_MACHINE = ["/claims/*/at", "/topics/at", "/topics/*/at", "/changes/since"].flatMap(
  (p) => [`${p}/`, `${p}?`],
);
const PRIVATE = ["/admin", "/api/admin/", "/api/control/"];

// Assistants that fetch a page because a reader asked them to, one page at a time, not to crawl.
// They may open the time machine: "what did Blocklore say at block 900,000" is a reader's question,
// and Claude-User, for one, keeps to robots.txt. A crawler reads only the most specific group that
// names it, so these see only their own.
const ASSISTANTS = [
  "ChatGPT-User",
  "Claude-User",
  "Perplexity-User",
  "MistralAI-User",
  "meta-externalfetcher",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: ASSISTANTS, allow: "/", disallow: PRIVATE },
      { userAgent: "*", allow: "/", disallow: [...PRIVATE, ...TIME_MACHINE] },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
