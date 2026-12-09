// One research run, start to finish (ARCHITECTURE.md, "Data flow of one claim"): the research
// role writes candidates, code checks them, the role repairs what failed (at most twice), a verifier
// with fresh context tries to falsify what is left, and the publisher merges what survives.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { byNearness, type Claim, heldBack, namesPhrase, threatPhrases } from "@blocklore/core";
import { loadStore } from "@blocklore/core/node";
import { parse } from "yaml";
import { z } from "zod";
import { prepareContext, runRole, UsageLimited } from "./agent.ts";
import { type ChainSource, chainSource } from "./chain.ts";
import { type ClaimReport, checkClaim, formatReport } from "./check.ts";
import { type Current, controlStore, readSettings } from "./control.ts";
import { checkDebates, isDebateReport } from "./debates.ts";
import { KNOWLEDGE, REVIEW, ROOT, remoteHead } from "./env.ts";
import { evaluatorFiles, VERIFY_TASK } from "./evaluator.ts";
import { heldBackSection } from "./heldback.ts";
import { ownerNotes } from "./plan.ts";
import { publish } from "./publish.ts";
import { refusedOnTopic, refusedSection, rejectedOnTopic, rejectedSection } from "./redraft.ts";
import { passesChecks, ruleIssues } from "./rulecheck.ts";
import { closedLines } from "./security/embargo.ts";
import { loadRun, runDir } from "./staging.ts";
import {
  claimYaml,
  listedFlags,
  loadPolicy,
  nowStamp,
  readLayout,
  readLayouts,
  readPending,
  topicYaml,
} from "./store.ts";

/**
 * context/elsewhere.tsv: every current claim published on another topic, one a line as id, tab,
 * statement, those nearest the topic's scope first. Research saw only its own topic's claims, so it
 * drafted again what another topic already said, and the verifiers then spent a session on each
 * only to reject it as a duplicate (BIP 30's rule under consensus-security, already published as
 * utxo-model.bip30). A layout may show a claim from another topic, so research can place it instead.
 */
export function elsewhereFile(
  claims: readonly Claim[],
  slug: string,
  scope: string,
): { count: number; text: string } {
  const other = claims.filter(
    (c) => !c.topics.includes(slug) && c.status !== "withdrawn" && c.status !== "superseded",
  );
  const lines = byNearness(other, scope).map(claimLine);
  return { count: lines.length, text: lines.join("") };
}

/** A claim or draft as one line of a context file: its id, a tab, its statement. */
/** The task's lines on what is already said: this topic's claims, other topics' and waiting drafts. */
export function whatExists(n: {
  existing: number;
  elsewhere: number;
  waiting: number;
  onTopic: number;
}): string[] {
  const count = (k: number, one: string, many: string) => (k === 1 ? `1 ${one}` : `${k} ${many}`);
  return [
    n.existing
      ? `${count(n.existing, "published claim on this topic is", "published claims on this topic are")} in context/existing/. Build on them; do not duplicate them.`
      : "Nothing is published on this topic yet.",
    ...(n.elsewhere
      ? [
          `${count(n.elsewhere, "claim published on another topic is", "claims published on other topics are")} in context/elsewhere.tsv, one a line as id, a tab and the statement, those nearest this topic's scope first. Before drafting a claim, search that file for its subject (the BIP or CVE number, the term, the constant). If a claim there already says it, do not draft it again: a verifier rejects a restatement. Put that claim's id in your layout where a reader needs it, and draft only what it leaves out.`,
        ]
      : []),
    ...(n.waiting
      ? [
          `${count(n.waiting, "draft is", "drafts are")} waiting for the evaluator (${n.onTopic} on this topic), listed the same way in context/waiting.tsv. Do not draft them again or reuse their ids.`,
        ]
      : []),
  ];
}

export const claimLine = (c: { id: string; statement: string }): string =>
  `${c.id}\t${c.statement.replace(/\s+/g, " ").trim()}\n`;

const Agenda = z.object({
  topics: z.array(
    z.object({ slug: z.string(), title: z.string(), group: z.string(), scope: z.string() }),
  ),
});

