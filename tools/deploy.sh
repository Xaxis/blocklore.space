#!/usr/bin/env bash
# Deploys blocklore.space to production on Vercel (project "blocklore", team xaxis-projects) and
# proves the live URL serves this commit. From phosphoros.space tools/deploy.sh.
#
#   tools/deploy.sh               deploy HEAD, then check it
#   tools/deploy.sh --check       only check that the live URL serves HEAD
#   tools/deploy.sh --check SHA   only check that the live URL serves SHA
#
# What goes up is the committed tree at HEAD (git archive), never the working tree, so the build
# marker names exactly what went live and nothing untracked, like .env, is uploaded. Vercel builds
# it: pnpm installs the workspace from the root lockfile and builds web/, the project's root
# directory, compiling knowledge/ with core/ first. The project, its settings and its domains
# (blocklore.space, www redirecting to it) are set here, so they live in the repo.
#
# A deploy counts only when a production domain proves it:
#   - / answers 200 with the security headers and this commit's build marker;
#   - its share card, icons, stylesheet, manifest, robots, sitemap and Atom feed answer with their
#     types, and a topic answers Markdown at its .md address and when asked for text/markdown;
#   - the sitemap's pages answer 200 on one domain (both serve the same deployment): every page
#     when code changed since the build that was live, or the store changed only, each kind of
#     page and the pages the change touched (Vercel's build has already rendered every page, and a
#     page that throws stops it); a missing page is a 404.
# A custom domain whose DNS does not point at Vercel yet is skipped with the records it needs; the
# project's vercel.app domain is always checked.
#
# Needs VERCEL_TOKEN, from the environment or from .env (tools/lib/vercel.sh keeps it off every
# command line and log).
set -euo pipefail

# Every request this script makes says it is a check, so the site's reach counts (core/src/reach.ts)
# never count a deploy as use.
curl() { command curl -H 'X-Blocklore-Check: 1' "$@"; }

team="xaxis-projects"
project="blocklore"
apex="blocklore.space"

check_only=0
want=""
case "${1:-}" in
"") ;;
--check)
  check_only=1
  want="${2:-}"
  ;;
*)
  echo "usage: tools/deploy.sh [--check [SHA]]" >&2
  exit 2
  ;;
esac

root="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
sha="$(git -C "$root" rev-parse --short=7 "${want:-HEAD}^{commit}")" || {
  echo "deploy: $want is not a commit here" >&2
  exit 2
}

fail() {
  echo "deploy FAILED: $*" >&2
  exit 1
}

# shellcheck source=tools/lib/vercel.sh
. "$root/tools/lib/vercel.sh"
work="$(mktemp -d "${TMPDIR:-/tmp}/blocklore-site.XXXXXX")"
trap 'rm -rf "$work"' EXIT
bl_vercel_auth "$root" "$work" || fail "no token"
api() { bl_api "$@"; }
body() { bl_body "$@"; }
status() { bl_status "$@"; }

# --- the project and its domains ----------------------------------------------------------------
settings='{"framework":"nextjs","rootDirectory":"web","sourceFilesOutsideRootDirectory":true,"nodeVersion":"24.x","buildCommand":null,"installCommand":null,"outputDirectory":null}'
res="$(api GET "/v9/projects/$project?slug=$team")"
if [[ "$(status "$res")" == 404 && $check_only == 0 ]]; then
  res="$(api POST "/v11/projects?slug=$team" "{\"name\":\"$project\",\"framework\":\"nextjs\"}")"
  [[ "$(status "$res")" == 200 ]] || fail "could not create project $project: $(body "$res" | head -c 400)"
  echo "created project $project"
  res="$(api GET "/v9/projects/$project?slug=$team")"
fi
[[ "$(status "$res")" == 200 ]] || fail "project $project: $(status "$res") $(body "$res" | head -c 300)"
project_id="$(body "$res" | jq -er .id)"
org_id="$(body "$res" | jq -er .accountId)"

if [[ $check_only == 0 ]]; then
  res="$(api PATCH "/v9/projects/$project_id?slug=$team" "$settings")"
  [[ "$(status "$res")" == 200 ]] || fail "could not apply project settings: $(body "$res" | head -c 400)"
  have="$(body "$(api GET "/v9/projects/$project_id/domains?slug=$team")" | jq -r '.domains[].name')"
  add_domain() { # add_domain JSON NAME
    grep -qxF "$2" <<<"$have" && return 0
    local r
    r="$(api POST "/v10/projects/$project_id/domains?slug=$team" "$1")"
    [[ "$(status "$r")" == 200 ]] || fail "could not add $2: $(body "$r" | head -c 400)"
    echo "added domain $2"
  }
  add_domain "{\"name\":\"$apex\"}" "$apex"
  add_domain "{\"name\":\"www.$apex\",\"redirect\":\"$apex\",\"redirectStatusCode\":308}" "www.$apex"
