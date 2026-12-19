import "server-only";
import { bundle } from "@/lib/data";
import { SITE } from "@/lib/site";

// schema.org descriptions for search engines, from the edition the build serves: the site, so a
// result names it "Blocklore", and the store as a dataset, so dataset search can list it with its
// license and downloads. Rendered by components/JsonLd.tsx.

export function website() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE.name,
    url: SITE.url,
    description: SITE.promise,
  };
}

export function dataset() {
  const s = bundle.stats;
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Blocklore: Bitcoin facts with their sources",
    description: `${SITE.promiseLong} The store holds ${s.claims} claims on ${s.topics} topics from ${s.sources} sources, each with its source, the exact quote and the block it was last checked at. Readable as JSON through a keyless API, as one JSON line per claim, and as signed snapshots sealed in Bitcoin blocks.`,
    url: `${SITE.url}/about/api`,
    sameAs: SITE.repo,
    license: "https://creativecommons.org/licenses/by/4.0/",
    isAccessibleForFree: true,
    creator: { "@type": "Organization", name: SITE.name, url: SITE.url },
    keywords: ["Bitcoin", "BIP", "Lightning Network", ...bundle.topics.map((t) => t.title)],
    temporalCoverage: "2009-01-03/..",
    dateModified: bundle.generated.time,
    version: String(bundle.generated.height),
    distribution: [
      {
        "@type": "DataDownload",
        name: "Every claim, one JSON object per line",
        encodingFormat: "application/jsonl",
        contentUrl: `${SITE.url}/exports/claims.jsonl`,
      },
      {
        "@type": "DataDownload",
        name: "The API's OpenAPI description",
        encodingFormat: "application/json",
        contentUrl: `${SITE.url}/api/v1/openapi.json`,
      },
    ],
  };
}
