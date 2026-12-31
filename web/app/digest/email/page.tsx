import type { Metadata } from "next";
import Link from "@/components/Link";
import { Page, PageHeader } from "@/components/ui";

// The email digest's own page: the button a confirmation or unsubscribe link opens (the link only
// shows it, so a mail scanner that follows links changes nothing), and what a form post did.

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Email digest",
  robots: { index: false, follow: false },
  // The address bar may hold a one-time token; no other site is told it.
  referrer: "no-referrer",
};

const RESULTS: Record<string, { ok: boolean; title: string; text: string }> = {
  asked: {
    ok: true,
    title: "Check your mail",
    text: "If that address takes mail, a link to confirm it is on its way. It works for two days, and nothing else is sent to the address before it is confirmed.",
  },
  confirmed: {
    ok: true,
    title: "Confirmed",
    text: "The first digest comes once a whole week has passed, and only if that week published something. Every mail has a link to unsubscribe.",
  },
  expired: {
    ok: false,
    title: "That link no longer works",
    text: "It was used already or is more than two days old. Ask again from the digests page.",
  },
  unsubscribed: {
    ok: true,
    title: "Unsubscribed",
    text: "No more digests go to that address, and Blocklore no longer keeps it.",
  },
  invalid: { ok: false, title: "Not an email address", text: "Check the address and try again." },
  secret: {
    ok: false,
    title: "Refused",
    text: "That looked like a key, seed or Bitcoin address, so Blocklore refused it without keeping or sending it. If it is real, treat it as exposed.",
  },
  limited: {
    ok: false,
    title: "Not now",
    text: "That is enough asks for today, from here or for the site. Try again tomorrow.",
  },
  unavailable: {
    ok: false,
    title: "Not available",
    text: "The digest cannot take addresses right now. Try again later.",
  },
};

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

function Action({
  route,
  token,
  label,
  text,
}: {
  route: string;
  token: string;
  label: string;
  text: string;
}) {
  return (
    <form action={route} method="post" className="stack-sm">
      <input type="hidden" name="token" value={token} />
      <p>{text}</p>
      <p>
        <button type="submit" className="btn btn-primary btn-sm">
          {label}
        </button>
      </p>
    </form>
  );
}

export default async function DigestEmail({ searchParams }: PageProps<"/digest/email">) {
  const q = await searchParams;
  const confirm = one(q.confirm);
  const unsubscribe = one(q.unsubscribe);
  const result = RESULTS[one(q.result) ?? ""];
  const crumbs = [{ href: "/digest", label: "Digests" }, { label: "Email" }];

  if (confirm && TOKEN.test(confirm))
    return (
      <Page>
        <PageHeader crumbs={crumbs} title="Confirm your address" />
        <Action
          route="/api/v1/digest/confirm"
          token={confirm}
          label="Confirm"
          text="Confirm to get Blocklore's weekly digest at the address this link was sent to."
        />
      </Page>
    );
  if (unsubscribe && TOKEN.test(unsubscribe))
    return (
      <Page>
        <PageHeader crumbs={crumbs} title="Unsubscribe" />
        <Action
          route="/api/v1/digest/unsubscribe"
          token={unsubscribe}
          label="Unsubscribe"
          text="Stop the weekly digest at the address this link came to. Blocklore deletes the address."
        />
      </Page>
    );
  return (
    <Page>
      <PageHeader crumbs={crumbs} title={result?.title ?? "Email digest"} />
      {result ? (
        <p className={`callout ${result.ok ? "callout-ok" : "callout-bad"}`} role="status">
          <span>{result.text}</span>
        </p>
      ) : (
        <p>
          Ask for the weekly digest on <Link href="/digest">the digests page</Link>.
        </p>
      )}
      <p>
        <Link href="/digest">Back to the digests</Link>
      </p>
    </Page>
  );
}
