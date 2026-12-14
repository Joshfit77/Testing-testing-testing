import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { sourceFingerprint } from "./src/lib/build-fingerprint";
import { previewBuildStamp } from "./src/lib/demo/build-stamp";
import { legalRedirects } from "./src/lib/legal/final-urls";
import { OFFLINE_BIBLE_CSP, securityHeaders } from "./src/lib/security-headers";

const production = process.env.NODE_ENV === "production";
// HTTPS-only headers (HSTS, upgrade-insecure-requests) apply when the site is served over https.
const https = production && (process.env.NEXT_PUBLIC_SITE_URL ?? "").startsWith("https://");

// Worked out once per build (the hook below runs for each of the browser, server and edge compilations).
let fingerprint: string | undefined;
const sourceOfThisBuild = () => (fingerprint ??= sourceFingerprint());

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Page metadata (the <title> and friends) is rendered with the page for every visitor instead of being streamed in
  // afterwards. Streamed metadata sits in its own Suspense boundary that is created anew on every server round trip
  // (a navigation, router.refresh(), a server action that revalidates), and React may show that boundary's empty
  // fallback for at least 300 ms: the old <title> is removed and document.title is "" for screen readers, the route
  // announcer and accessibility checks. Rendered with the page, the old title stays until the new one replaces it.
  // The cost: the first byte of every page and every in-app navigation now waits for generateMetadata, so
  // generateMetadata must stay fast (static values or in-memory lookups only, no database or network calls).
  htmlLimitedBots: /.*/,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, production, https }) },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      // The seven Home backgrounds are requested with a version (?v=N, src/lib/home-backgrounds.ts), so they can be
      // kept for a year. That is what lets tomorrow's picture show in the native app without a connection (the
      // native app has no service worker).
      { source: "/home-backgrounds/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      // The offline Bible reader is a static page the middleware doesn't see, so it carries its own fixed policy.
      { source: "/bible-offline.html", headers: [{ key: "Content-Security-Policy", value: OFFLINE_BIBLE_CSP }] },
    ];
  },
  // The 3D exercise showcase was retired (2026-11-04: exercise demos are 2D only); old links land on the exercise library.
  // Once the owner publishes final legal documents and sets LEGAL_TERMS_URL / LEGAL_PRIVACY_URL (https), the in-app
  // drafts redirect there (src/lib/legal/final-urls.ts); with neither set, nothing changes.
  async redirects() {
    return [{ source: "/train/3d", destination: "/train/exercises", permanent: false }, ...legalRedirects(process.env)];
  },
  // The hydration fix (scripts/react-hydration-replay-fix.mjs, docs/HYDRATION_418.md) edits React inside
  // node_modules/next, which webpack's build cache treats as unchanging: key the cache to the fix so a cached copy of
  // the unfixed React is never reused. `npm run build` also checks the browser bundle for the fix afterwards.
  webpack(config, { dev }) {
    if (config.cache && typeof config.cache === "object" && config.cache.type === "filesystem") {
      config.cache.buildDependencies = {
        ...config.cache.buildDependencies,
        reactHydrationReplayFix: [path.join(process.cwd(), "scripts", "react-hydration-replay-fix.mjs")],
      };
      // A production build whose source differs from the cached one must not reuse the cached stylesheet: it would
      // lack the rules for newly used classes, silently (src/lib/build-fingerprint.ts). Keying the cache to the
      // source gives a changed source a clean cache; rebuilding the same source still reuses it. Not in development,
      // where the stylesheet is rebuilt as files change.
      if (!dev) config.cache.version = `${config.cache.version ?? ""}|src:${sourceOfThisBuild()}`;
    }
    return config;
  },
  // Server code reads the Bible from public/bible/bsb with fs (src/server/bible/text.ts): ship those files with the
  // server functions that use them on hosts that trace dependencies (Vercel and other serverless builds).
  outputFileTracingIncludes: {
    // Biblical AI also reads the original-language layer and the cross references (server-only data, never public),
    // and, to read a question before any model is called, the everyday word list of the spelling correction
    // (data/vocabulary) and the routing training questions (data/routing: which words members use, and how often).
    // tests/unit/next-config-tracing.test.ts fails when src/server/bible reads a data folder that is not listed here.
    "/faith/**": ["./public/bible/bsb/**/*", "./data/original-languages/**/*", "./data/cross-references/**/*", "./data/vocabulary/**/*", "./data/routing/**/*"],
    "/api/**": ["./public/bible/bsb/**/*", "./data/original-languages/**/*", "./data/cross-references/**/*", "./data/vocabulary/**/*", "./data/routing/**/*"],
    // The verse of the day (Home) and rank verses (badges) show the words of Jesus in red from the same files.
    "/home": ["./public/bible/bsb/**/*"],
    "/progress/**": ["./public/bible/bsb/**/*"],
  },
};

/**
 * The private preview shows which build is running (phase, branch, commit, build time). Those values are written
 * into the compiled code here, while the build is made, and only for a demo build (DEMO_MODE=true): a production
 * build gets an empty list, so it carries no stamp and has nothing to show (src/lib/demo/build-info.ts).
 * When the built app is started the list is left empty on purpose, so the stamp can only be the build's own.
 */
export default function config(phase: string): NextConfig {
  const stamping = phase === PHASE_PRODUCTION_BUILD || phase === PHASE_DEVELOPMENT_SERVER;
  return { ...nextConfig, env: stamping ? previewBuildStamp() : {} };
}
