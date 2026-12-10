import { mkdtempSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterAll, describe, expect, it } from "vitest";
import { sourceFingerprint } from "@/lib/build-fingerprint";
import config from "../../next.config";

/*
 * The build cache is keyed to the app's source (2 December 2026). A production build that reused its cache after a
 * change that only added style classes shipped the old stylesheet, with the new rules missing and no error. That is
 * what a codespace does when it updates itself. With the source's fingerprint in the cache's version, a changed
 * source gets a clean cache. Checked on real builds as well: docs/phase-2/ACCEPTANCE-REPORT.md.
 */

const dirs: string[] = [];
function tree(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ngf-fingerprint-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("the source fingerprint", () => {
  const files = { "app/page.tsx": '<div className="grid" />', "components/a.tsx": '<p className="text-sm" />', "app/globals.css": "@import 'tailwindcss';" };

  it("is the same for the same source, wherever it is", () => {
    expect(sourceFingerprint(tree(files))).toBe(sourceFingerprint(tree(files)));
    expect(sourceFingerprint(tree(files))).toMatch(/^[0-9a-f]{32}$/);
  });

  it("changes when one class name changes in one file", () => {
    const before = sourceFingerprint(tree(files));
    expect(sourceFingerprint(tree({ ...files, "components/a.tsx": '<p className="text-sm col-start-2" />' }))).not.toBe(before);
  });

  it("changes when a file is added, removed or renamed", () => {
    const before = sourceFingerprint(tree(files));
    expect(sourceFingerprint(tree({ ...files, "components/b.tsx": "" }))).not.toBe(before);
    const { "components/a.tsx": _gone, ...fewer } = files;
    expect(sourceFingerprint(tree(fewer))).not.toBe(before);
    const moved = tree(files);
    renameSync(path.join(moved, "components/a.tsx"), path.join(moved, "components/z.tsx"));
    expect(sourceFingerprint(moved)).not.toBe(before);
  });

  it("covers this app's own source", () => {
    expect(sourceFingerprint()).toMatch(/^[0-9a-f]{32}$/);
    expect(sourceFingerprint()).toBe(sourceFingerprint());
  });
});

describe("the build cache is keyed to it", () => {
  type Cache = { type: string; version?: string; buildDependencies?: Record<string, string[]> };
  const hook = config(PHASE_PRODUCTION_BUILD).webpack as unknown as (c: { cache?: Cache | boolean }, o: { dev: boolean }) => { cache?: Cache | boolean };

  it("a production build's cache version carries the fingerprint, after what Next.js put there", () => {
    const out = hook({ cache: { type: "filesystem", version: "next-own-version" } }, { dev: false }).cache as Cache;
    expect(out.version).toBe(`next-own-version|src:${sourceFingerprint()}`);
    // The earlier rule is kept: the cache also depends on the hydration fix.
    expect(out.buildDependencies?.reactHydrationReplayFix?.[0]).toMatch(/react-hydration-replay-fix\.mjs$/);
  });

  it("the development server's cache is left alone, and so is a build without a file cache", () => {
    expect((hook({ cache: { type: "filesystem", version: "v" } }, { dev: true }).cache as Cache).version).toBe("v");
    expect(hook({ cache: { type: "memory" } }, { dev: false }).cache).toEqual({ type: "memory" });
    expect(hook({ cache: false }, { dev: false }).cache).toBe(false);
  });
});