/** The research agenda, the owner's: changed from the admin's Agenda page (brain/src/jobs.ts). */
export const AGENDA_FILE = path.join(ROOT, "brain", "agenda", "seed.yaml");

export function agenda() {
  return Agenda.parse(parse(readFileSync(AGENDA_FILE, "utf8"))).topics;
}

const HEAD_REPOS = [
  "bitcoin/bitcoin",
  "bitcoin/bips",
  "lightning/bolts",
  "bitcoinops/bitcoinops.github.io",
  "bitcoin-inquisition/bitcoin",
  "bitcoinknots/bitcoin",
];

async function heads(): Promise<string[]> {
  return HEAD_REPOS.map((repo) => {
    const h = remoteHead(repo);
    return `- ${repo} (${h.branch}): ${h.sha}`;
  });
}

/**
 * Checks every candidate in a run, writes checks.json, and returns the reports. A candidate the gate
 * will mark also gets the evaluator's code rules it breaks (brain/src/rulecheck.ts), so the repair
 * rounds can fix them; they fail the report but never stop it going on (`passesChecks`). Each
 * debate map in the run's debates/ gets a report too, with the debate rules it breaks
 * (brain/src/debates.ts); `isDebateReport` tells them apart. When run.yaml does not parse, a report
 * for it says so (`isNotesReport`): the publisher would otherwise keep none of the run's notes, not
 * even the pages it read, as it did for two of the 11-20 seed runs.
 */
export async function checkRun(
  runId: string,
  chain: ChainSource,
  quiet = false,
): Promise<ClaimReport[]> {
  const run = loadRun(runId);
  const policy = loadPolicy();
  const reports: ClaimReport[] = [];
  for (const f of run.candidates) {
    const name = path.basename(f.file, ".yaml");
    if (!f.value) {
      reports.push({
        id: name,
        ok: false,
        issues: f.errors.map((m) => ({ level: "error", where: "schema", message: m })),
        sources: [],
        checks: [],
        method: "schema",
      });
      continue;
    }
    const r = await checkClaim(f.value, chain);
    const rules = ruleIssues(f.value, policy);
    if (rules.length) {
      r.issues.push(...rules);
      r.ok = false;
    }
    if (name !== f.value.id) {
      r.issues.unshift({
        level: "error",
        where: "file",
        message: `the file must be named ${f.value.id}.yaml`,
      });
      r.ok = false;
    }
    reports.push(r);
  }
  const notesErrors = [...run.notes.errors, ...answerErrors(run), ...threatErrors(run)];
  if (notesErrors.length)
    reports.push({
      id: "run.yaml",
      ok: false,
      issues: notesErrors.map((m) => ({ level: "error", where: "run.yaml", message: m })),
      sources: [],
      checks: [],
      method: NOTES_METHOD,
    });
  if (run.debates.length) {
    const pending = existsSync(path.join(REVIEW, "claims")) ? readPending() : [];
    reports.push(...checkDebates(run, loadStore(KNOWLEDGE).store, pending, readLayouts(), policy));
  }
  writeFileSync(path.join(run.dir, "checks.json"), `${JSON.stringify(reports, null, 2)}\n`);
  if (!quiet) for (const r of reports) if (!r.ok) console.log(formatReport(r));
  return reports;
}

const NOTES_METHOD = "notes";

/**
 * What is wrong with run.yaml's `threats`: each must be a threat on the map, and each claim one
 * this run drafted or the store has published whose statement names the threat, the test the link
 * must pass when it is made (`researchLinks` in core/src/threatadmin.ts).
 */
