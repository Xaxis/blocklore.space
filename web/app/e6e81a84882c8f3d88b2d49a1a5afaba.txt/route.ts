// The IndexNow key (brain/src/indexnow.ts): served at /<key>.txt, it shows a search engine that
// the brain's announcements of changed pages speak for this host. Public by design.
export const dynamic = "force-static";

export function GET() {
  return new Response("e6e81a84882c8f3d88b2d49a1a5afaba", {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
