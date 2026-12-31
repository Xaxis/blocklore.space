import path from "node:path";
import type { NextConfig } from "next";

// The workspace root holds the lockfile, knowledge/ and the docs the site renders.
const workspaceRoot = path.join(import.meta.dirname, "..");

/** The owner's cookieless analytics: s.js and the v.js it loads, posting hits back. */
const ANALYTICS = "https://overlook.technology";

const CSP = [
  "default-src 'self'",
  // Next's inline bootstrap and the theme script run inline; nothing else is allowed in.
  `script-src 'self' 'unsafe-inline' ${ANALYTICS}${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src 'self' ${ANALYTICS}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Inlined at build time, so functions that run per request (search, changes) name the same build
  // as the static pages; Vercel's build env is not present at run time.
  env: { BLOCKLORE_BUILD: process.env.BLOCKLORE_BUILD ?? "dev" },
  turbopack: { root: workspaceRoot },
  outputFileTracingRoot: workspaceRoot,
  transpilePackages: ["@blocklore/core"],
  outputFileTracingIncludes: {
    "/**": [
      "../API.md",
      "../EDITORIAL.md",
      "../SOURCES.md",
      "../SECURITY.md",
      "../CLAIMS.md",
      "../ARCHITECTURE.md",
      "../brain/agenda/proposed.yaml",
      "../brain/agenda/seed.yaml",
    ],
  },
  // Addresses readers asked for that had nothing (production's 404s, 2026-12-23): the claims
  // live under their topics, and a badge without its extension.
  async redirects() {
    return [
      { source: "/claims", destination: "/topics", permanent: false },
      // Addresses readers guess (the 404 log): what the site keeps about them is SECURITY.md's
      // section on readers, and the monthly record of its work is the progress report.
      { source: "/privacy", destination: "/about/security#t5-readers", permanent: false },
      { source: "/about/impact", destination: "/progress", permanent: false },
      // Feed finders try the usual names (/feed, /rss, /atom.xml) before reading the page's
      // alternate links, and RFC 9116 lets the legacy /security.txt redirect to the real one.
      { source: "/:name(feed|feed.xml|rss)", destination: "/rss.xml", permanent: true },
      { source: "/atom.xml", destination: "/changes.xml", permanent: true },
      { source: "/security.txt", destination: "/.well-known/security.txt", permanent: true },
      {
        source: "/badge/:name(claims|lab|evaluator|sealed)",
        destination: "/badge/:name.svg",
        permanent: true,
      },
    ];
  },
  // Every claim and topic as Markdown for assistants and agents (web/lib/markdown.ts): the page's
  // address plus ".md", or the page's own address asked for with Accept: text/markdown. A rewrite
  // is decided before the edge's cache, so the page and its twin are cached apart.
  async rewrites() {
    const md = { type: "header" as const, key: "accept", value: "(.*)text/markdown(.*)" };
    return {
      // Before files: on Vercel a prerendered claim or topic page is a file, which wins over any
      // later rewrite, so asking its address for Markdown got the HTML (2026-12-31). `next start`
      // checks these before dynamic routes and did not show it.
      beforeFiles: [
        { source: "/claims/:id", has: [md], destination: "/md/claims/:id" },
        { source: "/topics/:slug", has: [md], destination: "/md/topics/:slug" },
      ],
      afterFiles: [
        { source: "/claims/:id.md", destination: "/md/claims/:id" },
        { source: "/topics/:slug.md", destination: "/md/topics/:slug" },
      ],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