export function threatErrors(run: ReturnType<typeof loadRun>): string[] {
  const named = run.notes.value?.threats ?? [];
  if (!named.length) return [];
  const { store } = loadStore(KNOWLEDGE);
  const map = new Map((store.security?.threats ?? []).map((t) => [t.id, t]));
  const statements = new Map([
    ...store.claims.map((c) => [c.id, c.statement] as const),
    ...run.candidates.flatMap((f) => (f.value ? [[f.value.id, f.value.statement] as const] : [])),
  ]);
  return named.flatMap((n) => {
    const t = map.get(n.threat);
    if (!t)
      return [
        `threats: ${n.threat} is not a threat on the security map${map.size ? `, whose ids are ${[...map.keys()].join(", ")}` : ", which has none"}`,
      ];
    const phrases = threatPhrases(t);
    return [...n.explains, ...n.defends].flatMap((c) => {
      const s = statements.get(c);
      if (s === undefined)
        return [`threats: ${c} is neither a claim in this run nor a published one`];
      return phrases.some((p) => namesPhrase(s, p))
        ? []
        : [
            `threats: the statement of ${c} does not name ${n.threat}; name it (${phrases.map((p) => `"${p}"`).join(", ")}) or leave the claim out of the link`,
          ];
    });
  });
}

/**
 * What is wrong with run.yaml's `answers`: each must name a question the task carried and claims
 * this run drafted or the store has published, or the brain could mark a question answered by
 * claims that are not there.
 */
export function answerErrors(run: ReturnType<typeof loadRun>): string[] {
  const answers = run.notes.value?.answers ?? [];
  if (!answers.length) return [];
  const asked = new Set(run.meta?.asked ?? []);
  const known = new Set([
    ...run.candidates.flatMap((f) => (f.value ? [f.value.id] : [])),
    ...loadStore(KNOWLEDGE).store.claims.map((c) => c.id),
  ]);
  return answers.flatMap((a) => [
    ...(asked.has(a.question)
      ? []
      : [`answers: ${a.question} is not one of the questions this task carried`]),
    ...a.claims
      .filter((c) => !known.has(c))
      .map((c) => `answers: ${c} is neither a claim in this run nor a published one`),
  ]);
}

/** The report on run.yaml itself, not on a claim. */
export function isNotesReport(r: ClaimReport): boolean {
  return r.method === NOTES_METHOD;
}

function schemaReport(reports: ClaimReport[]): string {
  const errors = (r: ClaimReport) => r.issues.map((i) => `  error: ${i.message}`).join("\n");
  return reports
    .filter((r) => !r.ok)
    .map((r) =>
      r.method === "schema"
        ? `FAIL  ${r.id}  (the file does not match the candidate schema)\n${errors(r)}`
        : isNotesReport(r)
          ? `FAIL  run.yaml  (it does not parse as the notes format, so the public research log would keep none of it, not even the pages you read)\n${errors(r)}`
          : formatReport(r),
    )
    .join("\n\n");
}

export interface ResearchOptions {
  kind: "seed" | "daily" | "queue";
  task?: string;
  /** The owner's focus for this one session (research.start from the admin). */
  focus?: string;
  /** Ids of the reader questions the task carries, kept in the run's public log. */
  asked?: string[];
  verify: boolean;
  publish: boolean;
}

export async function research(slug: string, opts: ResearchOptions): Promise<number> {
  return (await researchRun(slug, opts)).code;
}

/**
 * One research session. It starts the live feed over and keeps var/control/current.json up to date
 * (run id, phase, pid), so the daemon can show it, stop it before it publishes, and publish its
 * run under the lock afterwards.
 */
