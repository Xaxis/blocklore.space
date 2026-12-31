# API and data

A program reads every published claim, topic, change and BIP without a key: JSON under `/api/v1`, a JSON Lines export, and llms.txt for language models.

<!-- covers: api:GET /api/v1, api:GET /api/v1/openapi.json, api:GET /api/v1/claims, api:GET /api/v1/claims/[id], api:GET /api/v1/topics, api:GET /api/v1/topics/[slug], api:GET /api/v1/changes, api:GET /api/v1/bips, api:GET /api/v1/search, api:POST /api/v1/search, api:OPTIONS /api/v1/search, api:GET /exports/claims.jsonl, api:GET /llms.txt, api:GET /llms-full.txt, api:GET /md/claims/[id], api:GET /md/topics/[slug] -->

## Sub-features

- index: `GET /api/v1` lists endpoints, the edition (store height and time, build) and the license note.
- claims: list in brief; one claim's whole record by id; unknown id is a JSON 404. `?at=<moment>` gives it as it stood then ([timemachine](timemachine.md)).
- topics: list with lede and pending counts; one topic with sections (claims in brief) and ladder; an unpublished or unknown slug is a JSON 404. `?at=<moment>` gives it as it stood then.
- changes: events newest first, `since` (a block height, digits only) and `limit` (1 to 500); bad params are 400.
- bips: the index at its commit with a link per BIP at that commit, `cited_by` claim ids, and the change history. One BIP (`/api/v1/bips/<n>`) and the version bits (`/api/v1/signaling`) are in [proposals](proposals.md).
- search: POST `{"q", "limit"}` only (2000 characters at most, strict fields); BM25 from `core/src/search.ts`, with a reader's words for things the claims name otherwise (`SYNONYMS`: block reward, supply cap, 51%, confirmation time, ...), a "what is" question's definitions first and a topic's own `<topic>.what-it-is` first when the question names the topic, and lone letters dropped so "what's" matches nothing extra; the weekly bench (`pnpm brain bench`) measures it; secrets refused with 400 and not echoed; GET is 405 with the reason; OPTIONS is the CORS preflight.
- export: `/exports/claims.jsonl`, one whole claim per line, id order, `application/jsonl`.
- llms: `/llms.txt` (llmstxt.org index of topics and machine access) and `/llms-full.txt` (every claim with sources and quotes, by topic and section).
- Markdown twins (`web/lib/markdown.ts`, routes `web/app/md/claims/[id]` and `web/app/md/topics/[slug]`, force-static, drawn on first request): `/claims/<id>.md` and `/topics/<slug>.md`, or the page's own address with `Accept: text/markdown` (rewrites in `web/next.config.ts`; the Accept one is `beforeFiles`, since on Vercel a prerendered page is a file that wins over a later rewrite, and `tools/deploy.sh` checks it on a topic each deploy). A claim's: the statement as its heading, status, topics (linking their twins), last verification, each source with tier, kind, locator, URL, support and quote, the checks with the command that repeats each, every revision, the edition and the license. A topic's: each section's claims as `/llms-full.txt` lists them (`claimItem`, which that file shares). `text/markdown`, `Link: <page>; rel="canonical"` (search engines index the page, not the twin), `Vary: Accept`; an unknown id is a plain 404. Claim and topic pages name their twin in `<link rel="alternate" type="text/markdown">`; `/llms.txt` says how to reach them.
- docs: `API.md` at `/about/api`, footer "API and data".
- openapi: `GET /api/v1/openapi.json`, OpenAPI 3.1 from `web/lib/openapi.ts` (paths, parameters, bodies, status codes; answers described in words). `node tools/openapi-check.ts`, part of `pnpm lint`, fails when a route under `web/app/api/v1` or a method it exports is missing from it, or it names a route that is gone; the devbox's pull and status routes are listed as `INTERNAL`.
- All answers carry `Access-Control-Allow-Origin: *`; data lives in `web/lib/api.ts`, which the MCP server shares ([mcp](mcp.md)).

## How to reach it

- `curl` the paths below; footer "API and data"; `/about/api`; `/llms.txt` links the rest.

## How to check it

Static: `pnpm lint`; `pnpm test` (core/test/search.test.ts).

Runtime:

