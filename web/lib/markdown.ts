import type { BundleClaim, BundleTopic } from "@blocklore/core";
import { checkMeaning, readerCommand } from "@blocklore/core";
import { claimUrl, LICENSE, topicUrl } from "@/lib/api";
import { bundle, getClaim } from "@/lib/data";
import { SITE } from "@/lib/site";

// Markdown twins of the claim and topic pages, for assistants and agents: the same record the page
// shows, without the app around it, in a tenth of the bytes. A page's twin is at its URL plus ".md"
// (next.config.ts rewrites it here) and each page names it in a <link rel="alternate">.

const n = (x: number) => x.toLocaleString("en-US");
const quote = (q: string) => q.replaceAll("\n", " ");

/** One claim's lines in a list: statement, status, URL, and each source with its quote. */
export function claimItem(c: BundleClaim): string[] {
  const out = [
    `- ${c.statement}`,
    `  ${c.status}, ${c.confidence} confidence, ${c.depth} depth. ${claimUrl(c.id)}`,
  ];
  for (const s of c.sources) {
    const where = s.url ? ` <${s.url}>` : "";
    out.push(
      `  - ${s.tier} ${s.title}, ${s.locator}${where}${s.quote ? `: "${quote(s.quote)}"` : ""}`,
    );
  }
  return out;
}

export function claimMarkdown(c: BundleClaim): string {
  const topics = c.topics
    .map((slug) => bundle.topics.find((t) => t.slug === slug))
    .filter((t) => t !== undefined)
    .map((t) => `[${t.title}](${SITE.url}/topics/${t.slug}.md)`);
  const out = [
    `# ${c.statement}`,
    "",
    `- Claim: ${c.id}, ${claimUrl(c.id)}`,
    `- Status: ${c.status}, ${c.confidence} confidence, written for the ${c.depth} depth`,
    ...(topics.length ? [`- Topics: ${topics.join(", ")}`] : []),
    `- Last verified: block ${n(c.last_verified.height)} (${c.last_verified.time.slice(0, 10)}), ${c.last_verified.method}`,
  ];
  if (c.withdrawal)
    out.push(`- Withdrawn at block ${n(c.withdrawal.at.height)}: ${c.withdrawal.note}`);
  if (c.superseded_by) out.push(`- Superseded by: ${claimUrl(c.superseded_by)}`);
  out.push("", "## Sources", "");
  c.sources.forEach((s, i) => {
    const where = s.url ? ` <${s.url}>` : "";
    out.push(
      `${i + 1}. ${s.tier}, ${s.kind}: ${s.title}, ${s.locator}${where} (${s.supports} support)`,
    );
    if (s.quote) out.push(`   > ${quote(s.quote)}`);
  });
  if (c.checks?.length) {
    out.push("", "## Checks anyone can repeat", "");
    for (const k of c.checks) out.push(`- ${checkMeaning(k)}: \`${readerCommand(k)}\``);
  }
  out.push("", "## Revisions", "");
  for (const r of c.revisions)
    out.push(
      `- ${r.rev}. ${r.change}, block ${n(r.at.height)} (${r.at.time.slice(0, 10)})${r.note ? `: ${r.note}` : ""}`,
    );
  out.push(
    "",
    `Edition: block ${n(bundle.generated.height)}, compiled ${bundle.generated.time}. ${LICENSE}`,
    "",
  );
  return out.join("\n");
}

export function topicMarkdown(t: BundleTopic): string {
  const out = [
    `# ${t.title}`,
    "",
    `- Topic: ${topicUrl(t.slug)}`,
    `- Claims: ${t.claimCount}, updated ${t.updated.time.slice(0, 10)}`,
  ];
  if (t.contested) out.push("- Contested: positions are attributed to their proponents and dated");
  if (t.pendingReview)
    out.push(`- ${t.pendingReview} more claims wait for closer checks and are not shown`);
  for (const s of t.sections) {
    out.push("", `## ${s.title}`, "");
    for (const id of s.claims) {
      const c = getClaim(id);
      if (c) out.push(...claimItem(c));
    }
  }
  out.push(
    "",
    `Each claim's own record, with checks and revisions: its URL plus ".md". Edition: block ${n(bundle.generated.height)}. ${LICENSE}`,
    "",
  );
  return out.join("\n");
}

/**
 * A Markdown answer. Its Link header names the HTML page as canonical, so a search engine indexes
 * the page and not its twin.
 */
export function markdownReply(body: string | null, page: string): Response {
  if (body === null)
    return new Response("Nothing is published at that address.\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  return new Response(body, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      Link: `<${SITE.url}${page}>; rel="canonical"`,
      // The page's own address serves this to a client that asks for Markdown.
      Vary: "Accept",
    },
  });
}
