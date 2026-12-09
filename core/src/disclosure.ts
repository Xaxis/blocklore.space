// The disclosure gate (SECURITY.md, T9; EDITORIAL.md, "Security findings"): nothing undisclosed
// ever publishes. Code decides, not a model, and it decides before the gate and the evaluator:
//
//   a research candidate that may describe a weakness with no public advisory, and
//   a lab run in which any test failed or the release did not verify,
//
// are embargoed: they never reach knowledge/, the review counts, the run log, the feed, the site or
// Nostr. They are kept privately, shown in the admin with the responsible-disclosure path of the
// project concerned, and decided without the owner (disclosurereview.ts); the owner may still
// release or dismiss one first. The gate lifts a hold of its
// own only when this rule, with what is public by then, would no longer make it
// (brain/src/security/gate.ts, `liftHolds`); a lab finding only once a later run of its release,
// verified, passes every test it failed (brain/src/security/lab.ts, `supersedeLabHolds`).
//
// A candidate in its sources' own words (`inSourcesWords`: it cites no code, and every word that
// makes it read as a finding is in one of its quotes) is what those sources published, not a
// finding of ours. It passes only where every quote is confirmed at its source before anything
// about it is public: the evaluator's queue, where the recheck comes first and rejections are
// withheld, and claims already published, whose quotes were found to publish.
//
// The rule errs toward holding: a false hold costs a night; a false release could hurt people.
// Since 2026-12-09 no hold waits for the owner (disclosurereview.ts): two verifiers on different
// models clear a held candidate whose own sources already describe it, and code refuses the rest.
// Pure: everything comes in as arguments.
import type { Claim, Source } from "./schema.ts";

/** Each project's published way to report a vulnerability privately. */
export const DISCLOSURE = [
  {
    project: "Bitcoin Core",
    email: "security@bitcoincore.org",
    policy: "https://github.com/bitcoin/bitcoin/blob/master/SECURITY.md",
    advisories: "https://bitcoincore.org/en/security-advisories/",
    match: /bitcoin core|bitcoind|\bp2p\b|consensus|mempool|validation|regtest/i,
  },
  {
    project: "libsecp256k1",
    email: "secp256k1-security@bitcoincore.org",
    policy: "https://github.com/bitcoin-core/secp256k1/blob/master/SECURITY.md",
    advisories: "https://github.com/bitcoin-core/secp256k1/security/advisories",
    match: /secp256k1|schnorr|ecdsa|musig/i,
  },
  {
    project: "LND",
    email: "security@lightning.engineering",
    policy: "https://github.com/lightningnetwork/lnd/blob/master/SECURITY.md",
    advisories: "https://github.com/lightningnetwork/lnd/security/advisories",
    match: /\blnd\b/i,
  },
  {
    project: "Core Lightning",
    email: "security@blockstream.com",
    policy: "https://github.com/ElementsProject/lightning/blob/master/SECURITY.md",
    advisories: "https://github.com/ElementsProject/lightning/security/advisories",
    match: /core lightning|c-lightning|\bcln\b/i,
  },
  {
    project: "Eclair",
    email: "security@acinq.fr",
    policy: "https://github.com/ACINQ/eclair/blob/master/SECURITY.md",
    advisories: "https://github.com/ACINQ/eclair/security/advisories",
    match: /eclair/i,
  },
  {
    project: "LDK",
    email: "security@lightningdevkit.org",
    policy: "https://github.com/lightningdevkit/rust-lightning/blob/main/SECURITY.md",
    advisories: "https://github.com/lightningdevkit/rust-lightning/security/advisories",
    match: /\bldk\b|rust-lightning|lightning dev ?kit/i,
  },
] as const;

export interface DisclosureContact {
  project: string;
  email: string;
  policy: string;
  advisories: string;
}

/**
 * Where to report a finding privately: the projects its text names, and always Bitcoin Core,
 * whose security team also handles protocol-level issues.
 */
