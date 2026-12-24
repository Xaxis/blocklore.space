/**
 * Drives the 404 page's suggestions and the punctuation redirect (core/src/address.ts,
 * web/components/NearMiss.tsx, web/proxy.ts) at phone and desk sizes in light and dark, and exits 1
 * on any failure:
 *   - /claims/lightning.chanel and /claims/segwit.activaton-height answer 404 and suggest
 *     lightning.channel and segwit.activation-height first
 *   - /topics/lightnin answers 404 and suggests /topics/lightning first
 *   - a link that took a comma along (/claims/history.argument-bip103-gradual,) lands on the claim
 *   - no page errors
 * With OUT_DIR it keeps a full-page shot of the first 404 at each size and scheme.
 *
 *   node .claude/skills/verify/nearcheck.ts BASE_URL [OUT_DIR]
 */
import { chromium } from "playwright-core";
const base = process.argv[2] as string;
const out = process.argv[3] as string;
const browser = await chromium.launch({ headless: true, args: ["--use-angle=swiftshader", "--disable-gpu-watchdog"] });
let bad = 0;
for (const size of [{ name: "phone", width: 390, height: 844 }, { name: "desk", width: 1280, height: 900 }]) {
  for (const scheme of ["light", "dark"] as const) {
    const ctx = await browser.newContext({ viewport: size, colorScheme: scheme });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    for (const [p, want] of [["/claims/lightning.chanel", "/claims/lightning.channel"], ["/topics/lightnin", "/topics/lightning"], ["/claims/segwit.activaton-height", "/claims/segwit.activation-height"]] as const) {
      const res = await page.goto(base + p, { waitUntil: "load", timeout: 300_000 });
      await page.waitForSelector("#near a", { timeout: 60_000 }).catch(() => {});
      const links = await page.$$eval("#near a", (as) => as.map((a) => a.getAttribute("href")));
      const ok = res?.status() === 404 && links[0] === want;
      if (!ok) bad++;
      console.log(`${ok ? "ok  " : "FAIL"} ${size.name} ${scheme} ${p} -> ${res?.status()} first ${links[0]} (${links.length})`);
      if (out && p === "/claims/lightning.chanel") await page.screenshot({ path: `${out}/near-${size.name}-${scheme}.png`, fullPage: true });
    }
    // A reader who follows a link that took a comma along lands on the claim.
    const r = await page.goto(`${base}/claims/history.argument-bip103-gradual,`, { waitUntil: "load", timeout: 300_000 });
    const landed = new URL(page.url()).pathname;
    const ok2 = r?.status() === 200 && landed === "/claims/history.argument-bip103-gradual";
    if (!ok2) bad++;
    console.log(`${ok2 ? "ok  " : "FAIL"} ${size.name} ${scheme} comma link lands on ${landed} (${r?.status()})`);
    if (errors.length) { bad++; console.log("FAIL page errors:", errors.join(" | ").slice(0, 300)); }
    await ctx.close();
  }
}
await browser.close();
process.exit(bad ? 1 : 0);
