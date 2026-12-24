import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

// The picture a link preview shows (Open Graph and X cards): one card in the site's own type and
// colors (app/globals.css), with what the page is and the facts that make it checkable. Each card
// is drawn on its first request and cached until the next deploy.

export const OG_SIZE = { width: 1200, height: 630 };

const C = {
  bg: "#ffffff",
  line: "#e3e6eb",
  ink: "#0f1217",
  ink2: "#3a4150",
  ink3: "#646c7a",
  accent: "#f7931a",
  ok: "#17803d",
  warn: "#9a5b00",
  bad: "#c4262e",
};

export type Tone = "ok" | "warn" | "bad" | "muted";
const TONE: Record<Tone, string> = { ok: C.ok, warn: C.warn, bad: C.bad, muted: C.ink3 };

// Plex, as on the site. next/font serves woff2, which the renderer cannot read, so the TTFs are
// kept in web/assets/fonts (IBM's, under the OFL there). Literal paths, so tracing ships them.
const dir = path.join(process.cwd(), "assets", "fonts");
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 600 }[]> | undefined;
const loadFonts = () => {
  fonts ??= Promise.all([
    readFile(path.join(dir, "IBMPlexSans-Regular.ttf")).then((data) => ({
      name: "Plex Sans",
      data,
      weight: 400 as const,
    })),
    readFile(path.join(dir, "IBMPlexSans-SemiBold.ttf")).then((data) => ({
      name: "Plex Sans",
      data,
      weight: 600 as const,
    })),
    readFile(path.join(dir, "IBMPlexMono-Regular.ttf")).then((data) => ({
      name: "Plex Mono",
      data,
      weight: 400 as const,
    })),
  ]);
  return fonts;
};

const LONGEST = 400;

/** A statement's size on the card, stepped down with its length so the longest still fits. */
export function fit(text: string): { text: string; size: number } {
  const size = text.length <= 150 ? 56 : text.length <= 220 ? 46 : text.length <= 310 ? 40 : 35;
  if (text.length <= LONGEST) return { text, size };
  const head = text.slice(0, LONGEST);
  return { text: `${head.slice(0, head.lastIndexOf(" ")).replace(/[,;:.]$/, "")}...`, size };
}

export interface Card {
  /** What the page is, top right: "Fact · Lightning", "Topic · Layers". */
  eyebrow?: string;
  title: string;
  size: number;
  weight?: 400 | 600;
  /** A line under the title. */
  sub?: string;
  badge?: { label: string; tone: Tone };
  /** The checkable facts along the foot. */
  facts: string[];
}

export async function ogCard(c: Card): Promise<ImageResponse> {
  const res = new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: C.bg,
        color: C.ink,
        fontFamily: "Plex Sans",
        padding: "56px 72px 48px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div
          style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 32, fontWeight: 600 }}
        >
          <svg viewBox="0 0 32 32" width="44" height="44" aria-hidden="true">
            <rect x="2.5" y="2.5" width="27" height="27" rx="5" fill={C.ink} />
            <path
              d="M9 11.5h14M9 16.5h14M9 21.5h7"
              stroke={C.bg}
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <rect x="19.5" y="19" width="6" height="6" rx="1.2" fill={C.accent} />
          </svg>
          Blocklore
        </div>
        {c.eyebrow ? (
          <div style={{ display: "flex", fontFamily: "Plex Mono", fontSize: 24, color: C.ink3 }}>
            {c.eyebrow}
          </div>
        ) : null}
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flexGrow: 1,
          justifyContent: "center",
          gap: 22,
          padding: "24px 0",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: c.size,
            lineHeight: 1.22,
            fontWeight: c.weight ?? 400,
            letterSpacing: c.size >= 56 ? -1 : -0.4,
          }}
        >
          {c.title}
        </div>
        {c.sub ? <div style={{ display: "flex", fontSize: 30, color: C.ink2 }}>{c.sub}</div> : null}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: `2px solid ${C.line}`,
          paddingTop: 22,
          fontFamily: "Plex Mono",
          fontSize: 24,
          color: C.ink3,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
          {c.badge ? (
            <div
              style={{ display: "flex", alignItems: "center", gap: 10, color: TONE[c.badge.tone] }}
            >
              <div
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  background: TONE[c.badge.tone],
                }}
              />
              {c.badge.label}
            </div>
          ) : null}
          {c.facts.map((f) => (
            <div key={f} style={{ display: "flex" }}>
              {f}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", color: C.ink }}>blocklore.space</div>
      </div>
    </div>,
    { ...OG_SIZE, fonts: await loadFonts() },
  );
  // ImageResponse says `max-age=0, must-revalidate`, which keeps Next from saying how long the
  // route's cached card lasts; Vercel then read every card drawn on request as stale at once and
  // drew it again on each fetch. Without it Next sends the static route's `s-maxage`.
  res.headers.delete("cache-control");
  return res;
}

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
