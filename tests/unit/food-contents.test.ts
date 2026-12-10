import { describe, expect, it } from "vitest";
import { ingredientAlerts } from "@/lib/additive-evidence";
import { additiveGroup, contentItemText, contentsSummary, listedAdditives, namesCaffeine, productContents, withListedAdditives, type ContentGroupId, type ProductContents } from "@/lib/food-contents";
import { normalizeQualityProduct } from "@/lib/food-quality";

/**
 * "What's in it" for a scanned product: only what its Open Food Facts record lists (tags first, then the ingredient
 * text), grouped by class. Fixtures are shaped like real Open Food Facts v2 records; the products are made up.
 */
const off = (product: Record<string, unknown>, code = "5000000000012") => normalizeQualityProduct({ status: 1, code, product: { code, ...product } }, code)!;
const group = (c: ProductContents, id: ContentGroupId) => c.groups.find((g) => g.id === id)?.items.map(contentItemText) ?? null;

const COLA = off({
  product_name: "Cola Classic",
  quantity: "330 ml",
  categories_tags: ["en:beverages", "en:sodas"],
  nutriments: { "energy-kcal_100g": 42, sugars_100g: 10.6, "added-sugars_100g": 10.6, caffeine_100g: 0.0096 },
  ingredients_text: "Carbonated water, sugar, colour: E150d, acid: E338, natural flavourings, caffeine",
  additives_tags: ["en:e150d", "en:e338"],
});

// As Open Food Facts returns an energy drink: a parent tag with its variant, a bare "e150", US spellings in the text.
const ENERGY_DRINK = off({
  product_name: "Wings Energy Drink",
  quantity: "250 ml",
  categories_tags: ["en:beverages", "en:energy-drinks"],
  nutriments: { "energy-kcal_100g": 46, sugars_100g: 11, "added-sugars_100g": 11.03, caffeine_100g: 0.032, caffeine_unit: "g" },
  ingredients_text_en: "water, sucrose, glucose, acidulant (citric acid), carbon dioxide, taurine 0,4%, acidity correctors (sodium carbonates, magnesium carbonates), caffeine 0,03%, vitamins (niacin, pantothenic acid, b6, b12), aromas, colorants (natural caramel, riboflavins),",
  additives_tags: ["en:e101", "en:e101i", "en:e150", "en:e290", "en:e330"],
  allergens_tags: [],
});

const DIET_DRINK = off({
  product_name: "Cola Zero Sugar",
  quantity: "330 ml",
  categories_tags: ["en:beverages", "en:sodas", "en:diet-sodas"],
  nutriments: { "energy-kcal_100g": 0.3, sugars_100g: 0 },
  // Sucralose is in the text but was never tagged: the text is read second.
  ingredients_text: "Carbonated water, colour: E150d, acids: E338, E331, sweeteners: aspartame (E951), acesulfame K (E950), sucralose, natural flavourings, caffeine",
  additives_tags: ["en:e150d", "en:e338", "en:e331", "en:e951", "en:e950"],
  allergens_tags: [],
});

const HAM = off({
  product_name: "Smoked Ham Slices",
  quantity: "120 g",
  categories_tags: ["en:meats", "en:prepared-meats", "en:hams"],
  nutriments: { "energy-kcal_100g": 107, sugars_100g: 1, salt_100g: 2.2 },
  ingredients_text: "Pork (90%), water, salt, dextrose, stabiliser: triphosphates (E451), antioxidant: sodium ascorbate (E301), preservatives: sodium nitrite (E250), potassium sorbate, smoke",
  additives_tags: ["en:e451", "en:e301", "en:e250"],
  allergens_tags: [],
});

const PROTEIN_BAR = off({
  product_name: "Peak Protein Bar Chocolate",
  quantity: "60 g",
  categories_tags: ["en:snacks", "en:protein-bars"],
  nutriments: { "energy-kcal_100g": 360, sugars_100g: 4 },
  ingredients_text: "Milk protein, wheat crispies (wheat flour, sugar), humectant: maltitol (E965), cocoa butter, emulsifier: soy lecithin (E322), salt, flavouring, sweetener: sucralose (E955). May contain peanuts and sesame.",
  additives_tags: ["en:e965", "en:e322", "en:e955"],
  // Wheat is in the ingredients but was never tagged.
  allergens_tags: ["en:milk", "en:soybeans"],
  traces_tags: ["en:nuts"],
});

