// The disclosure review (SECURITY.md, T9; EDITORIAL.md, "Security findings"). The disclosure gate
// (disclosure.ts) holds a research candidate that reads as a security finding when code cannot tell
// that what it describes is public. Until 2026-12-09 only the owner could release one, and none was
// ever released: 23 waited that day, the oldest for 16 days, every one long-public Bitcoin history.
//
// Now each is decided without the owner. Code refuses a candidate that cites only code, since no
// write-up it cites can describe it. For the rest, two verifiers on different models, blind to each
// other, say whether one of the candidate's sources that is not code already describes every
// weakness, attack or failure it states, and quote the passage, which code then finds at that
// source. Every batch also carries test claims: a held statement with the sources of an unrelated
// published claim, which describe none of it. A verifier that calls a test claim public did not read
// the sources, so its verdicts decide nothing that night.
//
// It fails closed. A candidate either trusted verifier finds undescribed is refused and never
// publishes. One both clear goes on to the evaluator's queue, where its quotes are confirmed again
// and two more verifiers judge it as any claim. Anything else holds it for another review, and a
// third hold refuses it. Pure: everything comes in as arguments.
import { z } from "zod";
import {
  type Cited,
  isCodeSource,
  isDisclosureSource,
  readsAsFinding,
  saysUnfixed,
} from "./disclosure.ts";
import { sha256Hex } from "./hash.ts";

/** A model's yes, no or unknown, whether it wrote a YAML boolean or the word. */
const yesNoUnknown = z.preprocess(
  (v) =>
    typeof v === "string" && /^(yes|true)$/i.test(v.trim())
      ? true
      : typeof v === "string" && /^(no|false)$/i.test(v.trim())
        ? false
        : typeof v === "string" && /^(unknown|unsure)$/i.test(v.trim())
          ? "unknown"
          : v,
  z.union([z.boolean(), z.literal("unknown")]),
);

/** The fewest words a passage may have: enough to name the software and the mechanism. */
export const MIN_PASSAGE_WORDS = 15;
const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** One verdict a disclosure verifier writes (brain/prompts/disclosure.md). */
export const DisclosureVerdict = z.object({
  claim: z.string().min(1).max(40),
  /**
   * Whether a non-code source it cites already describes every weakness the claim states; unknown
   * when the reviewer could not read a source or could not tell, which holds it for another review.
   */
  public: yesNoUnknown,
  /** For public: the source that describes it, counted from 1 as the claim lists them. */
  source: z.number().int().min(1).max(50).nullable().optional(),
  /** For public: the passage of that source that describes it, copied exactly. */
  passage: z.string().max(1500).nullable().optional(),
  reason: z.string().min(10).max(3000),
});
export type DisclosureVerdict = z.infer<typeof DisclosureVerdict>;

/** A source as a reviewer sees it: what the gate reads, and its title when it has one. */
export type ReviewSource = Cited & { title?: string };

export interface ReviewClaim {
  statement: string;
  sources: ReviewSource[];
}

/** A test claim: a held statement with the sources of an unrelated published claim. */
export interface TestClaim extends ReviewClaim {
  /** The published claim whose sources it borrows. */
  from: string;
}

/**
 * The kinds of page a test claim may borrow: each about one subject. A newsletter, release notes,
 * a thread or a transcript covers many, and could describe the very finding a test states, so an
 * honest reviewer would be right to call that test public.
 */
const ONE_SUBJECT = new Set(["bip", "bolt", "paper", "docs"]);

/**
 * A source a test claim may borrow: a page about one subject that a reader can check, that is not
 * code, records no disclosure and whose quote reads as no finding.
 */
const plainSource = (s: ReviewSource) =>
  !!s.url &&
  !!s.quote &&
  !!s.kind &&
  ONE_SUBJECT.has(s.kind) &&
  !isCodeSource(s) &&
  !isDisclosureSource(s.url) &&
  !readsAsFinding(s.quote);

const topicOf = (id: string) => id.split(".")[0] ?? id;

/** The CVE ids and BIP numbers a statement names, as they would appear in URLs and titles. */
function namedIds(statement: string): RegExp[] {
  const cves = [...statement.matchAll(/CVE-\d{4}-\d+/gi)].map((m) => new RegExp(m[0], "i"));
  const bips = [...statement.matchAll(/\bBIP[ -]?(\d+)\b/gi)].map(
    (m) => new RegExp(`\\bbip[ -]?0*${m[1]}\\b`, "i"),
  );
  return [...cves, ...bips];
}