fi

# --- deploy -----------------------------------------------------------------------------------
# The build that was live before this one, read off the site, says how much of it to sweep after.
prev=""
if [[ $check_only == 0 ]]; then
  prev="$(curl -sS --max-time 20 "https://$apex/" 2>/dev/null | grep -oE 'name="blocklore-build" content="[0-9a-f]{7}"' | sed -nE '1s/.*content="([0-9a-f]+)"/\1/p' || true)"
fi
if [[ $check_only == 0 ]]; then
  if [[ -n "$(git -C "$root" status --porcelain -- web core knowledge package.json pnpm-lock.yaml pnpm-workspace.yaml EDITORIAL.md CLAIMS.md SOURCES.md SECURITY.md ARCHITECTURE.md)" ]]; then
    echo "note: uncommitted changes are not deployed; HEAD ($sha) is"
  fi
  mkdir "$work/src"
  git -C "$root" archive --format=tar HEAD | tar -x -C "$work/src"
  mkdir "$work/src/.vercel"
  printf '{"projectId":"%s","orgId":"%s"}\n' "$project_id" "$org_id" >"$work/src/.vercel/project.json"

  # The build compiles knowledge/ first and stops at any error. Checking HEAD's store here names
  # the file in seconds, where a Vercel build said only "pnpm run build exited with 1" (2026-12-30
  # to 31: 41 hourly deploys failed on one claim file before anyone read the build log).
  if ! BLOCKLORE_KNOWLEDGE="$work/src/knowledge" node "$root/core/cli.ts" validate >"$work/validate.log" 2>&1; then
    grep -E '^error' "$work/validate.log" | head -n 5 >&2
    fail "knowledge/ does not validate, so the build would refuse it: $(grep -m 1 -E '^error' "$work/validate.log" | sed -E 's/^error +//')"
  fi

  bl_vercel_cli
  echo "deploying $sha to $project (production) ..."
  if ! "${bl_vercel[@]}" deploy --prod --yes --global-config "$work/vercel" --cwd "$work/src" \
    --build-env "BLOCKLORE_BUILD=$sha" --meta "commit=$sha" >"$work/deploy.log" 2>&1; then
    tail -n 40 "$work/deploy.log" >&2
    fail "vercel deploy"
  fi
  deployment="$(grep -oE 'https://[a-zA-Z0-9.-]+\.vercel\.app' "$work/deploy.log" | sed -n 1p || true)"
  echo "deployed: ${deployment:-unknown}"
fi

# --- prove it ---------------------------------------------------------------------------------
listing="$(bl_production_domains "$project_id" "$team")" || fail "no domain listing"
mapfile -t domains <<<"$listing"
[[ -n "${domains[0]:-}" ]] || fail "the project has no production domain"

dns_todo=()
live=()
for domain in "${domains[@]}"; do
  if [[ "$domain" == *.vercel.app ]]; then
    live+=("$domain")
    continue
  fi
  cfg="$(body "$(api GET "/v6/domains/$domain/config?slug=$team")")"
  if [[ "$(jq -r '.misconfigured' <<<"$cfg")" == "false" ]]; then
    live+=("$domain")
  else
    dns_todo+=("$domain")
  fi
done
[[ -n "${live[0]:-}" ]] || fail "no production domain is reachable yet"
checks=0

expect_asset() { # expect_asset URL CONTENT-TYPE-PREFIX
  local h
  h="$(curl -sS --max-time 20 -D - -o /dev/null "$1")"
  grep -qE '^HTTP/[0-9.]+ 200' <<<"$h" || fail "$1: $(head -n 1 <<<"$h")"
  grep -qi "^content-type: $2" <<<"$h" || fail "$1: content-type is not $2"
  grep -qi '^x-content-type-options: nosniff' <<<"$h" || fail "$1: no X-Content-Type-Options"
  echo "  ok  $1 (200, $2)"
  checks=$((checks + 1))
}

