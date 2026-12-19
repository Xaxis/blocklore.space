import type { SceneData } from "@/lib/graph";

// What the scene needs before its data arrives: its legend and the brain's topic word. The claims,
// which grow with the store, come from /scene.json with the engine, so a page does not carry them.

export type SceneShell = Omit<SceneData, "claims"> & { contested: boolean };

export function shellOf(d: SceneData): SceneShell {
  return {
    tip: d.tip,
    topics: d.topics,
    snapshots: d.snapshots,
    security: d.security,
    contested: d.claims.some((c) => c.status === "contested"),
  };
}
