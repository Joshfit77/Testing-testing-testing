import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADDITIVE_EVIDENCE, SYNTHETIC_COLOURS, evidenceStrength, hasEvidence, ingredientAlerts } from "@/lib/additive-evidence";
import { additiveGroup } from "@/lib/food-contents";
import { ADDITIVES, eNumberClass, type QualityProduct } from "@/lib/food-quality";
import { additivesInText } from "@/lib/label-analysis";

/*
 * Founder approval E (Phase 2): the class the app gives an additive must agree with the regulatory lists, nothing
 * about toxicity may be said without a named scientific or regulatory source, and nothing is made up where the app
 * has no reviewed information. The review itself, what it could and could not confirm, and everything that still
 * needs a qualified person are in docs/phase-2/ADDITIVE-REVIEW.md.
 *
 * The lists below are the structure of Regulation (EC) No 1333/2008, Annex II, Part B (1. Colours, 2. Sweeteners,
 * 3. Additives other than colours and sweeteners) and the class groupings of the UK Food Standards Agency's
 * "Approved additives and E numbers" table.
 */

const number = (code: string) => Number(/^e(\d{3,4})/.exec(code)![1]);
const described = Object.entries(ADDITIVES).map(([code, info]) => ({ code, n: number(code), ...info }));

/** Polyols (sugar alcohols) among the authorised sweeteners: sorbitols, mannitol, isomalt, polyglycitol syrup, maltitols, lactitol, xylitol, erythritol. */
const POLYOLS = [420, 421, 953, 964, 965, 966, 967, 968];
/** Dyes made by chemical synthesis that have, or have had, a colour number. The six that carry the EU warning are 102, 104, 110, 122, 124, 129. */
const SYNTHETIC_DYES = [102, 104, 110, 122, 123, 124, 127, 128, 129, 131, 132, 133, 142, 143, 151, 154, 155, 180];

describe("classes agree with the regulatory lists", () => {
  it("E 100 to E 180 are colours, and nothing else is called one", () => {
    for (const a of described.filter((x) => x.n >= 100 && x.n <= 180)) expect(a.role, a.code).toMatch(/^Colour/);
    for (const a of described.filter((x) => x.n < 100 || x.n > 180)) expect(a.role, a.code).not.toMatch(/colour/i);
    // Calcium carbonate is listed both as a colour and for other uses, so the app does not file it under colours.
    expect(additiveGroup("e170")).toBe("other_additives");
    for (const a of described.filter((x) => x.n >= 100 && x.n <= 180 && x.code !== "e170")) expect(additiveGroup(a.code), a.code).toBe("colours");
    expect(eNumberClass("e163")).toBe("colour");
    expect(eNumberClass("e181")).toBeNull();
  });

  it("sweeteners are E 420, E 421 and E 950 to E 969; the polyols among them are told apart", () => {
    const sweet = described.filter((x) => x.n === 420 || x.n === 421 || (x.n >= 950 && x.n <= 969));
    expect(sweet.length).toBeGreaterThanOrEqual(11);
    for (const a of sweet) {
      expect(a.role, a.code).toMatch(/^Sweetener/);
      expect(/polyol/i.test(a.role), `${a.code} polyol`).toBe(POLYOLS.includes(a.n));
      expect(additiveGroup(a.code), a.code).toBe(POLYOLS.includes(a.n) ? "sugar_alcohols" : "sweeteners");
    }
    for (const a of described.filter((x) => !sweet.includes(x))) expect(a.role, a.code).not.toMatch(/sweetener|polyol/i);
    for (const n of POLYOLS) expect(eNumberClass(`e${n}`), `e${n}`).toBe("polyol");
    for (const n of [950, 951, 952, 954, 955, 957, 959, 960, 961, 962, 969]) expect(eNumberClass(`e${n}`), `e${n}`).toBe("sweetener");
  });

  it("the preservative numbers are the sorbates, benzoates, sulphites, nitrites and nitrates, propionates and borates", () => {
    const block = described.filter((x) => (x.n >= 200 && x.n <= 252) || (x.n >= 280 && x.n <= 285));
    expect(block.length).toBeGreaterThanOrEqual(15);
    for (const a of block) {
      expect(a.role, a.code).toMatch(/^Preservative/);
      expect(additiveGroup(a.code), a.code).toBe("preservatives");
    }
    for (const a of described.filter((x) => !block.includes(x))) expect(a.role, a.code).not.toMatch(/^Preservative/);
    // The acids between them (acetic, lactic, malic) are not classed by number: what they do depends on the food.
    for (const code of ["e260", "e270", "e296"]) expect(eNumberClass(code), code).toBeNull();
  });

  it("E 620 to E 635 are flavour enhancers; the E 300s, E 400s and E 500s are never classed by number alone", () => {
    for (const a of described.filter((x) => x.n >= 620 && x.n <= 635)) {
      expect(a.role, a.code).toBe("Flavour enhancer");
      expect(additiveGroup(a.code), a.code).toBe("flavour_enhancers");
    }
    for (const code of ["e300", "e322", "e330", "e407", "e415", "e471", "e500", "e551", "e901", "e1422"]) expect(eNumberClass(code), code).toBeNull();
    // An additive the app has no description for, in a range the number does not settle, is filed under "other".
    expect(additiveGroup("e1422")).toBe("other_additives");
    expect(additiveGroup("e385")).toBe("other_additives");
  });

  it("the colours marked as synthetic are synthetic dyes, and no plant, mineral or animal colour is marked", () => {
    expect([...SYNTHETIC_COLOURS].map(number).sort((a, b) => a - b)).toEqual(SYNTHETIC_DYES);
    for (const natural of ["e100", "e101", "e120", "e140", "e150a", "e160a", "e160c", "e162", "e163", "e170", "e171", "e172"]) expect(SYNTHETIC_COLOURS.has(natural), natural).toBe(false);
  });

  it("US label names point at the right colour (FDA's table of certified colours)", () => {
    const cases: [string, string][] = [
      ["Sugar, Red 40, salt", "e129"],
      ["FD&C Yellow No. 5", "e102"],
      ["yellow 6 lake", "e110"],
      ["Blue 1", "e133"],
      ["Red No. 3", "e127"],
    ];
    for (const [text, code] of cases) expect(additivesInText(text), text).toContain(code);
    expect(ADDITIVES.e129!.name).toBe("Allura red AC");
    expect(ADDITIVES.e102!.name).toBe("Tartrazine");
    expect(ADDITIVES.e110!.name).toBe("Sunset yellow FCF");
    expect(ADDITIVES.e133!.name).toBe("Brilliant blue FCF");
    expect(ADDITIVES.e127!.name).toBe("Erythrosine");
  });
});

