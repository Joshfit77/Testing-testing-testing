// @vitest-environment node
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE, GUIDE_TAGS } from "@/lib/demo/guide";

/** The demo's test guide (/preview-guide): every link in it must be a screen the app really has. */
const APP = path.resolve(import.meta.dirname, "../../src/app/(app)");

/** Whether an address like /faith/bible/john/3 is served by a page under src/app/(app), counting [parameter] folders. */
function hasPage(dir: string, parts: string[]): boolean {
  if (!parts.length) return existsSync(path.join(dir, "page.tsx")) || readdirSync(dir, { withFileTypes: true }).some((d) => d.isDirectory() && /^\(.+\)$/.test(d.name) && hasPage(path.join(dir, d.name), []));
  const [head, ...rest] = parts;
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    if (d.name === head || /^\[.+\]$/.test(d.name)) if (hasPage(path.join(dir, d.name), rest)) return true;
    if (/^\(.+\)$/.test(d.name) && hasPage(path.join(dir, d.name), parts)) return true;
  }
  return false;
}

describe("the demo's test guide", () => {
  const items = GUIDE.flatMap((s) => s.items);

  it("links only to screens the app has, each once", () => {
    for (const item of items) expect(hasPage(APP, item.href.split("?")[0]!.split("/").filter(Boolean)), item.href).toBe(true);
    expect(new Set(items.map((i) => i.href)).size).toBe(items.length);
  });

  it("covers every area the owner asked to test", () => {
    const hrefs = items.map((i) => i.href);
    for (const href of ["/home", "/train", "/train/exercises", "/train/programs", "/train/build", "/coach", "/nutrition", "/nutrition/planner", "/nutrition/recipes", "/nutrition/scanner", "/run", "/run/record", "/faith", "/faith/bible", "/faith/journey", "/faith/biblical-ai", "/faith/journal", "/progress", "/progress/overview", "/progress/badges", "/train/habits", "/friends", "/profile", "/profile/billing"]) {
      expect(hrefs, href).toContain(href);
    }
  });

  it("labels what is simulated, what needs the iPhone app and what isn't released", () => {
    const tagged = (href: string) => items.find((i) => i.href === href)?.tags ?? [];
    expect(tagged("/coach")).toContain("simulated");
    expect(tagged("/faith/biblical-ai")).toEqual(expect.arrayContaining(["simulated", "unreleased"]));
    // Meal photo is behind its own flag (off by default): simulated here, and not released.
    expect(tagged("/nutrition/photo")).toEqual(expect.arrayContaining(["simulated", "unreleased"]));
    expect(tagged("/nutrition/scanner")).toContain("iphone");
    expect(tagged("/run/record")).toContain("iphone");
    expect(tagged("/friends")).toContain("unreleased");
    for (const item of items) for (const t of item.tags ?? []) expect(GUIDE_TAGS[t]).toBeTruthy();
  });
});
