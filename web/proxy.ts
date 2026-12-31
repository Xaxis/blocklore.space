import { tidyPath } from "@blocklore/core/address";
import { REACH_SKIP_HEADER, reachOf } from "@blocklore/core/reach";
import { type NextFetchEvent, type NextRequest, NextResponse } from "next/server";
import { addReach } from "@/lib/reach";

// Counts machine use of Blocklore (core/src/reach.ts): the API, the export, llms.txt, the feeds and
// the edition proofs. It runs before the cache, so static answers count too, and it only counts:
// every request passes through unchanged, and the count is written after the answer goes out. The
// MCP server counts its own tool calls (app/mcp/route.ts), since only it reads the body.
//
// It also sends a link that took the punctuation after it along ("/claims/<id>,", seen in
// production's 404s) to the address it meant, with a permanent redirect. The matcher's last entry
// picks out only those paths, so no other request runs the proxy for it.

export function proxy(req: NextRequest, event: NextFetchEvent) {
  const tidy = tidyPath(req.nextUrl.pathname);
  if (tidy) {
    const to = req.nextUrl.clone();
    to.pathname = tidy;
    return NextResponse.redirect(to, 308);
  }
  if (req.headers.has(REACH_SKIP_HEADER)) return;
  const site = req.headers.get("sec-fetch-site") === "same-origin";
  const fields = reachOf(req.nextUrl.pathname, req.method, site);
  if (fields.length) event.waitUntil(addReach(fields, new Date().toISOString().slice(0, 10)));
}

export const config = {
  matcher: [
    "/api/v1",
    // Not the brain's own routes: every open page polls /api/v1/brain. Nor a page reading for
    // itself (the reports on a claim page), which says so in a header.
    {
      source: "/api/v1/((?!brain|queue/|reports/).+)",
      missing: [{ type: "header", key: "x-blocklore-page" }],
    },
    "/exports/claims.jsonl",
    "/llms.txt",
    "/llms-full.txt",
    "/rss.xml",
    "/changes.xml",
    "/topics/:slug/changes.xml",
    "/snapshots/:file+",
    "/orangecheck/:path+",
    // Ends in punctuation a link took along (core/src/address.ts), not under /_next. A ")" is
    // written \x29: the matcher's parser counts parentheses even inside [...].
    "/((?!_next/).*(?:[,.;:!\\x29\\]'\"]|%2[279cC]|%5[dD]|%[eE]2%80%9[89cdCD]))",
  ],
};