export async function researchRun(
  slug: string,
  opts: ResearchOptions,
): Promise<{ code: number; runId: string; passing: number }> {
  const entry = agenda().find((t) => t.slug === slug);
  if (!entry && !opts.task) throw new Error(`no agenda entry for ${slug}; pass --task`);
  const settings = readSettings();
  const chain = chainSource();
  const now = await nowStamp(chain);
  let runId = `${now.time.slice(0, 10)}-${opts.kind}-${slug}`;
  for (let n = 2; existsSync(runDir(runId)); n++)
    runId = `${now.time.slice(0, 10)}-${opts.kind}-${slug}-${n}`;
  const control = controlStore();
  control.resetLive();
  const current: Current = {
    run: runId,
    topic: slug,
    started: new Date().toISOString(),
    phase: "research",
    pid: process.pid,
  };
  control.saveCurrent(current);
  const phase = (p: Current["phase"] | null, text: string) => {
    if (p) control.saveCurrent({ ...current, phase: p });
    control.addLive({
      at: new Date().toISOString(),
      run: runId,
      role: "pipeline",
      kind: "phase",
      text,
    });
    console.log(`[${runId}] ${text}`);
  };
  const dir = runDir(runId);
  for (const d of ["claims", "topics", "verdicts", "context/existing"])
    mkdirSync(path.join(dir, d), { recursive: true });
  prepareContext(dir);

  const { store } = loadStore();
  const existing = store.claims.filter((c) => c.topics.includes(slug));
  for (const c of existing)
    writeFileSync(path.join(dir, "context", "existing", `${c.id}.yaml`), claimYaml(c));
  const elsewhere = elsewhereFile(
    store.claims,
    slug,
    `${entry?.title ?? ""} ${opts.task ?? entry?.scope ?? ""}`,
  );
  writeFileSync(path.join(dir, "context", "elsewhere.tsv"), elsewhere.text);
  const layout = readLayout(slug) ?? store.topics.find((t) => t.slug === slug) ?? null;
  if (layout) writeFileSync(path.join(dir, "context", "layout.yaml"), topicYaml(layout));
  // Drafts still waiting for the evaluator, with what they say: given only their ids, research
  // could not tell that a claim it was about to draft already waited.
  const waiting = readPending().map((p) => p.candidate);
  writeFileSync(path.join(dir, "context", "waiting.tsv"), waiting.map(claimLine).join(""));
  const pendingIds = waiting.filter((c) => c.topics.includes(slug)).map((c) => c.id);

  const decisions = evaluatorFiles().decisions();
  const task = [
    `# Task: ${opts.kind} research on "${entry?.title ?? slug}"`,
    "",
    `Run ${runId}, started ${now.time} at block ${now.height.toLocaleString("en-US")}.`,
    "",
    `Topic slug: \`${slug}\`. Group: \`${entry?.group ?? "foundations"}\`. Claim ids start with \`${slug}.\`.`,
    "",
    listedFlags(loadPolicy(), slug).contested
      ? 'This topic is contested under the owner\'s policy, so a debate map is allowed when "A debate map" in your instructions allows one.'
      : "This topic is not contested under the owner's policy: write no debate map.",
    "",
    "## Scope",
    "",
    opts.task ?? entry?.scope ?? "",
    "",
    ...(() => {
      const notes = ownerNotes(settings.lessons, settings.focus, opts.focus);
      return notes.length ? [...notes, ""] : [];
    })(),
    ...heldBackSection(heldBack(decisions)),
    ...rejectedSection(
      rejectedOnTopic(decisions, slug, new Set([...existing.map((c) => c.id), ...pendingIds])),
    ),
    ...refusedSection(
      refusedOnTopic(closedLines(), slug, new Set([...existing.map((c) => c.id), ...pendingIds])),
    ),
    "## What already exists",
    "",
    ...whatExists({
      existing: existing.length,
      elsewhere: elsewhere.count,
      waiting: waiting.length,
      onTopic: pendingIds.length,
    }),
    layout
      ? "The current layout is context/layout.yaml; write the full updated layout to topics/."
      : `Write the layout to topics/${slug}.yaml.`,
    "",
    "## Current commits (cite git sources at these, or at the commit where a text first appeared)",
    "",
    ...(await heads()),
    "",
    `Today is ${now.time.slice(0, 10)}. Use \`accessed: ${now.time.slice(0, 10)}\` on every source you read today. When a claim can change, anchor it: "as of block ${now.height.toLocaleString("en-US")}" or a date.`,
  ].join("\n");
  writeFileSync(path.join(dir, "context", "task.md"), `${task}\n`);
  writeFileSync(
    path.join(dir, "meta.json"),
    JSON.stringify(
      {
        started: now,
        agent: `Claude Code headless, research role and verifier role (${settings.research.model})`,
        task: opts.task ?? entry?.scope ?? "",
        ...(opts.asked?.length ? { asked: opts.asked } : {}),
      },
      null,
      2,
    ),
  );

  try {
    phase("research", `research session on ${slug} starting (${settings.research.model})`);
    const r1 = await runRole(
      "research",
      dir,
      "Read context/task.md and do the research it describes, following your instructions exactly. Write candidates to claims/, the layout to topics/, any debate map to debates/, and your notes to run.yaml.",
    );
    phase(null, `research: ${r1.subtype}, ${r1.turns} turns, ${r1.denials} denials`);
    console.log(`[${runId}] ${r1.result.slice(0, 300)}`);

    let reports = await checkRun(runId, chain, true);
    for (let round = 1; round <= 2; round++) {
      const failed = reports.filter((r) => !r.ok);
      phase(null, `checks: ${reports.length - failed.length} pass, ${failed.length} fail`);
      if (failed.length === 0) break;
      writeFileSync(path.join(dir, "context", "check-report.txt"), `${schemaReport(reports)}\n`);
      phase("repair", `repair ${round}: the research role fixes what code rejected`);
      const fix = await runRole(
        "research",
        dir,
        "Your candidates in claims/ were checked by code and some failed. Read context/check-report.txt and fix every failure: re-fetch each source whose quote was not found and copy an exact passage, correct commits, checks and wording, or delete a claim you cannot support (and add it to run.yaml under skipped). Keep the layout in topics/ in step with the claims that remain, and each debate in debates/ in step with them: fix what its report says, or delete the debate. If the report names run.yaml, rewrite it so it parses as the notes format your instructions give.",
        { maxTurns: Math.min(80, settings.usage.sessionTurns) },
      );
      phase(null, `repair ${round}: ${fix.subtype}, ${fix.turns} turns`);
      reports = await checkRun(runId, chain, true);
    }
    // A draft that breaks only the evaluator's rules still goes on: the evaluator decides it. A
    // debate is not a claim: it is counted apart, and the publisher decides it against the claims.
    const claimReports = reports.filter((r) => !isDebateReport(r) && !isNotesReport(r));
    const passing = claimReports.filter(passesChecks).length;
    const ruled = claimReports.filter((r) => !r.ok && passesChecks(r)).length;
    const debatesFailing = reports.filter((r) => isDebateReport(r) && !r.ok).length;
    const notesBroken = reports.some((r) => isNotesReport(r) && !r.ok);
    phase(
      null,
      `after repairs: ${passing} pass, ${claimReports.length - passing} fail${ruled ? `; ${ruled} of those passing still break an evaluator rule` : ""}${debatesFailing ? `; ${debatesFailing} debate map(s) still break a debate rule` : ""}${notesBroken ? "; run.yaml still does not parse, so the log will keep no notes" : ""}`,
    );
    if (!opts.verify || passing === 0) {
      phase(
        passing === 0 ? "failed" : "done",
        passing === 0 ? "nothing passed the checks" : "done, unverified",
      );
      return { code: passing === 0 ? 1 : 0, runId, passing };
    }

    phase("verify", "verifier starting: a fresh model tries to falsify each candidate");
    const v = await runRole("verifier", dir, VERIFY_TASK);
    phase(null, `verifier: ${v.subtype}, ${v.turns} turns`);
    console.log(`[${runId}] ${v.result.slice(0, 300)}`);
    const verdicts = loadRun(runId).verdicts;
    const tally = { accept: 0, revise: 0, reject: 0, invalid: 0 };
    for (const f of verdicts) tally[f.value?.verdict ?? "invalid"]++;
    phase(
      null,
      `verdicts: ${tally.accept} accept, ${tally.revise} revise, ${tally.reject} reject, ${tally.invalid} invalid`,
    );
    if (!opts.publish) {
      phase("done", "verified; publishing comes next, under the lock");
      return { code: 0, runId, passing };
    }
    phase("publishing", "publishing what survived; the gate holds what needs the owner");
    const code = await publish(runId, { commit: true, push: false }, chain);
    phase(code === 0 ? "done" : "failed", code === 0 ? "published" : `publish exited ${code}`);
    return { code, runId, passing };
  } catch (e) {
    if (e instanceof UsageLimited) phase("stopped", `paused: ${e.message}`);
    else phase("failed", `failed: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
}
