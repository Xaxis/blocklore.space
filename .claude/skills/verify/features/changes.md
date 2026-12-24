# Changes

A reader follows every published, corrected or refined claim, newest first, in the page, as Atom or RSS, or a UTC day at a time in the digest.

<!-- covers: page:/changes, page:/changes/page/[n], page:/changes/corrections, page:/changes/since/[moment], api:GET /changes/since, api:GET /changes.xml, api:GET /topics/[slug]/changes.xml, api:GET /rss.xml, page:/digest, page:/digest/[date] -->

## Sub-features

- log: every change event with time, block, the change, the statement, what it said before, the note, the run. 100 to a page (`web/components/ChangesView.tsx`), newest first: `/changes` is the first, `/changes/page/<n>` the older ones, drawn at build (`dynamicParams = false`, so a page past the last, page 1 or a non-number is 404). The header says "page n of N"; the pager at the foot links "Newer" and "Older". One page of every change had grown to 2.5 MB of HTML at 1,373 changes.
- corrections: only `corrected` events; an empty state says none yet. Below them a "Reader reports" block (`#reports`, `ReportLog`) lists every reader report with its outcome, fetched in the browser ([problems](problems.md)).
- atom: up to 200 newest events as Atom entries, `application/atom+xml`. `web/lib/feeds.ts` writes it.
- topic-atom: `/topics/<slug>/changes.xml`, the same writer over the events filed under that topic; a "Follow this topic" rail block on the live topic page (not on `/at/`) links it, and the page's `<link rel="alternate" type="application/atom+xml">` names it. An unknown slug is 404 (`dynamicParams = false`). Reach counts it as `feed` and `feed:topic`.
- since: `/changes/since/<height or YYYY-MM-DD>` lists the events stamped after that block, or after the end of that UTC day (`isAfter`), newest first, with a count, "Every change" and the form again; the moment is parsed by `readAsOf` (refuses secrets, anything not a height or date, and moments past the edition: 404). A "Since a moment" form under the Changes header leads there; without script it asks `/changes/since?moment=`, which 303s to the page. `noindex`.
- api-topic: `/api/v1/changes?topic=<slug>` and MCP `list_changes` `topic`, the same filter; an unknown slug is 404 in the API and a tool error in MCP.
- rss: the newest 100 events as RSS 2.0, `application/rss+xml`, for readers without Atom.
- digest: `/digest` lists each UTC day with events or BIP index changes (block range, counts, topics); `/digest/<date>` shows corrections first (with the old wording struck), new claims grouped by topic, other revisions, BIP index moves and the runs that finished, with links to the day before and after. Compiled by `digestDays` in `core/src/digest.ts`; no stored prose. Unknown days are 404 (`dynamicParams = false`).

## How to reach it

- Nav "Changes"; footer "Changes" and "Corrections"; "Every change" and "Daily digest" on Pulse; "daily digest" in the Changes lede; `<link rel="alternate">` for `/changes.xml` (Atom) and `/rss.xml` (RSS) in every page head.

## How to check it

Static: `pnpm lint`; `pnpm test` (core/test/digest.test.ts).

Runtime:

