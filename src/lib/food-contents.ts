/**
 * "What's in it": the additives, added sugars, sugar alcohols, caffeine and allergens that a product's own data
 * lists, grouped by what they are. Pure (no I/O), so it runs on the server and inside the scan and amount dialogs.
 *
 * Rules:
 *   - Only what the source lists. The source's structured tags are read first (Open Food Facts additive, allergen and
 *     traces tags), the ingredient text second (E and INS numbers, and English names). A product's name, brand or
 *     category is never read: a "cola" is not assumed to hold caffeine, nor a "diet" drink a sweetener.
 *   - No ingredient list and no tags means "no ingredient list from the source", never "nothing in it".
 *   - Nothing is rated here and no additive is called harmful. What each additive is for comes from the app's own
 *     list (ADDITIVES in food-quality.ts); what regulators concluded is shown separately, from additive-evidence.ts.
 *     An additive the app has no entry for is shown by its E number alone.
 */
import { SYNTHETIC_COLOURS } from "./additive-evidence";
import { ADDITIVES, addedSugarIngredients, allergenLabel, hasNoAllergenData, type QualityProduct } from "./food-quality";
import { additivesInText, allergensInLabel } from "./label-analysis";

export type ContentGroupId =
  | "colours"
  | "sweeteners"
  | "preservatives"
  | "emulsifiers"
  | "stabilisers"
  | "flavour_enhancers"
  | "added_sugars"
  | "sugar_alcohols"
  | "caffeine"
  | "other_additives";

/**
 * The groups in the order they are shown: the classes members ask about first, then every other additive the data
 * lists (acids, antioxidants, raising agents), so a closed block never hides caffeine behind a list of acids. What
 * each class does is its definition, not a judgement.
 */
export const CONTENT_GROUPS: { id: ContentGroupId; title: string; what: string }[] = [
  { id: "colours", title: "Colours", what: "Add or restore colour." },
  { id: "sweeteners", title: "Sweeteners", what: "Sweeten without sugar." },
  { id: "preservatives", title: "Preservatives", what: "Slow spoilage by microbes." },
  { id: "emulsifiers", title: "Emulsifiers", what: "Keep oil and water mixed." },
  { id: "stabilisers", title: "Stabilisers and thickeners", what: "Give or hold texture." },
  { id: "flavour_enhancers", title: "Flavour enhancers", what: "Strengthen a food's existing taste." },
  { id: "added_sugars", title: "Added sugars", what: "Sugars named as ingredients." },
  { id: "sugar_alcohols", title: "Sugar alcohols", what: "Sweeteners of the polyol family, such as sorbitol or xylitol." },
  { id: "caffeine", title: "Caffeine", what: "Listed as an ingredient or in the nutrition data." },
  { id: "other_additives", title: "Other additives", what: "Acids, antioxidants, raising agents and others." },
];

export interface ContentItem {
  /** Stable within its group: "e951", "sugar:glucose syrup", "caffeine", "en:milk". */
  key: string;
  /** What is shown: the additive's name when the app has one, otherwise its E number. */
  label: string;
  /** The E number as printed ("E951"), for additives. */
  code: string | null;
  /** A short fact about this entry ("synthetic", "32 mg per 100 ml"), or null. */
  note: string | null;
  /** Where it was read from: the source's structured tags, its ingredient text, or its nutrition data. */
  from: "tags" | "ingredients" | "nutrition";
}

export interface ContentGroup {
  id: ContentGroupId;
  title: string;
  what: string;
  items: ContentItem[];
}