for domain in "${live[@]}"; do
  url="https://$domain"
  echo "checking $url"
  marker="<meta name=\"blocklore-build\" content=\"$sha\"/>"
  for _ in $(seq 1 24); do
    curl -sS --max-time 20 -D "$work/page.headers" -o "$work/page.html" "$url/" || true
    grep -qF "$marker" "$work/page.html" 2>/dev/null && break
    sleep 5
  done
  grep -qE '^HTTP/[0-9.]+ 200' "$work/page.headers" || fail "$url/: $(head -n 1 "$work/page.headers")"
  grep -qF "$marker" "$work/page.html" ||
    fail "$url/ does not serve $sha (it has: $(grep -oE 'blocklore-build" content="[^"]*"' "$work/page.html" || echo 'no marker'))"
  grep -qi '^x-content-type-options: nosniff' "$work/page.headers" || fail "$url/: no X-Content-Type-Options"
  grep -qi '^referrer-policy: strict-origin-when-cross-origin' "$work/page.headers" || fail "$url/: wrong Referrer-Policy"
  grep -qi '^x-frame-options: DENY' "$work/page.headers" || fail "$url/: no X-Frame-Options DENY"
  grep -qi '^content-security-policy: ' "$work/page.headers" || fail "$url/: no Content-Security-Policy"
  echo "  ok  $url/ (200, build $sha, nosniff, referrer-policy, frame DENY, CSP)"
  checks=$((checks + 1))

  og="$(grep -oE '<meta property="og:image" content="[^"]+"' "$work/page.html" | sed -nE '1s/.*content="([^"]+)"/\1/p' | sed 's/&amp;/\&/g' || true)"
  [[ "$og" == "https://$apex/"* ]] || fail "og:image is not on https://$apex: ${og:-missing}"
  expect_asset "$url${og#"https://$apex"}" "image/png"
  css="$(grep -oE 'href="/_next/static/[^"]+\.css"' "$work/page.html" | sed -nE '1s/href="([^"]+)"/\1/p' || true)"
  [[ -n "$css" ]] || fail "no stylesheet linked from $url/"
  expect_asset "$url$css" "text/css"
  expect_asset "$url/icon.svg" "image/svg+xml"
  expect_asset "$url/favicon.ico" "image/"
  touch_icon="$(grep -oE '<link rel="apple-touch-icon" href="[^"]+"' "$work/page.html" | sed -nE '1s/.*href="([^"]+)"/\1/p' | sed 's/&amp;/\&/g' || true)"
  [[ -n "$touch_icon" ]] || fail "$url/ names no apple-touch-icon"
  expect_asset "$url$touch_icon" "image/png"
  expect_asset "$url/manifest.webmanifest" "application/manifest+json"
  expect_asset "$url/robots.txt" "text/plain"
  expect_asset "$url/sitemap.xml" "application/xml"
  expect_asset "$url/changes.xml" "application/atom+xml"
  expect_asset "$url/rss.xml" "application/rss+xml"

  # The MCP server answers initialize as this build.
  mcp="$(curl -sS --max-time 20 -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
    --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"deploy","version":"1"}}}' \
    "$url/mcp")"
  [[ "$(jq -r '.result.serverInfo.name + " " + .result.serverInfo.version' <<<"$mcp")" == "blocklore $sha" ]] ||
    fail "$url/mcp did not initialize as build $sha: ${mcp:0:200}"
  echo "  ok  $url/mcp (initialize, build $sha)"
  checks=$((checks + 1))

  # Markdown for agents: a topic's .md address, and its page asked for text/markdown, both answer
  # Markdown. On 2026-12-31 the second answered HTML on Vercel only, where a prerendered page is a
  # file that wins over a later rewrite (web/next.config.ts); `next start` did not show it.
  topic="$(curl -sS --max-time 20 "$url/llms.txt" | grep -oE "https://$apex/topics/[a-z0-9-]+\.md" | sed -nE "1s#https://$apex(.*)\.md#\1#p" || true)"
  [[ -n "$topic" ]] || fail "$url/llms.txt links no topic's Markdown"
  expect_asset "$url$topic.md" "text/markdown"
  type="$(curl -sS --max-time 20 -H 'Accept: text/markdown' -o /dev/null -w '%{content_type}' "$url$topic")"
  [[ "$type" == text/markdown* ]] || fail "$url$topic asked for text/markdown answered ${type:-nothing}"
  echo "  ok  $url$topic with Accept: text/markdown ($type)"
  checks=$((checks + 1))

  # The newest snapshot and its proof come back byte for byte; a proof verifies only exact bytes.
  snap="$(git -C "$root" ls-tree --name-only "$sha" knowledge/snapshots/ | sed -nE 's#.*/([0-9]+)\.json$#\1#p' | sort -n | tail -n 1)"
  if [[ -n "$snap" ]]; then
    for f in "$snap.json" "$snap.json.ots"; do
      want_sum="$(git -C "$root" show "$sha:knowledge/snapshots/$f" | sha256sum | cut -d' ' -f1)"
      got_sum="$(curl -sS --max-time 20 "$url/snapshots/$f" | sha256sum | cut -d' ' -f1)"
      [[ "$got_sum" == "$want_sum" ]] || fail "$url/snapshots/$f is not the committed file"
    done
    echo "  ok  $url/snapshots/$snap.json and its proof (byte for byte)"
    checks=$((checks + 1))
  fi

  # The sitemap's pages answer 200, 8 at a time, on the first domain only: both domains serve one
  # deployment, and the checks above prove each domain serves it. Every page sent 4,800 requests a
  # deploy, 9,640 of the site's 44,172 on 2026-12-31 (as curl/8.5.0), most of them for a store
  # change that cannot break a page the build had already rendered. So every page when code
  # changed since the build that was live (or that is unknown); else one page of each kind (its
  # first path segment and depth) and the pages the changed store files are shown on. Each answer
  # is written down, so a page that never answered is caught as surely as one that answered wrong.
  if [[ -z "${swept:-}" ]]; then
    swept=1
    curl -sS --max-time 20 "$url/sitemap.xml" | grep -oE "<loc>[^<]+</loc>" | sed -E "s#<loc>https://$apex([^<]*)</loc>#\1#" | sed -E 's#^$#/#' >"$work/sitemap"
    listed="$(wc -l <"$work/sitemap")"
    [[ "$listed" -gt 0 ]] || fail "$url/sitemap.xml lists no pages"
    scope="every page"
    if [[ -n "$prev" ]] && git -C "$root" cat-file -e "$prev^{commit}" 2>/dev/null &&
      [[ -z "$(git -C "$root" diff --name-only "$prev" "$sha" -- . ':!knowledge')" ]]; then
      git -C "$root" diff --name-only "$prev" "$sha" -- knowledge | sed -nE \
        -e 's#^knowledge/claims/([a-z0-9-]+)/([a-z0-9.-]+)\.yaml$#/claims/\2\n/topics/\1#p' \
        -e 's#^knowledge/topics/([a-z0-9-]+)\.yaml$#/topics/\1#p' \
        -e 's#^knowledge/debates/([a-z0-9-]+)\.yaml$#/debates/\1#p' \
        -e 's#^knowledge/runs/[0-9]+/([a-z0-9-]+)\.yaml$#/log/\1#p' >"$work/touched"
      { awk -F/ '!seen[$2 FS NF]++' "$work/sitemap"; grep -Fxf "$work/touched" "$work/sitemap" || true; } | sort -u >"$work/paths"
      scope="each kind of page and those the store change since $prev touched"
    else
      cp "$work/sitemap" "$work/paths"
    fi
    pages="$(wc -l <"$work/paths")"
    xargs -P 8 -I{} sh -c \
      'echo "$(curl -sS --max-time 20 -H "X-Blocklore-Check: 1" -o /dev/null -w "%{http_code}" "$1" 2>/dev/null) $1"' \
      _ "$url{}" <"$work/paths" >"$work/codes"
    answered="$(wc -l <"$work/codes")"
    [[ "$answered" == "$pages" ]] || fail "only $answered of the $pages pages were asked"
    bad="$(grep -v '^200 ' "$work/codes" | sort | head -n 1 || true)"
    [[ -z "$bad" ]] || fail "${bad#* } returned ${bad%% *} ($(grep -vc '^200 ' "$work/codes") pages in all)"
    echo "  ok  $pages of the $listed pages in the sitemap answer 200 ($scope)"
    checks=$((checks + 1))
  fi

  code="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' "$url/no-such-page")"
  [[ "$code" == 404 ]] || fail "$url/no-such-page returned $code, not 404"
  echo "  ok  $url/no-such-page (404)"
  checks=$((checks + 1))
