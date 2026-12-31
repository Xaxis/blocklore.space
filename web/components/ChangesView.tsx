import { AsOfForm } from "@/components/AsOfForm";
import { ChangeFeed } from "@/components/ChangeFeed";
import Link from "@/components/Link";
import { Page, PageHeader } from "@/components/ui";
import { bundle } from "@/lib/data";
import { plural } from "@/lib/format";

/**
 * Changes a page shows. Every change on one page grew past 2 MB of HTML at 1,373 changes, more than
 * a phone lays out comfortably, and it grows with every claim published.
 */
export const CHANGES_PER_PAGE = 100;

/** Every change, newest first, and how many pages they fill (at least one). */
export function changePages() {
  const events = [...bundle.events].sort(
    (a, b) => b.at.time.localeCompare(a.at.time) || b.rev - a.rev,
  );
  return { events, pages: Math.max(1, Math.ceil(events.length / CHANGES_PER_PAGE)) };
}

/** Where page `n` of the changes lives: the first is `/changes` itself. */
export const changesHref = (n: number) => (n === 1 ? "/changes" : `/changes/page/${n}`);

/** Page `n` of every change, newest first, with links to the newer and older pages. */
export function ChangesView({ n }: { n: number }) {
  const { events, pages } = changePages();
  const shown = events.slice((n - 1) * CHANGES_PER_PAGE, n * CHANGES_PER_PAGE);
  const corrections = events.filter((e) => e.change === "corrected").length;
  return (
    <Page>
      <PageHeader
        title={n === 1 ? "Changes" : `Changes, page ${n}`}
        lede="Every claim published, corrected, refined or re-sourced, newest first. A change shows what the claim said before it."
        meta={
          <>
            <span>{plural(events.length, "change")}</span>
            {pages > 1 && <span>{`page ${n} of ${pages}`}</span>}
            <Link href="/changes/corrections">{plural(corrections, "correction")}</Link>
            <Link href="/digest">Read a day at a time</Link>
            <Link href="/pulse">Upstream and the chain</Link>
          </>
        }
        actions={
          <>
            <a className="btn btn-sm" href="/changes.xml">
              Atom feed
            </a>
            <a className="btn btn-sm" href="/rss.xml">
              RSS feed
            </a>
          </>
        }
      />
      <div className="measure">
        <AsOfForm base="/changes" what="changes" segment="since" heading="h2" />
      </div>
      {shown.length ? (
        <ChangeFeed events={shown} />
      ) : (
        <p className="empty">Nothing has been published yet.</p>
      )}
      {pages > 1 && (
        <nav className="pager" aria-label="More changes">
          {n > 1 ? (
            <Link href={changesHref(n - 1)}>
              <span className="small muted">Newer</span>
              {n === 2 ? "The latest changes" : `Page ${n - 1}`}
            </Link>
          ) : (
            <span />
          )}
          {n < pages ? (
            <Link href={changesHref(n + 1)} className="pager-next">
              <span className="small muted">Older</span>
              Page {n + 1}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </Page>
  );
}
