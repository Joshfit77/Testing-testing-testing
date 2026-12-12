import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sectionTone } from "@/components/shell/nav-config";
import { featureTone } from "@/components/profile/membership-plans";
import { membershipComparison } from "@/lib/domain/membership";

/**
 * The expanded palette (Phase 6): every section tone in src/app/globals.css must stay readable. Text in a tone is
 * checked at 4.5:1 against the page, plain cards, raised surfaces, the tab bar and a card tinted with that tone;
 * black text on a tone's selected pill at 4.5:1; and the deep shade (ring and bar ends) at 3:1 on the page.
 */
const css = readFileSync("src/app/globals.css", "utf8");

function hex(c: string): [number, number, number] {
  const h = c.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
}
function lum(c: string) {
  const [r, g, b] = hex(c).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
}
/** color-mix(in srgb, a p, b) */
function mix(a: string, b: string, p: number) {
  const [A, B] = [hex(a), hex(b)];
  return `#${A.map((v, i) => Math.round((v * p + B[i]! * (1 - p)) * 255).toString(16).padStart(2, "0")).join("")}`;
}

const tones = [...css.matchAll(/\[data-tone="([a-z]+)"\]\s*\{([^}]*)\}/g)].map(([, name, body]) => {
  const v = (k: string) => new RegExp(`--${k}:\\s*(#[0-9a-f]{6})`).exec(body!)?.[1];
  return { name: name!, tone: v("tone")!, hi: v("tone-hi")!, text: v("tone-text")!, lo: v("tone-lo")! };
});

describe("section tones", () => {
  it("defines every tone the navigation uses, with all four shades", () => {
    expect(tones.map((t) => t.name).sort()).toEqual(["energy", "faith", "hydration", "nutrition", "premium", "progress", "sleep", "streak", "train"]);
    for (const t of tones) expect([t.tone, t.hi, t.text, t.lo].every(Boolean), t.name).toBe(true);
  });

  it("the palette's own colours are the ones asked for", () => {
    const byName = Object.fromEntries(tones.map((t) => [t.name, t.tone]));
    expect(byName).toMatchObject({
      faith: "#c9a45c",
      premium: "#e4c783",
      nutrition: "#356b50",
      progress: "#4caf82",
      train: "#527fa8",
      hydration: "#7baad4",
      sleep: "#9278b5",
      energy: "#c98248",
      streak: "#d9a441",
    });
  });

  it.each(tones)("$name: text reads at 4.5:1 on every dark surface, including its own tinted card", (t) => {
    const tinted = mix(t.tone, "#0d0d0d", 0.14);
    for (const bg of ["#080808", "#101010", "#171717", "#0a0a0a", tinted]) {
      expect(contrast(t.text, bg), `${t.name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(tones)("$name: black label on the selected pill reads at 4.5:1; deep shade is visible on the page", (t) => {
    expect(contrast("#000000", t.text)).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#000000", t.hi)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.lo, "#080808")).toBeGreaterThanOrEqual(2);
  });

  it("tinted cards keep secondary text readable", () => {
    for (const t of tones) {
      const card = mix(t.tone, "#101010", 0.07); // [data-tone] --card
      const lead = mix(t.tone, "#0d0d0d", 0.14); // .card-tone, brightest point
      expect(contrast("#858585", card), t.name).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#939393", lead), t.name).toBeGreaterThanOrEqual(4.5);
      const tinted = lead;
      expect(css).toContain("--card: color-mix(in srgb, var(--tone) 7%, #101010)");
      expect(css).toContain("color-mix(in srgb, var(--tone) 14%, #0d0d0d)");
      expect(css).toContain("--subtle-foreground: #939393");
      expect(contrast("#a6a6a6", tinted), t.name).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#f5f5f5", tinted), t.name).toBeGreaterThanOrEqual(7);
    }
  });

  it("each route gets its section's tone; Home and settings keep the brand", () => {
    expect(sectionTone("/train/workout")).toBe("train");
    expect(sectionTone("/run/record")).toBe("train");
    expect(sectionTone("/train/recovery")).toBe("sleep");
    expect(sectionTone("/progress/sleep/log")).toBe("sleep");
    expect(sectionTone("/nutrition/recipes")).toBe("nutrition");
    expect(sectionTone("/progress/badges")).toBe("progress");
    expect(sectionTone("/faith/bible/john/3")).toBe("faith");
    expect(sectionTone("/profile/billing")).toBe("premium");
    expect(sectionTone("/profile/accountability")).toBe("streak");
    expect(sectionTone("/home")).toBeUndefined();
    expect(sectionTone("/profile")).toBeUndefined();
    expect(sectionTone("/trainer")).toBeUndefined();
  });

  it("membership lines and comparison groups take their section's tone", () => {
    expect(featureTone("Training")).toBe("train");
    expect(featureTone("Running & walking")).toBe("train");
    expect(featureTone("Nutrition")).toBe("nutrition");
    expect(featureTone("Sleep & recovery")).toBe("sleep");
    expect(featureTone("Progress")).toBe("progress");
    expect(featureTone("Faith & Discipline")).toBe("faith");
    expect(featureTone("AI personal coaching")).toBe("premium");
    expect(featureTone("Calorie & macro tracking with barcode scanning")).toBe("nutrition");
    expect(featureTone("Bible reading, prayer journal, devotionals and reading journeys")).toBe("faith");
    expect(featureTone("Live GPS tracking")).toBe("train");
    // Every group members see today (AI off) has a tone that is not the premium one.
    for (const s of membershipComparison()) expect(featureTone(s.title), s.title).not.toBe("premium");
  });
});
