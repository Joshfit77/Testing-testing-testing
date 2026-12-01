import { describeAmount, nutritionForGrams, toGrams, unitOptions, type FoodUnit, type Per100, type Portion } from "./food-units";

/**
 * What a food's nutrition is measured against, so an amount in any unit can be turned into calories and
 * macros — on the client for the live preview and again on the server when the entry is saved. It is
 * stored with each logged item (meal_items.basis) so the entry can be edited later.
 *
 * Normally `per100` is per 100 g (or 100 ml for drinks). When a food has no known weight (a saved food
 * measured in "sandwiches", or an entry logged before amounts were stored) `servingOnly` is set and
 * `per100` holds the values for ONE serving; the only unit is then "serving".
 */
export interface FoodBasis {
  per100: Per100;
  servingOnly?: boolean;
  /** Label serving weight in g (ml for liquids), for packaged foods. */
  servingGrams?: number | null;
  /** Serving as printed on the label, e.g. "1 bar (60 g)". */
  servingLabel?: string | null;
  liquid?: boolean;
  portions?: Portion[];
  /**
   * Macros the source didn't list (e.g. an Open Food Facts product without a protein value). They are
   * stored as 0 in `per100` for the diary's running totals, but totals that include them are shown as
   * incomplete ("at least …") rather than treated as a real zero (SPEC §8).
   */
  missing?: MacroKey[];
  /** The member replaced the source's values with their own for this entry (shown as "Corrected by you"). */
  corrected?: boolean;
}

export type MacroKey = "protein_g" | "carbs_g" | "fat_g";
const MACRO_KEYS: MacroKey[] = ["protein_g", "carbs_g", "fat_g"];

export interface AmountResult {
  unit: FoodUnit;
  quantity: number;
  /** Grams (ml) eaten, or null when the weight isn't known (serving-only foods). */
  grams: number | null;
  amountLabel: string;
  nutrition: ReturnType<typeof nutritionForGrams>;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const fmtQty = (q: number) => (Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100));

/** Units offered for a food, in dropdown order. */
export function basisUnits(b: FoodBasis): FoodUnit[] {
  if (b.servingOnly) {
    const lbl = b.servingLabel?.trim();
    return [{ id: "serving", label: lbl ? `serving (${lbl})` : "serving", grams: 100 }];
  }
  return unitOptions({ portions: b.portions, servingGrams: b.servingGrams, servingLabel: b.servingLabel, liquid: b.liquid });
}

/** Unit picked when a food is first opened: the label serving, else the first household measure, else grams. */
export function defaultUnit(b: FoodBasis): { unitId: string; quantity: number } {
  const units = basisUnits(b);
  const first = units[0]!;
  if (first.id === "serving" || first.id.startsWith("p")) return { unitId: first.id, quantity: 1 };
  return { unitId: first.id, quantity: 100 };
}

/** Nutrition and readable amount for `quantity` of unit `unitId`, or null for an unknown unit / bad quantity. */
export function computeAmount(b: FoodBasis, quantity: number, unitId: string): AmountResult | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  const unit = basisUnits(b).find((u) => u.id === unitId);
  if (!unit) return null;
  if (b.servingOnly) {
    const lbl = b.servingLabel?.trim();
    const amountLabel = `${fmtQty(quantity)} serving${quantity === 1 ? "" : "s"}${lbl ? ` (${lbl})` : ""}`;
    return { unit, quantity, grams: null, amountLabel, nutrition: nutritionForGrams(b.per100, quantity * 100) };
  }
  const grams = toGrams(quantity, unit);
  return { unit, quantity, grams: round1(grams), amountLabel: describeAmount(quantity, unit, b.liquid), nutrition: nutritionForGrams(b.per100, grams) };
}

/** Finds the unit a saved entry used (by its label), falling back to the default unit. */
export function unitIdForLabel(b: FoodBasis, label: string | null | undefined): string | null {
  if (!label) return null;
  return basisUnits(b).find((u) => u.label === label)?.id ?? null;
}

/** Weight in a serving-unit text such as "oz (113 g)", "cup (248 ml)" or "g". */
export function parseServingWeight(size: number, unitText: string): { grams: number; liquid: boolean } | null {
  const u = unitText.trim().toLowerCase();
  if (u === "g" || u === "gram" || u === "grams") return { grams: size, liquid: false };
  if (u === "ml") return { grams: size, liquid: true };
  const m = u.match(/\((\d+(?:\.\d+)?)\s*(g|ml)\)\s*$/);
  if (m) return { grams: Number(m[1]), liquid: m[2] === "ml" };
  return null;
}

/**
 * The basis stored on a `foods` row (`foods.basis`, written when a barcode / USDA lookup is cached), or null when
 * there is none or it isn't a well-formed basis: an object whose `per100` has a finite number for calories and each
 * macro. Anything else (old rows, hand-edited or truncated JSON) falls back to the column rebuild in basisFromFoodRow.
 */
