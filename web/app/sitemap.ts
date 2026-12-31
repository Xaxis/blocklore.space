import { progressMonths } from "@blocklore/core";
import type { MetadataRoute } from "next";
import { bipNumbers } from "@/lib/bips";
import { boltNumbers } from "@/lib/bolts";
import { allClaims, bundle, digests, progressInput } from "@/lib/data";
import { allDebates, withdrawnDebates } from "@/lib/debates";
import { DOCS } from "@/lib/docs";
import { SITE } from "@/lib/site";

// A page's lastmod is the time it last changed, or none. Claims, topics, debates, runs and digests
// carry their own dates; the lists that change with every edition carry the edition's time. Every
// other page (BIP, BOLT and threat pages, the docs, the months) had the build's time on every
// deploy, several a day, whether it changed or not, which teaches a search engine to ignore the
// field everywhere; it is left out, so the engine judges them by itself.
export default function sitemap(): MetadataRoute.Sitemap {
  const at = bundle.generated.time;
  const page = (path: string, lastModified?: string) => ({
    url: `${SITE.url}${path}`,
    ...(lastModified ? { lastModified } : {}),
  });
  return [
    page("", at),
    page("/topics", at),
    page("/changes", at),
    page("/changes/corrections"),
    page("/log", at),
    page("/pulse", at),
    page("/proposals", at),
    page("/bips", at),
    ...bipNumbers().map((n) => page(`/proposals/${n}`)),
    page("/bolts"),
    ...boltNumbers().map((n) => page(`/bolts/${n}`)),
    page("/debates", at),
    ...allDebates().map((d) => page(`/debates/${d.slug}`, d.updated.time)),
    ...withdrawnDebates().map((d) => page(`/debates/${d.slug}`, d.withdrawn.at.time)),
    page("/digest", at),
    page("/progress", at),
    page("/gaps", at),
    page("/connect"),
    page("/verify", at),
    page("/verify/keys"),
    page("/verify/evaluator", at),
    page("/security", at),
    page("/safety"),
    ...bundle.security.layers.flatMap((l) => l.threats.map((t) => page(`/security/${t.id}`))),
    page("/about"),
    ...Object.keys(DOCS).map((d) => page(`/about/${d}`)),
    ...bundle.topics.map((t) => page(`/topics/${t.slug}`, t.updated.time)),
    ...allClaims().map((c) => page(`/claims/${c.id}`, c.revisions.at(-1)?.at.time)),
    ...bundle.runs.map((r) => page(`/log/${r.id}`, r.finished.time)),
    ...digests().map((d) => page(`/digest/${d.date}`, d.date)),
    ...progressMonths(progressInput()).map((m) => page(`/progress/${m}`)),
  ];
}
