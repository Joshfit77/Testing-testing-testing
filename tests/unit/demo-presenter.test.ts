import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as presenter from "@/lib/demo/presenter";
import { currentStep, PRESENTER_STEPS, STEP_COUNT } from "@/lib/demo/presenter";

describe("presenter path", () => {
  it("has the 20 stops in the agreed order", () => {
    expect(PRESENTER_STEPS.map((s) => s.title)).toEqual([
      "Opening gate",
      "Home",
      "Programs",
      "Live workout",
      "Exercise demos",
      "AI coach",
      "Nutrition",
      "Food photo",
      "Ingredients",
      "GPS",
      "Progress",
      "Health & recovery",
      "Faith dashboard",
      "Bible",
      "Journeys",
      "Prayer journal",
      "Faith challenges",
      "Notifications",
      "Free vs Pro",
      "Close on Home",
    ]);
    expect(STEP_COUNT).toBe(20);
    PRESENTER_STEPS.forEach((s, i) => expect(s.n).toBe(i + 1));
  });

  it("each stop's own link belongs to that stop", () => {
    for (const s of PRESENTER_STEPS) expect(s.match.test(s.href.split("#")[0]!), s.title).toBe(true);
  });

  it("labels the AI stops as simulated and the hardware stops as previews", () => {
    const label = (t: string) => PRESENTER_STEPS.find((s) => s.title === t)!.label;
    expect(label("AI coach")).toBe("simulated");
    expect(label("Food photo")).toBe("simulated");
    expect(label("GPS")).toBe("preview");
    expect(label("Notifications")).toBe("preview");
  });

  it("keeps the remembered stop while its page shows, follows app navigation, and spots a detour", () => {
    expect(currentStep("/home", 1).step?.n).toBe(1);
    expect(currentStep("/home", 20).step?.n).toBe(20);
    expect(currentStep("/home", null).step?.n).toBe(2);
    expect(currentStep("/faith", 17).step?.n).toBe(17);
    expect(currentStep("/faith", 16).step?.n).toBe(13);
    expect(currentStep("/train/workout", 4)).toEqual({ step: PRESENTER_STEPS[3], offPath: false });
    expect(currentStep("/nutrition/photo", 7).step?.n).toBe(8);
    expect(currentStep("/progress/sleep/night/2026-11-01", 11).step?.n).toBe(12);
    // Not a stop: keep the remembered one and offer the way back.
    expect(currentStep("/profile/preferences", 6)).toEqual({ step: PRESENTER_STEPS[5], offPath: true });
    expect(currentStep("/profile/preferences", null)).toEqual({ step: null, offPath: true });
  });
});

// The demo used to play the opening once per browser tab (a sessionStorage key checked by a second head script). It
// now plays on every full load, as in the app (docs/OPENING.md): nothing in the app may turn it off for a demo.
describe("demo opening plays on every full load", () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.(tsx?|mjs|js)$/.test(e.name) ? [join(dir, e.name)] : []));

  it("the root layout inlines only the preferences and opening scripts: no demo once-per-tab script", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).not.toMatch(/DEMO_INTRO_ONCE|introShown|isDemoMode/);
    expect(layout.match(/dangerouslySetInnerHTML/g)).toHaveLength(2);
    expect(Object.keys(presenter)).not.toContain("DEMO_INTRO_ONCE_SCRIPT");
    expect(Object.keys(presenter)).not.toContain("DEMO_INTRO_SHOWN_KEY");
  });

  it("no source file reads or writes the old once-per-tab key or changes the opening's decision", () => {
    const offenders = sources("src").filter((f) => {
      const text = readFileSync(f, "utf8");
      return text.includes("ngf.demo.introShown") || (f !== join("src", "lib", "opening.ts") && /dataset\.intro\s*=[^=]|data-intro"?\s*,\s*"off"/.test(text));
    });
    expect(offenders).toEqual([]);
  });

  it("the presenter's first stop says the gate waits for a tap on the door", () => {
    expect(PRESENTER_STEPS[0]!.show).toMatch(/tap the door/i);
  });
});
