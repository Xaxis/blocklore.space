import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

// The time machine is kept out of crawls: every claim and topic at every past height is a page
// (snapshots alone link 25 heights, times 1,200 claims), none is indexed, and each costs a render.
// Readers and their assistants still open any of them.
// Each rule ends at a slash or the form's query, so a topic named "attacks" is still crawled.
const TIME_MACHINE = ["/claims/*/at", "/topics/at", "/topics/*/at", "/changes/since"].flatMap(
  (p) => [`${p}/`, `${p}?`],
);

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/api/admin/", "/api/control/", ...TIME_MACHINE],
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