```sh
B=http://localhost:3721; H='Content-Type: application/json'
for p in /api/v1 /api/v1/openapi.json /api/v1/claims /api/v1/topics /api/v1/topics/taproot /api/v1/bips "/api/v1/changes?since=0&limit=3" /exports/claims.jsonl /llms.txt /llms-full.txt; do echo "$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "$B$p") $p"; done

Markdown twins: `curl -s $B/claims/taproot.key-path-hides-scripts.md | head -12` starts with `# ` and the statement, then `- Claim:`, `- Status:`, `- Topics: [Taproot](.../topics/taproot.md)`; `curl -sI $B/topics/taproot.md` is 200 `text/markdown` with `link: <https://blocklore.space/topics/taproot>; rel="canonical"`; `curl -s -H 'Accept: text/markdown' $B/claims/taproot.key-path-hides-scripts | head -1` is the same heading, while the plain request still gets HTML; `curl -s -o /dev/null -w '%{http_code}' $B/claims/no.such-claim.md` is 404; `curl -s $B/claims/taproot.key-path-hides-scripts | grep -o '<link rel="alternate" type="text/markdown"[^>]*>'` names the twin.
for p in /api/v1/claims/nope.nope /api/v1/topics/covenants "/api/v1/changes?since=abc"; do echo "$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "$B$p") $p"; done
curl -s $B/api/v1/claims | python3 -I -c "import json,sys; print(len(json.load(sys.stdin)['claims']))"
curl -s $B/exports/claims.jsonl | wc -l
node -e 'console.log(Object.keys(require("./web/.generated/bundle.json").claims).length)'
curl -s -X POST -H "$H" --data-binary '{"q":"taproot key path","limit":3}' $B/api/v1/search | python3 -I -c "import json,sys; print([r['id'] for r in json.load(sys.stdin)['results']])"
for q in "What's lightning?" "How many bitcoin will ever exist?" "51% attack" "Why are fees so high?" "Can I choose which coins my wallet spends?" "When did segwit go live?" "Is the longest chain always the right one?" "What is a channel?"; do curl -s -X POST -H "$H" --data-binary "{\"q\":\"$q\",\"limit\":1}" $B/api/v1/search | python3 -I -c "import json,sys; print([r['id'] for r in json.load(sys.stdin)['results']])"; done
curl -s -o /dev/null -w '%{http_code}\n' "$B/api/v1/search?q=taproot"
curl -s -X POST -H "$H" --data-binary '{"q":"abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"}' -w ' %{http_code}\n' $B/api/v1/search | tail -c 120
curl -sI $B/api/v1/claims | grep -i access-control-allow-origin
curl -s $B/api/v1/openapi.json | python3 -I -c "import json,sys; j=json.load(sys.stdin); print(j['openapi'], len(j['paths']), j['servers'][0]['url'])"
node tools/openapi-check.ts
```

Proves it when: the first loop is all 200 with JSON, `application/jsonl` and `text/plain` types; the second loop is 404, 404 (covenants has no published claims while it waits for review) and 400, all JSON; the claims list, the export line count and the bundle's claim count are equal; search returns lightning.what-it-is, halvings-and-supply.total-under-21-million, proof-of-work.majority-attack-limits, fees-and-mempool.limited-block-space, utxo-model.coin-control, segwit.activation-height, proof-of-work.most-work-chain and lightning.channel (not the definition of channel jamming) first for the eight reader questions, and search returns Taproot key path claims first; GET search is 405; the seed phrase is refused with 400 and the words do not appear in the answer; CORS is `*`. The spec prints `3.1.0 19 <B>` (19 paths, servers set to the site) and `openapi ok: 19 paths match the routes, 4 internal`. A full check against the official OpenAPI 3.1 JSON Schema (`spec.openapis.org/oas/3.1/schema/2022-10-07` and `schema-base`) passed on 11-23 with Python `jsonschema`; ajv reports false errors there, as its `$dynamicRef` support is partial.

## Gotchas

- `/api/v1/claims/[id]` and `/api/v1/topics/[slug]` answer per request (they read `?at=`), from the bundle in memory, with `s-maxage` so the CDN keeps them until the next deploy.
- Never test search with GET and real-looking secrets: the dev server logs the URL. That is the reason search is POST.
- The topics endpoint lists only published topics; held topics show up as `pending_review` once one of their claims publishes.