export interface ProductContents {
  /**
   * "listed": there is an ingredient text. "tags_only": no text, but the source tags additives or allergens.
   * "no_ingredient_list": the source has neither, so nothing can be said about what is in the product.
   */
  status: "listed" | "tags_only" | "no_ingredient_list";
  /** Only groups with something listed. */
  groups: ContentGroup[];
  allergens: {
    contains: ContentItem[];
    mayContain: ContentItem[];
    /** "none_declared" is never "free of": the data can be wrong or out of date. */
    status: "declared" | "none_declared" | "no_data";
  };
  /** Added sugars per 100 g or ml as printed on the label, when the source lists the figure. */
  addedSugarsPer100: number | null;
  /** What "per 100" is measured in for this product. */
  unit: "g" | "ml";
  /** Plain caveats about how complete this reading can be. */
  notes: string[];
  /** Everything listed across the groups (allergens not counted). */
  count: number;
}

const stripVariant = (code: string) => code.toLowerCase().replace(/(i{1,3}|iv|v)$/, "");

/** Polyols the EU sweetener list numbers but the app's own list may not describe. */
const POLYOL_CODES = new Set(["e420", "e421", "e953", "e964", "e965", "e966", "e967", "e968"]);
/** Listed for several jobs at once (calcium carbonate: colour, acidity regulator, firming agent, or a calcium source). */
const SEVERAL_USES = new Set(["e170"]);

/**
 * Which class an additive code belongs to.
 *
 * An additive in the app's own list is classed by the role written there. One that isn't is classed only where the
 * E-number system itself says what it is: Regulation (EC) No 1333/2008, Annex II, Part B lists colours as E 100 to
 * E 180 and sweeteners as E 420, E 421 and E 950 to E 969; the preservative block is E 200 to E 252 and E 280 to E 285
 * (sorbates, benzoates, sulphites, nitrites and nitrates, propionates); glutamates and ribonucleotides are E 620 to
 * E 635. Everything else the app can't describe is "other": the E 400s mix emulsifiers with thickeners, so the number
 * alone doesn't say which.
 */
export function additiveGroup(code: string): ContentGroupId {
  const base = stripVariant(code);
  const info = ADDITIVES[code.toLowerCase()] ?? ADDITIVES[base];
  if (info) {
    const role = info.role;
    if (/polyol/i.test(role)) return "sugar_alcohols";
    if (/sweetener/i.test(role)) return "sweeteners";
    if (SEVERAL_USES.has(base)) return "other_additives";
    if (/colour/i.test(role)) return "colours";
    // "Emulsifying salts" (melting salts in processed cheese) regulate acidity; they aren't emulsifiers.
    if (/emulsifying salt/i.test(role)) return "other_additives";
    if (/preservative/i.test(role)) return "preservatives";
    if (/emulsif/i.test(role)) return "emulsifiers";
    if (/thicken|stabilis|gelling/i.test(role)) return "stabilisers";
    if (/flavour enhancer/i.test(role)) return "flavour_enhancers";
    return "other_additives";
  }
  if (POLYOL_CODES.has(base)) return "sugar_alcohols";
  const n = Number(base.match(/^e(\d{3,4})/)?.[1]);
  if (n >= 100 && n <= 180) return "colours";
  if (n >= 950 && n <= 969) return "sweeteners";
  if ((n >= 200 && n <= 252) || (n >= 280 && n <= 285)) return "preservatives";
  if (n >= 620 && n <= 635) return "flavour_enhancers";
  return "other_additives";
}

/**
 * The additive codes a product lists: the source's tags first, then any others named in its ingredient text.
 *
 * One additive is listed once, however its data writes it:
 *   - a numbered variant and its parent ("e101i" and "e101") are the same additive;
 *   - a bare number and a lettered form of it ("e150" with "e150d", or the tag "e960c" with the "steviol glycosides"
 *     the text names, which the app knows as "e960") are the same additive written more and less exactly. The one the
 *     app can name is kept, so the member reads a name instead of a number; if it can name both or neither, the
 *     lettered (more exact) one. Two lettered forms ("e150a" and "e150d") are different additives and both stay.
 */
