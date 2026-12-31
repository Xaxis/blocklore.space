import { edition } from "@/lib/api";
import { publicReports } from "@/lib/reports";

// Every reader report and what became of it, newest first: kind, dates, count, outcome and the
// claim's statement. Never a reader's note. The corrections view lists the same.

export const dynamic = "force-dynamic";

// Every claim page reads this list for its own reports (components/Report.tsx), so the edge keeps
// it for a minute and serves the last copy while it reads a new one: one Redis read a minute
// however many pages are read. A report shows on its claim's page within a minute of the brain's
// outcome; the reader who filed it sees it at once, read from the claim's own list.
const reply = (data: unknown, status = 200, maxAge = 0) =>
  new Response(`${JSON.stringify(data, null, 1)}\n`, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": maxAge
        ? `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=600`
        : "no-store",
    },
  });

export async function GET() {
  const reports = await publicReports();
  if (!reports) return reply({ error: "Reports are not available right now." }, 503);
  const counts: Record<string, number> = {};
  for (const r of reports) counts[r.status] = (counts[r.status] ?? 0) + 1;
  return reply({ edition: edition(), counts, reports }, 200, 60);
}