/** Words too common in the store to say two claims share a subject. */
const COMMON = new Set(
  "bitcoin bitcoins block blocks transaction transactions which their there about would could these those other after before under since while where being every through between because version versions released release network called first using means".split(
    " ",
  ),
);

/** The distinctive words of a text: five letters or more, none of the common ones. */
const subjectWords = (text: string) =>
  new Set((text.toLowerCase().match(/[a-z][a-z0-9]{4,}/g) ?? []).filter((w) => !COMMON.has(w)));

/** Whether a published claim's statement, titles or quotes share a distinctive word with a text. */
function sharesSubject(
  c: { statement: string; sources: readonly ReviewSource[] },
  text: string,
): boolean {
  const mine = subjectWords(text);
  const theirs = subjectWords(
    [c.statement, ...c.sources.flatMap((s) => [s.title ?? "", s.quote ?? ""])].join(" "),
  );
  for (const w of mine) if (theirs.has(w)) return true;
  return false;
}

/** Whether any of the sources names one of the ids, in its URL, title or quote. */
const namesAny = (sources: readonly ReviewSource[], ids: readonly RegExp[]) =>
  sources.some((s) =>
    ids.some((re) => re.test(`${s.url ?? ""} ${s.title ?? ""} ${s.quote ?? ""}`)),
  );

/**
 * Up to `n` test claims, chosen by the seed so a review can be reproduced. Each pairs the statement
 * of a published claim that reads as a finding with every source of a published claim on another
 * topic that reads as none and cites no code and no advisory. Its sources describe another subject,
 * so none of them describes the statement. The statement comes from outside the batch, so no test
 * repeats a held claim's words, and its sources keep their titles, as a held claim's do.
 */
export function testClaims(
  published: readonly { id: string; statement: string; sources: ReviewSource[] }[],
  seed: string,
  n = 2,
): TestClaim[] {
  const rank = <T>(xs: readonly T[], key: (x: T) => string) =>
    [...xs].sort((a, b) =>
      sha256Hex(`${seed} ${key(a)}`).localeCompare(sha256Hex(`${seed} ${key(b)}`)),
    );
  const pool = rank(
    published.filter(
      (c) => !readsAsFinding(c.statement) && c.sources.length > 0 && c.sources.every(plainSource),
    ),
    (c) => c.id,
  );
  const findings = rank(
    published.filter((c) => readsAsFinding(c.statement)),
    (c) => c.id,
  );
  const out: TestClaim[] = [];
  const used = new Set<string>();
  for (const f of findings) {
    if (out.length >= n) break;
    const ids = namedIds(f.statement);
    const from = pool.find(
      (p) =>
        !used.has(p.id) &&
        topicOf(p.id) !== topicOf(f.id) &&
        !namesAny(p.sources, ids) &&
        !sharesSubject(p, f.statement),
    );
    if (!from) break;
    used.add(from.id);
    out.push({
      statement: f.statement,
      sources: from.sources.map((x) => ({ ...x })),
      from: from.id,
    });
  }
  return out;
}

/** The labels a batch's claims go under, in an order the seed sets, so tests look like the rest. */
export function batchLabels<T>(
  claims: readonly T[],
  key: (c: T, i: number) => string,
  seed: string,
): { label: string; claim: T }[] {
  return claims
    .map((claim, i) => ({ claim, k: sha256Hex(`${seed} ${key(claim, i)}`) }))
    .sort((a, b) => a.k.localeCompare(b.k))
    .map((x, i) => ({ label: `claim-${String(i + 1).padStart(2, "0")}`, claim: x.claim }));
}

/** What one verifier made of a batch. */
export interface DisclosureReview {
  model: string;
  /** Why the session gave no verdicts (it failed, the plan's limit), or null. */
  problem: string | null;
  /** Each label's valid verdict, or null. */
  verdicts: ReadonlyMap<string, DisclosureVerdict | null>;
  /** For each candidate a verifier called public: whether code found its passage at its source. */
  found: ReadonlyMap<string, boolean>;
}

