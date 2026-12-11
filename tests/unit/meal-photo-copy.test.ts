import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { allowanceRules } from "@/lib/domain/ai-allowance";
import { MEAL_PHOTO_PROMISE, mealPhotoCopy } from "@/lib/domain/meal-photo-copy";
import { membershipComparison } from "@/lib/domain/membership";
import { getPlans } from "@/lib/domain/plans";

/*
 * Founder approval A (Phase 2). Meal photo stays built and switched off for members until intellectual property
 * counsel has cleared it. While it is unreleased, nothing that advertises or describes a membership may promise it.
 * It must come back by itself when the feature is released, with no screen edited.
 */

const flag = vi.hoisted(() => ({ on: false, demo: false }));
vi.mock("@/server/flags", () => ({ isFlagOn: async (key: string) => key === "meal_photo" && flag.on }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => flag.demo }));

const ROOT = process.cwd();
const strings = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);

describe("plan wording while Meal photo is unreleased", () => {
  it("none of the unreleased wording promises it; the released wording does", () => {
    for (const text of Object.values(mealPhotoCopy(false))) expect(text).not.toMatch(MEAL_PHOTO_PROMISE);
    const released = mealPhotoCopy(true);
    for (const key of ["comparisonRow", "allowanceLine", "aiFeatures", "proOnly", "consentThanks"] as const) expect(released[key], key).toMatch(MEAL_PHOTO_PROMISE);
    // Reading a food label from a photo is a separate, released feature and is still described.
    expect(mealPhotoCopy(false).comparisonRow).toContain("nutrition-label reading");
    expect(mealPhotoCopy(false).allowanceLine).toBe("Reading a nutrition label from a photo");
  });

  it("the membership comparison promises it in no row, and names it again once released", () => {
    // With AI released (report 16, E-13a): while AI is off the whole AI section, this row included, is left out.
    const rows = (released?: boolean) => membershipComparison(released === undefined ? undefined : { mealPhotoReleased: released }, { coach: true, biblical: true }).flatMap((s) => s.rows.map((r) => r.label));
    expect(rows().filter((l) => MEAL_PHOTO_PROMISE.test(l))).toEqual([]);
    expect(rows(false).filter((l) => MEAL_PHOTO_PROMISE.test(l))).toEqual([]);
    expect(rows(true).filter((l) => MEAL_PHOTO_PROMISE.test(l))).toEqual(["AI meal plans, food-photo analysis and sleep coaching"]);
    // The row itself is still there: the same number of rows either way.
    expect(rows(false).length).toBe(rows(true).length);
  });

  it("the list of what uses an AI request does the same", () => {
    expect(strings(allowanceRules()).filter((l) => MEAL_PHOTO_PROMISE.test(l))).toEqual([]);
    expect(strings(allowanceRules({ mealPhotoReleased: true })).filter((l) => MEAL_PHOTO_PROMISE.test(l))).toEqual(["Analysing a meal photo or a nutrition label"]);
    expect(allowanceRules().requests.length).toBe(allowanceRules({ mealPhotoReleased: true }).requests.length);
  });

  it("no plan's own description promises it", () => {
    expect(strings(getPlans()).filter((l) => MEAL_PHOTO_PROMISE.test(l))).toEqual([]);
  });
});

describe("where the promise can be written", () => {
  function files(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) files(p, out);
      else if (/\.tsx?$/.test(name)) out.push(p);
    }
    return out;
  }
  /** Code only: comments describe the feature for engineers and are never shown to a member. */
  /** And wording only: the names of the functions that decide this (mealPhotoCopy, mealPhotoReleased) and import paths are not wording. */
  const code = (text: string) =>
    text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/\bmealPhoto[A-Za-z]*\b/g, "")
      .replace(/from "[^"]+"/g, "");

  // Every place that advertises or describes a membership, or sells the app to someone who has not joined.
  const ADVERTISING = [
    "src/lib/domain/membership.ts",
    "src/lib/domain/plans.ts",
    "src/lib/domain/ai-allowance.ts",
    "src/app/page.tsx",
    "src/app/(auth)",
    "src/app/onboarding",
    "src/app/(app)/plan",
    "src/app/(app)/profile/billing",
    "src/app/(app)/coach/usage",
    "src/components/onboarding",
    "src/components/profile/store-paywall.tsx",
    "src/components/profile/membership-plans.tsx",
    "src/components/profile/web-membership.tsx",
    "src/components/common/plan-locked.tsx",
  ];

  it("no screen that describes a membership writes the promise itself", () => {
    // The scan sees wording (it would catch the old row and the old sentence) and not the names of functions.
    expect(MEAL_PHOTO_PROMISE.test(code('{ label: "AI meal plans, food-photo analysis and sleep coaching" }'))).toBe(true);
    expect(MEAL_PHOTO_PROMISE.test(code("<p>Log a meal from a photo with Pro.</p>"))).toBe(true);
    expect(MEAL_PHOTO_PROMISE.test(code('// Meal photo is named only once released.\nconst copy = mealPhotoCopy(await mealPhotoReleased());'))).toBe(false);
    const found: string[] = [];
    for (const entry of ADVERTISING) {
      const full = path.join(ROOT, entry);
      for (const file of statSync(full).isDirectory() ? files(full) : [full]) {
        code(readFileSync(file, "utf8"))
          .split("\n")
          .forEach((line, i) => {
            if (MEAL_PHOTO_PROMISE.test(line)) found.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim().slice(0, 90)}`);
          });
      }
    }
    expect(found).toEqual([]);
  });

  it("the sentence a Free member is told about Pro comes from the one place that knows whether it is released", () => {
    const actions = readFileSync(path.join(ROOT, "src/server/actions/food-photo.ts"), "utf8");
    expect(actions).not.toContain("Food photo analysis is included with Pro.");
    expect(actions).toContain("mealPhotoCopy(await mealPhotoReleased())");
    expect(readFileSync(path.join(ROOT, "src/app/(app)/profile/billing/page.tsx"), "utf8")).toContain("membershipComparison({ mealPhotoReleased: await mealPhotoReleased() }, aiRelease)");
    expect(readFileSync(path.join(ROOT, "src/app/(app)/coach/usage/page.tsx"), "utf8")).toContain("allowanceRules({ mealPhotoReleased: released })");
  });
});

describe("released means the flag is on, on a server that is not the preview", () => {
  beforeEach(() => {
    flag.on = false;
    flag.demo = false;
  });

  it("off by default; on when the owner switches the flag on in production", async () => {
    const { mealPhotoReleased, mealPhotoFlagOn } = await import("@/server/meal-photo");
    expect(await mealPhotoReleased()).toBe(false);
    flag.on = true;
    expect(await mealPhotoFlagOn()).toBe(true);
    expect(await mealPhotoReleased()).toBe(true);
  });

  it("the private preview switches the feature on for testing, and it is still unreleased there", async () => {
    const { mealPhotoReleased, mealPhotoFlagOn } = await import("@/server/meal-photo");
    flag.on = true;
    flag.demo = true;
    expect(await mealPhotoFlagOn()).toBe(true);
    expect(await mealPhotoReleased()).toBe(false);
  });
});