export function listedAdditives(p: Pick<QualityProduct, "additives" | "ingredientsText">): { code: string; from: "tags" | "ingredients" }[] {
  const out: { code: string; from: "tags" | "ingredients" }[] = [];
  const parts = (code: string) => {
    const m = /^e(\d{3,4})([a-z]?)$/.exec(code);
    return m ? { number: m[1]!, letter: m[2]! } : null;
  };
  const add = (raw: string, from: "tags" | "ingredients") => {
    const lower = raw.toLowerCase();
    // Keep the lettered form the app describes ("e150d"); a roman-numeral variant it has no entry for becomes its parent.
    const code = ADDITIVES[lower] ? lower : stripVariant(lower);
    if (out.some((x) => x.code === code)) return;
    const mine = parts(code);
    const twin = mine ? out.findIndex((x) => parts(x.code)?.number === mine.number && (parts(x.code)!.letter === "" || mine.letter === "")) : -1;
    if (twin < 0) {
      out.push({ code, from });
      return;
    }
    const other = out[twin]!;
    const named = (c: string) => Boolean(ADDITIVES[c]);
    const keepNew = named(code) !== named(other.code) ? named(code) : mine!.letter !== "";
    // Listed by the source's tags if either spelling was.
    out[twin] = { code: keepNew ? code : other.code, from: other.from === "tags" || from === "tags" ? "tags" : "ingredients" };
  };
  for (const code of p.additives) add(code, "tags");
  if (p.ingredientsText) for (const code of additivesInText(p.ingredientsText)) add(code, "ingredients");
  return out;
}

/** The product with every additive its data lists (tags, then ingredient text), for the evidence section. */
export function withListedAdditives<T extends Pick<QualityProduct, "additives" | "ingredientsText">>(p: T): T {
  return { ...p, additives: listedAdditives(p).map((a) => a.code) };
}

const CAFFEINE_ABSENT = /\b(?:caffeine[- ]free|decaffeinated|decaf|free (?:from|of) caffeine|(?:no|without|zero) (?:added )?caffeine)\b/gi;