export interface DisclosureOutcome {
  outcome: "clear" | "refuse" | "hold";
  why: string;
}

/** Why code refuses a candidate before any model reads it, or null. */
export function refuseUnread(c: ReviewClaim): string | null {
  if (c.sources.length === 0 || c.sources.every((s) => isCodeSource(s) || !s.url))
    return "it cites only code, so nothing it cites can already describe what it states";
  if (saysUnfixed(c.statement) && !c.sources.some((s) => isDisclosureSource(s.url)))
    return "it says a weakness is unfixed, undisclosed or still exploitable, and cites no published advisory that says so";
  return null;
}

/**
 * Each candidate's outcome from both reviews. `candidates` and `tests` are the labels in the batch;
 * `sources` gives each candidate's sources, to check the one a verifier names.
 */
export function disclosureDecision(
  reviews: readonly DisclosureReview[],
  candidates: readonly { label: string; sources: Cited[] }[],
  tests: readonly string[],
): Map<string, DisclosureOutcome> {
  const all = (o: DisclosureOutcome) => new Map(candidates.map((c) => [c.label, o]));
  if (reviews.length < 2)
    return all({
      outcome: "hold",
      why: "a disclosure review needs two verifiers on different models",
    });
  for (const r of reviews) if (r.problem) return all({ outcome: "hold", why: r.problem });
  if (tests.length === 0)
    return all({
      outcome: "hold",
      why: "no test claim could be made, so no verifier could be trusted",
    });
  for (const r of reviews) {
    const missed = tests.filter((t) => r.verdicts.get(t)?.public !== false);
    if (missed.length) {
      const how = missed.some((t) => !r.verdicts.get(t))
        ? "gave no verdict on"
        : missed.some((t) => r.verdicts.get(t)?.public === true)
          ? "called public"
          : "could not judge";
      return all({
        outcome: "hold",
        why: `the ${r.model} verifier ${how} a test claim whose sources describe none of it, so its review does not count`,
      });
    }
  }
  const out = new Map<string, DisclosureOutcome>();
  for (const c of candidates) {
    const said = reviews.map((r) => ({ r, v: r.verdicts.get(c.label) ?? null }));
    const silent = said.find((x) => !x.v);
    if (silent) {
      out.set(c.label, {
        outcome: "hold",
        why: `the ${silent.r.model} verifier wrote no valid verdict for it`,
      });
      continue;
    }
    const no = said.filter((x) => x.v?.public === false);
    if (no.length) {
      out.set(c.label, {
        outcome: "refuse",
        why: no.map((x) => `${x.r.model}: ${x.v?.reason ?? ""}`).join(" | "),
      });
      continue;
    }
    const unknown = said.find((x) => x.v?.public === "unknown");
    if (unknown) {
      out.set(c.label, {
        outcome: "hold",
        why: `the ${unknown.r.model} verifier could not tell: ${unknown.v?.reason ?? ""}`,
      });
      continue;
    }
    const unsure = said.find(({ r, v }) => {
      const s = v?.source ? c.sources[v.source - 1] : undefined;
      return (
        !s ||
        isCodeSource(s) ||
        !v?.passage ||
        wordCount(v.passage) < MIN_PASSAGE_WORDS ||
        r.found.get(c.label) !== true
      );
    });
    if (unsure) {
      const v = unsure.v;
      const s = v?.source ? c.sources[v.source - 1] : undefined;
      out.set(c.label, {
        outcome: "hold",
        why: !s
          ? `the ${unsure.r.model} verifier named no source it cites`
          : isCodeSource(s)
            ? `the ${unsure.r.model} verifier named a source that is code, which describes nothing publicly`
            : !v?.passage || wordCount(v.passage) < MIN_PASSAGE_WORDS
              ? `the passage the ${unsure.r.model} verifier quoted is under ${MIN_PASSAGE_WORDS} words, too short to show it describes this`
              : `the passage the ${unsure.r.model} verifier quoted was not found at source ${v?.source}`,
      });
      continue;
    }
    out.set(c.label, {
      outcome: "clear",
      why: `${said.map(({ r, v }) => `${r.model} found it described at source ${v?.source}`).join(" and ")}, and both caught the test claims`,
    });
  }
  return out;
}