describe("no claim without a source, and nothing made up", () => {
  const text = (e: (typeof ADDITIVE_EVIDENCE)[string]) => [e.regulatory, e.concern, e.affected, e.dose].filter(Boolean).join(" ");
  const BODIES = /IARC|EFSA|FDA|WHO|JECFA|Regulation \((EC|EU)\)|Code of Federal Regulations|The Lancet|Nature/;

  it("every entry names at least one source, and every source is a regulation, a scientific body or a named journal paper", () => {
    for (const [code, e] of Object.entries(ADDITIVE_EVIDENCE)) {
      expect(e.sources.length, code).toBeGreaterThan(0);
      for (const s of e.sources) expect(s.label, `${code}: ${s.label}`).toMatch(BODIES);
    }
  });

  it("anything said about cancer, DNA or toxicity cites a scientific body's assessment, not only the list of permitted additives", () => {
    const serious = Object.entries(ADDITIVE_EVIDENCE).filter(([, e]) => /cancer|carcinogen|tumou?r|genotox|\bDNA\b|mutagen|toxic/i.test(text(e)));
    expect(serious.length).toBeGreaterThan(3);
    for (const [code, e] of serious) expect(e.sources.some((s) => /IARC|EFSA|FDA|WHO|JECFA/.test(s.label)), code).toBe(true);
  });

  it("an entry found to be of no concern is labelled as assessed, and is never worded as a danger", () => {
    // History may be told (saccharin was once suspected), and the test above makes it cite the body that assessed it.
    for (const [code, e] of Object.entries(ADDITIVE_EVIDENCE)) {
      if (e.classes.length === 1 && e.classes[0] === "no_concern") {
        expect(evidenceStrength(e.classes, e.strength), code).toBe("assessed");
        expect(text(e), code).not.toMatch(/\b(dangerous|harmful|poison\w*|avoid)\b/i);
        expect(e.affected ?? "", code).not.toMatch(/everyone|all consumers/i);
      }
    }
  });

  it("an additive the app has not reviewed is shown as such, with no assessment", () => {
    const unreviewed = Object.keys(ADDITIVES).filter((code) => !hasEvidence(code));
    expect(unreviewed.sort()).toEqual(["e150a", "e170", "e422", "e460", "e472e", "e476", "e503", "e509", "e627", "e631", "e635"]);
    // Those eleven, and one the app has never heard of.
    const product = { additives: [...unreviewed, "e1422"], ingredientsText: null, categories: [] } as unknown as QualityProduct;
    const alerts = ingredientAlerts(product).filter((a) => /^e\d/.test(a.key));
    expect(alerts.length).toBe(unreviewed.length + 1);
    for (const a of alerts) {
      expect(a.classes, a.title).toEqual(["insufficient"]);
      expect(a.strength, a.title).toBe("not_reviewed");
      expect(a.concern, a.title).toBe("This additive hasn't been reviewed for this app yet, so no assessment is given. Check the regulator in your country for its status.");
      expect(a.regulatory, a.title).toBeNull();
      expect(a.affected, a.title).toBeNull();
      expect(a.dose, a.title).toBeNull();
      expect(a.sources, a.title).toEqual([]);
    }
    expect(alerts.find((a) => a.key === "e1422")!.title).toBe("E1422 No description in the app yet");
  });
});

describe("the list for the qualified reviewer is complete", () => {
  it("names every additive about which the app says more than 'no established concern'", () => {
    const doc = readFileSync("docs/phase-2/ADDITIVE-REVIEW.md", "utf8");
    const withClaims = Object.entries(ADDITIVE_EVIDENCE).filter(([, e]) => !(e.classes.length === 1 && e.classes[0] === "no_concern"));
    expect(withClaims.length).toBe(48);
    for (const [code] of withClaims) expect(doc, code).toContain(`${code.toUpperCase().replace(/^E/, "E ")} `);
    // And says plainly that nobody qualified has reviewed it.
    expect(doc).toContain("no qualified person has reviewed");
  });
});
