import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contentSecurityPolicy, OUTSIDE_IMAGE_SOURCES } from "@/lib/security-headers";
import { safeImageUrl } from "@/lib/food-quality";

/**
 * The img-src directive as it stands while SEC-15 is open (awaiting the founder's decision): "https:" (any https site)
 * is kept because admins can link exercise pictures from other sites, and the exact hosts the app itself shows pictures
 * from are listed after it, so the list is ready if "https:" is ever dropped. Each exact host is listed because code
 * shows pictures from it; the test names that code. The host-coverage tests below check that every one of those hosts
 * is matched by an exact source on its own, without relying on "https:".
 */
const base = { supabaseUrl: "https://abc.supabase.co", production: true, https: true, nonce: "bm9uY2Utdmx1ZQ==" };
const imgSrc = (csp: string) => (csp.split("; ").find((d) => d.startsWith("img-src ")) ?? "").split(" ").slice(1);
const OFF = ["https://openfoodfacts.org", "https://*.openfoodfacts.org"];

/**
 * Whether a CSP host source allows a URL, as browsers match it (CSP Level 3, "host-source"): the scheme must match,
 * and "*." matches one or more subdomain labels but never the bare host. Enough for the https sources used here.
 */
function sourceAllows(source: string, url: string): boolean {
  const u = new URL(url);
  const m = /^(https?):\/\/(\*\.)?([^/:]+)$/.exec(source);
  if (!m) return false;
  const [, scheme, wildcard, host] = m;
  if (u.protocol !== `${scheme}:`) return false;
  return wildcard ? u.hostname.endsWith(`.${host}`) : u.hostname === host;
}

afterEach(() => vi.unstubAllEnvs());

