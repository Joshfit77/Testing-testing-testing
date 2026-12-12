import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * N-2: the coach's rule-based safety screen (its patterns and notices) and the follow-up rule that reads it run on the
 * server only. No browser module ("use client") may reach them through runtime imports, or the rules ship in a chunk
 * anyone can download. Type-only imports are erased and don't count; "use server" modules are sent as references only.
 */
const SERVER_ONLY = ["src/lib/coach/safety-screen.ts", "src/lib/coach/follow-ups.ts", "src/server/coach-follow-ups.ts"];

function resolve(spec: string, from: string): string | null {
  const base = spec.startsWith("@/") ? join("src", spec.slice(2)) : spec.startsWith(".") ? join(from, "..", spec) : null;
  if (!base) return null;
  for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const p = base + ext;
    if (/\.tsx?$/.test(p) && existsSync(p)) return p;
  }
  return null;
}

function reachable(entry: string): Map<string, string | null> {
  const seen = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift()!;
    const src = readFileSync(file, "utf8");
    if (file !== entry && /^["']use server["']/m.test(src)) continue;
    for (const m of src.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gms)) {
      const r = resolve(m[1]!, file);
      if (r && !seen.has(r)) {
        seen.set(r, file);
        queue.push(r);
      }
    }
  }
  return seen;
}

describe("coach safety rules stay on the server (N-2)", () => {
  const clientFiles = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.tsx?$/.test(f) && /^["']use client["']/m.test(readFileSync(f, "utf8")));

  it("finds the browser modules to check", () => {
    expect(clientFiles.length).toBeGreaterThan(50);
    expect(clientFiles).toContain("src/components/coach/coach-chat.tsx");
  });

  it("no browser module imports the safety screen or the follow-up rule", () => {
    const leaks: string[] = [];
    for (const entry of clientFiles) {
      const seen = reachable(entry);
      for (const target of SERVER_ONLY) {
        if (!seen.has(target)) continue;
        const chain = [target];
        for (let at = seen.get(target); at; at = seen.get(at)) chain.push(at);
        leaks.push(chain.reverse().join(" -> "));
      }
    }
    expect(leaks).toEqual([]);
  });
});