done

dns_ok() { [[ "$(body "$(api GET "/v6/domains/$1/config?slug=$team")" | jq -r .misconfigured)" == "false" ]]; }
if dns_ok "www.$apex"; then
  code="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code} %{redirect_url}' "https://www.$apex/" || true)"
  [[ "$code" == "308 https://$apex/" ]] || fail "https://www.$apex/ answers '$code', not a 308 to https://$apex/"
  echo "  ok  https://www.$apex/ (308 to https://$apex/)"
  checks=$((checks + 1))
else
  dns_todo+=("www.$apex")
fi

echo "site ok: $sha is live at ${live[*]/#/https://} ($checks checks passed)"
for domain in "${dns_todo[@]}"; do
  cfg="$(body "$(api GET "/v6/domains/$domain/config?slug=$team")")"
  if [[ "$domain" == "$apex" ]]; then
    echo "waiting for DNS: $domain needs an A record for the bare domain (host @):"
    jq -r '.recommendedIPv4 // [] | map(select(.rank == 1)) | .[].value[] | "    A      @    \(.)"' <<<"$cfg"
  else
    echo "waiting for DNS: $domain needs a CNAME record (host www):"
    jq -r '.recommendedCNAME // [] | map(select(.rank == 1)) | .[].value | "    CNAME  www  \(.)"' <<<"$cfg"
  fi
done