export function storedFoodBasis(raw: unknown): FoodBasis | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = (raw as { per100?: unknown }).per100;
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const per100 = p as Record<string, unknown>;
  const keys = ["calories", ...MACRO_KEYS];
  if (!keys.every((k) => typeof per100[k] === "number" && Number.isFinite(per100[k]))) return null;
  return sanitizeBasis(raw);
}

/**
 * Basis for a row of the `foods` table (a saved / built-in / cached food). A cached barcode / USDA food keeps the
 * full basis it was looked up with (`basis`: label serving, sugar, sodium and the macros the source didn't list),
 * which is used when valid. Otherwise (custom and built-in foods, rows cached before `basis` existed) it is rebuilt
 * from the columns, whose values are for one serving of `serving_size` `serving_unit`.
 */
export function basisFromFoodRow(f: {
  serving_size: number;
  serving_unit: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number | null;
  basis?: unknown;
}): FoodBasis {
  const stored = storedFoodBasis(f.basis);
  if (stored) return stored;
  const size = Number(f.serving_size);
  const values: Per100 = {
    calories: Number(f.calories),
    protein_g: Number(f.protein_g),
    carbs_g: Number(f.carbs_g),
    fat_g: Number(f.fat_g),
    fiber_g: f.fiber_g == null ? null : Number(f.fiber_g),
  };
  const label = /^(g|ml|servings?)$/i.test(f.serving_unit.trim()) ? null : `${fmtQty(size)} ${f.serving_unit}`;
  const w = parseServingWeight(size, f.serving_unit);
  if (!w || !(w.grams > 0)) return { per100: values, servingOnly: true, servingLabel: label };
  const k = 100 / w.grams;
  const scale = (v: number | null | undefined) => (v == null ? null : Math.round(v * k * 100) / 100);
  return {
    per100: {
      calories: Math.round(values.calories * k * 100) / 100,
      protein_g: scale(values.protein_g)!,
      carbs_g: scale(values.carbs_g)!,
      fat_g: scale(values.fat_g)!,
      fiber_g: scale(values.fiber_g),
    },
    // Foods stored per 100 g (cached USDA / Open Food Facts rows) don't need a "serving" unit.
    servingGrams: label ? w.grams : null,
    servingLabel: label,
    liquid: w.liquid,
  };
}

/** Basis for an entry logged before amounts were stored: its own values, scalable by servings. */
export function basisFromLegacyItem(i: { servings: number; calories: number; protein_g: number; carbs_g: number; fat_g: number }): FoodBasis {
  const s = Number(i.servings) > 0 ? Number(i.servings) : 1;
  return {
    per100: { calories: Number(i.calories) / s, protein_g: Number(i.protein_g) / s, carbs_g: Number(i.carbs_g) / s, fat_g: Number(i.fat_g) / s },
    servingOnly: true,
    servingLabel: null,
  };
}

/** Keeps only the fields of a basis we store, with sane bounds; null if it isn't a usable basis. */
export function sanitizeBasis(raw: unknown): FoodBasis | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const p = b.per100 as Record<string, unknown> | undefined;
  const n = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  if (!p) return null;
  const calories = n(p.calories, 100_000);
  if (calories == null) return null;
  const portions = Array.isArray(b.portions)
    ? (b.portions as unknown[])
        .flatMap((x) => {
          const o = x as { label?: unknown; grams?: unknown };
          const g = n(o?.grams, 10_000);
          return typeof o?.label === "string" && g && g > 0 ? [{ label: o.label.slice(0, 80), grams: g }] : [];
        })
        .slice(0, 20)
    : undefined;
  const servingGrams = n(b.servingGrams, 10_000);
  const missing = Array.isArray(b.missing) ? MACRO_KEYS.filter((k) => (b.missing as unknown[]).includes(k)) : [];
  return {
    per100: {
      calories,
      protein_g: n(p.protein_g, 10_000) ?? 0,
      carbs_g: n(p.carbs_g, 10_000) ?? 0,
      fat_g: n(p.fat_g, 10_000) ?? 0,
      fiber_g: n(p.fiber_g, 10_000),
      sugar_g: n(p.sugar_g, 10_000),
      sodium_mg: n(p.sodium_mg, 1_000_000),
      ...(n(p.saturated_fat_g, 10_000) == null ? {} : { saturated_fat_g: n(p.saturated_fat_g, 10_000) }),
    },
    ...(b.servingOnly === true ? { servingOnly: true } : {}),
    ...(servingGrams && servingGrams > 0 ? { servingGrams } : {}),
    ...(typeof b.servingLabel === "string" && b.servingLabel.trim() ? { servingLabel: b.servingLabel.trim().slice(0, 80) } : {}),
    ...(b.liquid === true ? { liquid: true } : {}),
    ...(portions?.length ? { portions } : {}),
    ...(missing.length ? { missing } : {}),
    ...(b.corrected === true ? { corrected: true } : {}),
  };
}

