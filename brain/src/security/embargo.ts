// The embargo (core/src/disclosure.ts; SECURITY.md, T9): findings that may be undisclosed
// vulnerabilities, kept privately on the devbox and nowhere else. Nothing here is ever written to
// knowledge/, counted in the review queue, put in a run log or sent to the public feed. The admin
// shows each item with the project's responsible-disclosure path. None waits for the owner: the
// gate lifts its own holds, the disclosure review clears or refuses research candidates, and a
// lab hold closes when a later run answers it or after LAB_HOLD_DAYS (disclosurereview.ts). The
// owner may still release or dismiss one first.
//
//   var/embargo/<id>.json      one finding: what, why it was held, the detail, where to report it
//   var/embargo/closed.jsonl   how each was closed (the owner's decision, lifted, cleared,
//                              refused or closed), when, and why
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  type DisclosureContact,
  disclosureContacts,
  disclosurePath,
  LAB_PROJECT_LABEL,
  type LabProject,
} from "@blocklore/core";
import { EmbargoView } from "@blocklore/core/control";
import { VAR } from "../env.ts";

export const EMBARGO_DIR = process.env.BLOCKLORE_EMBARGO_DIR || path.join(VAR, "embargo");

export interface EmbargoItem {
  /** Stable for the same finding: a hash of its kind and key. */
  id: string;
  kind: "lab" | "research";
  /** When it was first held. */
  at: string;
  /** A short private title for the owner: the test or the candidate id. */
  title: string;
  /** Why the disclosure gate held it, in the gate's words. */
  reasons: string[];
  /** Where to report it privately. */
  contacts: DisclosureContact[];
  /** The full finding: a lab run with its logs' tail, or the candidate with its sources. */
  detail: unknown;
}

const file = (id: string) => path.join(EMBARGO_DIR, `${id}.json`);

/** Holds a finding. Holding the same finding again keeps its first time and updates the rest. */
export function hold(input: {
  kind: EmbargoItem["kind"];
  key: string;
  title: string;
  reasons: string[];
  /** The finding's text, read for the projects to report it to. */
  text: string;
  /**
   * The projects to report it to, by name, when the finding says whose it is (an LND, LDK,
   * Eclair or Core Lightning lab run).
   */
  projects?: string[];
  detail: unknown;
  at: string;
}): EmbargoItem {
  mkdirSync(EMBARGO_DIR, { recursive: true, mode: 0o700 });
  const id = createHash("sha256").update(`${input.kind}\n${input.key}`).digest("hex").slice(0, 16);
  const prev = readItem(id);
  const named = input.projects ? disclosureContacts(input.projects) : [];
  const item: EmbargoItem = {
    id,
    kind: input.kind,
    at: prev?.at ?? input.at,
    title: input.title.slice(0, 200),
    reasons: input.reasons,
    contacts: named.length ? named : disclosurePath(input.text),
    detail: input.detail,
  };
  writeFileSync(file(id), `${JSON.stringify(item, null, 2)}\n`, { mode: 0o600 });
  return item;
}

export function readItem(id: string): EmbargoItem | null {
  if (!/^[0-9a-f]{16}$/.test(id) || !existsSync(file(id))) return null;
  return JSON.parse(readFileSync(file(id), "utf8")) as EmbargoItem;
}

/** Everything held, oldest first. */
export function listEmbargo(): EmbargoItem[] {
  if (!existsSync(EMBARGO_DIR)) return [];
  return readdirSync(EMBARGO_DIR)
    .filter((f) => /^[0-9a-f]{16}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(path.join(EMBARGO_DIR, f), "utf8")) as EmbargoItem)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

/**
 * One item as the admin shows it to the owner (EmbargoView in core/src/control.ts): what was found,
 * why it was held and where to report it. It goes only to the owner's signed-in admin.
 */