export function disclosurePath(text: string): DisclosureContact[] {
  const hits = DISCLOSURE.filter((d) => d.match.test(text));
  const core = DISCLOSURE[0];
  const list = hits.some((d) => d.project === core.project) ? hits : [core, ...hits];
  return list.map(({ project, email, policy, advisories }) => ({
    project,
    email,
    policy,
    advisories,
  }));
}

/** The private reporting paths of the projects named, in DISCLOSURE's order; unknown names none. */
export function disclosureContacts(projects: readonly string[]): DisclosureContact[] {
  return DISCLOSURE.filter((d) => projects.includes(d.project)).map(
    ({ project, email, policy, advisories }) => ({ project, email, policy, advisories }),
  );
}

/** Words that make a statement a security finding. */
const SENSITIVE =
  /\b(vulnerab\w*|exploit\w*|CVE-\d{4}-\d+|GHSA(-[0-9a-z]{4}){3}|attack\w*|denial[ -]of[ -]service|DoS|crash\w*|remote code|security (flaw|bug|hole|issue|weakness)\w*|flaw\w*|weakness\w*|backdoor\w*|steal\w*|theft|inflation bug|consensus (bug|failure|split|flaw)\w*|chain split|memory exhaustion|out of memory|OOM|(node|block|download|peer|processing) stall\w*|stall(s|ed|ing)? (a |the )?(node|block|download|peer)\w*|malleat\w*|bypass\w*)\b/i;

/** Words that say a weakness is not fixed or not public: these need an advisory, whatever else. */
const UNPATCHED =
  /\b(unpatched|unfixed|not (yet )?(been )?(fixed|patched|disclosed|addressed|mitigated)|no (known )?(fix|patch|mitigation)|without (a )?(fix|patch)|zero[- ]day|0[- ]day|undisclosed|embargo\w*|(remains?|still|currently) (vulnerable|exploitable|affected|open to)|is vulnerable|are vulnerable|can be exploited|could be exploited)\b/i;

/**
 * A source that records a disclosure: a published security advisory or CVE record. A finding that
 * cites one is about something the responsible party has already made public.
 */
export function isDisclosureSource(url: string | undefined): boolean {
  if (!url) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  const host = u.hostname.replace(/^www\./, "");
  const p = u.pathname;
  // Bitcoin Core's disclosure posts are slugged with hyphens and with underscores alike
  // (disclose-header-spam, disclose_upnp_rce).
  if (host === "bitcoincore.org")
    return (
      /^\/en\/security-advisories\/?$/.test(p) ||
      /^\/en\/\d{4}\/\d{2}\/\d{2}\/(disclose|notice|cb-stall)[a-z0-9_-]*\/?$/.test(p)
    );
  // bitcoin.org's alerts: the network-wide warnings it published, such as the 2013 Android one.
  if (host === "bitcoin.org") return /^\/en\/alert\/\d{4}-\d{2}-\d{2}-[a-z0-9-]+\/?$/.test(p);
  // Optech's list of responsible disclosures, kin to the wiki's list of CVEs below.
  if (host === "bitcoinops.org") return /^\/en\/topics\/responsible-disclosures\/?$/.test(p);
  if (host === "github.com")
    return /^\/[\w.-]+\/[\w.-]+\/security\/advisories\/GHSA(-[0-9a-z]{4}){3}\/?$/.test(p);
  if (host === "nvd.nist.gov") return /^\/vuln\/detail\/CVE-\d{4}-\d{4,}\/?$/.test(p);
  // NVD's CVE API answers for one record when asked by its id.
  if (host === "services.nvd.nist.gov")
    return (
      p === "/rest/json/cves/2.0" && /^CVE-\d{4}-\d{4,}$/.test(u.searchParams.get("cveId") ?? "")
    );
  if (host === "cve.org")
    return p === "/CVERecord" && /^CVE-\d{4}-\d{4,}$/.test(u.searchParams.get("id") ?? "");
  if (host === "cve.mitre.org") return /^CVE-\d{4}-\d{4,}$/.test(u.searchParams.get("name") ?? "");
  if (host === "en.bitcoin.it") return p === "/wiki/Common_Vulnerabilities_and_Exposures";
  return false;
}

