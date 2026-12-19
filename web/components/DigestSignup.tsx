"use client";

import { useId, useState } from "react";

type State = { kind: "idle" | "busy" | "ok" | "error"; text?: string };

/**
 * The weekly digest's form. With script it asks in place; without, the form posts to the same
 * route, which sends the reader to /digest/email to say what happened.
 */
export function DigestSignup() {
  const id = useId();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  return (
    <section className="rail-block" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>By email, weekly</h2>
      <p>
        One mail a week with what Blocklore published and corrected, each line linked to its
        sources. Only weeks with something in them send a mail.
      </p>
      <form
        className="asof-form"
        action="/api/v1/digest/subscribe"
        method="post"
        onSubmit={async (e) => {
          e.preventDefault();
          setState({ kind: "busy" });
          const res = await fetch("/api/v1/digest/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email }),
          }).catch(() => null);
          const body = (await res?.json().catch(() => null)) as {
            message?: string;
            error?: string;
          } | null;
          if (res?.ok) {
            setState({ kind: "ok", text: body?.message });
            setEmail("");
          } else setState({ kind: "error", text: body?.error ?? "The site did not answer." });
        }}
      >
        <input
          id={`${id}-e`}
          name="email"
          type="email"
          className="input"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={254}
          required
          autoComplete="email"
          spellCheck={false}
          placeholder="you@example.org"
          aria-label="Your email address"
        />
        <button type="submit" className="btn btn-sm" disabled={state.kind === "busy"}>
          Subscribe
        </button>
      </form>
      {state.text && (
        <p
          className={`callout ${state.kind === "ok" ? "callout-ok" : "callout-bad"}`}
          role={state.kind === "ok" ? "status" : "alert"}
        >
          <span>{state.text}</span>
        </p>
      )}
      <p className="meta">
        Blocklore keeps the address, the day you confirmed and the last day mailed; nothing else,
        and nothing once you unsubscribe. <a href="/about#digest">More</a>.
      </p>
    </section>
  );
}
