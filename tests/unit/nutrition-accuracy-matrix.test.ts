import { describe, expect, it } from "vitest";
import { basisSummary, macroSummary } from "@/components/nutrition/food-amount";
import { sourceKind } from "@/components/nutrition/source-badge";
import { computeAmount, correctedEntry, incompleteMacros, sanitizeBasis, typedEntryBasis, type FoodBasis } from "@/lib/domain/food-basis";
import { sumMacros } from "@/lib/domain/nutrition";
import { normalizeQualityProduct } from "@/lib/food-quality";
import { basisFromOffProduct, normalizeOffProduct, type BarcodeProduct, type OffProductResponse } from "@/lib/open-food-facts";

/**
 * Premium experience pass, sections 5 and 6: scanned and searched foods across calorie densities, serving sizes,
 * drinks and incomplete labels. The rules under test:
 *   - calories are never invented: a product with no energy value is "no nutrition", not 0 kcal;
 *   - a verified zero (a diet drink that lists 0) stays 0 and is a found product;
 *   - a macro the source doesn't list is "not listed" ("—"), counted as a minimum in totals, never shown as 0 g;
 *   - per 100 g, per 100 ml, per serving, ounces and fluid ounces all give the same food the same numbers;
 *   - the diary lookup and the product page agree on whether a product is measured in g or ml.
 * The products below are made-up label data, not copies of real products' database entries.
 */
const off = (product: NonNullable<OffProductResponse["product"]>): OffProductResponse => ({ status: 1, code: "0000000000000", product: { code: "0000000000000", ...product } });
const found = (json: OffProductResponse): BarcodeProduct => {
  const r = normalizeOffProduct(json, "0000000000000");
  if (r.status !== "found") throw new Error(`expected a found product, got ${r.status}`);
  return r.product;
};
const amount = (b: FoodBasis, quantity: number, unitId: string) => {
  const r = computeAmount(b, quantity, unitId);
  if (!r) throw new Error(`no amount for ${quantity} ${unitId}`);
  return r.nutrition;
};

const OLIVE_OIL = off({ product_name: "Extra virgin olive oil", quantity: "500 ml", serving_size: "1 tbsp (15 ml)", serving_quantity: 15, serving_quantity_unit: "ml", categories_tags: ["en:plant-based-foods", "en:fats", "en:olive-oils"], nutriments: { "energy-kcal_100g": 824, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 91.6, "saturated-fat_100g": 13.1, sugars_100g: 0, salt_100g: 0 } });
const DIET_COLA = off({ product_name: "Zero sugar cola", quantity: "330 ml", serving_size: "330 ml", serving_quantity: 330, categories_tags: ["en:beverages", "en:carbonated-drinks"], nutriments: { "energy-kcal_100g": 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0, sugars_100g: 0, salt_100g: 0.02 } });
const ORANGE_JUICE = off({ product_name: "Orange juice", quantity: "1 l", categories_tags: ["en:beverages", "en:fruit-juices"], nutriments: { "energy-kcal_100g": 45, proteins_100g: 0.7, carbohydrates_100g: 10.4, fat_100g: 0.2, sugars_100g: 8.4 } });
const UNCATEGORISED_DRINK = off({ product_name: "Sports drink", quantity: "500 ml", nutriments: { "energy-kcal_100g": 26, proteins_100g: 0, carbohydrates_100g: 6.4, fat_100g: 0 } });
const PEANUT_BUTTER = off({ product_name: "Peanut butter", quantity: "340 g", serving_size: "2 tbsp (32 g)", serving_quantity: 32, serving_quantity_unit: "g", categories_tags: ["en:spreads", "en:nut-butters"], nutriments: { "energy-kcal_100g": 594, proteins_100g: 25, carbohydrates_100g: 22, fat_100g: 50, "saturated-fat_100g": 9.4, fiber_100g: 6.3, sugars_100g: 9.4, sodium_100g: 0.43 } });
const CUCUMBER = off({ product_name: "Cucumber", categories_tags: ["en:vegetables"], nutriments: { "energy-kcal_100g": 15, proteins_100g: 0.7, carbohydrates_100g: 3.6, fat_100g: 0.1 } });
const KILOJOULES_ONLY = off({ product_name: "Rye crispbread", categories_tags: ["en:breads"], nutriments: { "energy-kj_100g": 1400, proteins_100g: 9, carbohydrates_100g: 64, fat_100g: 1.5 } });
const NO_PROTEIN_LISTED = off({ product_name: "Fruit snack", serving_size: "1 pouch (23 g)", serving_quantity: 23, categories_tags: ["en:snacks"], nutriments: { "energy-kcal_100g": 348, carbohydrates_100g: 83, fat_100g: 0 } });
const SERVING_ONLY = off({ product_name: "Protein bar", serving_size: "1 bar", categories_tags: ["en:snacks"], nutriments: { "energy-kcal_serving": 210, proteins_serving: 20, carbohydrates_serving: 22, fat_serving: 7 } });
const NO_ENERGY = off({ product_name: "Mystery sauce", categories_tags: ["en:sauces"], nutriments: { proteins_100g: 1, carbohydrates_100g: 12, fat_100g: 0.3 } });
const NO_NUTRIMENTS = off({ product_name: "Unlabelled import" });

