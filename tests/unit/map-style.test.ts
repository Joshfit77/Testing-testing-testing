import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APPROVED_MAP_PROVIDER, mapStyleFromEnv, parseMapStyleUrl } from "@/lib/domain/map-style";
import { contentSecurityPolicy, securityHeaders } from "@/lib/security-headers";

/**
 * The optional street-map background for run maps (finding R1): off by default, one https host when switched on, and
 * the Content-Security-Policy opened to that host only then.
 */
const OPENFREEMAP = "https://tiles.openfreemap.org/styles/dark";
const base = { supabaseUrl: "https://abc.supabase.co", production: true, https: true, nonce: "bm9uY2Utdmx1ZQ==" };
const connectSrc = (csp: string) => csp.split("; ").find((d) => d.startsWith("connect-src"))!;

describe("map style configuration", () => {
  it("is off unless a style URL is set", () => {
    expect(mapStyleFromEnv({})).toBeNull();
    expect(mapStyleFromEnv({ NEXT_PUBLIC_MAP_STYLE_URL: "" })).toBeNull();
    expect(mapStyleFromEnv({ NEXT_PUBLIC_MAP_STYLE_URL: "   " })).toBeNull();
  });

  it("accepts an https style URL and reports its origin", () => {
    expect(mapStyleFromEnv({ NEXT_PUBLIC_MAP_STYLE_URL: OPENFREEMAP })).toEqual({ url: OPENFREEMAP, origin: "https://tiles.openfreemap.org" });
    expect(parseMapStyleUrl(` ${OPENFREEMAP} `)?.origin).toBe("https://tiles.openfreemap.org");
    expect(parseMapStyleUrl("https://maps.example.com:8443/styles/night.json?v=2")).toEqual({ url: "https://maps.example.com:8443/styles/night.json?v=2", origin: "https://maps.example.com:8443" });
  });

  it("refuses anything that is not a plain https URL", () => {
    for (const bad of [
      "http://tiles.example.com/style.json", // not https
      "//tiles.example.com/style.json",
      "tiles.example.com/style.json",
      "javascript:alert(1)",
      "data:application/json,{}",
      "https://user:secret@tiles.example.com/style.json", // credentials
      "https://tiles.example.com/style.json; script-src *", // would break out of the header
      "https://tiles.example.com/a b",
      "https://tiles.example.com/style.json, https://evil.example",
      'https://tiles.example.com/"x"',
      "https://",
    ]) {
      expect(parseMapStyleUrl(bad), bad).toBeNull();
    }
    expect(parseMapStyleUrl(null)).toBeNull();
    expect(parseMapStyleUrl(undefined)).toBeNull();
  });
});

describe("Content-Security-Policy and the map background", () => {
  it("is exactly the same policy when the variable is unset, empty or unusable", () => {
    const without = contentSecurityPolicy(base);
    expect(contentSecurityPolicy({ ...base, mapStyleUrl: undefined })).toBe(without);
    expect(contentSecurityPolicy({ ...base, mapStyleUrl: "" })).toBe(without);
    expect(contentSecurityPolicy({ ...base, mapStyleUrl: "http://tiles.example.com/style.json" })).toBe(without);
    expect(contentSecurityPolicy({ ...base, mapStyleUrl: "https://tiles.example.com/x; script-src *" })).toBe(without);
    expect(connectSrc(without)).toBe("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co https://*.supabase.co wss://*.supabase.co");
    expect(without).not.toContain("openfreemap");
  });

  it("when set, adds that one origin to connect-src and img-src and changes nothing else", () => {
    const without = contentSecurityPolicy(base);
    const withMap = contentSecurityPolicy({ ...base, mapStyleUrl: OPENFREEMAP });
    expect(connectSrc(withMap)).toBe(`${connectSrc(without)} https://tiles.openfreemap.org`);
    // Raster tiles in the provider's style load as images (refreshExpiredTiles: false in run-map-gl.tsx), so the same
    // origin is an image source too (the exact picture hosts are listed, ready for SEC-15).
    const imgSrc = (csp: string) => csp.split("; ").find((d) => d.startsWith("img-src"))!;
    expect(imgSrc(withMap)).toBe(`${imgSrc(without)} https://tiles.openfreemap.org`);
    // Every other directive is untouched: no new script, worker, frame or style source.
    const others = (csp: string) => csp.split("; ").filter((d) => !d.startsWith("connect-src") && !d.startsWith("img-src"));
    expect(others(withMap)).toEqual(others(without));
    expect(withMap).not.toContain("unsafe-eval");
    expect(withMap.split("; ").find((d) => d.startsWith("script-src"))).not.toContain("openfreemap");
    // Only the origin goes in: never the path, and never a wildcard.
    expect(withMap).not.toContain("/styles/dark");
    expect(connectSrc(withMap)).not.toMatch(/\s\*(\s|$)|https:(\s|$)/);
  });

  it("the worker policy already covers the map library's blob worker, with or without the variable", () => {
    for (const csp of [contentSecurityPolicy(base), contentSecurityPolicy({ ...base, mapStyleUrl: OPENFREEMAP })]) {
      expect(csp).toContain("worker-src 'self' blob:");
    }
    // Pictures are the fixed list ("https:" stays while SEC-15 is open), plus the style host only when it is set: the
    // map library loads raster tiles from it through an image element.
    expect(contentSecurityPolicy(base)).toContain("img-src 'self' data: blob: https: https://abc.supabase.co https://openfoodfacts.org https://*.openfoodfacts.org;");
    expect(contentSecurityPolicy({ ...base, mapStyleUrl: OPENFREEMAP })).toContain("img-src 'self' data: blob: https: https://abc.supabase.co https://openfoodfacts.org https://*.openfoodfacts.org https://tiles.openfreemap.org;");
  });
});