const SUGAR_FREE_GUM = off({
  product_name: "Mint Gum Sugar Free",
  quantity: "14 g",
  categories_tags: ["en:snacks", "en:chewing-gum"],
  nutriments: { "energy-kcal_100g": 150, sugars_100g: 0 },
  ingredients_text: "Sweeteners (sorbitol, xylitol, maltitol syrup, aspartame, acesulfame K), gum base, flavourings, humectant (glycerol), thickener (gum arabic), emulsifier (soy lecithin), colour (E171), antioxidant (BHA). Contains a source of phenylalanine.",
  additives_tags: ["en:e420", "en:e967", "en:e965", "en:e951", "en:e950", "en:e422", "en:e414", "en:e322", "en:e171", "en:e320"],
});

const NO_LIST = off({ product_name: "Diet Cola with Caffeine and Aspartame", brands: "Sugar Free Colours Co", quantity: "330 ml", categories_tags: ["en:beverages", "en:diet-sodas", "en:energy-drinks"], nutriments: { "energy-kcal_100g": 1 } });

describe("what a product's data lists, grouped", () => {
  it("a soda: its colour, the acid, the sugar it names and its caffeine, with the amount the source gives", () => {
    const c = productContents(COLA);
    expect(c.status).toBe("listed");
    expect(group(c, "colours")).toEqual(["Sulphite ammonia caramel (E150d)"]);
    expect(group(c, "other_additives")).toEqual(["Phosphoric acid (E338)"]);
    expect(group(c, "added_sugars")).toEqual(["Sugar"]);
    expect(group(c, "caffeine")).toEqual(["Caffeine (9.6 mg per 100 ml)"]);
    expect(c.addedSugarsPer100).toBe(10.6);
    // The classes members ask about come before the acids and antioxidants.
    expect(c.groups.map((g) => g.id)).toEqual(["colours", "added_sugars", "caffeine", "other_additives"]);
    expect(contentsSummary(c)).toBe("1 colour · 1 added sugar · caffeine · 1 other additive");
  });

  it("an energy drink as Open Food Facts returns it: a variant and its parent are one additive, and an undescribed E number is shown bare", () => {
    expect(ENERGY_DRINK.caffeineMgPer100).toBe(32);
    const c = productContents(ENERGY_DRINK);
    // e101 and e101i are one entry; "e150" (no letter) isn't in the app's list, so it is its number, classed by the E-number range.
    expect(group(c, "colours")).toEqual(["Riboflavin (E101)", "E150"]);
    expect(group(c, "other_additives")).toEqual(["Carbon dioxide (E290)", "Citric acid (E330)", "Sodium carbonates (including baking soda) (E500)"]);
    expect(group(c, "added_sugars")).toEqual(["Glucose", "Sucrose"]);
    expect(group(c, "caffeine")).toEqual(["Caffeine (32 mg per 100 ml)"]);
    expect(c.addedSugarsPer100).toBe(11);
    expect(c.allergens.status).toBe("none_declared");
  });

  it("a diet drink: its sweeteners, including one the tags missed but the ingredient list names", () => {
    const c = productContents(DIET_DRINK);
    expect(group(c, "sweeteners")).toEqual(["Aspartame (E951)", "Acesulfame K (E950)", "Sucralose (E955)"]);
    expect(c.groups.find((g) => g.id === "sweeteners")!.items.map((i) => i.from)).toEqual(["tags", "tags", "ingredients"]);
    expect(group(c, "added_sugars")).toBeNull();
    expect(group(c, "caffeine")).toEqual(["Caffeine (named in the ingredients)"]); // no amount in the nutrition data
    expect(group(c, "sugar_alcohols")).toBeNull();
  });

  it("a cured meat: its preservatives (one only in the text), the stabiliser and the sugar it names", () => {
    const c = productContents(HAM);
    expect(group(c, "preservatives")).toEqual(["Sodium nitrite (E250)", "Potassium sorbate (E202)"]);
    expect(group(c, "stabilisers")).toEqual(["Triphosphates (E451)"]);
    expect(group(c, "other_additives")).toEqual(["Sodium ascorbate (E301)"]);
    expect(group(c, "added_sugars")).toEqual(["Dextrose"]);
    expect(group(c, "caffeine")).toBeNull();
  });

  it("allergens: what the source declares, then what its ingredient list names; traces stay 'may contain'", () => {
    const c = productContents(PROTEIN_BAR);
    expect(c.allergens.status).toBe("declared");
    expect(c.allergens.contains.map(contentItemText)).toEqual(["Milk", "Soy", "Gluten (wheat, rye, barley, oats) (named in the ingredients)"]);
    expect(c.allergens.mayContain.map(contentItemText)).toEqual(["Tree nuts", "Peanuts (named in the ingredients)", "Sesame (named in the ingredients)"]);
    expect(group(c, "sugar_alcohols")).toEqual(["Maltitol (E965)"]);
    expect(group(c, "sweeteners")).toEqual(["Sucralose (E955)"]);
    expect(group(c, "emulsifiers")).toEqual(["Lecithins (E322)"]);
  });

  it("a sugar-alcohol product: polyols apart from the other sweeteners, each additive in its own class", () => {
    const c = productContents(SUGAR_FREE_GUM);
    expect(group(c, "sugar_alcohols")).toEqual(["Sorbitol (E420)", "Xylitol (E967)", "Maltitol (E965)"]);
    expect(group(c, "sweeteners")).toEqual(["Aspartame (E951)", "Acesulfame K (E950)"]);
    expect(group(c, "colours")).toEqual(["Titanium dioxide (E171)"]);
    expect(group(c, "stabilisers")).toEqual(["Gum arabic (E414)"]);
    expect(group(c, "emulsifiers")).toEqual(["Lecithins (E322)"]);
    expect(group(c, "other_additives")).toEqual(["Glycerol (E422)", "Butylated hydroxyanisole (BHA) (E320)"]);
    expect(group(c, "added_sugars")).toBeNull();
    expect(c.count).toBe(10);
  });

  it("no ingredient list: says so, and nothing is read from the product's name, brand or category", () => {
    const c = productContents(NO_LIST);
    expect(c.status).toBe("no_ingredient_list");
    expect(c.groups).toEqual([]);
    expect(c.count).toBe(0);
    expect(c.allergens).toEqual({ contains: [], mayContain: [], status: "no_data" });
    expect(contentsSummary(c)).toBe("No ingredient list from the source");
  });

  it("tags without an ingredient text: what the tags list, and a note that the rest can't be checked", () => {
    const c = productContents(off({ product_name: "Fruit Chews", additives_tags: ["en:e129", "en:e330"], allergens_tags: ["en:milk"], nutriments: {} }));
    expect(c.status).toBe("tags_only");
    expect(group(c, "colours")).toEqual(["Allura red AC (E129, synthetic)"]);
    expect(c.allergens.contains.map((a) => a.label)).toEqual(["Milk"]);
    expect(c.notes).toEqual(["Open Food Facts has no ingredient text for this product, only tags, so added sugars and caffeine can't be checked."]);
  });

  it("an ingredient list in another language: E numbers are still read, words aren't guessed at, and the block says so", () => {
    const c = productContents(off({ product_name: "Bonbons", lang: "fr", ingredients_text: "Sucre, sirop de glucose, colorant : E129, caféine, lait", nutriments: {} }));
    expect(group(c, "colours")).toEqual(["Allura red AC (E129, synthetic)"]);
    expect(group(c, "added_sugars")).toBeNull();
    expect(group(c, "caffeine")).toBeNull();
    expect(c.allergens.status).toBe("none_declared");
    expect(c.notes).toEqual(["The ingredient list isn't in English, so added sugars, caffeine and allergens named in it may not be recognised."]);
  });

  it("a list with nothing to flag is 'listed' with no groups, which is not the same as no list", () => {
    const c = productContents(off({ product_name: "Rice Flakes", ingredients_text: "Rice, salt", allergens_tags: [], nutriments: {} }));
    expect(c.status).toBe("listed");
    expect(c.groups).toEqual([]);
    expect(contentsSummary(c)).toBe("No additives, added sugars or caffeine listed");
    expect(c.allergens.status).toBe("none_declared");
  });

  it("an incomplete list is flagged", () => {
    const c = productContents(off({ product_name: "Crackers", ingredients_text: "Wheat flour, salt", states_tags: ["en:ingredients-to-be-completed"], nutriments: {} }));
    expect(c.notes).toEqual(["Open Food Facts marks this ingredient list as incomplete."]);
    expect(c.allergens.contains.map(contentItemText)).toEqual(["Gluten (wheat, rye, barley, oats) (named in the ingredients)"]);
  });
});

