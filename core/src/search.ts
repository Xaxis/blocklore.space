// Retrieval over claims: BM25 with prefix and light fuzzy matching (MiniSearch). Ask the Brain's
// grounding and the site's search both use it, so an answer can only cite what search can find.
// No stemming: Porter, plural folding and indexing each word with its stem all measured neutral or
// worse on the bench (2026-12-24). Plurals carry meaning here ("BIPs" lists them), and the rank 1
// and 2 swaps cost what the rescued misses gained.
import MiniSearch from "minisearch";
import type { BundleClaim } from "./bundle.ts";
import { DEPTH_RANK, type Depth } from "./schema.ts";

export interface Hit {
  id: string;
  score: number;
}

interface Doc {
  id: string;
  statement: string;
  name: string;
  topics: string;
  where: string;
  locators: string;
}

export const STOP = new Set(
  "a an and are as at be by does do for from how in is it of on or that the this to was what when where which who why will with can i my you your".split(
    " ",
  ),
);

export function buildIndex(claims: BundleClaim[]): MiniSearch<Doc> {
  const ms = new MiniSearch<Doc>({
    fields: ["statement", "name", "topics", "where", "locators"],
    storeFields: ["kind"],
    // Words, numbers and underscores, so an opcode such as OP_RETURN stays one term.
    tokenize: (text) => text.split(/[^\p{L}\p{N}_]+/u).filter(Boolean),
    // A lone letter is what an apostrophe leaves ("what's", "channel's", "don't"), never a word a
    // reader searches by; a lone digit can be (BOLT 7).
    processTerm: (t) => {
      const term = t.toLowerCase();
      return STOP.has(term) || /^\p{L}$/u.test(term) ? null : term;
    },
    searchOptions: {
      boost: { statement: 3, name: 1.5, topics: 1.5, where: 1, locators: 0.5 },
      prefix: (term) => term.length > 3,
      fuzzy: (term) => (term.length > 5 ? 0.15 : false),
      combineWith: "OR",
    },
  });
  ms.addAll(
    claims.map((c) => ({
      id: c.id,
      statement: c.statement,
      // A claim's id names its subject in a few words (halvings-and-supply.coinbase-maturity).
      name: c.id.slice(c.id.indexOf(".") + 1).replaceAll("-", " "),
      kind: c.kind,
      topics: c.topics.join(" ").replaceAll("-", " "),
      where: c.shownIn.map((s) => s.title).join(" "),
      locators: c.sources.map((s) => `${s.title} ${s.locator}`).join(" "),
    })),
  );
  return ms;
}

/**
 * Words readers use for things the claims name otherwise, as a Bitcoin glossary would pair them.
 * Each match adds the store's terms to the query; nothing is removed.
 */