/** The identifiers a text names: CVE and GHSA ids. */
export function advisoryIds(text: string): string[] {
  return [...text.matchAll(/\b(CVE-\d{4}-\d{4,}|GHSA(-[0-9a-z]{4}){3})\b/gi)].map((m) =>
    (m[1] as string).toUpperCase(),
  );
}

export interface DisclosureContext {
  /** Names under which a weakness is public knowledge: the threat map's terms and history refs. */
  knownTerms: readonly string[];
  /** CVE and GHSA ids that are public: from published advisories and the threat map. */
  knownIds: ReadonlySet<string>;
}

/** What the gate reads of a source: its URL, and its kind and quote when it has them. */
export type Cited = Pick<Source, "url"> & Partial<Pick<Source, "kind" | "quote">>;

/** Whether a text reads as a security finding: the words the gate screens for. */
export function readsAsFinding(text: string): boolean {
  return SENSITIVE.test(text);
}

/** Whether a text says a weakness is unfixed, undisclosed or still exploitable. */
export function saysUnfixed(text: string): boolean {
  return UNPATCHED.test(text);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const names = (text: string, term: string) =>
  new RegExp(`(^|[^A-Za-z0-9_])${escapeRe(term)}($|[^A-Za-z0-9_])`, "i").test(text);

/**
 * Why a candidate must be embargoed, or nothing when it may go on to the gate and the evaluator.
 * Held when it reads as a security finding and either
 *   says the weakness is unpatched or undisclosed, without citing an advisory, or
 *   names no advisory, no publicly known threat and no public CVE.
 * A CVE or GHSA id that no published advisory lists holds it too, unless it cites an advisory.
 * With `quotes`, the caller confirms every quote at its source before anything about the candidate
 * is public, so one in its sources' own words (inSourcesWords) names something publicly known.
 */
export function embargoReasons(
  c: Pick<Claim, "statement"> & { sources: Cited[] },
  ctx: DisclosureContext,
  opts: { quotes?: boolean } = {},
): string[] {
  const text = c.statement;
  if (!SENSITIVE.test(text)) return [];
  const disclosed = c.sources.some((s) => isDisclosureSource(s.url));
  const ids = advisoryIds(text);
  const reasons: string[] = [];
  const unknownIds = ids.filter((id) => !ctx.knownIds.has(id));
  if (unknownIds.length && !disclosed)
    reasons.push(`names ${unknownIds.join(", ")}, which no published advisory lists`);
  if (UNPATCHED.test(text) && !disclosed)
    reasons.push("says a weakness is unfixed or undisclosed, and cites no advisory");
  const known =
    ids.some((id) => ctx.knownIds.has(id)) || ctx.knownTerms.some((t) => names(text, t));
  if (!disclosed && !known && !reasons.length && !(opts.quotes && inSourcesWords(c)))
    reasons.push("reads as a security finding, and names no advisory or publicly known threat");
  return reasons;
}

/**
 * The gate reason for a candidate that passed the disclosure gate only in its sources' own words: it
 * goes to the evaluator, which confirms every quote before two verifiers read it, never straight out.
 */
export const SOURCES_WORDS = "a security subject in its sources' own words";

/** Code files, build files and configuration, by name. */
const CODE_FILE =
  /(\.(c|cc|cpp|cxx|h|hh|hpp|py|go|rs|scala|sc|java|kt|ts|tsx|js|mjs|sh|bash|sql|proto|cmake|m4|ac|am|in|mk|toml|ya?ml|json|lock|nix)|\/(Makefile|CMakeLists\.txt|Dockerfile))$/i;

/**
 * A source a program is built from rather than writing about one: code or a commit by kind, a code
 * or build file by name, or a change (a commit, a comparison, a pull request's files or a patch).
 * Whatever its kind says, a URL that names code is code.
 */
export function isCodeSource(s: Cited): boolean {
  if (s.kind === "code" || s.kind === "commit") return true;
  if (!s.url) return false;
  let p: string;
  try {
    p = new URL(s.url).pathname;
  } catch {
    return true;
  }
  return (
    CODE_FILE.test(p) ||
    /\/(commit|commits|compare)\//.test(p) ||
    /\/pull\/\d+\/(files|commits)\b/.test(p) ||
    /\.(diff|patch)$/i.test(p)
  );
}

const FINDING_WORDS = new RegExp(SENSITIVE.source, "gi");

/** The words that make a text read as a finding, each by its first five letters: "attacker" and
 * "attacks" are one word, "theft" and "steal" two. */
const findingWords = (text: string) =>
  [...text.matchAll(FINDING_WORDS)].map((m) =>
    m[0]
      .toLowerCase()
      .replace(/[\s-]+/g, " ")
      .slice(0, 5),
  );

/**
 * Whether a candidate that reads as a security finding says it in its sources' own words: it cites
 * no code, and every word that makes it read as a finding is in one of its quotes. A finding of our
 * own, read out of code, cannot be: it would need the code to say it. Words alone, not their
 * order: the verifiers judge whether the sources say what the claim says.
 */
export function inSourcesWords(c: Pick<Claim, "statement"> & { sources: Cited[] }): boolean {
  if (c.sources.length === 0 || c.sources.some(isCodeSource)) return false;
  const quoted = c.sources.flatMap((s) => findingWords(s.quote ?? ""));
  const said = findingWords(c.statement);
  return (
    said.length > 0 && said.every((w) => quoted.some((q) => q.startsWith(w) || w.startsWith(q)))
  );
}

export interface LabOutcome {
  project?: "bitcoin-core" | "lnd" | "ldk" | "eclair" | "cln";
  verified: { sha256: boolean; signatures: number | null };
  tests: { name: string; ok: boolean }[];
}

/**
 * Why a lab run must be embargoed: any failed test, or a release that did not verify (an LND
 * release short of the signatures LND requires, an LDK tag no listed maintainer signed, an Eclair
 * release whose SHA256SUMS the key its notes name did not sign, or Core Lightning sums with no good
 * signature by a key its SECURITY.md lists, fails its release check).
 */
export function labEmbargo(run: LabOutcome): string[] {
  const reasons: string[] = [];
  const said = {
    "bitcoin-core": {
      sha256: "the release tarball did not match SHA256SUMS",
      signatures: "no builder signature over SHA256SUMS was good",
    },
    lnd: {
      sha256: "the source tarball did not match LND's signed manifest",
      signatures: "no maintainer signature over the manifest was good",
    },
    ldk: {
      sha256: "the source checked out is not the commit LDK's release tag names",
      signatures:
        "no signature on LDK's release tag by a maintainer its SECURITY.md lists was good",
    },
    eclair: {
      sha256:
        "the eclair-node zip did not match Eclair's signed SHA256SUMS, or does not name the commit checked out",
      signatures: "no signature over SHA256SUMS by the key Eclair's release notes name was good",
    },
    cln: {
      sha256: "the source zip did not match Core Lightning's SHA256SUMS",
      signatures:
        "no signature over Core Lightning's SHA256SUMS by a key its SECURITY.md lists was good",
    },
  }[run.project ?? "bitcoin-core"];
  if (!run.verified.sha256) reasons.push(said.sha256);
  if (run.verified.signatures === 0) reasons.push(said.signatures);
  const failed = run.tests.filter((t) => !t.ok).map((t) => t.name);
  if (failed.length) reasons.push(`failed: ${failed.join(", ")}`);
  return reasons;
}

/**
 * True when a text names any of the needles (claim ids, CVE ids): the publisher uses it to keep an
 * embargoed finding's traces out of a run's public log.
 */
export function mentionsAny(text: string, needles: readonly string[]): boolean {
  return needles.some((n) => n.length >= 3 && names(text, n));
}
