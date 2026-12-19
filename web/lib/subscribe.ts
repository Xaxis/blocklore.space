import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import {
  confirmMail,
  type DigestMail,
  daysIn,
  digestMail,
  dueWindow,
  readAddress,
} from "@blocklore/core";
import { del, getJson, hit, setAdd, setJson, setMembers, setRemove, takeJson } from "./admin/store";
import { bundle, digests, getTopic } from "./data";
import { countDay, kv, PRODUCTION, salt, utcDay, visitorHash } from "./kv";
import { SITE } from "./site";

// The weekly email digest (BACKLOG.md, Later): double opt-in, one mail a week at most, and nothing
// kept but what sending needs. The mail's contents are core's (core/src/digestmail.ts).
//
// Redis keys, all under dg:
//   dg:pending:<token>  {address, at}, two days: an address waiting for its owner to confirm
//   dg:sub:<hash>       {address, confirmed, through, unsub}: a confirmed reader, under a keyed hash
//   dg:unsub:<token>    the hash, so an unsubscribe link needs no address
//   dg:subs             the set of hashes
//   dg:asked:<hash>     one confirmation mail per address a day, so no one can flood an inbox
//   dg:sent:<day>       mails sent that UTC day

/** Asks a visitor may make a day, and asks the site takes a day (so at most that many mails). */
export const ASKS_PER_VISITOR = 3;
export const ASKS_PER_SITE = 20;
/** Digest mails a day. The Resend team is shared with other projects, so the volume stays small. */
export const SENDS_PER_DAY = 40;

const PENDING_TTL_S = 2 * 86400;
const FROM = "Blocklore <digest@blocklore.space>";
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

interface Subscriber {
  address: string;
  confirmed: string;
  through: string;
  unsub: string;
}

const token = () => randomBytes(32).toString("base64url");
const addressHash = (key: string, address: string) =>
  createHmac("sha256", `digest:${key}`).update(address).digest("hex").slice(0, 32);
const dayBefore = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Whether the digest can run here: a store and a salt in production, memory under next dev. */
export function digestAvailable(): boolean {
  return salt() !== null && (kv() !== null || !PRODUCTION);
}

export const unsubscribePage = (t: string) => `${SITE.url}/digest/email?unsubscribe=${t}`;
export const oneClickUrl = (t: string) => `${SITE.url}/api/v1/digest/unsubscribe?token=${t}`;
export const confirmPage = (t: string) => `${SITE.url}/digest/email?confirm=${t}`;

type MailOut = { to: string; mail: DigestMail; headers?: Record<string, string> };

/** Sends through Resend; under next dev without a key, prints instead. False when Resend refused. */
async function send(mails: MailOut[]): Promise<boolean> {
  if (mails.length === 0) return true;
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (PRODUCTION) return false;
    for (const m of mails)
      console.log(
        `[digest] (dev, no RESEND_API_KEY) to ${m.to}: ${m.mail.subject}\n${m.mail.text}`,
      );
    return true;
  }
  const one = (m: MailOut) => ({
    from: FROM,
    to: [m.to],
    subject: m.mail.subject,
    text: m.mail.text,
    html: m.mail.html,
    ...(m.headers ? { headers: m.headers } : {}),
  });
  const res = await fetch(
    mails.length === 1 ? "https://api.resend.com/emails" : "https://api.resend.com/emails/batch",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(mails.length === 1 ? one(mails[0] as MailOut) : mails.map(one)),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!res.ok) console.error(`[digest] Resend answered ${res.status}`);
  return res.ok;
}

export type Asked =
  | { ok: true }
  | { ok: false; status: 400 | 429 | 503; error: string; secret?: true };

/**
 * A reader asks for the digest. The answer is the same whether the address is new, waiting or
 * already confirmed, so the form cannot tell anyone who reads Blocklore.
 */
export async function askDigest(input: { email: unknown; ip: string; now: Date }): Promise<Asked> {
  const read = readAddress(input.email);
  if ("error" in read)
    return { ok: false, status: 400, error: read.error, ...(read.secret ? { secret: true } : {}) };
  const key = salt();
  if (!key || !digestAvailable())
    return { ok: false, status: 503, error: "The digest is not available right now." };
  const day = utcDay(input.now);
  if ((await countDay("digest", visitorHash(key, input.ip, day), day)) > ASKS_PER_VISITOR)
    return { ok: false, status: 429, error: "That is enough asks from here for today." };
  // Every valid ask counts toward the site's day before anything about the address is read, so a
  // day at its cap answers every address alike.
  if ((await countDay("digest", "site", day)) > ASKS_PER_SITE)
    return {
      ok: false,
      status: 429,
      error: "Blocklore has taken all the asks it takes in a day. Try again tomorrow.",
    };
  const h = addressHash(key, read.address);
  if (await getJson(`dg:sub:${h}`)) return { ok: true };
  if ((await hit(`dg:asked:${h}`, 86400)) > 1) return { ok: true };
  const t = token();
  await setJson(
    `dg:pending:${t}`,
    { address: read.address, at: input.now.toISOString() },
    PENDING_TTL_S,
  );
  if (!(await send([{ to: read.address, mail: confirmMail(confirmPage(t)) }]))) {
    await del(`dg:pending:${t}`);
    await del(`dg:asked:${h}`);
    return {
      ok: false,
      status: 503,
      error: "The confirmation mail could not be sent. Try again later.",
    };
  }
  return { ok: true };
}