const SYNONYMS: [RegExp, string][] = [
  [/\b(block|mining|miner'?s?) rewards?\b|\brewards? per block\b/i, "subsidy"],
  [
    /\bnew(ly)? (issued |minted |created )?(coins|bitcoins?|btc)\b|\bissuance\b|\binflation\b|\bmonetary (policy|supply)\b/i,
    "subsidy circulation",
  ],
  [
    /\bdifficulty (adjust|chang)\w*|\bhow hard\b.*\bmin(e|ing)\b|\brebalanc\w*/i,
    "retarget target difficulty",
  ],
  [/\b(segwit|witness) discount\b/i, "witness weight units scale factor"],
  [/\b(fresh(ly)?|newly) mined\b|\bmined coins\b/i, "coinbase maturity"],
  [
    /\b(lost|burn(ed|t)?|destroyed|unspendable) (forever|coins|bitcoins?|btc)\b|\bcoins? (are |is )?(lost|burned|destroyed)\b|\blost forever\b/i,
    "unspendable unclaimed",
  ],
  [
    /\bcheat\w*|\b(old|earlier|outdated|previous) (balance|state|channel state)\b/i,
    "revocation revoked commitment penalty",
  ],
  [/\bforce[- ]clos\w*|\bunilateral(ly)? clos\w*/i, "to_self_delay commitment broadcast delay"],
  [
    /\bchange (address|output)\b|\b(went|goes|came|sent) back to\b|\b(go(ing)?|com(e|es|ing)) back to (me|my|myself|a new|the sender)\b|\bleft ?over\b/i,
    "change remainder outputs",
  ],
  [/\b(speed(s|ing)? up|stuck|unstick|confirm\w* faster|bump\w*)\b/i, "cpfp rbf replace fee bump"],
  [
    /\blast bitcoin\b|\bfinal (bitcoin|coin)\b|\bstops? (completely|for good)\b|\brun(s)? out\b/i,
    "subsidy zero",
  ],
  [
    /\bhow many (bitcoins?|btc|coins)\b|\b(total|max(imum)?|fixed|final|hard) (supply|cap|amount)\b|\bsupply (cap|limit)\b|\bcapped\b|\b21 ?(million|m)\b/i,
    "21 million total issue max_money",
  ],
  [
    /\b51 ?(%|percent)|\bmajority (of (the )?)?(hash ?(rate|power)|mining( power)?|miners)\b|\bmajority attack\b/i,
    "majority attacker outpaces honest chain reverse",
  ],
  [
    /\bhow (long|fast|quickly)\b.*\b(confirm\w*|transaction|payment|transfer|block)\b|\bconfirmation times?\b|\bblock times?\b/i,
    "every 10 minutes block confirmations",
  ],
  [
    /\b(new|fresh|different|another) (receiv\w* )?address(es)? (every|each)\b|\baddress(es)? (is |are |keeps? |always )?(chang\w*|different|new) (every|each)\b/i,
    "new key pair each transaction address reuse",
  ],
  [/\bunspent (transaction )?outputs\b|\bhow many utxos\b/i, "utxo set unspent outputs"],
  [/\bhash(ing)? (function|algorithm)s?\b/i, "double sha 256"],
  [/\bhash ?rate\b|\bhash(ing)? power\b/i, "hashrate mining difficulty proof of work"],
  [/\bbackdat\w*|\b(fake|false|wrong) timestamps?\b|\btimestamps? rules?\b/i, "median time past"],
  [
    /\bfees? (go(es)? up|went up|ris\w*|spik\w*|jump\w*|increas\w*|so high)\b|\b(high|rising|expensive) fees?\b/i,
    "limited block space compete inclusion",
  ],
  [/\block(s|ed|ing)? in\b/i, "locked in lock-in activated"],
  [
    /\b(pick|choos|select)\w* (exactly )?(which|what|specific|particular|individual) (coins|utxos|outputs|inputs)\b|\bmanual(ly)? (coin|utxo|input) selection\b/i,
    "coin control",
  ],
  [
    /\b(backup|recovery|fallback|alternative|hidden) (script|path|spending condition|condition)s?\b/i,
    "script path alternative conditions reveal",
  ],
  [
    /\b(energy|power|electricity) (use|usage|consumption|cost|waste)\b|\b(uses?|wastes?|consumes?|burns?) (so much |too much |a lot of )?(energy|power|electricity)\b/i,
    "electricity computer time resources mining costs",
  ],
  [
    /\b(right now|these days|nowadays|at the moment|currently|today|at present|presently)\b/i,
    "current",
  ],
  [
    /\b(go(es)?|went|gone|going) live\b|\b(turn|switch)(s|ed)? on\b|\bkick(s|ed)? in\b|\b(took|take|takes) effect\b/i,
    "activated activation enforced height",
  ],
  [
    /\bwhen (did|was|were|is|will) .*\b(activat\w*|go(es)? live|went live|enforced)\b/i,
    "activated mainnet at block mined on",
  ],
  // The claims say "halving"; a plural asks for the list of them.
  [/\bhalvings\b/i, "halving first second third fourth"],
  [/\b(very )?first (ever )?block\b|\bblock (0|zero)\b/i, "genesis"],
  [
    /\btypos?\b|\bmistyp\w*|\bmisspel\w*|\bwrong (character|letter|digit)s?\b/i,
    "error detection checksum characters",
  ],
  [/\bpay[- ]to[- ]taproot\b/i, "p2tr bc1p"],
  [
    /\bminer(s|['’]s|s['’])? (income|earnings?|revenue|profits?)\b|\bminers? (earn|make|get paid)\b/i,
    "miner revenue",
  ],
  [
    /^(?=.*\b(bips?|proposals?|drafts?)\b).*\b(abandon\w*|gave up|give(s|n)? up|stall\w*|dead|inactive)\b/i,
    "stalled closed status",
  ],
  [
    /^(?=.*\b(rout\w*|forward\w*)\b).*\b(charge\w*|earn\w*|fees?|costs?)\b/i,
    "routing fee base fee proportional",
  ],
  [
    /\b(can'?t|cannot|unable to|not able to) receive\b|\b(nobody|no one|no-one) can (pay|send)\b/i,
    "inbound liquidity receive",
  ],
  [
    /\b(chang|alter|modif|tweak|edit|mutat)\w* (\w+ ){0,2}(transaction'?s? (id|hash)|txid)s?\b|\b(transaction (id|hash)|txid)s? (\w+ ){0,2}(chang|alter|modif)\w*/i,
    "malleability txid",
  ],
  [
    /\b(tiny|unknown|unexpected|random|mystery|unsolicited|unrequested) (amounts?|payments?|deposits?|coins?|transactions?|sats|satoshis)\b|\bdidn'?t (ask|expect)\b|\bnever asked\b/i,
    "dust attack address reuse",
  ],
  [
    /\b(lowest|minimum|smallest|cheapest|least) (possible |allowed )?(fee|fee ?rate)s?\b/i,
    "minimum relay fee rate minrelaytxfee",
  ],
  [
    /^(?=.*\b(transactions?|payments?|txs?)\b).*\b(disappear\w*|vanish\w*|dropped|purged|forgotten|evicted|expired)\b/i,
    "mempool evicts expiry removes unconfirmed",
  ],
  [
    /\b(longest|heaviest|real|true|correct|valid) chain\b|\bwhich chain\b|\b(two|competing|rival) (versions of the )?chains\b|\bchains? compet\w*/i,
    "most accumulated proof of work chain",
  ],
  [
    /\bhow many confirmations\b|\b(enough|wait for|need) (\d+ )?confirmations\b/i,
    "confirmation redoing proof of work",
  ],
  [
    /\b(point|refer|referenc|link|identif)\w* (at |to )?(the |an |a )?(coin|output|utxo|previous output|earlier output)s?\b/i,
    "outpoint",
  ],
  [
    /\b(award|pay|give|grant)s? (itself|themselves|himself|herself)\b|\b(print|mint)\w* (more|extra|additional|its own) (coins|bitcoins?|btc|money)\b|\bclaim (more|extra)\b/i,
    "coinbase claim at most subsidy plus fees",
  ],
  [
    /^(?=.*\bminers?\b).*\b(switch(ed|es)? off|turn(ed|s)? off|shut(s|ting)? (down|off)|go(es|ing)? offline|went offline|quit|stop(ped|s)? mining)\b/i,
    "difficulty fixed blocks arrive slower next adjustment",
  ],
  [
    /\bwhat (do|does|are) (bitcoin )?min(ers?|ing) (actually |really )?(do|doing)\b/i,
    "mining guessing search hash target",
  ],
  // Asked of Bitcoin itself, the white paper's own opening says what it is.
  [
    /^\s*(what('s| is)|define|explain) (bitcoin|btc)\s*\??\s*$/i,
    "peer-to-peer electronic cash white paper",
  ],
];

export function expandQuery(query: string): string {
  const extra = SYNONYMS.filter(([re]) => re.test(query)).map(([, terms]) => terms);
  return extra.length ? `${query} ${extra.join(" ")}` : query;
}

/**
 * Phrases that ask how to say it, not what: "in plain English" would otherwise find the BIP 39
 * English word list.
 */
const FILLER =
  /\b(in (plain|simple|everyday|layman'?s'?|laymen'?s'?) (english|terms|words|language)|like i'?m (five|5|a child)|eli5|for (a |an )?(beginner|newbie|newcomer|dummy|dummies|noob)s?|simply put|in a nutshell)\b/gi;

/** "What is X" questions want the definition first; other kinds still compete on their words. */
const DEFINITIONAL = /^\s*(what('s| is| are)|define|definition of|meaning of|what does .+ mean)\b/i;

/** A "what is" question's subject: "what is a utxo" asks about ["utxo"]. */
function definitionSubject(query: string): string[] {
  return specificWords(query.replace(DEFINITIONAL, "")).toLowerCase().split(" ").filter(Boolean);
}

/**
 * Whether a topic's own definition (`<topic>.what-it-is`) is what a "what is" question asks for:
 * every word of its subject begins a word of the topic's slug or title ("utxo" in "UTXO model",
 * "lightning" in "Lightning Network"). Other definitions on the topic name its parts, so the kind
 * alone cannot tell them apart.
 */
function definesTopic(c: BundleClaim, subject: readonly string[]): boolean {
  if (!subject.length || !c.id.endsWith(".what-it-is")) return false;
  const topic = c.id.slice(0, c.id.indexOf("."));
  const title = c.shownIn.find((s) => s.kind === "topic" && s.slug === topic)?.title ?? "";
  const words = `${topic} ${title}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean);
  return subject.every((w) => words.some((t) => t.startsWith(w)));
}

/**
 * How much of a definition's name the question's subject covers, 0 to 1: the share of the words
 * naming it in its id, past those that only mark a definition (`MARKS`), that begin with a subject
 * word or begin one (plurals, "limit" for "limited"). A topic's own definition (`what-it-is`) is
 * named by its topic. "What is a channel" covers all of lightning.channel and half of
 * lightning.channel-jamming; "what are Schnorr signatures" none of quantum-migration.what-it-is,
 * which only mentions them.
 */
function named(c: BundleClaim, subject: readonly string[]): number {
  const split = (s: string) =>
    s
      .toLowerCase()
      .split(/[^\p{L}\p{N}_]+/u)
      .filter((w) => w && !MARKS.has(w) && !/^(bip|bolt)\d+$/.test(w));
  const dot = c.id.indexOf(".");
  const own = split(c.id.slice(dot + 1));
  const naming = own.length ? own : split(c.id.slice(0, dot));
  const hit = naming.filter((n) => subject.some((w) => n.startsWith(w) || w.startsWith(n))).length;
  return naming.length ? hit / naming.length : 0;
}

/**
 * Words in a definition's id that mark it as one, join its subject's words or number its spec
 * (bip340, bolt12), rather than name its subject.
 */
const MARKS = new Set(
  "what it is a an the definition defined meaning and or of vs versus in on for to".split(" "),
);

/** The best claims for a query, current ones only, optionally capped at a reader's depth. */
export function searchClaims(
  index: MiniSearch<Doc>,
  claims: Record<string, BundleClaim>,
  query: string,
  opts: { limit?: number; maxDepth?: Depth } = {},
): Hit[] {
  const limit = opts.limit ?? 10;
  // What is left may open with the filler's comma: "in plain English, what is a BIP".
  const asked = query.replace(FILLER, " ").replace(/^[\s\p{P}]+/u, "");
  const definitional = DEFINITIONAL.test(asked);
  const subject = definitional ? definitionSubject(asked) : [];
  return index
    .search(expandQuery(asked), {
      boostDocument: (id, _term, stored) => {
        if (!definitional) return 1;
        const c = claims[id as string];
        return (
          (stored?.kind === "definition" && c ? 1 + 1.5 * named(c, subject) : 1) *
          (c && definesTopic(c, subject) ? 3 : 1)
        );
      },
    })
    .filter((r) => {
      const c = claims[r.id as string];
      if (!c || c.status === "superseded") return false;
      return opts.maxDepth ? DEPTH_RANK[c.depth] <= DEPTH_RANK[opts.maxDepth] : true;
    })
    .slice(0, limit)
    .map((r) => ({ id: r.id as string, score: r.score }));
}

/**
 * Words that never place a question on a topic: those nearly every question about Bitcoin carries,
 * and the filler of any English question ("so", "now", "happens"), which a scope also has. Only
 * placement drops them; search keeps its own stop words (`STOP`), which the retrieval bench tunes.
 */
const GENERIC = new Set(
  [
    "bitcoin bitcoins btc sat sats satoshi satoshis network use used using work works get gets",
    "so now right high low happen happens happened doing much many really very just there their they",
    "them about into than then also but not no if its has have had been being were would could",
    "should may might me we our us all any some more most other such only own same too between",
    "different difference mean means explain tell know need want way ways thing things someone",
    "something people actually still ever even make makes made good bad new like well each every",
  ]
    .join(" ")
    .split(" "),
);

/**
 * A question's own words: without stop words, filler and the words nearly every question about
 * Bitcoin carries ("bitcoin" alone matches the sources of almost every claim). Empty when nothing
 * is left.
 */
export function specificWords(q: string): string {
  // Format characters (zero-width spaces, direction marks) would split a word in two.
  return q
    .replace(/\p{Cf}/gu, "")
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((w) => w && !STOP.has(w.toLowerCase()) && !GENERIC.has(w.toLowerCase()))
    .join(" ");
}

/**
 * The agenda topic whose title and scope best match a question, including one nothing is
 * published on yet; null when the question has no words of its own or shares none with any scope.
 * With `strongOnly`, also null unless a title word or two of the question's words matched.
 * Pure.
 */
export function nearestScope(
  agenda: readonly { slug: string; title: string; scope: string }[],
  q: string,
  opts: { strongOnly?: boolean } = {},
): string | null {
  const words = specificWords(q);
  if (!words) return null;
  const ms = new MiniSearch<{ id: string; title: string; scope: string }>({
    fields: ["title", "scope"],
    tokenize: (text) => text.split(/[^\p{L}\p{N}_]+/u).filter(Boolean),
    processTerm: (t) => {
      const term = t.toLowerCase();
      return STOP.has(term) || GENERIC.has(term) ? null : term;
    },
    searchOptions: {
      // A topic's title names what it is; a word in another topic's long scope is weaker.
      boost: { title: 4, scope: 1 },
      prefix: (term) => term.length > 3,
      fuzzy: (term) => (term.length > 5 ? 0.15 : false),
      combineWith: "OR",
    },
  });
  ms.addAll(agenda.map((t) => ({ id: t.slug, title: t.title, scope: t.scope })));
  const hit = ms.search(words)[0];
  if (!hit) return null;
  // One word of a long scope is weak evidence ("legal" sits in privacy-tools' scope); a title word,
  // or two of the question's words, is not.
  const strong =
    hit.queryTerms.length >= 2 || Object.values(hit.match).some((f) => f.includes("title"));
  return strong || !opts.strongOnly ? String(hit.id) : null;
}

/**
 * Claims ordered by how near their statements are to a text such as a topic's scope: those sharing
 * its specific words first, the best match first, then the rest by id. Pure.
 */
export function byNearness<T extends { id: string; statement: string }>(
  claims: readonly T[],
  text: string,
): T[] {
  const ms = new MiniSearch<{ id: string; statement: string; name: string }>({
    fields: ["statement", "name"],
    tokenize: (t) => t.split(/[^\p{L}\p{N}_]+/u).filter(Boolean),
    processTerm: (t) => {
      const term = t.toLowerCase();
      return STOP.has(term) || GENERIC.has(term) ? null : term;
    },
    searchOptions: {
      boost: { statement: 2, name: 1 },
      prefix: (t) => t.length > 3,
      combineWith: "OR",
    },
  });
  ms.addAll(
    claims.map((c) => ({
      id: c.id,
      statement: c.statement,
      name: c.id.slice(c.id.indexOf(".") + 1).replaceAll("-", " "),
    })),
  );
  const words = specificWords(text);
  const score = new Map(words ? ms.search(words).map((r) => [String(r.id), r.score]) : []);
  const s = (id: string) => score.get(id) ?? 0;
  return [...claims].sort((a, b) => s(b.id) - s(a.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