describe("classing an additive", () => {
  it("uses the role in the app's own list", () => {
    const cases: [string, ContentGroupId][] = [
      ["e129", "colours"],
      ["e160a", "colours"],
      ["e951", "sweeteners"],
      ["e960", "sweeteners"],
      ["e420", "sugar_alcohols"],
      ["e968", "sugar_alcohols"],
      ["e211", "preservatives"],
      ["e250", "preservatives"],
      ["e322", "emulsifiers"],
      ["e471", "emulsifiers"],
      ["e407", "stabilisers"],
      ["e415", "stabilisers"],
      ["e440", "stabilisers"],
      ["e621", "flavour_enhancers"],
      ["e330", "other_additives"],
      ["e300", "other_additives"],
      ["e500", "other_additives"],
      // Emulsifying salts regulate acidity; calcium carbonate has several uses, so neither is put in a narrower class.
      ["e339", "other_additives"],
      ["e452", "other_additives"],
      ["e170", "other_additives"],
    ];
    for (const [code, want] of cases) expect(additiveGroup(code), code).toBe(want);
  });

  it("classes an additive the app can't describe only where the E-number system itself says what it is", () => {
    expect(additiveGroup("e163")).toBe("colours");
    expect(additiveGroup("e150")).toBe("colours");
    expect(additiveGroup("e961")).toBe("sweeteners");
    expect(additiveGroup("e964")).toBe("sugar_alcohols");
    expect(additiveGroup("e210")).toBe("preservatives");
    expect(additiveGroup("e281")).toBe("preservatives");
    expect(additiveGroup("e623")).toBe("flavour_enhancers");
    // The E 400s mix emulsifiers with thickeners, and E 260 to E 279 are acids: the number alone doesn't say.
    expect(additiveGroup("e472a")).toBe("other_additives");
    expect(additiveGroup("e481")).toBe("other_additives");
    expect(additiveGroup("e262")).toBe("other_additives");
    expect(additiveGroup("e1422")).toBe("other_additives");
    expect(additiveGroup("e160aii")).toBe("colours");
  });

  it("shows an undescribed additive by its number alone, never with an invented name", () => {
    const c = productContents(off({ product_name: "Jelly", ingredients_text: "Water, sugar, gelling agent: E418, colour: E163, preservative: E210", additives_tags: ["en:e418", "en:e163", "en:e210"], nutriments: {} }));
    expect(group(c, "colours")).toEqual(["E163"]);
    expect(group(c, "preservatives")).toEqual(["E210"]);
    expect(group(c, "other_additives")).toEqual(["E418"]);
  });
});

