"use client";

import { addressWords, nearest } from "@blocklore/core/address";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "@/components/Link";
import { Block } from "@/components/ui";

// On the 404 page, the published claims or topics nearest the address a reader asked for: a typo
// in a claim id ("/claims/lightning.chanel", seen in production) or a topic slug. A claim id is
// searched as words through /api/v1/search, as the search box does, and the hits are put in order
// of how near their ids are to the one asked for (core/src/address.ts); topics are few enough to
// come with the page.

interface Near {
  href: string;
  text: string;
  id: string;
}

export function NearMiss({ topics }: { topics: { slug: string; title: string }[] }) {
  const path = usePathname();
  const [near, setNear] = useState<Near[]>([]);

  useEffect(() => {
    const topic = /^\/topics\/([^/]+)\/?$/.exec(path)?.[1];
    if (topic) {
      const bySlug = new Map(topics.map((t) => [t.slug, t.title]));
      setNear(
        nearest(addressWords(topic), [...bySlug.keys()], 3).map((slug) => ({
          href: `/topics/${slug}`,
          text: bySlug.get(slug) ?? slug,
          id: slug,
        })),
      );
      return;
    }
    const claim = /^\/claims\/([^/]+)\/?$/.exec(path)?.[1];
    if (!claim) return;
    const words = addressWords(claim);
    if (!words) return;
    const ctl = new AbortController();
    fetch("/api/v1/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: words, limit: 8 }),
      signal: ctl.signal,
    })
      .then((r) => (r.ok ? r.json() : { results: [] }))
      .then((body: { results?: { id: string; statement: string }[] }) => {
        const hits = body.results ?? [];
        const byId = new Map(hits.map((h) => [h.id, h.statement]));
        let asked = claim;
        try {
          asked = decodeURIComponent(claim);
        } catch {
          // Compare the address as it came.
        }
        setNear(
          nearest(asked, [...byId.keys()], 3).map((id) => ({
            href: `/claims/${id}`,
            text: byId.get(id) ?? id,
            id,
          })),
        );
      })
      .catch(() => {
        // No suggestions; the page's own links still lead on.
      });
    return () => ctl.abort();
  }, [path, topics]);

  if (!near.length) return null;
  return (
    <Block id="near" title="Did you mean">
      <ul className="rows">
        {near.map((n) => (
          <li key={n.id} className="row-item">
            <p>
              <Link href={n.href}>{n.text}</Link>
            </p>
            <span className="row-side mono">{n.id}</span>
          </li>
        ))}
      </ul>
    </Block>
  );
}
