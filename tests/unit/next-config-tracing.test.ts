// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Data files the server reads while it runs must be shipped with it.
 *
 * Some hosts (Vercel and other serverless builds) ship each server route with only the files the build can see that
 * the route needs. A file read through a path put together at run time (path.join(process.cwd(), "data", ...)) is not
 * seen, so next.config.ts lists those folders by hand under outputFileTracingIncludes. A folder left out of that list
 * is simply not there on such a host: the read fails, or, where the code has a fallback, the Bible study assistant
 * quietly works worse. The everyday word list of the spelling correction (data/vocabulary) was left out this way.
 *
 * This test looks through the code under src/server/bible for every folder of data/ it reads at run time, and fails
 * when one is missing from the list for the routes that run the Bible study assistant: its pages ("/faith/**") and
 * its API route ("/api/**").
 */
const root = process.cwd();
const ROUTES = ["/faith/**", "/api/**"];

/** Each folder of data/ that the code under src/server/bible reads at run time, with the files that read it. */
function dataFoldersRead(): Map<string, string[]> {
  const dir = path.join(root, "src", "server", "bible");
  const found = new Map<string, string[]>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
    const source = readFileSync(path.join(dir, file), "utf8");
    for (const m of source.matchAll(/path\.join\(\s*process\.cwd\(\)\s*,\s*"data"\s*,\s*"([^"]+)"/g)) {
      const readers = found.get(m[1]!) ?? [];
      if (!readers.includes(file)) readers.push(file);
      found.set(m[1]!, readers);
    }
  }
  return found;
}

/** What next.config.ts lists for one route under outputFileTracingIncludes. */
function listedFor(route: string): string[] {
  const config = readFileSync(path.join(root, "next.config.ts"), "utf8");
  const block = /outputFileTracingIncludes:\s*\{([\s\S]*?)\n {2}\},/.exec(config)?.[1] ?? "";
  const key = `"${route}":`;
  const from = block.indexOf(key);
  if (from < 0) return [];
  const list = /\[([^\]]*)\]/.exec(block.slice(from + key.length))?.[1] ?? "";
  return [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
}

describe("next.config.ts ships the data files the Bible study assistant reads at run time", () => {
  it("the check finds the folders the code reads, and each of them exists", () => {
    const folders = dataFoldersRead();
    // Known readers, so that a change to how the code spells its paths cannot make this test pass by finding nothing.
    expect([...folders.keys()]).toEqual(expect.arrayContaining(["original-languages", "cross-references", "vocabulary"]));
    expect(folders.get("vocabulary")).toContain("spelling.ts");
    for (const folder of folders.keys()) expect(existsSync(path.join(root, "data", folder)), `data/${folder}`).toBe(true);
  });

  it.each(ROUTES)("every data folder read under src/server/bible is listed for %s", (route) => {
    const listed = listedFor(route);
    expect(listed.length, `nothing found for ${route} in next.config.ts`).toBeGreaterThan(0);
    const missing = [...dataFoldersRead()].filter(([folder]) => !listed.includes(`./data/${folder}/**/*`)).map(([folder, readers]) => `./data/${folder}/**/* (read by ${readers.join(", ")})`);
    expect(missing).toEqual([]);
  });

  it.each(ROUTES)("every data folder listed for %s exists", (route) => {
    for (const entry of listedFor(route).filter((e) => e.startsWith("./data/"))) {
      const folder = entry.replace(/^\.\//, "").replace(/\/\*\*\/\*$/, "");
      expect(existsSync(path.join(root, folder)), entry).toBe(true);
    }
  });
});
