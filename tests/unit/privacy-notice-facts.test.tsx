import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import PrivacyPage from "@/app/legal/privacy/page";
import { APPROVED_MAP_PROVIDER } from "@/lib/domain/map-style";
import { contentSecurityPolicy } from "@/lib/security-headers";

/**
 * The in-app privacy page and the privacy-policy draft are drafts for counsel, but the facts in them must match the
 * code: faith is part of every account (migration 103), the database refuses recovery check-ins without wellness
 * consent (migration 089), the approved map background is OpenFreeMap (src/lib/domain/map-style.ts), sex is Male or
 * Female for new answers, and workout events are a first-party record that the iOS privacy manifest declares.
 */
const root = process.cwd();
const draft = readFileSync(join(root, "docs/legal/PRIVACY_POLICY_DRAFT.md"), "utf8");
const inventory = readFileSync(join(root, "docs/LEGAL_REQUIREMENTS.md"), "utf8");

function pageText(): string {
  const { container } = render(<PrivacyPage />);
  return (container.textContent ?? "").replace(/\s+/g, " ");
}

describe("in-app privacy page matches the code", () => {
  it("states sex as male or female and does not offer 'not specified' for new answers", () => {
    const text = pageText();
    expect(text).toMatch(/sex \(male or female/i);
    expect(text).not.toMatch(/male, female or not specified/i);
  });

  it("describes the first-party workout events instead of saying there is no analytics", () => {
    const text = pageText();
    expect(text).not.toMatch(/do not use advertising or analytics trackers/i);
    expect(text).toMatch(/no third-party analytics/i);
    expect(text).toMatch(/workout started, first set completed, completed or abandoned/i);
  });

  it("names Biblical AI, staff copies of reported answers, coaching memory and weekly reports", () => {
    const text = pageText();
    expect(text).toMatch(/Biblical AI/);
    expect(text).toMatch(/report a Biblical AI answer/i);
    expect(text).toMatch(/coaching memor/i);
    expect(text).toMatch(/weekly progress report/i);
  });

  it("says faith content is part of every account and journal sharing needs the separate permission", () => {
    const text = pageText();
    expect(text).toMatch(/faith features are part of every account/i);
    expect(text).toMatch(/separate .*journal.* permission/i);
  });

  it("names OpenFreeMap and what it receives, and covers logs and retention", () => {
    const text = pageText();
    expect(text).toMatch(/OpenFreeMap/);
    expect(text).toMatch(/IP address/);
    expect(text).toMatch(/not sent your route/i);
    expect(text).toMatch(/error logs/i);
    expect(text).toMatch(/How long we keep/i);
    expect(text).toMatch(/draft/i);
  });
});

describe("privacy-policy draft matches the code", () => {
  it("does not describe faith features as something the member turns on or off", () => {
    expect(draft).not.toMatch(/whether you turn on faith features/i);
    expect(draft).not.toMatch(/You choose to turn on faith features/i);
    expect(draft).not.toMatch(/Turning on faith features is an affirmative act/i);
    expect(draft).not.toMatch(/only while faith features and the separate journal permission are both on/i);
    expect(draft).toMatch(/part of every account/i);
  });

  it("says the database enforces wellness consent for recovery check-ins", () => {
    expect(draft).not.toMatch(/the database itself does not check it/i);
    expect(draft).toMatch(/recovery_checkins_need_consent/);
  });

  it("names the approved map provider and the setting that switches it on", () => {
    expect(draft).toMatch(/OpenFreeMap/);
    expect(draft).toMatch(/NEXT_PUBLIC_MAP_STYLE_URL/);
    expect(inventory).toMatch(/OpenFreeMap/);
    expect(inventory).not.toMatch(/is not passed to any other provider/);
  });

  it("records the store declarations and the export of records held about the member", () => {
    expect(draft).toMatch(/SensitiveInfo/);
    expect(draft).toMatch(/CrashData/);
    expect(draft).toMatch(/records_about_you/);
  });
});

/**
 * Every outside place the Content-Security-Policy lets a member's device connect to, load a picture from or show in a
 * frame must be named in the privacy texts: a host added to the policy without a disclosure fails here. A host source
 * is matched by the provider name the texts use for it; the configurable map hosts by the name the page derives from
 * their settings; "https:" (any site, kept while administrators can link exercise pictures from other sites) by the
 * disclosure of those pictures.
 */
describe("every outside host the Content-Security-Policy allows is named in the privacy texts", () => {
  const STYLE = "https://maps.example.org/styles/dark.json";
  const TILES = "https://tiles.example.net/{z}/{x}/{y}.png";
  /** The provider names the texts use, by host. A host not listed here fails the test until it is disclosed and added. */
  const NAMES: [RegExp, string[]][] = [
    [/^(\*\.|[a-z0-9-]+\.)?supabase\.co$/, ["Supabase"]],
    [/^(\*\.)?openfoodfacts\.org$/, ["Open Food Facts", "openfoodfacts.org"]],
    [/^www\.youtube-nocookie\.com$/, ["YouTube", "youtube-nocookie.com"]],
    [/^player\.vimeo\.com$/, ["Vimeo"]],
    [/^challenges\.cloudflare\.com$/, ["Cloudflare Turnstile"]],
  ];

  /** The hosts of the connect-src, img-src and frame-src sources, and whether "https:" (any site) is among them. */
  function outsideSources(csp: string): { hosts: string[]; anyHttps: boolean } {
    const hosts = new Set<string>();
    let anyHttps = false;
    for (const directive of csp.split(";").map((d) => d.trim().split(/\s+/))) {
      if (!["connect-src", "img-src", "frame-src"].includes(directive[0]!)) continue;
      for (const source of directive.slice(1)) {
        if (source === "https:") anyHttps = true;
        else if (/^(https|wss):\/\//.test(source)) hosts.add(source.replace(/^(https|wss):\/\//, ""));
      }
    }
    return { hosts: [...hosts], anyHttps };
  }

  function namesFor(host: string, configured: Record<string, string[]>): string[] | null {
    if (configured[host]) return configured[host]!;
    return NAMES.find(([re]) => re.test(host))?.[1] ?? null;
  }

  function undisclosed(text: string, csp: string, configured: Record<string, string[]>): string[] {
    const { hosts, anyHttps } = outsideSources(csp);
    expect(hosts.length).toBeGreaterThan(4);
    const missing = hosts.filter((h) => {
      const names = namesFor(h, configured);
      return !names || names.some((n) => !text.includes(n));
    });
    if (anyHttps && !/websites our (team|administrators) links? exercise pictures from/i.test(text)) missing.push("https: (exercise pictures linked from other websites)");
    return missing;
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("on the in-app page, with every optional host switched on, the map providers named from their settings", () => {
    vi.stubEnv("NEXT_PUBLIC_MAP_STYLE_URL", STYLE);
    vi.stubEnv("NEXT_PUBLIC_MAP_TILE_URL", TILES);
    vi.stubEnv("NEXT_PUBLIC_MAP_TILE_ATTRIBUTION", "Example Tiles");
    const csp = contentSecurityPolicy({ supabaseUrl: "https://abcd.supabase.co", production: true, https: true, nonce: "n", captcha: true, mapStyleUrl: STYLE, mapTileUrl: TILES });
    const text = pageText();
    expect(undisclosed(text, csp, { "maps.example.org": ["maps.example.org"], "tiles.example.net": ["tiles.example.net"] })).toEqual([]);
    // The configured provider is the one named, not the approved provider's name.
    expect(text).not.toMatch(/OpenFreeMap/);
  });

  it("on the in-app page, with the approved map provider", () => {
    vi.stubEnv("NEXT_PUBLIC_MAP_STYLE_URL", APPROVED_MAP_PROVIDER.styleUrl);
    const csp = contentSecurityPolicy({ supabaseUrl: "https://abcd.supabase.co", production: true, https: true, nonce: "n", captcha: true, mapStyleUrl: APPROVED_MAP_PROVIDER.styleUrl, mapTileUrl: null });
    expect(undisclosed(pageText(), csp, { [new URL(APPROVED_MAP_PROVIDER.origin).host]: [APPROVED_MAP_PROVIDER.name] })).toEqual([]);
  });

  it("in the counsel draft, which names the map providers and the settings that switch them on", () => {
    const csp = contentSecurityPolicy({ supabaseUrl: "https://abcd.supabase.co", production: true, https: true, nonce: "n", captcha: true, mapStyleUrl: APPROVED_MAP_PROVIDER.styleUrl, mapTileUrl: TILES });
    const text = draft.replace(/\s+/g, " ");
    expect(undisclosed(text, csp, { [new URL(APPROVED_MAP_PROVIDER.origin).host]: [APPROVED_MAP_PROVIDER.name, "NEXT_PUBLIC_MAP_STYLE_URL"], "tiles.example.net": ["NEXT_PUBLIC_MAP_TILE_URL"] })).toEqual([]);
    expect(text).toMatch(/Websites our administrators link exercise pictures from/);
  });

  it("names the account-email path on the in-app page", () => {
    expect(pageText()).toMatch(/password-reset emails go to your email address through our authentication provider \(Supabase\)/);
  });
});

describe("journal entries reaching Biblical AI", () => {
  // A member can send one journal entry to Biblical AI with a question (src/app/(app)/faith/biblical-ai/page.tsx,
  // share=journal:<id>), which needs the journal permission and AI data sharing but no per-entry mark.
  const code = readFileSync(join(root, "src/app/(app)/faith/biblical-ai/page.tsx"), "utf8");

  it("is how the code works", () => {
    expect(code).toMatch(/share\?\.startsWith\("journal:"\)/);
    expect(code).toMatch(/journalSharingAllowed\(/);
    expect(code).toMatch(/slice\(0, 2000\)/);
  });

  it("is said on the in-app page, not only the AI Coach's per-entry mark", () => {
    const text = pageText();
    expect(text).toMatch(/send one entry to Biblical AI together with a question/i);
    expect(text).toMatch(/needs no mark on the entry/i);
    expect(text).not.toMatch(/An entry is sent to the AI Coach only if you first turn on the separate journal permission in Profile \(off by default\) and then mark/);
  });

  it("is said in the counsel draft, which no longer says unmarked entries are never sent", () => {
    const text = draft.replace(/\s+/g, " ");
    expect(text).not.toMatch(/unshared prayer-journal entries are \*\*never\*\* sent to AI/);
    expect(text).not.toMatch(/prayer-journal entries you have not marked for sharing;/);
    expect(text).toMatch(/send that one entry to Biblical AI together with a question/);
  });
});