describe("the evidence section agrees with the grouped list about an additive the app can't describe", () => {
  it("labels it by what its E number says, and still makes no assessment", () => {
    const p = off({ product_name: "Jelly", ingredients_text: "Water, colour: E163, preservative: E210, gelling agent: E418", additives_tags: ["en:e163", "en:e210", "en:e418", "en:e961"], nutriments: {} });
    const alerts = Object.fromEntries(ingredientAlerts(p).map((a) => [a.key, a]));
    expect(alerts.e163).toMatchObject({ group: "Colour", classes: ["insufficient"], strength: "not_reviewed" });
    expect(alerts.e210).toMatchObject({ group: "Preservative", classes: ["insufficient"] });
    expect(alerts.e961).toMatchObject({ group: "Sweetener", classes: ["insufficient"] });
    expect(alerts.e418).toMatchObject({ group: "Other additive", classes: ["insufficient"] });
    expect(alerts.e163!.title).toBe("E163 No description in the app yet");
  });
});

describe("additives a product lists: tags first, the ingredient text second", () => {
  it("merges both without repeating one, keeping where each was read", () => {
    expect(listedAdditives({ additives: ["e150d", "e338"], ingredientsText: "Water, colour (E150d), acid (phosphoric acid), preservative (sodium benzoate), sweetener: E 955" })).toEqual([
      { code: "e150d", from: "tags" },
      { code: "e338", from: "tags" },
      { code: "e211", from: "ingredients" },
      { code: "e955", from: "ingredients" },
    ]);
    expect(listedAdditives({ additives: ["e101i", "e101", "e160aii"], ingredientsText: null }).map((a) => a.code)).toEqual(["e101", "e160a"]);
    expect(listedAdditives({ additives: [], ingredientsText: null })).toEqual([]);
  });

  it("lists one additive once when the tags and the text write it more and less exactly", () => {
    // As Open Food Facts returns a zero-sugar cola: the tag is the exact variant (e960c, which the app can't name), the
    // text says "steviol glycosides" (which it can, as e960). One entry, with the name.
    const cola = { additives: ["e150d", "e331", "e338", "e950", "e951", "e960c"], ingredientsText: "carbonated water, colour (e150d), acid (phosphoric acid), sweeteners (aspartame, acesulfame-k, enzymatically produced steviol glycosides), natural flavourings, caffeine flavouring, acidity regulator (sodium citrates)" };
    expect(listedAdditives(cola)).toEqual([
      { code: "e150d", from: "tags" },
      { code: "e331", from: "tags" },
      { code: "e338", from: "tags" },
      { code: "e950", from: "tags" },
      { code: "e951", from: "tags" },
      { code: "e960", from: "tags" },
    ]);
    const c = productContents(off({ product_name: "Cola Zero", quantity: "330 ml", categories_tags: ["en:beverages"], nutriments: { "energy-kcal_100g": 0 }, additives_tags: cola.additives.map((a) => `en:${a}`), ingredients_text: cola.ingredientsText }));
    expect(group(c, "sweeteners")).toEqual(["Acesulfame K (E950)", "Aspartame (E951)", "Steviol glycosides (stevia) (E960)"]);
    expect(group(c, "caffeine")).toEqual(["Caffeine (named in the ingredients)"]);
    // A bare tag with the exact form in the text: the exact, named one is kept.
    expect(listedAdditives({ additives: ["e150"], ingredientsText: "Water, colour: E150d" })).toEqual([{ code: "e150d", from: "tags" }]);
    // Neither can be named: the more exact spelling is kept, once.
    expect(listedAdditives({ additives: ["e472"], ingredientsText: "emulsifier: E472a" })).toEqual([{ code: "e472a", from: "tags" }]);
    expect(listedAdditives({ additives: ["e472a"], ingredientsText: "emulsifier: E472" })).toEqual([{ code: "e472a", from: "tags" }]);
    // Two lettered forms are different additives (plain caramel and sulphite ammonia caramel): both stay.
    expect(listedAdditives({ additives: ["e150a", "e150d"], ingredientsText: null }).map((a) => a.code)).toEqual(["e150a", "e150d"]);
    expect(listedAdditives({ additives: ["e160a", "e160c"], ingredientsText: "colour: E160a" }).map((a) => a.code)).toEqual(["e160a", "e160c"]);
  });

  it("gives the evidence section the same list, so an additive only in the text still gets its reviewed entry", () => {
    const full = withListedAdditives(DIET_DRINK);
    expect(full.additives).toEqual(["e150d", "e338", "e331", "e951", "e950", "e955"]);
    expect(ingredientAlerts(full).map((a) => a.key)).toContain("e955");
    expect(DIET_DRINK.additives).toEqual(["e150d", "e338", "e331", "e951", "e950"]); // the product itself is untouched
  });
});

