import type { Metadata } from "next";
import { GatePolicy } from "@/components/admin/GatePolicy";
import { readPolicy, readState } from "@/lib/admin/control";

export const metadata: Metadata = { title: "Gate policy" };
export const dynamic = "force-dynamic";

export default async function GatePolicyPage() {
  const [view, { online }] = await Promise.all([readPolicy(), readState()]);
  const unlisted = view?.topics.filter((t) => !t.listed).length ?? 0;
  return (
    <>
      <header className="page-header">
        <h1>Gate policy</h1>
        <p className="lede">
          Which topics hold their claims for the evaluator&apos;s closer checks. Contested holds
          every claim on the topic for the evaluator, which adds the neutrality rules. Safety advice
          marks it as the Safety Desk&apos;s: its claims wait too, and each needs two independent
          sources, a primary one among them, and no advice voice.
        </p>
        <p className="measure">
          A topic the file does not list gets the gate&apos;s closer checks, as a contested one
          does, and the evaluator decides its claims without you; readers are not told it is
          contested and no debate map stands on it. Nothing here needs you. Loosening the gate stays
          your decision alone: what you set decides whether the claims research drafts from now on
          wait for the evaluator, and claims already waiting keep waiting for it. The brain writes
          brain/policy/topics.yaml, checks it, commits it as yours and ships it.
        </p>
        <div className="meta">
          {view ? (
            <>
              <span>
                {unlisted} of {view.topics.length} topics not listed
              </span>
              <span>
                {view.waiting} claim{view.waiting === 1 ? "" : "s"} waiting for the evaluator
              </span>
              <span className="mono">As of {view.head}</span>
            </>
          ) : null}
          {!online && (
            <span className="badge badge-warn">The brain is offline: changes wait for it</span>
          )}
        </div>
      </header>
      <GatePolicy view={view} />
    </>
  );
}
