"use client";

import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import Link from "@/components/Link";
import { locate, VIEWS } from "@/lib/nav";

/**
 * The path the shell draws for: the browser's, except on a 404, where it is "/_not-found". Every
 * missing address is served the one 404 page, rendered at build time for no address at all; drawn
 * for the browser's path, the shell would mark "/claims/<typo>" as a claim in Knowledge, unlike the
 * HTML it hydrates, and React would throw that HTML away (error 418). The route tree the page
 * hydrates from names the 404 on both sides.
 */
export function useShellPath(): string {
  const path = usePathname();
  const segment = useSelectedLayoutSegment();
  return segment === "/_not-found" || segment === "_not-found" ? "/_not-found" : path;
}

/** The modes, in the bar. */
export function ViewNav() {
  const at = locate(useShellPath());
  return (
    <nav className="views" aria-label="Modes">
      {VIEWS.filter((v) => !v.cta).map((v) => (
        <Link key={v.id} href={v.href} aria-current={at?.view.id === v.id ? "true" : undefined}>
          {v.label}
        </Link>
      ))}
    </nav>
  );
}

/** The bar's one call to action: bring your own AI to Blocklore over MCP. */
export function ConnectButton() {
  const at = locate(useShellPath());
  const v = VIEWS.find((x) => x.cta);
  if (!v) return null;
  return (
    <Link
      href={v.href}
      className="connect"
      aria-current={at?.view.id === v.id ? "true" : undefined}
      title="Let your own AI assistant read and cite Blocklore, over MCP"
    >
      <span className="connect-long">{v.label}</span>
      <span className="connect-short" aria-hidden="true">
        Connect
      </span>
    </Link>
  );
}

/** The current mode's pages, at the top of the panel, when it has more than one. */
export function ViewTabs() {
  const at = locate(useShellPath());
  if (!at || at.view.pages.length < 2) return null;
  return (
    <nav className="view-tabs" aria-label={`${at.view.label} pages`}>
      {at.view.pages.map((p) => (
        <Link key={p.href} href={p.href} aria-current={p === at.page ? "page" : undefined}>
          {p.label}
        </Link>
      ))}
    </nav>
  );
}
