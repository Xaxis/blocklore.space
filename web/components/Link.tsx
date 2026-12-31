"use client";

// biome-ignore lint/style/noRestrictedImports: the one place the site uses Next's link.
import NextLink from "next/link";
import { type ComponentProps, useState } from "react";

/**
 * Every link on the site. Next fetches a link's page as soon as the link scrolls into view, so one
 * page view fetched every page it linked to, the bar's nine modes twice over. A crawler that
 * renders pages paid that on every page: Meta's indexer made 24,000 requests on 2026-12-31 to read
 * about 1,800 pages. This link fetches its page when a reader shows they may follow it: the
 * pointer rests on it, a finger lands on it, or the keyboard reaches it. Pages are static and
 * cached, so a click without that head start is still quick.
 */
export default function Link({
  prefetch,
  onMouseEnter,
  onTouchStart,
  onFocus,
  ...props
}: ComponentProps<typeof NextLink>) {
  const [intent, setIntent] = useState(false);
  return (
    <NextLink
      {...props}
      prefetch={prefetch === false || !intent ? false : (prefetch ?? null)}
      onMouseEnter={(e) => {
        setIntent(true);
        onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        setIntent(true);
        onTouchStart?.(e);
      }}
      onFocus={(e) => {
        setIntent(true);
        onFocus?.(e);
      }}
    />
  );
}
