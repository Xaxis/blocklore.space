import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChangesView, changePages, changesHref } from "@/components/ChangesView";

// The older pages of every change, newest first (`/changes` is the first). Each deploy draws them
// all; a page past the last is 404.

export const dynamicParams = false;

export function generateStaticParams() {
  const { pages } = changePages();
  return Array.from({ length: pages - 1 }, (_, i) => ({ n: String(i + 2) }));
}

/** The page number, when it names one of the older pages. */
function pageOf(n: string): number | null {
  if (!/^[1-9]\d*$/.test(n)) return null;
  const k = Number(n);
  return k >= 2 && k <= changePages().pages ? k : null;
}

export async function generateMetadata({
  params,
}: PageProps<"/changes/page/[n]">): Promise<Metadata> {
  const k = pageOf((await params).n);
  if (!k) return {};
  return {
    title: `Changes, page ${k}`,
    description: `Page ${k} of every claim Blocklore published, corrected or refined, newest first, with what it said before.`,
    alternates: { canonical: changesHref(k) },
  };
}

export default async function ChangesPage({ params }: PageProps<"/changes/page/[n]">) {
  const k = pageOf((await params).n);
  if (!k) notFound();
  return <ChangesView n={k} />;
}
