// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { shouldServeStreamingMetadata } from "next/dist/server/lib/streaming-metadata";
import config from "../../next.config";

/**
 * Page titles are rendered with the page, never streamed in afterwards.
 *
 * Streamed metadata sits in a Suspense boundary that is created anew on every server round trip (navigation,
 * router.refresh(), a server action that revalidates). React may commit that boundary's empty fallback, which removes
 * the old <title> and leaves document.title empty for at least 300 ms: screen readers and the route announcer get no
 * page name, and accessibility checks fail (document-title). next.config.ts turns streaming off for every visitor
 * (htmlLimitedBots), so the old title stays until the new one replaces it in the same commit.
 *
 * Because every page and in-app navigation then waits for generateMetadata, this also checks that no
 * generateMetadata in src/app reads the database, the network or the signed-in member.
 */
const USER_AGENTS = {
  "Android Chrome (Pixel 7)": "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
  "iPhone Safari": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  "iOS app web view": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  "Android app web view": "Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36",
  "Desktop Firefox": "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
  "Search crawler": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
};

describe("page metadata is never streamed", () => {
  const resolved = config("phase-production-server");

  it("sets htmlLimitedBots to a pattern that matches every visitor", () => {
    expect(resolved.htmlLimitedBots).toBeInstanceOf(RegExp);
  });

  for (const [name, ua] of Object.entries(USER_AGENTS)) {
    it(`renders metadata with the page for ${name}`, () => {
      // next.config's RegExp reaches the server as its source string (next/dist/server/config.js).
      expect(shouldServeStreamingMetadata(ua, resolved.htmlLimitedBots!.source)).toBe(false);
    });
  }
});

describe("generateMetadata stays fast", () => {
  const appDir = path.join(process.cwd(), "src", "app");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(tsx?|jsx?)$/.test(entry)) files.push(full);
    }
  };
  walk(appDir);

  /** The source of each generateMetadata in src/app (from its declaration to the closing brace at the start of a line). */
  const bodies = files.flatMap((file) => {
    const source = readFileSync(file, "utf8");
    const start = source.search(/export (async )?function generateMetadata\b/);
    if (start < 0) return [];
    const end = source.indexOf("\n}", start);
    return [{ file: path.relative(process.cwd(), file), body: source.slice(start, end < 0 ? undefined : end + 2) }];
  });

  it("finds the pages that compute their title", () => {
    expect(bodies.length).toBeGreaterThan(0);
  });

  it("reads no database, network or member session while working out a title", () => {
    const slow = /\b(getServerSupabase|createClient|getServiceSupabase|fetch\s*\(|requireUser|requireOnboardedUser|requireAdmin|getCurrentUser|cookies\s*\(|headers\s*\()/;
    const offenders = bodies.filter((b) => slow.test(b.body)).map((b) => `${b.file}: ${slow.exec(b.body)?.[0]}`);
    expect(offenders).toEqual([]);
  });
});
