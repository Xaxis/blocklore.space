// The security watch's commands, mounted in brain/cli.ts:
//
//   pnpm brain watch [--only <id>] [--commit] [--push]     read every watch that is due (or one)
//   pnpm brain lab [--version X.Y,0.X.Y-beta,ldk:0.X.Y,eclair:0.X.Y,cln:YY.MM.N]
//                  [--project core|lnd|ldk|eclair|cln] [--jobs N]
//                  [--tests a.py,secp256k1/tests,lnd/sweep,ldk/ln/monitor_tests,eclair/router,
//                  cln/penalties] [--no-publish] [--commit] [--push] [--lock]
//                                        the newest release of each maintained Core major, LND's
//                                        newest, LDK's newest, Eclair's newest and Core
//                                        Lightning's newest, or the ones named, or one project's:
//                                        Core's functional tests and libsecp256k1's programs,
//                                        LND's packages' unit tests, LDK's modules' and Eclair's
//                                        suite groups' tests, Core Lightning's groups of unit
//                                        test programs. --lock: run outside the tick lock, as
//                                        tools/systemd/blocklore-lab.service does, taking it to
//                                        gate and commit each release, and log how it went
//   pnpm brain lab gate <record.json> [--no-publish] [--commit]   that one release's gate, under
//                                        the tick lock (the lab in its own unit runs it)
//   pnpm brain embargo [list | show <id> | release <id> | dismiss <id> | settle]
//   pnpm brain advisories [--nvd N | --nvd all] [--commit] [--push]   every advisory matched to
//                                         the threats, and the threat map's CVE ids against NVD
import path from "node:path";
import { LAB_PROJECTS, type LabProject } from "@blocklore/core";
import { heartbeat } from "../beat.ts";
import { ROOT } from "../env.ts";
import { commitAsOwner } from "../git.ts";
import { recordStep, recordStops } from "../looplog.ts";
import { advisoriesCommand, NVD_PER_RUN } from "./advisorylog.ts";
import { settleNow } from "./disclosurereview.ts";
import { type Decision, decide, listEmbargo, readItem } from "./embargo.ts";
// Each kind registers how a release works when its module loads.
import "./gate.ts";
import { GATED, LAB_FILE, lab, labGate } from "./lab.ts";
import { watch } from "./watches.ts";

/**
 * The owner's decision on an embargoed finding, from the admin (a daemon job) or by hand. A
 * released lab run is committed, so a ship puts it on the site; a released research candidate
 * only joins the review queue, where the evaluator still decides it.
 */
export async function settle(
  id: string,
  decision: Decision,
  at: string,
): Promise<{ note: string; committed: boolean }> {
  const item = readItem(id);
  if (!item) throw new Error(`no embargoed finding ${id}`);
  const note = await decide(id, decision, at);
  const committed =
    decision === "release" &&
    item.kind === "lab" &&
    commitAsOwner(
      [path.relative(ROOT, LAB_FILE())],
      "Publish a lab run the owner released from the embargo, so the site shows it as it stands.",
      false,
    );
  return { note, committed };
}

const LAB_VALUES = ["--version", "--project", "--jobs", "--tests"];
const LAB_FLAGS = ["--no-publish", "--commit", "--push", "--lock"];

/**
 * The arguments a command does not know: neither one of its flags nor a flag that takes a value
 * nor that value. `brain lab 31.3` once tested every release, since the bare version was ignored.
 */
export function unknownArgs(
  args: readonly string[],
  values: readonly string[],
  flags: readonly string[],
): string[] {
  return args.filter(
    (a, i) => !flags.includes(a) && !values.includes(a) && !values.includes(args[i - 1] ?? ""),
  );
}

export function securityCommands(
  args: string[],
  has: (f: string) => boolean,
  opt: (f: string) => string | undefined,
): Record<string, () => Promise<number>> {
  return {
    watch: () =>
      watch({
        only: opt("--only"),
        force: has("--force") || !!opt("--only"),
        commit: has("--commit"),
        push: has("--push"),
      }),
    lab: async () => {
      if (args[0] === "gate") {
        const file = args[1];
        if (!file) throw new Error("usage: brain lab gate <record.json> [--no-publish] [--commit]");
        const g = labGate(file, { publish: !has("--no-publish"), commit: has("--commit") });
        console.log(`${GATED}${JSON.stringify(g)}`);
        return 0;
      }
      const stray = unknownArgs(args, LAB_VALUES, LAB_FLAGS);
      if (stray.length)
        throw new Error(
          `unknown ${stray.join(" ")}; name a release with --version (as --version ${stray[0]})`,
        );
      const opts = {
        versions: opt("--version")?.split(","),
        projects: labProjects(opt("--project")),
        jobs: opt("--jobs") ? Number(opt("--jobs")) : undefined,
        tests: opt("--tests")?.split(","),
        publish: !has("--no-publish"),
        commit: has("--commit"),
        push: has("--push"),
        lock: has("--lock"),
      };
      if (!opts.lock) {
        console.log(`lab: ${await lab(opts)}`);
        return 0;
      }
      // In its own unit, which the weekly tick started: the weekly row shows how it went.
      const started = Date.now();
      recordStops("weekly", () => ({ step: "lab finished", since: started }));
      try {
        const note = await lab(opts);
        recordStep("weekly", "lab finished", true, Date.now() - started, note);
        await heartbeat("lab", null);
        return 0;
      } catch (e) {
        recordStep("weekly", "lab finished", false, Date.now() - started, (e as Error).message);
        await heartbeat("lab", `the lab failed: ${(e as Error).message}`);
        throw e;
      }
    },
    embargo: () => embargoCommand(args),
    advisories: () => {
      const n = opt("--nvd");
      return advisoriesCommand({
        nvd: n === "all" ? Number.POSITIVE_INFINITY : n === undefined ? NVD_PER_RUN : Number(n),
        commit: has("--commit"),
        push: has("--push"),
      });
    },
  };
}

/** `--project core,lnd,ldk,eclair,cln`: the projects whose newest releases the lab takes. */
function labProjects(raw: string | undefined): LabProject[] | undefined {
  if (!raw) return undefined;
  return raw.split(",").map((p) => {
    const project = p.trim() === "core" ? "bitcoin-core" : p.trim();
    if (!(LAB_PROJECTS as readonly string[]).includes(project))
      throw new Error(`--project: ${p} is not core, lnd, ldk, eclair or cln`);
    return project as LabProject;
  });
}

async function embargoCommand(args: string[]): Promise<number> {
  const [sub = "list", id] = args;
  if (sub === "list") {
    const items = listEmbargo();
    if (!items.length) console.log("nothing is embargoed");
    for (const i of items)
      console.log(`${i.id}  ${i.at}  ${i.kind.padEnd(8)}  ${i.title}\n    ${i.reasons.join("; ")}`);
    return 0;
  }
  if (sub === "settle") {
    const notes = settleNow(new Date().toISOString());
    console.log(`RESULT: ${notes.length ? `${notes.length} closed` : "nothing to settle"}`);
    return 0;
  }
  if (!id) throw new Error(`usage: brain embargo ${sub} <id>`);
  if (sub === "show") {
    const item = readItem(id);
    if (!item) throw new Error(`no embargoed finding ${id}`);
    console.log(JSON.stringify(item, null, 2));
    return 0;
  }
  if (sub === "release" || sub === "dismiss") {
    console.log((await settle(id, sub, new Date().toISOString())).note);
    return 0;
  }
  throw new Error("usage: brain embargo [list | show <id> | release <id> | dismiss <id> | settle]");
}
