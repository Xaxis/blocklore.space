# About

A reader learns how Blocklore works, what it never does, how its bot behaves, and reads the rule documents as they were at this build.

<!-- covers: page:/about, page:/about/[doc] -->

## Sub-features

- about: claims-not-pages, the six-step pipeline, what research works on next (`#next`: reports, reader questions, then the gap map, and the bookkeeping the brain does itself), what only the owner does (`#owner`), how to check, facts and values, never-dos, `#bot` (the User-Agent's info URL), links to every rule document.
- docs: `/about/editorial|claims|sources|security|architecture` render the root `.md` files with GFM; links between docs stay on the site, other relative links go to the repo on GitHub; raw HTML is skipped. Every heading from the second to the fourth level carries GitHub's anchor, numbered for repeats by one counter across levels, so a section link written for the repository works here too (`/about/security#t5-readers`, which `/privacy` redirects to); "On this page" lists the second level.

## How to reach it

- Nav "About"; footer "How Blocklore works", "Editorial rules", "Sources"; the home page's "How a sentence gets here"; the bot's User-Agent `+https://blocklore.space/about#bot`.

## How to check it

Static: `pnpm lint`.

Runtime:

```sh
curl -s localhost:3721/about | grep -oE 'id="(bot|next|owner)"|BlockloreBot/0.1'
for d in editorial claims sources security architecture; do echo "$d $(curl -s -o /dev/null -w '%{http_code}' localhost:3721/about/$d)"; done
curl -s localhost:3721/about/editorial | grep -o 'href="/about/[a-z]*' | sort -u
curl -s localhost:3721/about/security | grep -oE '<h[2-4] id="[^"]*"' | grep -c 'h3 id='
curl -s localhost:3721/about/security | grep -o 'id="t5-readers"'
```

Proves it when: the bot, next and owner sections exist, all five docs answer 200, doc-to-doc links point at `/about/...` not GitHub, the security doc's 11 third-level headings each carry an id, and `t5-readers` is one of them.

## Gotchas

- Docs are read from `..` relative to `web/` at build; `outputFileTracingIncludes` in `web/next.config.ts` ships them. A new doc needs an entry in `web/lib/docs.ts`.
