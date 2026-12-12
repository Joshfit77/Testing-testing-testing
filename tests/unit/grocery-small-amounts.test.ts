import { describe, expect, it } from "vitest";
import { displayAmount, mergeGroceries } from "@/lib/domain/grocery";

/** A grocery line always has an amount: a tiny weight (a pinch of spice entered in grams) never rounds to 0. */
describe("grocery list: very small weights", () => {
  it("never rounds a weight to 0", () => {
    expect(displayAmount("mass", 0.3, "metric")).toEqual({ quantity: 1, unit: "g" });
    expect(displayAmount("mass", 1, "imperial")).toEqual({ quantity: 0.1, unit: "oz" });
    // Larger amounts are rounded as before.
    expect(displayAmount("mass", 12.4, "metric")).toEqual({ quantity: 12, unit: "g" });
    expect(displayAmount("mass", 56.7, "imperial")).toEqual({ quantity: 2, unit: "oz" });
  });

  it("a spice at about 1 g a portion is listed with a quantity", () => {
    const lines = mergeGroceries([{ key: "name:cumin", name: "Cumin", quantity: 1, unitLabel: "g" }], "imperial");
    expect(lines).toHaveLength(1);
    expect(lines[0]!.quantity).toBeGreaterThan(0);
    expect(mergeGroceries([{ key: "name:salt", name: "Salt", quantity: 0.4, unitLabel: "g" }], "metric")[0]!.quantity).toBeGreaterThan(0);
  });
});
