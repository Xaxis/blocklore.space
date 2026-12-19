// The store's words that the site's client components show: reader depths, the BIP lists the brain
// reads and the queue's states. Nothing here imports zod, so a client component that needs them
// (web/components/DepthDial.tsx, BipTable.tsx, Suggest.tsx) imports "@blocklore/core/vocab" and
// sends no schema code to the browser. schema.ts and queue.ts re-export them.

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