describe("calories are never invented", () => {
  it("a product with no energy value is 'no nutrition', not a 0 kcal food", () => {
    expect(normalizeOffProduct(NO_ENERGY, "0000000000000").status).toBe("no_nutrition");
    expect(normalizeOffProduct(NO_NUTRIMENTS, "0000000000000").status).toBe("no_nutrition");
    expect(normalizeOffProduct({ status: 0 }, "0000000000000").status).toBe("not_found");
  });

  it("a drink that lists 0 kcal is a found product whose calories are a real zero", () => {
    const cola = found(DIET_COLA);
    expect(cola.per100?.calories).toBe(0);
    expect(cola.missing).toEqual([]);
    expect(amount(basisFromOffProduct(cola), 1, "serving")).toMatchObject({ calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
    expect(basisSummary(basisFromOffProduct(cola))).toBe("0 kcal · P 0 g · C 0 g · F 0 g per 100 ml");
  });

  it("reads kilojoules when the label has no kcal (1400 kJ is 335 kcal)", () => {
    expect(found(KILOJOULES_ONLY).per100?.calories).toBeCloseTo(334.6, 1);
  });
});

describe("the same food gives the same numbers in every unit", () => {
  it("a dense food: peanut butter per 100 g, per label serving, per ounce and per pound", () => {
    const b = basisFromOffProduct(found(PEANUT_BUTTER));
    expect(amount(b, 100, "g")).toMatchObject({ calories: 594, protein_g: 25, carbs_g: 22, fat_g: 50, fiber_g: 6.3, sugar_g: 9.4, sodium_mg: 430, saturated_fat_g: 9.4 });
    expect(amount(b, 1, "serving")).toMatchObject({ calories: 190, protein_g: 8, carbs_g: 7, fat_g: 16, saturated_fat_g: 3 });
    expect(amount(b, 2.5, "serving").calories).toBe(475); // 80 g
    expect(amount(b, 1, "oz").calories).toBe(168); // 28.35 g
    expect(amount(b, 1, "lb").calories).toBe(2694); // 453.59 g
    expect(amount(b, 1, "oz").calories * 16).toBeCloseTo(amount(b, 1, "lb").calories, -2);
  });

  it("a light food: 300 g of cucumber is 45 kcal, and a small amount rounds to a whole calorie", () => {
    const b = basisFromOffProduct(found(CUCUMBER));
    expect(amount(b, 300, "g").calories).toBe(45);
    expect(amount(b, 10, "g")).toMatchObject({ calories: 2, protein_g: 0.1, carbs_g: 0.4, fat_g: 0 });
  });

  it("a drink is measured in ml and fluid ounces, not grams", () => {
    const b = basisFromOffProduct(found(ORANGE_JUICE));
    expect(b.liquid).toBe(true);
    expect(amount(b, 250, "ml")).toMatchObject({ calories: 113, carbs_g: 26, sugar_g: 21 });
    expect(amount(b, 8, "floz").calories).toBe(106); // 236.6 ml
    expect(computeAmount(b, 100, "g")).toBeNull();
    expect(basisSummary(b)).toContain("per 100 ml");
  });

  it("oil sold by volume is still a food measured in grams (its category decides, not its bottle)", () => {
    const oil = found(OLIVE_OIL);
    expect(oil.unit).toBe("g");
    expect(amount(basisFromOffProduct(oil), 1, "serving")).toMatchObject({ calories: 124, fat_g: 13.7, saturated_fat_g: 2 });
  });

  it("a label with only per-serving values and no weight is logged by servings", () => {
    const b = basisFromOffProduct(found(SERVING_ONLY));
    expect(b.servingOnly).toBe(true);
    expect(amount(b, 1, "serving")).toMatchObject({ calories: 210, protein_g: 20, carbs_g: 22, fat_g: 7 });
    expect(amount(b, 0.5, "serving")).toMatchObject({ calories: 105, protein_g: 10 });
    expect(computeAmount(b, 100, "g")).toBeNull();
  });

  it("rejects amounts that are not positive numbers", () => {
    const b = basisFromOffProduct(found(CUCUMBER));
    for (const q of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(computeAmount(b, q, "g")).toBeNull();
  });
});

describe("the diary lookup and the product page agree on g or ml", () => {
  it.each([
    ["a juice with a category and no serving unit", ORANGE_JUICE, "ml"],
    ["a diet cola", DIET_COLA, "ml"],
    ["a drink with no category, by its pack size", UNCATEGORISED_DRINK, "ml"],
    ["olive oil", OLIVE_OIL, "g"],
    ["peanut butter", PEANUT_BUTTER, "g"],
  ] as const)("%s", (_name, json, unit) => {
    expect(found(json).unit).toBe(unit);
    expect(normalizeQualityProduct(json as never, "0000000000000")?.unit).toBe(unit);
  });
});

describe("a macro the source doesn't list is 'not listed', never zero", () => {
  it("is carried on the product, shown as a dash, and makes the day's total a minimum", () => {
    const snack = found(NO_PROTEIN_LISTED);
    expect(snack.missing).toEqual(["protein"]);
    const b = basisFromOffProduct(snack);
    expect(b.missing).toEqual(["protein_g"]);
    expect(macroSummary(b)).toBe("P — · C 83 g · F 0 g");
    expect(basisSummary(b)).toBe("348 kcal · P — · C 83 g · F 0 g per 100 g");
    // Fat is listed as 0: a real zero, shown as 0 g.
    expect(macroSummary(b)).toContain("F 0 g");

    const logged = [
      { calories: 80, protein_g: 0, carbs_g: 19.1, fat_g: 0, servings: 1, basis: b },
      { calories: 190, protein_g: 8, carbs_g: 7, fat_g: 16, servings: 1, basis: basisFromOffProduct(found(PEANUT_BUTTER)) },
    ];
    expect(incompleteMacros(logged)).toEqual(["protein_g"]);
    expect(sumMacros(logged)).toMatchObject({ calories: 270, protein_g: 8 });
  });

  it("a typed entry with a blank macro is marked the same way; one with every macro given is not", () => {
    expect(typedEntryBasis({ calories: 320, protein_g: 0, carbs_g: 40, fat_g: 0, missing: ["protein_g", "fat_g"] })).toEqual({
      per100: { calories: 320, protein_g: 0, carbs_g: 40, fat_g: 0 },
      servingOnly: true,
      missing: ["protein_g", "fat_g"],
    });
    expect(typedEntryBasis({ calories: 320, protein_g: 0, carbs_g: 40, fat_g: 0, missing: [] })).toBeNull();
    expect(typedEntryBasis({ calories: 320, protein_g: 0, carbs_g: 40, fat_g: 0 })).toBeNull();
    const stored = sanitizeBasis(typedEntryBasis({ calories: 320, protein_g: 0, carbs_g: 40, fat_g: 0, missing: ["protein_g"] }));
    expect(incompleteMacros([{ basis: stored }])).toEqual(["protein_g"]);
  });
});

describe("correcting a logged entry", () => {
  const chicken: FoodBasis = { per100: { calories: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6, sodium_mg: 74 }, portions: [{ label: "1 cup, chopped or diced", grams: 140 }] };

  it("an entry with a known weight: the member's numbers are stored as typed, and later amounts scale from them", () => {
    const { basis, columns } = correctedEntry(chicken, { grams: 170, servings: 6, quantity: 6 }, { calories: 300, protein_g: 55, carbs_g: 0, fat_g: 8 });
    expect(columns).toEqual({ calories: 300, protein_g: 55, carbs_g: 0, fat_g: 8 });
    expect(basis.corrected).toBe(true);
    expect(basis.portions).toEqual(chicken.portions);
    expect(basis.per100.sodium_mg).toBeUndefined(); // the old source's sodium no longer belongs to these numbers
    expect(amount(basis, 170, "g")).toMatchObject({ calories: 300, protein_g: 55, carbs_g: 0, fat_g: 8 });
    expect(amount(basis, 85, "g")).toMatchObject({ calories: 150, protein_g: 27.5, fat_g: 4 });
    expect(sanitizeBasis(basis)?.corrected).toBe(true);
  });

  it("an entry logged by servings: the correction is per serving", () => {
    const bar: FoodBasis = { per100: { calories: 210, protein_g: 20, carbs_g: 22, fat_g: 7 }, servingOnly: true, servingLabel: "1 bar" };
    const { basis, columns } = correctedEntry(bar, { grams: null, servings: 2, quantity: 2 }, { calories: 460, protein_g: 40, carbs_g: null, fat_g: 18 });
    expect(columns).toEqual({ calories: 460, protein_g: 40, carbs_g: 0, fat_g: 18 });
    expect(basis).toMatchObject({ servingOnly: true, servingLabel: "1 bar", missing: ["carbs_g"], corrected: true });
    expect(amount(basis, 1, "serving")).toMatchObject({ calories: 230, protein_g: 20, fat_g: 9 });
    expect(macroSummary(basis)).toBe("P 20 g · C — · F 9 g");
  });

  it("a corrected drink stays a drink", () => {
    const juice = basisFromOffProduct(found(ORANGE_JUICE));
    const { basis } = correctedEntry(juice, { grams: 250, servings: 250, quantity: 250 }, { calories: 120, protein_g: 2, carbs_g: 27, fat_g: 0 });
    expect(basis.liquid).toBe(true);
    expect(amount(basis, 500, "ml").calories).toBe(240);
  });
});

describe("where a value comes from", () => {
  it("names the member's own numbers as theirs, not as a label", () => {
    expect(sourceKind("custom", false)).toBe("own");
    expect(sourceKind("custom", true)).toBe("estimate");
    expect(sourceKind("off:123", false)).toBe("label");
    expect(sourceKind("usda:171477", false)).toBe("usda");
    expect(sourceKind("photo", true)).toBe("estimate");
    expect(sourceKind("recipe:abc", false)).toBe("calculated");
    expect(sourceKind("off:123", false, true)).toBe("corrected");
    expect(sourceKind("usda:171477", true, true)).toBe("corrected");
  });
});
