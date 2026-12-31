import "server-only";
import { randomUUID } from "node:crypto";
import {
  AdvisoryAdminView,
  EvaluatorView,
  GatePolicyView,
  NostrView,
  ThreatAdminView,
} from "@blocklore/core";
import {
  type Command,
  CommandResult,
  DaemonState,
  EmbargoView,
  KEYS,
  LiveEvent,
  LoopReviewView,
  ReviewItem,
  signCommand,
} from "@blocklore/core/control";
import { z } from "zod";
import type { Session } from "./auth";
import { getJson, pushTail, readLive, setJson, TTL } from "./store";

// The admin's side of the control plane (ADMIN.md): read what the daemon last sent, and queue the
// owner's commands signed under CONTROL_KEY.

/**
 * The daemon counts as online when it synced within this window: two of its slowest syncs, once a
 * minute when no page is open (syncWaitMs), plus the time a sync takes.
 */
export const ONLINE_MS = 150_000;

export async function readState(): Promise<{ state: DaemonState | null; online: boolean }> {
  const raw = await getJson(KEYS.state);
  const p = DaemonState.safeParse(raw);
  if (!p.success) return { state: null, online: false };
  return { state: p.data, online: Date.now() - Date.parse(p.data.at) < ONLINE_MS };
}

export async function readReview(): Promise<ReviewItem[]> {
  const p = z.array(ReviewItem).safeParse(await getJson(KEYS.review));
  return p.success ? p.data : [];
}

/** The evaluator's view as the daemon last sent it: its state, calibration and decisions. */
export async function readEvaluator(): Promise<EvaluatorView | null> {
  const p = EvaluatorView.safeParse(await getJson(KEYS.evaluator));
  return p.success ? p.data : null;
}

/** Findings the disclosure gate keeps private, for the owner's eyes only (SECURITY.md, T9). */
export async function readEmbargo(): Promise<EmbargoView[]> {
  const p = z.array(EmbargoView).safeParse(await getJson(KEYS.embargo));
  return p.success ? p.data : [];
}

/** The owner's advisory map as the daemon last sent it: what to map, the findings, the owner's own. */
export async function readAdvisories(): Promise<AdvisoryAdminView | null> {
  const p = AdvisoryAdminView.safeParse(await getJson(KEYS.advisories));
  return p.success ? p.data : null;
}

/** The owner's gate policy as the daemon last sent it: every topic's flags, what waits, the terms. */
export async function readPolicy(): Promise<GatePolicyView | null> {
  const p = GatePolicyView.safeParse(await getJson(KEYS.policy));
  return p.success ? p.data : null;
}

/** The threat map as the daemon last sent it: each threat's links and code's suggestions. */
export async function readThreats(): Promise<ThreatAdminView | null> {
  const p = ThreatAdminView.safeParse(await getJson(KEYS.threats));
  return p.success ? p.data : null;
}

/** The latest weekly review of the loop as the daemon last sent it (private to the admin). */
export async function readLoopReview(): Promise<LoopReviewView | null> {
  const p = LoopReviewView.safeParse(await getJson(KEYS.loop));
  return p.success ? p.data : null;
}

/** The Nostr channel as the daemon last sent it: the switch, the key and the next notes. */
export async function readNostr(): Promise<NostrView | null> {
  const p = NostrView.safeParse(await getJson(KEYS.nostr));
  return p.success ? p.data : null;
}

export async function readResults(ids: string[]): Promise<Record<string, CommandResult>> {
  const out: Record<string, CommandResult> = {};
  for (const id of ids.slice(0, 20)) {
    if (!/^[0-9a-f-]{36}$/.test(id)) continue;
    const p = CommandResult.safeParse(await getJson(KEYS.result(id)));
    if (p.success) out[id] = p.data;
  }
  return out;
}

export async function readLiveEvents(n = 200): Promise<LiveEvent[]> {
  return (await readLive(n)).flatMap((e) => {
    const p = LiveEvent.safeParse(e);
    return p.success ? [p.data] : [];
  });
}

/** Marks the admin as open, so the daemon syncs every few seconds. */
export async function watch(): Promise<void> {
  await setJson(KEYS.watch, 1, TTL.watch);
}

export async function sendCommand(session: Session, cmd: Command): Promise<string> {
  const key = process.env.CONTROL_KEY ?? "";
  if (key.length < 32) throw new Error("CONTROL_KEY is not set on the site");
  const id = randomUUID();
  const envelope = signCommand(key, { id, at: new Date().toISOString(), by: session.email, cmd });
  await pushTail(KEYS.commands, envelope);
  await watch();
  return id;
}
