// The store's words that the site's client components show: reader depths, the BIP lists the brain
// reads, the queue's states and what became of a reader's report. Nothing here imports zod (only
// types, which vanish at build), so a client component that needs them (web/components/DepthDial,
// BipTable, Suggest, Report) imports "@blocklore/core/vocab" and sends no schema code to the
// browser. schema.ts, queue.ts and report.ts re-export them.

import type { PublicReport } from "./report.ts";

export const DEPTHS = ["curious", "user", "holder", "builder", "researcher"] as const;
export type Depth = (typeof DEPTHS)[number];

export const DEPTH_LABEL: Record<Depth, string> = {
  curious: "Curious",
  user: "User",
  holder: "Holder",
  builder: "Builder",
  researcher: "Researcher",
};

/**
 * The implementations whose own list of the BIPs they implement the brain reads: `doc/bips.md` in
 * each repository at its default branch's head, into its own file under knowledge/. Each list is
 * that project's statement in its words, shown as its own beside the others, never compared.
 */
export const BIP_LISTS = {
  core: {
    name: "Bitcoin Core",
    possessive: "Bitcoin Core's",
    repo: "bitcoin/bitcoin",
    file: "core-bips.json",
    anchor: "bitcoin-core",
  },
  knots: {
    name: "Bitcoin Knots",
    possessive: "Bitcoin Knots'",
    repo: "bitcoinknots/bitcoin",
    file: "knots-bips.json",
    anchor: "bitcoin-knots",
  },
} as const;
export type BipListId = keyof typeof BIP_LISTS;
export const BIP_LIST_IDS = Object.keys(BIP_LISTS) as BipListId[];

export const QUEUE_STATUSES = ["queued", "researching", "answered", "declined"] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

export const QUEUE_STATUS_LABEL: Record<QueueStatus, string> = {
  queued: "Waiting",
  researching: "Being researched",
  answered: "Answered",
  declined: "Declined",
};

export const REPORT_KINDS = ["wrong", "outdated", "unsupported", "broken-link", "unclear"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_KIND_LABEL: Record<ReportKind, string> = {
  wrong: "Wrong",
  outdated: "Outdated",
  unsupported: "The source does not say this",
  "broken-link": "Broken link",
  unclear: "Unclear",
};

export const REPORT_STATUSES = [
  "received",
  "holds",
  "failed",
  "researching",
  "researched",
  "dismissed",
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  received: "Waiting for a recheck",
  holds: "Still holds",
  failed: "Failed a recheck",
  researching: "Still holds; being researched",
  researched: "Researched",
  dismissed: "Dismissed as abuse",
};

/** The longest note a reader may leave. */
export const REPORT_NOTE_MAX = 500;

/**
 * One sentence on what became of a report, in Blocklore's words, for every public surface. The run
 * that decided it is `outcome.run`; pages link it beside the sentence.
 */
export function reportOutcomeText(r: PublicReport): string {
  const o = r.outcome;
  const block = o ? `block ${o.at.height.toLocaleString("en-US")}` : "";
  const held = `the claim still holds as cited. ${o?.checked ? `Passed: ${o.checked}.` : "Every check passed."}`;
  switch (r.status) {
    case "received":
      return "Waiting for the brain's next recheck, which runs every hour.";
    case "holds":
      return `Rechecked at ${block}: ${held}`;
    case "failed":
      return `Rechecked at ${block}: the claim did not hold as cited. It is marked on its page until a correction lands or a later recheck passes.`;
    case "researching":
      return `Rechecked at ${block}: ${held} A research session will look for newer or contrary evidence.`;
    case "researched":
      return o?.changed
        ? `Researched at ${block}: the claim was revised, and its history shows what it said before.`
        : `Researched at ${block}: no newer or contrary evidence was found that changes the claim.`;
    case "dismissed":
      return "Dismissed by the owner as abuse.";
  }
}
