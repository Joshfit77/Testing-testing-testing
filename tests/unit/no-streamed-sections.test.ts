import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * On Next 15.5 (through 15.5.29) a screen that streams part of itself (a route-level `loading.tsx`, or a `<Suspense>`
 * around a server component whose data arrives after the page frame) never applies a later in-place update:
 * `router.refresh()`, pull-to-refresh, a server action with `revalidatePath` and the demo's Free/Pro switch all left
 * the old content on screen with the control stuck as busy. Until the app is on a Next release without that defect,
 * no screen streams. See IMPLEMENTATION_STATUS.md, limitation 2.
 */
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
}

const APP = join(process.cwd(), "src", "app");
// The one allowed boundary wraps a client component that reads the address bar; it holds no server data, so nothing
// arrives late inside it.
const ALLOWED_SUSPENSE = new Set([join(APP, "(app)", "layout.tsx")]);

describe("no screen streams part of itself (Next 15.5 drops in-place refreshes on screens that do)", () => {
  const all = files(APP);

  it("has no route-level loading.tsx", () => {
    expect(all.filter((f) => /[\\/]loading\.(tsx|ts|jsx|js)$/.test(f)).map((f) => f.slice(APP.length + 1))).toEqual([]);
  });

  it("has no <Suspense> in a page or layout, other than the one around the scroll memory", () => {
    const offenders = all
      .filter((f) => /\.(tsx|jsx)$/.test(f) && !ALLOWED_SUSPENSE.has(f))
      .filter((f) => /<Suspense[\s>]/.test(readFileSync(f, "utf8").replace(/\{\/\*[\s\S]*?\*\/\}|\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")))
      .map((f) => f.slice(APP.length + 1));
    expect(offenders).toEqual([]);
  });
});
