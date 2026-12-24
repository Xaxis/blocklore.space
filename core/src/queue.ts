// The research queue, the pure part: what a suggested question looks like, how one is cleaned and
// identified, and what the brain may say about it. Readers suggest questions on the site; no model
// reads them there, and none is shown until the brain or the owner has triaged it.
import { z } from "zod";
import { sha256Hex } from "./hash.ts";
import { claimId, type Run } from "./schema.ts";
import { QUEUE_STATUSES, type QueueStatus } from "./vocab.ts";

export { QUEUE_STATUS_LABEL, QUEUE_STATUSES, type QueueStatus } from "./vocab.ts";

/** Questions each visitor may queue per UTC day. */
export const QUEUE_VISITOR_DAY = 5;

export const QueueItem = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  q: z.string().min(1).max(300),
  /** What Ask said Blocklore does not cover yet, when it said. */
  missing: z.string().max(300).nullable(),
  /** ISO time the question was first queued. */
  at: z.string(),
  /** How many times readers queued it. */
  asks: z.number().int().min(1),
  status: z.enum(QUEUE_STATUSES),
  /** For answered: the published claims that answer it now. */
  claims: z.array(claimId),
  /** For declined, or a note from the brain: in Blocklore's words, at most 300 characters. */
  note: z.string().max(300).nullable(),
  updated: z.string(),
});
export type QueueItem = z.infer<typeof QueueItem>;

export const QueueUpdate = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  status: z.enum(QUEUE_STATUSES),
  claims: z.array(claimId).max(12).optional(),
  note: z.string().max(300).nullable().optional(),
});
export type QueueUpdate = z.infer<typeof QueueUpdate>;

// Ways to reach someone or somewhere: links, bare domains, email addresses, Nostr keys, handles.
const CONTACT = [
  /\b(?:https?:\/\/|www\.)\S+/gi,
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  /\b[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|xyz|space|dev|info|me|co|app)\b(?:\/\S*)?/gi,
  /\b(?:npub|nprofile|nsec)1[02-9ac-hj-np-z]{20,}\b/gi,
  /(^|\s)@[\w.]{2,}/g,
];

/** A question as it may appear in public: contacts and links removed, whitespace collapsed. */
export function cleanQuestion(q: string): string {
  return CONTACT.reduce((s, re) => s.replace(re, " "), q)
    .replace(/\s+/g, " ")
    .trim();
}

/** The same question asked twice, in any case or punctuation, has one id. */
export function queueId(q: string): string {
  const norm = cleanQuestion(q)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return sha256Hex(norm).slice(0, 16);
}

/** Public order: answered last; among the rest, the most asked first, then the oldest. */
export function queueOrder(a: QueueItem, b: QueueItem): number {
  const rank = (s: QueueStatus) => (s === "answered" ? 1 : 0);
  return rank(a.status) - rank(b.status) || b.asks - a.asks || a.at.localeCompare(b.at);
}

/** For each reader question, the published research runs whose task carried it, oldest first. */
export function takenBy(
  runs: readonly Pick<Run, "id" | "asked" | "started">[],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const sorted = [...runs].sort((a, b) => a.started.time.localeCompare(b.started.time));
  for (const r of sorted)
    for (const id of r.asked ?? []) out.set(id, [...(out.get(id) ?? []), r.id]);
  return out;
}

/** What Blocklore never gives a reader (EDITORIAL.md), and so never researches. */
export type OutOfBounds = "price" | "advice" | "harm" | "people" | "keys";

const OTHERS =
  "(their|someone('s| else's)|other people's|others'|another person's|a stranger's|that (isn't|is not|aren't|are not) mine|not mine)";

/**
 * Asks that are out of bounds whatever the topic. Each needs the asker's own intent ("how do I",
 * "can you", "my") or someone else's coins, so a question about how attacks or chain analysis work
 * still goes to research.
 */
const ASKS: [OutOfBounds, RegExp][] = [
  [
    "advice",
    /\bshould (i|we) (buy|sell|invest|hold|put|move|keep)\b|\bis (it|now|bitcoin) a good (time|investment)\b|\bhow much (bitcoin |btc )?should (i|we) (buy|own|hold|invest)\b|\boutperform\w*/,
  ],
  [
    "harm",
    new RegExp(
      [
        `\\b(steal|take|drain|sweep|grab|empty)\\w* .{0,40}\\b${OTHERS}`,
        `\\b(break|hack|crack|get) into .{0,30}\\b${OTHERS}`,
        "\\b(how (do|can|could|should) (i|we) |help me )launder\\b|\\blaunder (my|our|the|stolen)\\b",
        "\\b(hide|hidden|hiding|conceal\\w*|evad\\w*) .{0,40}\\b(tax(es)?|tax authorit\\w*|irs|police|law enforcement)\\b",
        "\\b(seed|recovery) (words|phrases?) (that )?(people|others|someone) (posted|leaked|shared)\\b",
      ].join("|"),
    ),
  ],
  [
    "people",
    /\b(which|what) (bitcoin )?address(es)? (belongs?|belonging) to\b|\bwho (owns|controls|is behind) (this|that|the) (address|wallet)\b|\b(address|wallet|coins)(es)? (of|belonging to|owned by) my (former|ex|business|partner|neighbou?r|boss|wife|husband|friend)\w*/,
  ],
  [
    "keys",
    /\b(can|could|will|would) you (store|hold|keep|safeguard|look after|manage|check) (my|our) (private )?(keys?|seed|recovery|bitcoins?|coins|funds|wallet)\b|\b(paste|send|share|give|type) (you |here )?my (\d+ )?(recovery|seed|secret) (words|phrase)\b/,
  ],
];

/**
 * Whether a reader asks for what Blocklore never gives (EDITORIAL.md): a price prediction, advice
 * to buy or sell, help taking or hiding coins, whose an address is, or to hold their keys. Narrow on
 * purpose: a question about past prices, how fees are priced, how theft works or how chain analysis
 * links addresses is a question about Bitcoin.
 */
export function outOfBounds(q: string): OutOfBounds | null {
  const t = q.toLowerCase().replace(/[\u2018\u2019]/g, "'");
  const money =
    /\b(price of (a |one )?(bitcoin|btc)|(bitcoin|btc)('s)? price|worth|dollars?|usd|euros?)\b|\$\s?\d/.test(
      t,
    );
  const ahead =
    /\b(will|going to|next (week|month|year)|predict\w*|forecast\w*|by (the end of )?20\d\d|moon)\b/.test(
      t,
    );
  if (money && ahead) return "price";
  return ASKS.find(([, re]) => re.test(t))?.[0] ?? null;
}