/** Whether an ingredient list names caffeine itself ("caffeine-free" and "decaffeinated" don't count). */
export function namesCaffeine(ingredients: string | null): boolean {
  if (!ingredients) return false;
  return /\bcaffeine\b/i.test(ingredients.replace(CAFFEINE_ABSENT, " "));
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const trimNumber = (n: number) => String(Math.round(n * 10) / 10);

type ContentsInput = Pick<QualityProduct, "additives" | "allergens" | "traces" | "ingredientsText" | "ingredientsLang" | "incomplete" | "per100" | "unit"> &
  Partial<Pick<QualityProduct, "caffeineMgPer100">>;

/** What a product's own data lists, grouped. `source` names where the data came from, for the caveats. */
export function productContents(p: ContentsInput, source = "Open Food Facts"): ProductContents {
  const text = p.ingredientsText;
  const english = Boolean(text) && !p.ingredientsLang;
  const byGroup = new Map<ContentGroupId, ContentItem[]>();
  const push = (id: ContentGroupId, item: ContentItem) => byGroup.set(id, [...(byGroup.get(id) ?? []), item]);

  for (const { code, from } of listedAdditives(p)) {
    const info = ADDITIVES[code] ?? ADDITIVES[stripVariant(code)];
    const group = additiveGroup(code);
    const printed = code.toUpperCase().replace(/^E(\d+)([A-Z]+)$/, (_, n: string, l: string) => `E${n}${l.toLowerCase()}`);
    push(group, {
      key: code,
      label: info ? info.name : printed,
      code: printed,
      note: group === "colours" && SYNTHETIC_COLOURS.has(stripVariant(code)) ? "synthetic" : null,
      from,
    });
  }

  // Words are matched in English only: another language is said in the notes instead of being guessed at.
  const sugars = english ? addedSugarIngredients(text) : [];
  for (const term of sugars) push("added_sugars", { key: `sugar:${term}`, label: sentence(term), code: null, note: null, from: "ingredients" });

  const caffeineListed = p.caffeineMgPer100 != null && p.caffeineMgPer100 > 0;
  const caffeineNamed = english && namesCaffeine(text);
  if (caffeineListed || caffeineNamed) {
    push("caffeine", {
      key: "caffeine",
      label: "Caffeine",
      code: null,
      note: caffeineListed ? `${trimNumber(p.caffeineMgPer100!)} mg per 100 ${p.unit}` : null,
      from: caffeineNamed ? "ingredients" : "nutrition",
    });
  }

  const groups: ContentGroup[] = CONTENT_GROUPS.filter((g) => byGroup.has(g.id)).map((g) => ({ ...g, items: byGroup.get(g.id)! }));

  // Allergens: what the source declares, then anything else its ingredient text names.
  const allergen = (tag: string, from: ContentItem["from"]): ContentItem => ({ key: tag, label: allergenLabel(tag), code: null, note: from === "ingredients" ? "named in the ingredients" : null, from });
  const contains = p.allergens.map((t) => allergen(t, "tags"));
  const mayContain = p.traces.filter((t) => !p.allergens.includes(t)).map((t) => allergen(t, "tags"));
  if (english) {
    const named = allergensInLabel(text!);
    const known = new Set([...p.allergens, ...p.traces]);
    for (const t of named.contains) if (!known.has(t)) contains.push(allergen(t, "ingredients"));
    for (const t of named.mayContain) if (!known.has(t) && !named.contains.includes(t)) mayContain.push(allergen(t, "ingredients"));
  }

  const hasTags = p.additives.length > 0 || p.allergens.length > 0 || p.traces.length > 0;
  const status: ProductContents["status"] = text ? "listed" : hasTags ? "tags_only" : "no_ingredient_list";
  const notes: string[] = [];
  if (status === "tags_only") notes.push(`${source} has no ingredient text for this product, only tags, so added sugars and caffeine can't be checked.`);
  if (text && p.ingredientsLang) notes.push("The ingredient list isn't in English, so added sugars, caffeine and allergens named in it may not be recognised.");
  if (text && p.incomplete.includes("ingredients")) notes.push(`${source} marks this ingredient list as incomplete.`);

  return {
    status,
    groups,
    allergens: {
      contains,
      mayContain,
      status: contains.length || mayContain.length ? "declared" : hasNoAllergenData(p) ? "no_data" : "none_declared",
    },
    addedSugarsPer100: p.per100.added_sugars_g,
    unit: p.unit,
    notes,
    count: groups.reduce((n, g) => n + g.items.length, 0),
  };
}

/** An entry as one piece of text: "Aspartame (E951)", "Allura red AC (E129, synthetic)", "E163", "Caffeine (32 mg per 100 ml)". */
export function contentItemText(i: ContentItem): string {
  const named = i.code != null && i.label !== i.code;
  const inside = [named ? i.code : null, i.note].filter(Boolean).join(", ");
  return inside ? `${i.label} (${inside})` : i.label;
}

/** One line for a closed block: "2 sweeteners · 1 colour · caffeine", or what is missing. */
export function contentsSummary(c: ProductContents): string {
  if (c.status === "no_ingredient_list") return "No ingredient list from the source";
  if (!c.groups.length) return "No additives, added sugars or caffeine listed";
  return c.groups.map((g) => (g.id === "caffeine" ? "caffeine" : `${g.items.length} ${g.items.length === 1 ? SINGULAR[g.id] : g.title.toLowerCase()}`)).join(" · ");
}
const SINGULAR: Record<ContentGroupId, string> = {
  colours: "colour",
  sweeteners: "sweetener",
  preservatives: "preservative",
  emulsifiers: "emulsifier",
  stabilisers: "stabiliser or thickener",
  flavour_enhancers: "flavour enhancer",
  other_additives: "other additive",
  added_sugars: "added sugar",
  sugar_alcohols: "sugar alcohol",
  caffeine: "caffeine",
};
