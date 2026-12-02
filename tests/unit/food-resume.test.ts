import { describe, expect, it } from "vitest";
import { clearAmountResume, RESUME_MAX_AGE_MS, saveAmountResume, takeAmountResume, type AmountResume } from "@/lib/food-resume";

/**
 * Leaving the amount step to read a scanned product's own page must not lose the member's place: the food, amount,
 * unit, meal and day are kept for the browser tab and handed back once, when that day's diary is shown again.
 */
function memoryStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const step: AmountResume = {
  food: {
    key: "off:5000000000050",
    kind: "off",
    ref: "5000000000050",
    name: "Cola Classic",
    detail: "Fizz · 330 ml · barcode 5000000000050",
    basis: { per100: { calories: 42, protein_g: 0, carbs_g: 10.6, fat_g: 0, fiber_g: null }, servingGrams: 330, servingLabel: "330 ml", liquid: true },
    note: "Open Food Facts (community data) — check the label.",
    format: "ean13",
  },
  quantity: 2.5,
  unitId: "serving",
  mealType: "snack",
  status: "planned",
  date: "2026-12-01",
};
const NOW = Date.parse("2026-12-01T18:00:00Z");

describe("keeping the amount step while a product's page is open", () => {
  it("hands back the food, amount, unit, meal and status for that day, once", () => {
    const store = memoryStore();
    saveAmountResume(step, store, NOW);
    const back = takeAmountResume("2026-12-01", store, NOW + 60_000);
    expect(back).toMatchObject({ quantity: 2.5, unitId: "serving", mealType: "snack", status: "planned", date: "2026-12-01" });
    expect(back!.food).toMatchObject({ key: "off:5000000000050", kind: "off", ref: "5000000000050", name: "Cola Classic", format: "ean13" });
    expect(back!.food.basis.per100.calories).toBe(42);
    // Used once: showing the diary again doesn't reopen the sheet a second time.
    expect(takeAmountResume("2026-12-01", store, NOW + 120_000)).toBeNull();
    expect(store.data.size).toBe(0);
  });

  it("waits for the day it belongs to", () => {
    const store = memoryStore();
    saveAmountResume(step, store, NOW);
    expect(takeAmountResume("2026-11-30", store, NOW + 1000)).toBeNull();
    expect(takeAmountResume("2026-12-01", store, NOW + 2000)).not.toBeNull();
  });

  it("is dropped after half an hour, so a forgotten amount step doesn't reopen later", () => {
    const store = memoryStore();
    saveAmountResume(step, store, NOW);
    expect(takeAmountResume("2026-12-01", store, NOW + RESUME_MAX_AGE_MS + 1)).toBeNull();
    expect(store.data.size).toBe(0);
    // Even for another day's diary, an expired one is cleared rather than kept.
    saveAmountResume(step, store, NOW);
    expect(takeAmountResume("2026-12-02", store, NOW + RESUME_MAX_AGE_MS + 1)).toBeNull();
    expect(store.data.size).toBe(0);
  });

  it("ignores anything that isn't a well-formed barcode product and amount", () => {
    const store = memoryStore();
    const bad: unknown[] = [
      { ...step, food: { ...step.food, kind: "usda" } },
      { ...step, food: { ...step.food, ref: "not-a-code", key: "off:not-a-code" } },
      { ...step, food: { ...step.food, key: "off:1234567890123" } },
      { ...step, food: { ...step.food, basis: { per100: { calories: "lots" } } } },
      { ...step, quantity: 0 },
      { ...step, quantity: Number.NaN },
      { ...step, unitId: 5 },
    ];
    for (const b of bad) {
      saveAmountResume(b as AmountResume, store, NOW);
      expect(takeAmountResume("2026-12-01", store, NOW + 1), JSON.stringify(b).slice(0, 80)).toBeNull();
      expect(store.data.size).toBe(0);
    }
    store.setItem("ngf.food.add.resume", "{not json");
    expect(takeAmountResume("2026-12-01", store, NOW)).toBeNull();
    expect(store.data.size).toBe(0);
  });

  it("can be cleared (the product was logged from its own page), and works without storage", () => {
    const store = memoryStore();
    saveAmountResume(step, store, NOW);
    clearAmountResume(store);
    expect(takeAmountResume("2026-12-01", store, NOW)).toBeNull();
    expect(() => saveAmountResume(step, null, NOW)).not.toThrow();
    expect(takeAmountResume("2026-12-01", null, NOW)).toBeNull();
  });
});