export function embargoView(item: EmbargoItem): EmbargoView {
  const d = (item.detail ?? {}) as {
    candidate?: { statement?: string; sources?: { url?: string; quote?: string }[] };
    run?: {
      project?: LabProject;
      version?: string;
      tests?: { name: string; ok: boolean }[];
      verified?: { sha256?: boolean; signatures?: number | null };
    };
    lnd?: { required?: number | null };
    ldk?: { signature?: { signer?: string | null } | null };
    eclair?: { key?: { name?: string; fingerprint?: string } | null };
    tail?: string;
  };
  let summary = item.title;
  if (d.candidate?.statement) summary = d.candidate.statement;
  else if (d.run) {
    const failed = (d.run.tests ?? []).filter((t) => !t.ok).map((t) => t.name);
    const sigs = d.run.verified?.signatures;
    const project = d.run.project ?? "bitcoin-core";
    const matched = d.run.verified?.sha256;
    summary = [
      `${LAB_PROJECT_LABEL[project]} ${d.run.version ?? "?"}: ${failed.length ? `failed ${failed.join(", ")}` : "every test passed"}.`,
      project === "ldk"
        ? `The source checked out ${matched ? "is" : "is not"} the commit the release tag names.`
        : project === "eclair"
          ? `The eclair-node zip ${matched ? "matched the signed SHA256SUMS and names the commit checked out" : "did not match the signed SHA256SUMS, or does not name the commit checked out"}.`
          : `${project === "lnd" ? "The signed manifest" : project === "cln" ? "The source zip against SHA256SUMS" : "SHA256SUMS"} ${matched ? "matched" : "did not match"}.`,
      sigs === null || sigs === undefined
        ? "Signatures were not checked."
        : project === "lnd"
          ? `${sigs} good maintainer signatures; LND requires ${d.lnd?.required ?? "?"}.`
          : project === "ldk"
            ? `The tag's signature ${sigs > 0 ? `was good, by ${d.ldk?.signature?.signer ?? "a listed maintainer"}` : "was not good by any maintainer LDK's SECURITY.md lists"}.`
            : project === "eclair"
              ? `SHA256SUMS.asc's signature ${sigs > 0 ? `was good, by ${d.eclair?.key?.name ?? "the key its notes name"} (${d.eclair?.key?.fingerprint ?? "?"})` : "was not good by the key Eclair's release notes name"}.`
              : project === "cln"
                ? `${sigs} good signatures by keys Core Lightning's SECURITY.md lists.`
                : `${sigs} good builder signatures.`,
    ].join(" ");
  }
  return EmbargoView.parse({
    id: item.id,
    kind: item.kind,
    at: item.at,
    title: item.title.slice(0, 200),
    reasons: item.reasons.slice(0, 10).map((r) => r.slice(0, 300)),
    contacts: item.contacts.slice(0, 10).map(({ project, email, policy }) => ({
      project,
      email,
      policy,
    })),
    summary: summary.slice(0, 2000),
    sources: (d.candidate?.sources ?? []).slice(0, 20).map((s) => ({
      url: s.url ?? null,
      quote: s.quote ?? null,
    })),
    tail: d.tail ? d.tail.slice(-4000) : null,
  });
}

export type Decision = "release" | "dismiss";

/**
 * What releasing does, per kind: the lab publishes the run as it stands, research moves the
 * candidate into the ordinary review queue (the evaluator still decides it). Registered by
 * the modules that own each kind, so this file stays free of their dependencies.
 */
const releasers = new Map<EmbargoItem["kind"], (item: EmbargoItem) => Promise<string>>();
export function onRelease(kind: EmbargoItem["kind"], fn: (item: EmbargoItem) => Promise<string>) {
  releasers.set(kind, fn);
}

/** The owner's decision on one item. Dismiss forgets it; release hands it to its kind. */
export async function decide(id: string, decision: Decision, at: string): Promise<string> {
  const item = readItem(id);
  if (!item) throw new Error(`no embargoed finding ${id}`);
  let note = "dismissed: nothing was published";
  if (decision === "release") {
    const fn = releasers.get(item.kind);
    if (!fn) throw new Error(`nothing can release a ${item.kind} finding`);
    note = await fn(item);
  }
  close(item, decision, at, note);
  return note;
}

/** How a hold is closed without the owner (disclosurereview.ts). */
export type Settled = "cleared" | "refused" | "closed";

/**
 * Closes a hold decided without the owner: cleared (its candidate went on to the review queue),
 * refused or closed (nothing was published).
 */
export function settle(item: EmbargoItem, decision: Settled, at: string, note: string): void {
  const d = item.detail as {
    candidate?: { id: string; statement: string; topics?: string[] };
    pending?: { candidate: { id: string; statement: string; topics?: string[] } } | null;
  } | null;
  const c = d?.pending?.candidate ?? d?.candidate;
  // A refused draft is research's own words; it is kept so the next run on its topic can draft it
  // again from a write-up (redraft.ts), never shown anywhere public.
  close(
    item,
    decision,
    at,
    note,
    c && item.kind === "research"
      ? { claim: c.id, topic: c.topics?.[0] ?? "", statement: c.statement }
      : undefined,
  );
}

/** One line of closed.jsonl as written. */
export interface ClosedLine {
  id: string;
  kind: EmbargoItem["kind"];
  title: string;
  decision: Decision | "lifted" | Settled;
  at: string;
  note: string;
  claim?: string;
  topic?: string;
  statement?: string;
}

/** Every hold closed so far, oldest first. */
export function closedLines(): ClosedLine[] {
  const f = path.join(EMBARGO_DIR, "closed.jsonl");
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as ClosedLine];
      } catch {
        return [];
      }
    });
}

/**
 * Closes a hold the disclosure gate itself no longer makes (security/gate.ts, `liftHolds`). It is
 * recorded beside the owner's decisions, as the gate's.
 */
export function lift(item: EmbargoItem, at: string, note: string): void {
  close(item, "lifted", at, note);
}

function close(
  item: EmbargoItem,
  decision: Decision | "lifted" | Settled,
  at: string,
  note: string,
  draft?: { claim: string; topic: string; statement: string },
) {
  const line: ClosedLine = {
    id: item.id,
    kind: item.kind,
    title: item.title,
    decision,
    at,
    note,
    ...draft,
  };
  appendFileSync(path.join(EMBARGO_DIR, "closed.jsonl"), `${JSON.stringify(line)}\n`, {
    mode: 0o600,
  });
  rmSync(file(item.id));
}
