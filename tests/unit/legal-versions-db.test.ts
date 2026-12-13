import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUTO_RENEWAL_CONSENT, LEGAL_PAGES, RISK_ACKNOWLEDGMENT } from "@/lib/legal/versions";

/**
 * The database records an acceptance only for a listed document version (legal_document_versions, migration
 * 20261102000048). The server lists the current versions itself (registerLegalVersions in src/server/legal.ts), and a
 * migration lists each new version as well, so a fresh database accepts the versions the app shows even before the
 * server has registered them (sign-up skips an unlisted version rather than failing). Migration 048's own list is
 * history and never changes; a later version is listed by a later migration.
 */
const MIGRATIONS = "supabase/migrations";
const SEED = /\('(terms|privacy|risk_acknowledgment|auto_renewal)', '([^']+)', '([0-9a-f]{64})'\)/g;
const seededIn = (file: string) => [...readFileSync(`${MIGRATIONS}/${file}`, "utf8").matchAll(SEED)].map((m) => [m[1]!, m[2]!, m[3]!] as const);
const files = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const current = [
  ["terms", LEGAL_PAGES.terms.version, LEGAL_PAGES.terms.sha256],
  ["privacy", LEGAL_PAGES.privacy.version, LEGAL_PAGES.privacy.sha256],
  ["risk_acknowledgment", RISK_ACKNOWLEDGMENT.version, RISK_ACKNOWLEDGMENT.sha256],
  ["auto_renewal", AUTO_RENEWAL_CONSENT.version, AUTO_RENEWAL_CONSENT.sha256],
] as const;

describe("published legal versions in the database", () => {
  it("migration 048 still lists the first versions, unchanged", () => {
    expect(seededIn("20261102000048_low_findings_hardening.sql")).toEqual([
      ["terms", "2026-10-26-placeholder", "946063b3f9f9fc2f0c5d5aa0d22fbedd2119743ef7ba460621460b026625027e"],
      ["privacy", "2026-10-26-placeholder", "8d8a8e0f40273174a44b291eb90fadc7ccb2dd7abae5841df0e1accc4b35646f"],
      ["risk_acknowledgment", "2026-10-26", "13ee7dde914c308e7cf61bfc835c33a608fb43c9ae34f34497eeff1c6191c4a8"],
      ["auto_renewal", "2026-10-26", "21f34d05136b28c07ae40b2351ea66d51f01ca8603d8254d57cc88dd3c1eb49c"],
    ]);
  });

  it("every version the app shows is listed by a migration, and the latest listing of each document is the app's", () => {
    const latest = new Map<string, readonly [string, string, string]>();
    for (const f of files) for (const row of seededIn(f)) latest.set(row[0], row);
    for (const row of current) expect(latest.get(row[0]), row[0]).toEqual(row);
  });
});
