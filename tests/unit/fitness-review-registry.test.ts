import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REGISTRY, REVIEWED_FILES, type RegistryEntry } from "@/lib/coach/review-registry";
import { recordProblems, statusFor } from "@/lib/review/approval";
import { coverageProblems, folderProblems, liveEntry, liveRegistry, readRecords, registryProblems, unstatedNumbers } from "../../scripts/review/fitness-registry";
import { clearSourceCache } from "../../scripts/review/source-scan";

/**
 * Every fitness, nutrition and safety threshold the app uses is in the review registry, with its current value, and
 * any approval a professional gives is bound to the exact code approved (src/lib/coach/review-registry.ts). A new
 * threshold in a reviewed file, or a changed one, fails here until it is registered or its record updated.
 */
const live = liveRegistry();
const records = readRecords();

let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "review-registry-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  clearSourceCache();
});

describe("fitness, nutrition and safety review registry", () => {
  it("records every entry with its current fingerprint, a status that follows from its approval, and every number of a value entry stated", () => {
    expect(registryProblems(records, live)).toEqual([]);
  });

  it("registers every threshold in the reviewed files, and every file in src/lib/coach and src/lib/safety is reviewed or says why not", () => {
    expect(folderProblems()).toEqual([]);
    expect(Object.entries(REVIEWED_FILES).flatMap(([file, cfg]) => coverageProblems(file, cfg))).toEqual([]);
  });

  it("fails on a new threshold in a reviewed file, whether a named constant or a number in a function", () => {
    const file = join(dir, "new-threshold.ts");
    writeFileSync(file, "export const NEW_CALORIE_LIMIT = 1300;\nexport function lowIntake(kcal: number): boolean {\n  return kcal < 1100;\n}\n");
    clearSourceCache();
    const problems = coverageProblems(file, {});
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/NEW_CALORIE_LIMIT is not in the review registry/);
    expect(problems[1]).toMatch(/the number 1100 \(in lowIntake\) is not in the review registry/);

    // Registering the constant leaves the inline number; pinning the function as well clears both.
    const entry = (names: string[]): RegistryEntry => ({ id: "dummy", area: "nutrition", title: "dummy", pins: [{ file, names }], kind: "rules", current: "", source: "none recorded", reviewers: ["registered dietitian"] });
    expect(coverageProblems(file, {}, [entry(["NEW_CALORIE_LIMIT"])])).toEqual([expect.stringMatching(/the number 1100/)]);
    expect(coverageProblems(file, {}, [entry(["NEW_CALORIE_LIMIT", "lowIntake"])])).toEqual([]);
  });

  it("flags a value entry whose stated value leaves out a number in its code", () => {
    const floor = REGISTRY.find((e) => e.id === "calorie-floor")!;
    expect(unstatedNumbers(liveEntry(floor))).toEqual([]);
    const missing = unstatedNumbers(liveEntry({ ...floor, current: "1,200 kcal a day for women." }));
    expect(missing.map((n) => n.value)).toEqual([1500]);
  });

  it("turns an approval into 'needs-re-review' when the approved threshold changes", () => {
    const file = join(dir, "floor.ts");
    writeFileSync(file, "export const FLOOR_KCAL = 1500; // a comment\n");
    clearSourceCache();
    const entry: RegistryEntry = { id: "floor", area: "nutrition", title: "floor", pins: [{ file, names: ["FLOOR_KCAL"] }], kind: "value", current: "1,500 kcal", source: "none recorded", reviewers: ["registered dietitian"] };
    const approved = liveEntry(entry).fingerprint;
    const approval = { date: "2027-02-01", reviewerRole: "registered dietitian", record: "signed review sheet, February 2027", fingerprint: approved };
    expect(recordProblems("floor", { fingerprint: approved, status: "approved", approval }, approved)).toEqual([]);

    // A reworded comment or new layout keeps the approval.
    writeFileSync(file, "/** The floor. */\nexport const FLOOR_KCAL =\n  1500;\n");
    clearSourceCache();
    expect(liveEntry(entry).fingerprint).toBe(approved);

    // A changed number voids it.
    writeFileSync(file, "export const FLOOR_KCAL = 1400;\n");
    clearSourceCache();
    const changed = liveEntry({ ...entry, current: "1,400 kcal" }).fingerprint;
    expect(changed).not.toBe(approved);
    expect(statusFor(changed, approval)).toBe("needs-re-review");
    expect(recordProblems("floor", { fingerprint: approved, status: "approved", approval }, changed)[0]).toMatch(/changed.*needs-re-review/);
    expect(recordProblems("floor", { fingerprint: changed, status: "approved", approval }, changed)).toEqual(['floor: status is "approved" but its approval makes it "needs-re-review".']);
  });

  it("covers the thresholds the external review named", () => {
    const pinned = (file: string, name?: string) => REGISTRY.some((e) => e.pins.some((p) => p.file === file && (name === undefined ? !p.names : !p.names || p.names.includes(name))));
    expect(pinned("src/lib/domain/calorie-budget.ts", "calorieFloor")).toBe(true);
    expect(pinned("src/lib/coach/calorie-guard.ts")).toBe(true);
    expect(pinned("src/lib/coach/plan-review.ts", "WEEKLY_SETS_BLOCK")).toBe(true);
    expect(pinned("src/lib/domain/adaptive-training.ts", "loadIncrementKg")).toBe(true);
    expect(pinned("src/lib/domain/diets.ts", "macroSplitForDiet")).toBe(true);
    expect(pinned("src/lib/coach/safety-screen.ts")).toBe(true);
    expect(pinned("src/lib/coach/crisis-turn.ts")).toBe(true);
    expect(pinned("src/lib/safety/medical-emergency.ts")).toBe(true);
    expect(pinned("src/lib/safety/crisis-resources.ts")).toBe(true);
    expect(pinned("src/lib/coach/knowledge.ts", "SAFETY_RULES")).toBe(true);
  });

  it("has no approval recorded yet: no qualified professional has reviewed any of it", () => {
    // When a real approval is recorded, change this test in the same commit, citing the signed review.
    expect(records.items.every((r) => r.status === "pending-review" && r.approval === null)).toBe(true);
  });
});
