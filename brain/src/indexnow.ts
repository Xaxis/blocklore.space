// IndexNow (https://www.indexnow.org): tells the search engines that share it (Bing, Yandex,
// Seznam, Naver) which pages changed, so they read those. On 2026-12-31 neither Googlebot nor
// Bingbot fetched one page in a day, and Bing's index is what ChatGPT's search, Copilot and
// DuckDuckGo read. After each deploy the tick sends the pages the deploy changed; `pnpm brain
// indexnow --all` sends the whole sitemap once. The key is public by design: the site serves it at
// /<key>.txt, which is how an engine knows the sender speaks for the host.
import { execFileSync } from "node:child_process";
import { ROOT, SITE_HEADERS } from "./env.ts";

export const INDEXNOW_KEY = "e6e81a84882c8f3d88b2d49a1a5afaba";
const ENDPOINT = "https://api.indexnow.org/indexnow";
/** The canonical host: the address pages name as canonical, not the vercel.app alias. */
export const CANONICAL = "https://blocklore.space";
/** IndexNow takes at most 10,000 addresses a request. */
const BATCH = 10_000;

/**
 * The public pages that a change to these store files touches, as paths. A claim's page and its
 * topic's (the folder it is filed under), a topic's page, a debate's, a run's log; the lists that
 * show every change come along when anything published changed. Files the site does not show (the
 * wire, the watches) touch no page an engine should read again.
 */
export function changedPages(files: readonly string[]): string[] {
  const out = new Set<string>();
  let published = false;
  for (const f of files) {
    let m = /^knowledge\/claims\/([a-z0-9-]+)\/([a-z0-9.-]+)\.yaml$/.exec(f);
    if (m?.[1] && m[2]) {
      out.add(`/claims/${m[2]}`).add(`/topics/${m[1]}`);
      published = true;
      continue;
    }
    m = /^knowledge\/topics\/([a-z0-9-]+)\.yaml$/.exec(f);
    if (m?.[1]) {
      out.add(`/topics/${m[1]}`);
      published = true;
      continue;
    }
    m = /^knowledge\/debates\/([a-z0-9-]+)\.yaml$/.exec(f);
    if (m?.[1]) {
      out.add(`/debates/${m[1]}`).add("/debates");
      continue;
    }
    m = /^knowledge\/runs\/\d{4}\/([a-z0-9-]+)\.yaml$/.exec(f);
    if (m?.[1]) {
      out.add(`/log/${m[1]}`).add("/log");
      continue;
    }
    if (/^knowledge\/snapshots\//.test(f)) out.add("/verify");
  }
  if (published) for (const p of ["/", "/topics", "/changes"]) out.add(p);
  return [...out].sort();
}

/** The request bodies for these addresses, at most BATCH each. */
export function requests(urls: readonly string[]): { body: string }[] {
  const host = new URL(CANONICAL).host;
  const out: { body: string }[] = [];
  for (let i = 0; i < urls.length; i += BATCH)
    out.push({
      body: JSON.stringify({
        host,
        key: INDEXNOW_KEY,
        keyLocation: `${CANONICAL}/${INDEXNOW_KEY}.txt`,
        urlList: urls.slice(i, i + BATCH),
      }),
    });
  return out;
}

/** Sends the addresses; says what the endpoint answered. 200 and 202 both mean taken. */
export async function announce(urls: readonly string[], send = fetch): Promise<string> {
  if (!urls.length) return "IndexNow: no page changed";
  for (const { body } of requests(urls)) {
    const res = await send(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    // Read the body either way, or the connection stays open for it.
    const text = (await res.text()).slice(0, 200);
    if (res.status !== 200 && res.status !== 202)
      return `IndexNow refused ${urls.length} pages: HTTP ${res.status} ${text}`.trim();
  }
  return `IndexNow took ${urls.length} pages`;
}

/**
 * After a deploy: the pages that changed between the build that was live and the one now live,
 * sent. Never throws, so a search engine's outage cannot fail a deploy that went live.
 */
export async function announceDeploy(live: string, head: string): Promise<string> {
  try {
    const files = execFileSync(
      "git",
      ["diff", "--name-only", `${live}..${head}`, "--", "knowledge"],
      {
        cwd: ROOT,
        encoding: "utf8",
      },
    )
      .split("\n")
      .filter(Boolean);
    return await announce(changedPages(files).map((p) => `${CANONICAL}${p}`));
  } catch (err) {
    return `IndexNow not sent: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`;
  }
}

/** `pnpm brain indexnow --all`: every address in the live sitemap, once. */
export async function announceSitemap(): Promise<string> {
  const res = await fetch(`${CANONICAL}/sitemap.xml`, {
    headers: SITE_HEADERS,
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) return `the sitemap answered HTTP ${res.status}; nothing sent`;
  const urls = [...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].flatMap((m) =>
    m[1]?.startsWith(`${CANONICAL}/`) || m[1] === CANONICAL ? [m[1]] : [],
  );
  return announce(urls);
}
