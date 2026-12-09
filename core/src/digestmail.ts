// The email digest (BACKLOG.md, Later): a reader's address, read and checked at the edge, and the
// weekly mail built from the store's own digest days (digest.ts), so every line is a published
// claim's statement or a change to the BIP index, as /digest shows them. Pure: dates come in as
// arguments, and nothing here sends or stores anything.
import type { DigestDay } from "./digest.ts";
import type { ChangeEvent } from "./replay.ts";
import type { BipChange } from "./schema.ts";
import { detectSecrets, SECRET_LABEL } from "./secrets.ts";

export const ADDRESS_MAX = 254;

export type ReadAddress = { address: string } | { error: string; secret?: true };

const ADDRESS =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** A reader's email address, lowercased and checked; a secret is refused before anything else. */
export function readAddress(input: unknown): ReadAddress {
  if (typeof input !== "string") return { error: "Send the address as a string in email." };
  const raw = input.trim();
  if (!raw) return { error: "Enter an email address." };
  // The address is the one thing this form takes, so only every other kind of secret is refused.
  const secrets = detectSecrets(raw).filter((x) => x.kind !== "email");
  if (secrets.length)
    return {
      secret: true,
      error: `That looks like ${secrets.map((s) => SECRET_LABEL[s.kind]).join(" and ")}. Blocklore never accepts seeds, keys or addresses, and it did not keep or send it. If it is real, treat it as exposed.`,
    };
  const address = raw.toLowerCase();
  if (address.length > ADDRESS_MAX || !ADDRESS.test(address))
    return { error: "That is not an email address." };
  return { address };
}

/** The fewest whole days a mail covers: one a week, whatever day a reader confirmed. */
export const DIGEST_EVERY_DAYS = 7;
/** The most lines one mail lists; the rest are a link away. */
export const MAIL_LINES = 40;

const DAY_MS = 86_400_000;
const dayAdd = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/**
 * The days a reader's next mail covers, or null when it is not due: every whole UTC day after
 * `through` (the last day a mail covered, or the day before they confirmed) up to yesterday, once
 * there are at least DIGEST_EVERY_DAYS of them.
 */
export function dueWindow(
  through: string,
  today: string,
): { after: string; through: string } | null {
  const yesterday = dayAdd(today, -1);
  if (dayAdd(through, DIGEST_EVERY_DAYS) > yesterday) return null;
  return { after: through, through: yesterday };
}

/** The digest days inside a window, newest first as digestDays gives them. */
export function daysIn(
  days: readonly DigestDay[],
  w: { after: string; through: string },
): DigestDay[] {
  return days.filter((d) => d.date > w.after && d.date <= w.through);
}

export interface DigestMail {
  subject: string;
  text: string;
  html: string;
}

export interface MailLinks {
  /** The site's origin, such as https://blocklore.space. */
  site: string;
  /** The reader's own unsubscribe page. */
  unsubscribe: string;
  /** A topic's title by its slug. */
  topicTitle: (slug: string) => string;
}

interface Line {
  text: string;
  url: string;
}
interface Section {
  title: string;
  lines: Line[];
}

const longDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

function bipLine(c: BipChange): string {
  const name = `BIP ${c.n}${c.title ? ` (${c.title})` : ""}`;
  if (c.field === "added") return `${name} was added to the index.`;
  if (c.field === "removed") return `${name} was removed from the index.`;
  return `${name}: ${c.field} changed from ${c.before ?? "none"} to ${c.after ?? "none"}.`;
}

/**
 * The mail for the days of one window, or null when they hold nothing. Corrections first, since
 * they change what a reader may already believe; then new claims by topic, revisions and the BIP
 * index. Each line is a statement as published, with its claim's page.
 */