```sh
curl -s localhost:3721/changes | grep -o 'class="feed-when"' | wc -l
N=$(node -e 'console.log(Math.ceil(require("./web/.generated/bundle.json").events.length/100))'); echo "pages $N"
T=0; for k in $(seq 2 $N); do c=$(curl -s localhost:3721/changes/page/$k | grep -o 'class="feed-when"' | wc -l); T=$((T+c)); done; echo "older pages hold $T"
curl -s localhost:3721/changes/page/2 | grep -oE 'page 2 of [0-9]+|Newer|Older' | sort -u
for k in 1 $((N+1)) x; do curl -s -o /dev/null -w "%{http_code} " localhost:3721/changes/page/$k; done; echo
curl -s localhost:3721/changes/corrections | grep -o 'No corrections yet'
curl -sI localhost:3721/changes.xml | grep -i content-type
curl -s localhost:3721/changes.xml | grep -c '<entry>'
curl -sI localhost:3721/rss.xml | grep -i content-type; curl -s localhost:3721/rss.xml | grep -c '<item>'
curl -s localhost:3721/topics/taproot/changes.xml | grep -c '<entry>'
node -e 'console.log(require("./web/.generated/bundle.json").events.filter(e=>e.topics.includes("taproot")).length)'
curl -s -o /dev/null -w '%{http_code}\n' localhost:3721/topics/no-such-topic/changes.xml
curl -s 'localhost:3721/api/v1/changes?topic=taproot&limit=500' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.topic,j.events.length,j.events.every(e=>e.topics.includes("taproot")))})'
curl -s -o /dev/null -w '%{http_code}\n' 'localhost:3721/api/v1/changes?topic=no-such-topic'
curl -s localhost:3721/topics/taproot | grep -o 'Follow this topic\|/topics/taproot/changes.xml' | sort | uniq -c
H=$(node -e 'const e=require("./web/.generated/bundle.json").events.map(x=>x.at.height).sort((a,b)=>a-b);console.log(e[Math.floor(e.length/2)])')
node -e 'const e=require("./web/.generated/bundle.json").events;console.log(e.filter(x=>x.at.height>+process.argv[1]).length)' $H
curl -s localhost:3721/changes/since/$H | grep -o 'class="feed-when"' | wc -l
curl -s localhost:3721/changes/since/$H | grep -o 'Changes after block [0-9,]*' | head -1
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "localhost:3721/changes/since?moment=$H"
curl -s -o /dev/null -w '%{http_code}\n' localhost:3721/changes/since/99999999
curl -s localhost:3721/changes | grep -o 'Since a moment'
node -e 'console.log(require("./web/.generated/bundle.json").events.length)'
D=$(node -e 'const e=require("./web/.generated/bundle.json").events;console.log(e.map(x=>x.at.time).sort().at(-1).slice(0,10))')
curl -s -o /dev/null -w '%{http_code}\n' localhost:3721/digest/$D; curl -s -o /dev/null -w '%{http_code}\n' localhost:3721/digest/2000-01-01
curl -s localhost:3721/digest/$D | grep -o 'class="digest-lines"' | wc -l
node -e 'const e=require("./web/.generated/bundle.json").events;const d=process.argv[1];console.log(e.filter(x=>x.at.time.startsWith(d)).length)' $D
curl -s localhost:3721/digest/$D | grep -oE '<li><a href="/claims/' | wc -l
```

Proves it when: `/changes` lists 100 changes (fewer only below 100 in all), the older pages hold the rest (100 plus the older pages' sum equals the bundle's event count), page 2 says "page 2 of N" with both "Newer" and "Older" (only "Newer" on the last), `/changes/page/1`, one past the last and `x` are 404, the Atom entry count equals the bundle's event count up to 200, corrections shows its empty state while there are none, the feed type is `application/atom+xml`, and RSS answers `application/rss+xml` with min(events, 100) items. The digest for the newest day answers 200 and 2000-01-01 answers 404; its claim lines (`<li><a href="/claims/`) equal that day's event count from the bundle. The topic feed's entry count equals that topic's event count (up to 200), the API's topic answer names the topic with every event on it, both unknown slugs answer 404, and the taproot page shows "Follow this topic" and the feed link (the link appears twice: the rail and the `<head>` alternate). The since page's item count equals the bundle's count of events after the median height, its title names that block, the no-script form answers 303 to `/changes/since/<H>`, a height past the edition is 404, and Changes shows "Since a moment".

## Gotchas

- The digest groups by UTC date of the event stamp, not the reader's local day.

- `/changes.xml` is static (`force-static`); in dev it reflects the bundle at server start plus reloads.