/** A reader confirms from the link in their mail; false when the link was used or has expired. */
export async function confirmDigest(t: string, now: Date): Promise<boolean> {
  const key = salt();
  if (!key || !TOKEN.test(t)) return false;
  const pending = (await takeJson(`dg:pending:${t}`)) as { address?: string } | null;
  if (!pending?.address) return false;
  const h = addressHash(key, pending.address);
  if (await getJson(`dg:sub:${h}`)) return true;
  const unsub = token();
  const sub: Subscriber = {
    address: pending.address,
    confirmed: utcDay(now),
    // The first mail covers the whole days from confirming on.
    through: dayBefore(utcDay(now)),
    unsub,
  };
  await setJson(`dg:sub:${h}`, sub);
  await setJson(`dg:unsub:${unsub}`, h);
  await setAdd("dg:subs", h);
  return true;
}

/** Unsubscribes the reader the token belongs to. Idempotent: an unknown token is already done. */
export async function unsubscribeDigest(t: string): Promise<void> {
  if (!TOKEN.test(t)) return;
  const h = (await takeJson(`dg:unsub:${t}`)) as string | null;
  if (typeof h !== "string") return;
  await del(`dg:sub:${h}`);
  await setRemove("dg:subs", h);
}

export interface Sent {
  readers: number;
  due: number;
  sent: number;
  /** Due readers whose week held nothing: no mail, and their week is marked done. */
  quiet: number;
  /** Due readers left for tomorrow by the day's cap. */
  deferred: number;
  failed: number;
}

/**
 * The daily send, called by the brain's daily tick: every reader whose week is over gets one mail
 * with what that week published. A day counts only once the deployed store holds all of it, so a
 * day is never skipped because the site had not been deployed since it ended.
 */
export async function sendDigests(now: Date): Promise<Sent | null> {
  if (!digestAvailable()) return null;
  const today = utcDay(now);
  const built = bundle.generated.time.slice(0, 10);
  // The bundle's day, never a later one: a deploy that lags leaves the newest days for next time.
  const asOf = built.localeCompare(today) < 0 ? built : today;
  const days = digests();
  const sentKey = `dg:sent:${today}`;
  const sentBefore = Number((await getJson(sentKey)) ?? 0);
  let budget = Math.max(0, SENDS_PER_DAY - sentBefore);
  const out: Sent = { readers: 0, due: 0, sent: 0, quiet: 0, deferred: 0, failed: 0 };
  const topicTitle = (slug: string) => getTopic(slug)?.title ?? slug;
  const ready: { h: string; sub: Subscriber; through: string; m: MailOut }[] = [];

  for (const h of await setMembers("dg:subs")) {
    const sub = (await getJson(`dg:sub:${h}`)) as Subscriber | null;
    if (!sub) {
      await setRemove("dg:subs", h);
      continue;
    }
    out.readers++;
    const w = dueWindow(sub.through, asOf);
    if (!w) continue;
    out.due++;
    const mail = digestMail(daysIn(days, w), {
      site: SITE.url,
      unsubscribe: unsubscribePage(sub.unsub),
      topicTitle,
    });
    if (!mail) {
      await setJson(`dg:sub:${h}`, { ...sub, through: w.through });
      out.quiet++;
      continue;
    }
    if (budget === 0) {
      out.deferred++;
      continue;
    }
    budget--;
    ready.push({
      h,
      sub,
      through: w.through,
      m: {
        to: sub.address,
        mail,
        headers: {
          "List-Unsubscribe": `<${oneClickUrl(sub.unsub)}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      },
    });
  }

  // Resend takes at most 100 mails a batch; a refused batch leaves its readers due for tomorrow.
  for (let i = 0; i < ready.length; i += 100) {
    const batch = ready.slice(i, i + 100);
    if (!(await send(batch.map((r) => r.m)))) {
      out.failed += batch.length;
      continue;
    }
    for (const r of batch) await setJson(`dg:sub:${r.h}`, { ...r.sub, through: r.through });
    out.sent += batch.length;
  }
  if (out.sent) await setJson(sentKey, sentBefore + out.sent, 2 * 86400);
  return out;
}

/** How many readers have confirmed, for the admin. */
export async function digestReaders(): Promise<number | null> {
  if (!digestAvailable()) return null;
  return (await setMembers("dg:subs")).length;
}

const BODY_MAX = 2000;

/**
 * A digest route's body: JSON from the site's script and other programs, or a form from the pages
 * without script (and a mail client's one-click unsubscribe). Null when too long or unreadable.
 */
export async function readBody(
  req: Request,
): Promise<{ form: boolean; fields: Record<string, unknown> } | null> {
  const raw = await req.text();
  if (raw.length > BODY_MAX) return null;
  const type = req.headers.get("content-type") ?? "";
  if (type.startsWith("application/x-www-form-urlencoded"))
    return { form: true, fields: Object.fromEntries(new URLSearchParams(raw)) };
  if (type.startsWith("multipart/")) return null;
  if (!raw.trim()) return { form: false, fields: {} };
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" && !Array.isArray(v)
      ? { form: false, fields: v as Record<string, unknown> }
      : null;
  } catch {
    return null;
  }
}

/** Where a form post lands: the digest's own page, saying what happened. */
export const resultPage = (req: Request, result: string) =>
  Response.redirect(new URL(`/digest/email?result=${result}`, req.url), 303);

export const digestReply = (data: unknown, status = 200) =>
  new Response(`${JSON.stringify(data)}\n`, {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
