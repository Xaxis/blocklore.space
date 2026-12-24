---
name: verify
description: Verify Blocklore (Next.js site in web/, the knowledge store in knowledge/, the brain CLI in brain/, core library and tools). Has the feature map of where every page, endpoint and command lives, how to launch and health-check the site, and a proven recipe for checking each feature. Use to prove a change in this repo works, to find where a feature lives, or to see what a change could break.
---

# Verify Blocklore

`FM=~/.claude/claude-core/bin/featuremap`

- **Where does a feature live?** Look it up in `features.json` (`id`, `entry`, `reach`,
  `tests`), then read `features/<area>.md` for its recipe.
- **What did my change touch?** `$FM affected` (add `--since <base>` on a branch).
  Every feature it lists is in scope.
- **Keeping it current:** when you add, rename, move or remove a feature, run
  `$FM generate --write`, update the matching `features/<area>.md`, and confirm
  `$FM check` exits 0. Commit this with the feature change. CLI commands, tools and static
  files are listed by hand in `featuremap.config.json`.

## Static checks

| Check | Command | Proves | Baseline |
|---|---|---|---|
| lint | `pnpm lint` | biome, typecheck of core, brain and web, the no-dash style check, and the store compiles with 0 errors | passes, 6s (store warnings about links to unpublished claims are expected) |
| test | `pnpm test` | node:test in core (hashing, Merkle, secrets, claims, gate) and brain (hidden text, quotes, injections, headers, revisions, topics) | passes, 24 tests, 4s |
| build | `~/.claude/claude-core/bin/heavy pnpm build` | bundle compiles and every page prerenders | passes, about 2 to 10 min depending on box load |
| typecheck:core | `cd core && pnpm typecheck` | core types | passes |
| typecheck:brain | `cd brain && pnpm typecheck` | brain types | passes |
| typecheck:web | `cd web && pnpm typecheck` | rebuilds the bundle, runs `next typegen`, then tsc | passes |

Known pre-existing failures: none.

## Launch

The site needs no secrets: it renders `web/.generated/bundle.json`, compiled from `knowledge/`.
Port 3721 is this project's. Run it as a background task (never with a trailing `&`; the guard
hook blocks that):

```sh
pnpm dev > var/dev.log 2>&1      # run_in_background; clears a stale dev cache, compiles the bundle, then next dev --port 3721
```

Ready when: `curl -sf http://localhost:3721/ >/dev/null` succeeds (about 10 to 40 s; the first
page compile is slow).
Needs: `pnpm install` done. After changing `knowledge/`, run `pnpm bundle` and reload; the dev
server picks up the new JSON.

The brain needs `.env` (`CLAUDE_CODE_OAUTH_TOKEN`, the owner's Claude subscription, for `research`; set by `tools/subscription.sh`, never an API key); checks and ingest use public hosts
(mempool.space, blockstream.info, GitHub raw and Atom feeds) and no secret.

## Doctor

```sh
ss -ltnp 'sport = :3721' | grep -q next-server && \
curl -s http://localhost:3721/ | grep -o '<meta name="blocklore-build" content="[^"]*"' && \
node -e 'const b=require("./web/.generated/bundle.json");console.log("bundle:",b.stats.claims,"claims,",b.topics.length,"topics, block",b.generated.height)'
```

Proves it: a `next-server` process holds 3721, the page carries the build marker (`dev` locally, the short
SHA in production), and the bundle line matches `node core/cli.ts validate`'s claim count.

## Drive

- **Pages:** `curl -s localhost:3721<path>` and grep the rendered text the recipe names. For
  anything visual or interactive, `~/.claude/claude-core/bin/heavy node tools/shots.ts <outdir>
  <path>...` (desktop and phone, light and dark; append `!open` to open the first claim) and look
  at the PNGs. The depth dial has its own driver (`heavy node .claude/skills/verify/dial.ts`), and so do the BIP index filter (`bipfilter.ts`), a BIP's page with its API answer and `get_bip` (`bipcheck.ts`, no browser), the version bits on `/proposals`, BIP 9's and 320's pages, `GET /api/v1/signaling` and the `signaling` tool (`signalingcheck.ts`, no browser) and the bar's views at phone widths (`navfit.ts`; run it after any change to `VIEWS` in `web/lib/nav.ts` or the bar CSS). The 3D scene has `scenecheck.ts` (start, one canvas across navigation, hover and click, drag to turn and the return home, wheel zoom limits, every feed event kind, security threats and proof rings with the `?scene=fixture` development fixture, reduced motion, the admin hiding it, pausing off screen on a phone, the no-WebGL drawing, and with an OUT_DIR every view in light and dark at desk and phone sizes; run it against `next dev`). `/mcp` has `mcpcheck.ts` (no browser; the official MCP SDK client plus raw stateless requests). The time machine has `timemachine.ts` (no browser; the `?at=` API, the `/at/` pages, the forms, `/verify` and the MCP tools, against snapshot 1's own hashes). A production mirror has `pnpm mirror:check` and `mirrorcheck.ts` (what it leaves out, never against blocklore.space); [features/mirror.md](features/mirror.md) has the end-to-end run.
- **Accessibility:** after any change to a page's markup or CSS, run
  `~/.claude/claude-core/bin/heavy node tools/axe.ts http://localhost:<port> <path>...` (WCAG A
  and AA, reflow, desk and phone, light and dark, and reflow again at WCAG's 320 CSS pixels)
  against a `next start` build and fix every violation; a page that scrolls sideways is almost
  always a one-column grid whose implicit track grew to a long word: add it to the `:where(...)`
  list at the top of the layout section of `web/app/globals.css`; with no paths it checks home, every topic, a claim and every doc in the sitemap. Run
  it locally or against `https://blocklore.vercel.app`, never `blocklore.space`, where the page
  counter loads. A page that never goes idle (an unread fetch body, a request left open) times out
  here: that is a fault to fix, not a flaky check.
- **Links:** `node tools/links.ts http://localhost:<port>` crawls from the sitemap through every same-site link in the server HTML and exits 1 on any page that does not answer 200, naming who links it. It reads the time machine in full only at the newest sealed edition and checks older editions' pages without following their links, since each edition is a page per claim and topic (3,670 pages in December 2026, a few minutes against production). Run it after a change to what pages link, never against blocklore.space. It cannot see links a client component builds in the browser, such as the live brain feed's: those link a topic only when `useBrainFeed().topics` has its title.
- **Endpoints:** `curl -sI` for status and content type, then the body.
- **CLI:** the command, its stdout and exit code. Never drive `pnpm review approve|reject` (the
  owner's decision) or `research` without a reason (it uses the owner's Claude plan limits).
- **Production:** `tools/deploy.sh --check` proves the live site serves HEAD.

## Evidence

- Record the command and its decisive output: status plus body, the rendered text, the
  exit code, or the file read back.
- Capture both the action and the resulting state; check side effects through a
  second, read-only view (`git show --stat`, `node core/cli.ts validate`).
- If a path is unreachable, name the missing precondition and prove the nearest
  real path. Never report it as verified.

## Cleanup

Stop the dev server task you started (TaskStop, or kill the PID holding 3721 only if this run
started it). Other sessions' servers run on this machine. Keep screenshots in the scratchpad.
