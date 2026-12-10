// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RankBoard } from "@/components/badges/rank-board";
import { BSB_PASSAGES } from "@/data/scripture";
import { parseReference } from "@/lib/bible/reference";
import { BADGE_CATALOG } from "@/lib/domain/achievements";
import { RANKS, allRankProgress, captionSource, rankCaption, type RankDefinition } from "@/lib/domain/ranks";
import { passageText } from "@/server/bible/text";

/*
 * Scripture beside the 27 ranks (founder approval D, December 2026).
 *
 *   - Every passage is the Berean Standard Bible text, word for word.
 *   - A caption labelled a quotation is the exact wording of its own passage; a caption labelled as the app's own
 *     words is never the passage's wording, so the two can't be confused, and the screen says which it is.
 *   - No verse is used by two ranks.
 *   - A passage reads in its own sense: it ends where a sentence ends and its quotation marks close.
 *   - Nothing beside a rank promises a reward for activity or speaks of the member's standing before God.
 */

afterEach(cleanup);

const bsb = (reference: string) => passageText(parseReference(reference)!);
const stripEnd = (s: string) => s.replace(/[.!?]+$/, "");
/** The phrase is in the passage as whole words. Only the first letter's case may differ (a quotation may start mid-sentence). */
function quotedFrom(passage: string, phrase: string): boolean {
  const bare = stripEnd(phrase);
  const first = bare[0]!;
  const rest = bare.slice(1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z])[${first.toLowerCase()}${first.toUpperCase()}]${rest}(?![A-Za-z])`).test(passage);
}
const verses = (r: RankDefinition) => {
  const ref = parseReference(r.reference)!;
  const out: string[] = [];
  for (let v = ref.verseStart!; v <= (ref.verseEnd ?? ref.verseStart!); v++) out.push(`${ref.bookId} ${ref.chapter}:${v}`);
  return out;
};

describe("rank passages", () => {
  it("every rank's passage is the Bible's own text for its reference", () => {
    for (const r of RANKS) {
      expect(parseReference(r.reference), r.reference).not.toBeNull();
      expect(BSB_PASSAGES[r.reference], r.reference).toBe(bsb(r.reference));
      expect(BSB_PASSAGES[r.reference]!.length, r.reference).toBeGreaterThan(40);
    }
  });

  it("the passages file is in step with the references list and the bundled Bible", () => {
    expect(() => execFileSync("node", ["scripts/extract-bsb-from-bundle.mjs", "--check"], { stdio: "pipe" })).not.toThrow();
  });

  it("no verse is used by two ranks", () => {
    const seen = new Map<string, string>();
    for (const r of RANKS) {
      for (const v of verses(r)) {
        expect(seen.get(v), `${v} is cited by ${seen.get(v)} and ${r.name}`).toBeUndefined();
        seen.set(v, r.name);
      }
    }
    // Romans 8:37 was on Overcomer and Conqueror; it now belongs to Conqueror alone.
    expect(RANKS.filter((r) => r.reference === "Romans 8:37").map((r) => r.name)).toEqual(["Conqueror"]);
  });

  it("each passage ends where a sentence ends and closes the quotation marks it opens", () => {
    // John 15:1 opens Jesus' words to the disciples, which run on to the end of chapter 16, so its opening mark has
    // no partner inside the verse. It is one whole sentence and is shown as the Bible prints it.
    const OPEN_SPEECH = new Set(["John 15:1"]);
    for (const r of RANKS) {
      const text = BSB_PASSAGES[r.reference]!;
      expect(text, r.reference).toMatch(/[.!?]”?$/);
      expect(text[0], r.reference).toMatch(/[A-Z“]/);
      const opens = (text.match(/“/g) ?? []).length;
      const closes = (text.match(/”/g) ?? []).length;
      if (OPEN_SPEECH.has(r.reference)) expect(opens - closes, r.reference).toBe(1);
      else expect(opens, r.reference).toBe(closes);
    }
  });
});

describe("rank captions", () => {
  it("a caption labelled a quotation is the exact wording of its own passage", () => {
    const quoted = RANKS.filter((r) => r.captionKind === "quotation");
    expect(quoted.length).toBeGreaterThanOrEqual(10);
    for (const r of quoted) expect(quotedFrom(BSB_PASSAGES[r.reference]!, r.theme), `${r.name}: “${r.theme}” is not in ${r.reference}`).toBe(true);
  });

  it("a caption labelled as our own words is not the passage's wording, so it is never mistaken for Scripture", () => {
    const ours = RANKS.filter((r) => r.captionKind === "inspired");
    expect(ours.length).toBeGreaterThanOrEqual(10);
    for (const r of ours) expect(quotedFrom(BSB_PASSAGES[r.reference]!, r.theme), `${r.name}: “${r.theme}” is the wording of ${r.reference}; label it a quotation`).toBe(false);
  });

  it("the captions that were not the Berean Standard Bible's wording are gone", () => {
    const captions = RANKS.map((r) => r.theme).join(" | ");
    for (const old of ["Desire the pure milk", "A fire in my bones", "Bearing fruit in every good work", "The righteous grow like a cedar"]) expect(captions).not.toContain(old);
  });

  it("no caption speaks of the member's standing before God or of earning anything", () => {
    for (const r of RANKS) expect(r.theme, r.name).not.toMatch(/\b(righteous|saved|salvation|holy|holiness|favou?r|worthy|reward|earn(s|ed)?|deserve[sd]?)\b/i);
    // Faith rank 9: about growth, with nothing said about who the member is.
    const cedar = RANKS.find((r) => r.category === "faith" && r.level === 9)!;
    expect(cedar).toMatchObject({ name: "Cedar", reference: "Psalm 92:12–15", theme: "Planted, and still growing.", captionKind: "inspired" });
  });

  it("no rank earned by workouts or food logging sits beside a promise of eternal reward", () => {
    for (const r of RANKS.filter((x) => x.category !== "faith")) {
      expect(BSB_PASSAGES[r.reference], `${r.name} (${r.reference})`).not.toMatch(/crown of life|eternal life|salvation|\bsaved\b|inherit/i);
    }
  });

  it("is shown in quotation marks only when it is a quotation", () => {
    for (const r of RANKS) {
      const shown = rankCaption(r);
      if (r.captionKind === "quotation") expect(shown).toBe(`“${stripEnd(r.theme)}”`);
      else expect(shown).toBe(r.theme);
      expect(shown.includes("“")).toBe(r.captionKind === "quotation");
    }
    expect(captionSource({ captionKind: "quotation" }, "BSB")).toBe("The line under the name is quoted from this passage (BSB).");
    expect(captionSource({ captionKind: "inspired" }, "BSB")).toBe("The line under the name is our own, written from this passage. It is not a quotation.");
  });
});

describe("achievements make no Scripture claim of their own", () => {
  it("no achievement name or description quotes or cites Scripture, or speaks of standing before God", () => {
    expect(BADGE_CATALOG.length).toBeGreaterThanOrEqual(20);
    for (const a of BADGE_CATALOG) {
      const text = `${a.name} ${a.description}`;
      expect(text, a.id).not.toMatch(/[“”"]/);
      expect(text, a.id).not.toMatch(/\b\d{1,3}:\d{1,3}\b/);
      expect(text, a.id).not.toMatch(/\b(righteous|saved|salvation|holy|holiness|blessed|God|Lord|Christ|heaven)\b/i);
    }
  });
});

describe("the rank screen says what each caption is", () => {
  const verseMap = Object.fromEntries(RANKS.map((r) => [r.reference, BSB_PASSAGES[r.reference] ?? ""]));
  const progress = allRankProgress({ workoutDates: [], foodDays: [], faithDays: ["2026-11-30"] });

  function open(category: "fitness" | "food" | "faith", name: RegExp) {
    render(<RankBoard progress={progress} verses={verseMap} translation="BSB" initial={category} today="2026-12-01" />);
    const tile = screen.getAllByRole("button", { name }).at(-1)!;
    tile.click();
  }

  it("a quotation is in quotation marks and the passage is named as its source", async () => {
    open("fitness", /Conqueror/);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector('[data-testid="rank-caption"]')!.textContent).toContain("“More than conquerors”");
    const source = dialog.querySelector('[data-testid="rank-caption-source"]')!;
    expect(source.getAttribute("data-caption-kind")).toBe("quotation");
    expect(source.textContent).toBe("The line under the name is quoted from this passage (BSB).");
    expect(dialog.textContent).toContain("Romans 8:37 (BSB)");
    expect(dialog.textContent).toContain("No, in all these things we are more than conquerors through Him who loved us.");
  });

  it("a caption in our own words has no quotation marks and is said not to be a quotation", async () => {
    open("fitness", /Overcomer/);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector('[data-testid="rank-caption"]')!.textContent).toBe("Victory through Christ.");
    const source = dialog.querySelector('[data-testid="rank-caption-source"]')!;
    expect(source.getAttribute("data-caption-kind")).toBe("inspired");
    expect(source.textContent).toContain("It is not a quotation.");
    expect(dialog.textContent).toContain("1 Corinthians 15:57 (BSB)");
    expect(dialog.textContent).toContain("But thanks be to God, who gives us the victory through our Lord Jesus Christ!");
  });

  it("a Faith rank says, where it is shown, that it measures taking part and nothing more", async () => {
    open("faith", /Cedar/);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector('[data-testid="rank-caption"]')!.textContent).toBe("Planted, and still growing.");
    expect(dialog.querySelector('[data-testid="faith-rank-note"]')!.textContent).toContain("nothing here earns His favor");
    expect(dialog.textContent).not.toContain("The righteous grow like a cedar");
  });
});