describe("img-src lists exactly the intended sources (SEC-15)", () => {
  it("is this origin, data:, blob:, https:, the Supabase project and Open Food Facts, in that order, and nothing else", () => {
    expect(imgSrc(contentSecurityPolicy({ ...base, mapTileUrl: null }))).toEqual(["'self'", "data:", "blob:", "https:", "https://abc.supabase.co", ...OFF]);
  });

  it("never allows every http site, and no bare wildcard (https: is the only any-site source, listed once)", () => {
    for (const csp of [contentSecurityPolicy(base), contentSecurityPolicy({ ...base, production: false, https: false, supabaseUrl: "http://127.0.0.1:54321" })]) {
      const sources = imgSrc(csp);
      expect(sources.filter((s) => s === "https:")).toHaveLength(1);
      expect(sources).not.toContain("http:");
      expect(sources).not.toContain("*");
      // The only wildcard is the Open Food Facts subdomain one.
      expect(sources.filter((s) => s.includes("*"))).toEqual(["https://*.openfoodfacts.org"]);
    }
  });

  it("follows the configured Supabase project, and has none when the URL is missing or malformed", () => {
    expect(imgSrc(contentSecurityPolicy({ ...base, supabaseUrl: "https://other.supabase.co", mapTileUrl: null }))).toContain("https://other.supabase.co");
    expect(imgSrc(contentSecurityPolicy({ ...base, supabaseUrl: "http://127.0.0.1:54321", mapTileUrl: null }))).toContain("http://127.0.0.1:54321");
    for (const supabaseUrl of [undefined, "", "not a url"]) {
      expect(imgSrc(contentSecurityPolicy({ ...base, supabaseUrl, mapTileUrl: null }))).toEqual(["'self'", "data:", "blob:", "https:", ...OFF]);
    }
  });

  it("covers every product photo the food reader keeps, and the reader keeps nothing the policy would block", () => {
    expect(OUTSIDE_IMAGE_SOURCES).toEqual(OFF);
    const sources = imgSrc(contentSecurityPolicy({ ...base, mapTileUrl: null }));
    // The photo host the app's own Open Food Facts stand-in and the real service use, and the bare host, which the
    // reader also keeps: a "*." source never matches the bare host, so it has to be listed on its own.
    for (const kept of [
      "https://images.openfoodfacts.org/images/products/301/762/042/2/front_en.200.jpg",
      "https://static.openfoodfacts.org/images/x.png",
      "https://openfoodfacts.org/x.jpg",
    ]) {
      expect(safeImageUrl(kept), kept).not.toBeNull();
      expect(sources.some((s) => sourceAllows(s, kept)), kept).toBe(true);
    }
    // The matcher follows the browser rule the bare-host entry exists for.
    expect(sourceAllows("https://*.openfoodfacts.org", "https://openfoodfacts.org/x.jpg")).toBe(false);
    // Any other host is dropped before it reaches an <img>, so img-src never needs it.
    expect(safeImageUrl("https://images.example.com/front.jpg")).toBeNull();
    expect(safeImageUrl("https://openfoodfacts.org.evil.example/front.jpg")).toBeNull();
    expect(safeImageUrl("http://images.openfoodfacts.org/front.jpg")).toBeNull();
  });

  it("adds only the raster map-tile host when tiles are configured, as an origin", () => {
    const without = contentSecurityPolicy({ ...base, mapTileUrl: null });
    const withTiles = contentSecurityPolicy({ ...base, mapTileUrl: "https://tiles.example.com/dark/{z}/{x}/{y}.png" });
    expect(imgSrc(withTiles)).toEqual([...imgSrc(without), "https://tiles.example.com"]);
    // Nothing else changes.
    const others = (csp: string) => csp.split("; ").filter((d) => !d.startsWith("img-src"));
    expect(others(withTiles)).toEqual(others(without));
    expect(withTiles).not.toContain("{z}");
  });

  it("ignores a tile template that is not usable or could break out of the header", () => {
    const without = contentSecurityPolicy({ ...base, mapTileUrl: null });
    for (const bad of [
      "",
      "http://tiles.example.com/{z}/{x}/{y}.png",
      "https://tiles.example.com/no-placeholders.png",
      "https://tiles.example.com/{z}/{x}/{y}.png; script-src *",
      "https://{s}.tiles.example.com/{z}/{x}/{y}.png",
      "https://user:pass@tiles.example.com/{z}/{x}/{y}.png",
    ]) {
      expect(contentSecurityPolicy({ ...base, mapTileUrl: bad }), bad).toBe(without);
    }
  });

  it("adds the map-background host when it is switched on: the map library loads raster tiles from it as images", () => {
    const without = contentSecurityPolicy({ ...base, mapTileUrl: null });
    const withMap = contentSecurityPolicy({ ...base, mapTileUrl: null, mapStyleUrl: "https://tiles.openfreemap.org/styles/dark" });
    expect(imgSrc(withMap)).toEqual([...imgSrc(without), "https://tiles.openfreemap.org"]);
    expect(withMap).not.toContain("/styles/dark");
    // An unusable style URL adds nothing anywhere.
    for (const bad of ["", "http://tiles.example.com/style.json", "https://tiles.example.com/x; img-src *"]) {
      expect(contentSecurityPolicy({ ...base, mapTileUrl: null, mapStyleUrl: bad }), bad).toBe(without);
    }
    // Why: the route map turns off expired-tile refresh, and with it off the library draws raster tiles through an
    // image element, so a raster source in the provider's style is checked against img-src, not connect-src.
    expect(readFileSync("src/components/run/run-map-gl.tsx", "utf8")).toMatch(/refreshExpiredTiles:\s*false/);
  });

  it("both map hosts together, each once", () => {
    const csp = contentSecurityPolicy({ ...base, mapStyleUrl: "https://maps.example.com/style.json", mapTileUrl: "https://tiles.example.com/{z}/{x}/{y}.png" });
    expect(imgSrc(csp).slice(-2)).toEqual(["https://maps.example.com", "https://tiles.example.com"]);
  });

  it("reads the tile host from the environment when the caller doesn't pass it (the middleware), only with an attribution", () => {
    vi.stubEnv("NEXT_PUBLIC_MAP_TILE_URL", "https://tiles.example.com/dark/{z}/{x}/{y}.png");
    vi.stubEnv("NEXT_PUBLIC_MAP_TILE_ATTRIBUTION", "");
    // Without an attribution tiles stay off (src/lib/domain/map-tiles.ts), so their host isn't allowed either.
    expect(imgSrc(contentSecurityPolicy(base))).not.toContain("https://tiles.example.com");
    vi.stubEnv("NEXT_PUBLIC_MAP_TILE_ATTRIBUTION", "© Example contributors");
    expect(imgSrc(contentSecurityPolicy(base))).toContain("https://tiles.example.com");
  });

  it("img-src allows every https site, so exercise pictures an admin links from another site still show (SEC-15 open)", () => {
    // Exercise pictures linked from another site are shown as <img src=...> (src/app/(app)/train/exercises/[slug]).
    // The admin action accepts image links today (tests/unit/admin-exercise-media.test.ts), so img-src must keep
    // "https:" or those pictures would be saved and never show. Dropping "https:" (SEC-15) is allowed only together
    // with the admin action refusing image links, as it already refuses video links it can't play; this test fails if
    // "https:" is removed without that refusal.
    const refusesImageLinks = /v\.mediaType === "image"[\s\S]{0,200}Upload the image file instead/.test(readFileSync("src/server/actions/admin.ts", "utf8"));
    for (const csp of [contentSecurityPolicy(base), contentSecurityPolicy({ ...base, production: false, https: false, supabaseUrl: "http://127.0.0.1:54321" })]) {
      const allowsEverySite = imgSrc(csp).includes("https:");
      expect(allowsEverySite || refusesImageLinks, "img-src dropped \"https:\" but addExerciseMediaAction still accepts image links").toBe(true);
    }
    // An image linked from an arbitrary site is allowed by "https:" and by no exact host, which is why it is needed.
    const sources = imgSrc(contentSecurityPolicy(base)).filter((s) => s !== "https:");
    expect(sources.some((s) => sourceAllows(s, "https://example.com/squat.webp"))).toBe(false);
  });

  it("the middleware sends this policy (no second img-src anywhere else)", () => {
    const middleware = readFileSync("src/middleware.ts", "utf8");
    expect(middleware).toMatch(/contentSecurityPolicy\(/);
    expect(readFileSync("next.config.ts", "utf8")).not.toMatch(/img-src[^;]*https:(?!\/\/)/);
  });
});