describe("caffeine", () => {
  it("is found only when the ingredient list names it", () => {
    expect(namesCaffeine("Carbonated water, sugar, caffeine")).toBe(true);
    expect(namesCaffeine("Water, Caffeine (0.03%), taurine")).toBe(true);
    expect(namesCaffeine("Caffeine-free cola: carbonated water, sugar")).toBe(false);
    expect(namesCaffeine("Decaffeinated coffee, no caffeine")).toBe(false);
    expect(namesCaffeine("Roasted coffee, guarana extract, green tea")).toBe(false); // not inferred from an ingredient
    expect(namesCaffeine(null)).toBe(false);
  });

  it("shows the amount only when the source's nutrition data lists one, and never an implausible one", () => {
    const withAmount = (g: number | undefined) => off({ product_name: "Drink", quantity: "250 ml", ingredients_text: "Water, caffeine", nutriments: g === undefined ? {} : { caffeine_100g: g } });
    expect(withAmount(undefined).caffeineMgPer100).toBeNull();
    expect(withAmount(0).caffeineMgPer100).toBe(0);
    expect(withAmount(0.015).caffeineMgPer100).toBe(15);
    expect(withAmount(32).caffeineMgPer100).toBeNull(); // 32 g per 100 ml can't be right: a unit entered wrongly
    expect(group(productContents(withAmount(0)), "caffeine")).toEqual(["Caffeine (named in the ingredients)"]);
    // Listed in the nutrition data but not named in the (missing) ingredient text: still shown, as read from the data.
    const dataOnly = productContents(off({ product_name: "Shot", quantity: "60 ml", nutriments: { caffeine_100g: 0.13 }, additives_tags: ["en:e330"] }));
    expect(dataOnly.groups.find((g) => g.id === "caffeine")!.items[0]).toMatchObject({ note: "130 mg per 100 ml", from: "nutrition" });
  });
});

describe("wording", () => {
  it("never uses alarming language for a group or an entry", () => {
    const text = JSON.stringify([COLA, ENERGY_DRINK, DIET_DRINK, HAM, PROTEIN_BAR, SUGAR_FREE_GUM, NO_LIST].map((p) => productContents(p)));
    expect(text).not.toMatch(/toxic|danger|poison|avoid|harmful|nasty|chemical|bad for|unsafe|cancer/i);
  });
});
