/**
 * Muscles and training focus are kept apart (Phase 3 §6): the catalog lists only muscles, one spelling each; the heart
 * and lungs are a training focus, never a muscle; nothing claims a measured activation.
 */
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { MuscleKey } from "@/components/train/muscle-key";
import { regionOfMuscle } from "@/lib/domain/body-regions";
import { highlightFor } from "@/lib/exercise-motion/athlete";
import { IMPRECISE_LABELS, muscleLabels, muscleRowLabels, musclesHeading, NON_MUSCLE_LABELS, trainingFocus } from "@/lib/exercise-muscles";

const all = (e: (typeof EXERCISES)[number]) => [...e.primary, ...e.secondary];

describe("catalog muscle lists", () => {
  it("name only muscles: no body system, training goal, joint or catch-all", () => {
    for (const e of EXERCISES) {
      for (const m of all(e)) {
        expect(NON_MUSCLE_LABELS.has(m), `${e.slug}: ${m}`).toBe(false);
        expect(IMPRECISE_LABELS.has(m), `${e.slug}: ${m}`).toBe(false);
        expect(m, `${e.slug}: lower case, trimmed`).toBe(m.trim().toLowerCase());
      }
    }
  });

  it("use one spelling per muscle", () => {
    const used = new Set(EXERCISES.flatMap(all));
    for (const old of ["front delts", "rear delts", "side delts", "abs", "foot stabilizers", "delts", "quads", "hams", "glute", "lat"]) {
      expect(used.has(old), old).toBe(false);
    }
  });

  it("never list a muscle as both primary and secondary", () => {
    for (const e of EXERCISES) for (const m of e.primary) expect(e.secondary, `${e.slug}: ${m}`).not.toContain(m);
  });

  it("give every exercise a working muscle that the athlete can show", () => {
    for (const e of EXERCISES) {
      expect(e.primary.length, e.slug).toBeGreaterThan(0);
      for (const m of all(e)) expect(Object.keys(highlightFor([m])).length, `${e.slug}: ${m}`).toBeGreaterThan(0);
    }
  });

  it("give every cardio and conditioning exercise the muscles that do the work", () => {
    for (const e of EXERCISES.filter((x) => x.category === "cardio" || x.category === "conditioning")) {
      expect(e.primary.length, e.slug).toBeGreaterThan(0);
      expect(trainingFocus(e)?.cardiovascular, e.slug).toBe(true);
    }
    const run = EXERCISES.find((e) => e.slug === "zone-2-run")!;
    expect(run.primary).toEqual(["calves", "quadriceps"]);
    expect(EXERCISES.find((e) => e.slug === "rowing-intervals")!.primary).toEqual(["quadriceps", "glutes", "upper back", "lats"]);
  });

  it("only use muscle names the weekly training review either counts or knowingly leaves out", () => {
    // Regions outside the review's twelve (see src/lib/domain/body-regions.ts) are named here so a new label is a
    // decision, not an accident.
    const uncounted = new Set(["adductors", "hip flexors", "foot and ankle stabilizers", "neck"]);
    for (const e of EXERCISES) for (const m of all(e)) expect(regionOfMuscle(m) != null || uncounted.has(m), `${e.slug}: ${m}`).toBe(true);
  });
});

describe("muscle labels and training focus", () => {
  it("removes body systems and goals from a list of labels, keeping the order", () => {
    expect(muscleLabels(["cardiovascular system", "calves", "Heart and Lungs", " ", "quadriceps"])).toEqual(["calves", "quadriceps"]);
    expect(muscleLabels(null)).toEqual([]);
  });

  it("names the training focus from the category, and marks which are cardiovascular", () => {
    expect(trainingFocus({ category: "cardio" })).toMatchObject({ label: "Cardiovascular endurance", cardiovascular: true });
    expect(trainingFocus({ category: "conditioning" })?.cardiovascular).toBe(true);
    expect(trainingFocus({ category: "strength" })).toMatchObject({ label: "Strength", cardiovascular: false });
    expect(trainingFocus({ category: "mobility" })?.label).toBe("Mobility");
    expect(trainingFocus({ category: "unknown" })).toBeNull();
    expect(trainingFocus({})).toBeNull();
    // Every catalog category has a focus.
    for (const e of EXERCISES) expect(trainingFocus(e), e.slug).not.toBeNull();
  });

  it("words a stretch as a stretch", () => {
    expect(musclesHeading("mobility")).toBe("Muscles stretched and moved");
    expect(musclesHeading("strength")).toBe("Target muscles");
    expect(muscleRowLabels("mobility")).toEqual({ primary: "Mainly", secondary: "Also" });
    expect(muscleRowLabels(undefined)).toEqual({ primary: "Primary", secondary: "Secondary" });
  });
});

describe("the muscle key", () => {
  it("shows the cardiovascular aim as a training focus, never among the muscles", () => {
    // An older database can still hold the retired label; it must not be shown as a muscle.
    render(<MuscleKey primary={["cardiovascular system", "calves", "quadriceps"]} secondary={["glutes", "heart and lungs"]} category="cardio" />);
    expect(screen.getByTestId("muscle-key-primary")).toHaveTextContent("Calves, Quadriceps");
    expect(screen.getByTestId("muscle-key-primary")).not.toHaveTextContent(/cardiovascular/i);
    expect(screen.getByTestId("muscle-key-secondary")).toHaveTextContent("Glutes");
    expect(screen.getByTestId("muscle-key-secondary")).not.toHaveTextContent(/heart/i);
    expect(screen.getByTestId("muscle-key-focus")).toHaveTextContent("Training focus");
    expect(screen.getByTestId("muscle-key-focus")).toHaveTextContent("Cardiovascular endurance");
  });

  it("drops a row that held only a non-muscle label", () => {
    render(<MuscleKey primary={["cardiovascular system"]} secondary={["calves"]} category="cardio" />);
    expect(screen.queryByTestId("muscle-key-primary")).toBeNull();
    expect(screen.getByTestId("muscle-key-secondary")).toHaveTextContent("Calves");
  });

  it("has no focus line when the category is not known, and words a stretch differently", () => {
    const { unmount } = render(<MuscleKey primary={["chest"]} secondary={[]} />);
    expect(screen.queryByTestId("muscle-key-focus")).toBeNull();
    expect(screen.getByTestId("muscle-key")).toHaveTextContent("Gold marks the main muscles worked.");
    unmount();
    render(<MuscleKey primary={["hip flexors"]} secondary={["quadriceps"]} category="mobility" />);
    expect(screen.getByTestId("muscle-key-primary")).toHaveTextContent("Mainly");
    expect(screen.getByTestId("muscle-key")).toHaveTextContent("Gold marks the muscles mainly stretched or moved, blue the others involved.");
    expect(screen.getByTestId("muscle-key")).toHaveTextContent(/not a measurement of muscle activity/);
  });
});

describe("no measured-activation claims", () => {
  it("the catalog and the muscle key state no activation percentages", () => {
    const files = ["src/data/exercises.ts", "src/data/exercise-batches/back-biceps.ts", "src/data/exercise-batches/chest-triceps.ts", "src/data/exercise-batches/legs-mobility.ts", "src/data/exercise-batches/shoulders-core.ts", "src/components/train/muscle-key.tsx", "src/lib/exercise-muscles.ts"];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/\b\d+\s?% ?(MVC|MVIC|activation|of maximum)/i);
      expect(text, f).not.toMatch(/\bEMG\b/);
      expect(text, f).not.toMatch(/muscle activation of/i);
    }
  });
});