/**
 * The basis of an entry the member typed by hand (Quick add, manual entry). It exists only when a macro was left
 * blank, to mark that macro as not listed: a blank is unknown, not zero.
 */
export function typedEntryBasis(item: { calories: number; protein_g: number; carbs_g: number; fat_g: number; missing?: MacroKey[] }): FoodBasis | null {
  const missing = MACRO_KEYS.filter((k) => item.missing?.includes(k));
  if (!missing.length) return null;
  const known = (k: MacroKey, v: number) => (missing.includes(k) ? 0 : v);
  return {
    per100: { calories: Math.round(item.calories), protein_g: known("protein_g", item.protein_g), carbs_g: known("carbs_g", item.carbs_g), fat_g: known("fat_g", item.fat_g) },
    servingOnly: true,
    missing,
  };
}

/**
 * A logged entry whose values the member corrected (for the amount logged). Their numbers replace the source's for
 * this one entry: the stored columns become exactly what they typed, and the basis is rebuilt so a later change of
 * amount scales from the corrected values (per 100 g or ml when the entry's weight is known, per serving otherwise).
 * A macro left blank becomes "not listed". Fibre, sugar, sodium and saturated fat from the old source are dropped
 * rather than kept beside numbers they no longer belong to.
 */
export function correctedEntry(
  existing: FoodBasis,
  logged: { grams: number | null; servings: number; quantity: number | null },
  values: { calories: number; protein_g: number | null; carbs_g: number | null; fat_g: number | null },
): { basis: FoodBasis; columns: { calories: number; protein_g: number; carbs_g: number; fat_g: number } } {
  const missing = MACRO_KEYS.filter((k) => values[k] == null);
  const grams = logged.grams ?? 0;
  const byWeight = !existing.servingOnly && grams > 0;
  const servings = Math.max(0.01, (existing.servingOnly ? (logged.quantity ?? logged.servings) : logged.servings) || 1);
  // Kept to three decimals so the amount logged gives back the corrected numbers after rounding.
  const per = (v: number | null) => Math.round((v ?? 0) * (byWeight ? 100 / grams : 1 / servings) * 1000) / 1000;
  const basis: FoodBasis = {
    per100: { calories: per(values.calories), protein_g: per(values.protein_g), carbs_g: per(values.carbs_g), fat_g: per(values.fat_g) },
    ...(byWeight
      ? {
          ...(existing.servingGrams ? { servingGrams: existing.servingGrams } : {}),
          ...(existing.servingLabel ? { servingLabel: existing.servingLabel } : {}),
          ...(existing.liquid ? { liquid: true } : {}),
          ...(existing.portions?.length ? { portions: existing.portions } : {}),
        }
      : { servingOnly: true, ...(existing.servingLabel ? { servingLabel: existing.servingLabel } : {}) }),
    ...(missing.length ? { missing } : {}),
    corrected: true,
  };
  return {
    basis,
    columns: { calories: Math.round(values.calories), protein_g: round1(values.protein_g ?? 0), carbs_g: round1(values.carbs_g ?? 0), fat_g: round1(values.fat_g ?? 0) },
  };
}

/**
 * Macros that at least one logged item's source didn't list (its basis carries them under `missing`), in
 * canonical order. Those items count 0 toward the day's sums, so a total that includes them is a minimum
 * ("at least"), never a complete value (SPEC §8) — the diary page uses this to label the day's totals.
 */
export function incompleteMacros(items: { basis?: unknown }[]): MacroKey[] {
  const found = new Set<MacroKey>();
  for (const i of items) for (const k of sanitizeBasis(i.basis)?.missing ?? []) found.add(k);
  return MACRO_KEYS.filter((k) => found.has(k));
}

/** A food the person can pick in the add-food dialog, with everything the amount step needs. */
export interface FoodChoice {
  /** Unique key, e.g. "usda:171477", "off:3017620422003", "food:<uuid>". */
  key: string;
  kind: "usda" | "off" | "food";
  /** fdcId, barcode or foods.id. */
  ref: string;
  name: string;
  /** Second line: source / brand / category. */
  detail?: string;
  basis: FoodBasis;
  /** Typical values rather than a label or database entry. */
  isEstimate?: boolean;
  /** Extra honesty note shown in the amount step (e.g. Open Food Facts attribution). */
  note?: string;
  /** Barcode format, for Open Food Facts lookups. */
  format?: "ean13" | "upca" | "upce" | "ean8";
}