export function digestMail(days: readonly DigestDay[], o: MailLinks): DigestMail | null {
  const oldestFirst = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const claimLine = (e: ChangeEvent): Line => ({
    text: e.statement,
    url: `${o.site}/claims/${encodeURIComponent(e.claim)}`,
  });
  const byTopic = new Map<string, Line[]>();
  for (const d of oldestFirst)
    for (const g of d.created) {
      const lines = byTopic.get(g.topic) ?? [];
      lines.push(...g.events.map(claimLine));
      byTopic.set(g.topic, lines);
    }
  const sections: Section[] = [
    { title: "Corrections", lines: oldestFirst.flatMap((d) => d.corrections.map(claimLine)) },
    ...[...byTopic].map(([topic, lines]) => ({
      title: `New on ${o.topicTitle(topic)}`,
      lines,
    })),
    { title: "Revised", lines: oldestFirst.flatMap((d) => d.revisions.map(claimLine)) },
    {
      title: "The BIP index",
      lines: oldestFirst.flatMap((d) =>
        d.bips.map((c) => ({ text: bipLine(c), url: `${o.site}/proposals/${c.n}` })),
      ),
    },
  ].filter((s) => s.lines.length > 0);
  const total = sections.reduce((n, s) => n + s.lines.length, 0);
  if (total === 0) return null;

  // Keep the first MAIL_LINES lines, in section order.
  let left = MAIL_LINES;
  const shown = sections
    .map((s) => {
      const lines = s.lines.slice(0, Math.max(0, left));
      left -= lines.length;
      return { ...s, lines };
    })
    .filter((s) => s.lines.length > 0);
  const more = total - shown.reduce((n, s) => n + s.lines.length, 0);

  const first = oldestFirst[0]?.date as string;
  const last = oldestFirst.at(-1)?.date as string;
  const span = first === last ? longDate(first) : `${longDate(first)} to ${longDate(last)}`;
  const created = [...byTopic.values()].reduce((n, l) => n + l.length, 0);
  const corrections = sections.find((s) => s.title === "Corrections")?.lines.length ?? 0;
  const counts = [
    corrections ? `${corrections} ${corrections === 1 ? "correction" : "corrections"}` : "",
    created ? `${created} new ${created === 1 ? "claim" : "claims"}` : "",
  ].filter(Boolean);
  const subject = `Blocklore: ${counts.length ? counts.join(", ") : `${total} changes`}, ${span}`;
  const digestUrl = `${o.site}/digest`;

  const text = [
    `Blocklore, ${span} (UTC)`,
    "Every line is a published claim or a change to the BIP index; its link has the sources.",
    "",
    ...shown.flatMap((s) => [
      s.title,
      ...s.lines.flatMap((l) => [`- ${l.text}`, `  ${l.url}`]),
      "",
    ]),
    ...(more > 0 ? [`And ${more} more: ${digestUrl}`, ""] : []),
    `Each day in full: ${digestUrl}`,
    `You get this because you confirmed this address at blocklore.space. Unsubscribe: ${o.unsubscribe}`,
  ].join("\n");

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<div style="font:15px/1.6 -apple-system,Segoe UI,sans-serif;color:#0f1217;max-width:38rem">
<p style="font-weight:600;font-size:17px;margin:0 0 4px">Blocklore, ${esc(span)}</p>
<p style="margin:0 0 20px;color:#646c7a;font-size:13px">Every line is a published claim or a change to the BIP index; its link has the sources.</p>
${shown
  .map(
    (s) => `<p style="font-weight:600;margin:20px 0 6px">${esc(s.title)}</p>
<ul style="margin:0;padding-left:18px">${s.lines
      .map(
        (l) =>
          `<li style="margin:0 0 8px"><a href="${esc(l.url)}" style="color:#0f1217">${esc(l.text)}</a></li>`,
      )
      .join("")}</ul>`,
  )
  .join("\n")}
${more > 0 ? `<p style="margin:16px 0 0"><a href="${esc(digestUrl)}">And ${more} more</a></p>` : ""}
<p style="margin:24px 0 0;color:#646c7a;font-size:13px">Each day in full at <a href="${esc(digestUrl)}" style="color:#646c7a">blocklore.space/digest</a>. You get this because you confirmed this address at blocklore.space. <a href="${esc(o.unsubscribe)}" style="color:#646c7a">Unsubscribe</a>.</p>
</div>`;
  return { subject, text, html };
}

/** The mail that asks a reader to confirm their address; nothing is sent to it before they do. */
export function confirmMail(confirmUrl: string): DigestMail {
  return {
    subject: "Confirm your Blocklore digest",
    text: `Someone, probably you, asked for Blocklore's weekly digest at this address.\n\nConfirm it here:\n${confirmUrl}\n\nThe link works for two days. If you did not ask for it, ignore this mail: nothing more is sent unless the link is opened and confirmed.`,
    html: `<div style="font:15px/1.6 -apple-system,Segoe UI,sans-serif;color:#0f1217;max-width:30rem">
<p style="font-weight:600;font-size:17px;margin:0 0 12px">Confirm your Blocklore digest</p>
<p style="margin:0 0 20px">Someone, probably you, asked for Blocklore's weekly digest at this address. It lists what Blocklore published and corrected that week.</p>
<p style="margin:0 0 24px"><a href="${confirmUrl.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" style="display:inline-block;background:#0f1217;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:500">Confirm</a></p>
<p style="margin:0;color:#646c7a;font-size:13px">The link works for two days. If you did not ask for it, ignore this mail: nothing more is sent unless the link is opened and confirmed.</p>
</div>`,
  };
}