describe("where the variable is documented and set", () => {
  it(".env.example lists it empty, so production has no map background unless the owner sets one", () => {
    const env = readFileSync(".env.example", "utf8");
    expect(env).toMatch(/^NEXT_PUBLIC_MAP_STYLE_URL=$/m);
    // Approved as the first provider (Phase 2, approval B), and still off in production until two things are done.
    expect(env).toContain("Approved by the founders as the first provider (Phase 2): OpenFreeMap");
    expect(env).toContain("LEAVE THIS EMPTY IN PRODUCTION until both of these are done");
    expect(env).toContain("reviewed by counsel and published");
    expect(env).toContain("checked on real iPhone and Android devices");
    expect(env).toContain("No paid map service may be set here without the founders' approval.");
  });

  it("the approved provider is recorded once, and it is a setting: no screen names its host", () => {
    expect(APPROVED_MAP_PROVIDER).toEqual({
      name: "OpenFreeMap",
      styleUrl: "https://tiles.openfreemap.org/styles/dark",
      origin: "https://tiles.openfreemap.org",
      attribution: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
    });
    expect(parseMapStyleUrl(APPROVED_MAP_PROVIDER.styleUrl)).toEqual({ url: APPROVED_MAP_PROVIDER.styleUrl, origin: APPROVED_MAP_PROVIDER.origin });
    expect(readFileSync(".env.example", "utf8")).toContain(APPROVED_MAP_PROVIDER.styleUrl);
    expect(readFileSync("scripts/preview/lib.sh", "utf8")).toContain(`PREVIEW_MAP_STYLE_URL-${APPROVED_MAP_PROVIDER.styleUrl}}`);
    // Changing provider is changing one setting: nothing under src/ mentions the host except the record itself.
    const named: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const file = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(file);
        else if (/\.(ts|tsx|css)$/.test(e.name) && /openfreemap/i.test(readFileSync(file, "utf8"))) named.push(file);
      }
    };
    walk("src");
    expect(named).toEqual(["src/lib/domain/map-style.ts"]);
  });
});

describe("what the map provider can learn (approval B: protect GPS coordinates)", () => {
  const gl = readFileSync("src/components/run/run-map-gl.tsx", "utf8");

  it("the route and the member's position are given to the map as data in the page, never as an address to fetch", () => {
    for (const source of ["SRC_ACCURACY", "SRC_BREAKS", "SRC_ROUTE"]) expect(gl).toMatch(new RegExp(`\\[${source}\\]: \\{ type: "geojson", data: data\\.`));
    // The only address the app itself asks for is the style document; nothing about the route is added to it.
    expect(gl.match(/fetch\(/g)).toHaveLength(1);
    expect(gl).toContain('fetch(styleUrl, { signal: controller.signal, credentials: "omit" })');
    // The map's own position is not written into the page address either.
    expect(gl).not.toMatch(/\bhash:\s*true/);
  });

  it("requests to the provider carry the site's name at most, never the page (so never a run's address), and no cookies", () => {
    const headers = securityHeaders({ supabaseUrl: "https://abc.supabase.co", production: true, https: true });
    expect(headers.find((h) => h.key === "Referrer-Policy")?.value).toBe("strict-origin-when-cross-origin");
    // Cross-site requests are made without credentials unless a page opts in; nothing here opts in.
    expect(gl).not.toMatch(/credentials:\s*"include"/);
    expect(gl).not.toMatch(/withCredentials/);
  });

  it("the provider's attribution is always shown in full while a background is on", () => {
    expect(gl.match(/new maplibregl\.AttributionControl\(\{ compact: false \}\)/g)!.length).toBeGreaterThanOrEqual(2);
    expect(gl).toContain("attributionControl: false"); // the folded default is replaced by the full one above
  });

  it("the private preview switches it on with the key-less OpenFreeMap dark style", () => {
    const lib = readFileSync("scripts/preview/lib.sh", "utf8");
    expect(lib).toContain('echo "NEXT_PUBLIC_MAP_STYLE_URL=${PREVIEW_MAP_STYLE_URL-https://tiles.openfreemap.org/styles/dark}"');
    expect(parseMapStyleUrl("https://tiles.openfreemap.org/styles/dark")).not.toBeNull();
  });

  it("the middleware passes the configured URL to the policy", () => {
    const middleware = readFileSync("src/middleware.ts", "utf8");
    expect(middleware).toContain("mapStyleUrl: publicEnv.mapStyleUrl");
    expect(readFileSync("src/lib/env.ts", "utf8")).toContain("process.env.NEXT_PUBLIC_MAP_STYLE_URL");
  });
});
