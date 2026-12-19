/**
 * Keeps the schema library out of readers' browsers: no client component a reader loads may reach
 * zod through its value imports, followed through web/ and core/ (re-exports included; type
 * imports vanish at build, and dynamic imports load apart from the page). Core's index re-exports
 * every schema, so a client component takes its words from "@blocklore/core/vocab" and its types
 * with `import type`. The admin's components are the owner's alone and may. Part of `pnpm lint`.
 *
 *   node tools/client-check.ts
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
const WEB = path.join(ROOT, "web");
const OWNER_ONLY = [path.join(WEB, "components", "admin"), path.join(WEB, "app", "admin")];

function resolve(spec: string, from: string): string | "zod" | null {
  if (spec === "zod") return "zod";
  let base: string;
  if (spec === "@blocklore/core") base = path.join(ROOT, "core", "src", "index");
  else if (spec.startsWith("@blocklore/core/"))
    base = path.join(ROOT, "core", "src", spec.slice("@blocklore/core/".length));
  else if (spec.startsWith("@/")) base = path.join(WEB, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const f = base + ext;
    if (existsSync(f) && statSync(f).isFile()) return f;
  }
  return null;
}

/** The modules a file loads at run time: value imports, side-effect imports and re-exports. */
function loads(src: string): string[] {
  const out: string[] = [];
  const re =
    /^(import|export)\s+(type\s+)?(?:(\*(?:\s+as\s+\w+)?|\{[^}]*\}|\w+(?:\s*,\s*\{[^}]*\})?)\s+from\s+)?"([^"]+)"/gm;
  for (const m of src.matchAll(re)) {
    const [, kw, typeOnly, names, spec] = m;
    if (typeOnly || !spec) continue;
    if (kw === "export" && !names) continue;
    const braces = names?.match(/\{([^}]*)\}/)?.[1];
    const onlyBraces = names?.trim().startsWith("{");
    if (onlyBraces && braces !== undefined) {
      const members = braces
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      if (members.length > 0 && members.every((x) => x.startsWith("type "))) continue;
    }
    out.push(spec);
  }
  return out;
}

const memo = new Map<string, string[] | null>();
function pathToZod(file: string, stack: Set<string>): string[] | null {
  const known = memo.get(file);
  if (known !== undefined) return known;
  if (stack.has(file)) return null;
  stack.add(file);
  let found: string[] | null = null;
  for (const spec of loads(readFileSync(file, "utf8"))) {
    const next = resolve(spec, file);
    if (next === "zod") found = [file, "zod"];
    else if (next) {
      const rest = pathToZod(next, stack);
      if (rest) found = [file, ...rest];
    }
    if (found) break;
  }
  stack.delete(file);
  memo.set(file, found);
  return found;
}

const problems: string[] = [];
let checked = 0;
for (const f of readdirSync(WEB, { recursive: true }).map(String)) {
  if (!/\.tsx?$/.test(f) || f.includes("node_modules") || f.startsWith(".next")) continue;
  const file = path.join(WEB, f);
  if (OWNER_ONLY.some((d) => file.startsWith(d + path.sep))) continue;
  const src = readFileSync(file, "utf8");
  if (!src.trimStart().startsWith('"use client"')) continue;
  checked++;
  const chain = pathToZod(file, new Set());
  if (chain)
    problems.push(chain.map((x) => (x === "zod" ? x : path.relative(ROOT, x))).join(" -> "));
}

if (problems.length) {
  for (const p of problems) console.error(`client: ${p}`);
  console.error(
    `client: ${problems.length} client components send zod to readers' browsers; import their words from "@blocklore/core/vocab" and their types with \`import type\``,
  );
  process.exit(1);
}
console.log(`client ok: ${checked} client components, none reaches zod`);
