import { sceneData } from "@/lib/graph";

// The 3D scene's data (lib/graph.ts): every claim as a point, with its topic, status and links.
// Built once per deploy and served from the edge; the scene fetches it with its engine, so no page
// carries it inline.

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(sceneData()), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
