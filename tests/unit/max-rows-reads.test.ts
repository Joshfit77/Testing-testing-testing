// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchAll, MAX_ROWS } from "@/server/fetch-all";

/**
 * The database returns at most 1,000 rows a request (supabase/config.toml max_rows), whatever .limit() asks for, and
 * says nothing when it stops early (N-3). Reads that may pass that page through fetchAll; no code asks for more.
 */
describe("reads past the 1,000-row cap", () => {
  it("fetchAll returns every row across pages and stops on a short page", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => i);
    const asked: [number, number][] = [];
    const got = await fetchAll(async (from, to) => {
      asked.push([from, to]);
      return { data: rows.slice(from, Math.min(to + 1, from + MAX_ROWS)), error: null };
    });
    expect(got).toEqual(rows);
    expect(asked).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    await expect(fetchAll(async () => ({ data: null, error: new Error("boom") }))).rejects.toThrow("boom");
  });

  it("no code asks the database for more than 1,000 rows with .limit()", () => {
    const root = path.resolve(import.meta.dirname, "../../src");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name)) {
          readFileSync(p, "utf8")
            .split("\n")
            .forEach((line, i) => {
              const m = line.match(/\.limit\((\d+)\)/);
              if (m && Number(m[1]) > MAX_ROWS) offenders.push(`${path.relative(root, p)}:${i + 1}`);
            });
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
