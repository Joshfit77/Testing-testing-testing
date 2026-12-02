/**
 * What an exercise trains, kept apart: the muscles it works (listed as primary and secondary, and drawn on the
 * athlete) and its training focus (cardiovascular fitness, power, mobility…), which is a goal and not a muscle.
 *
 * The catalog (src/data/exercises.ts) lists only muscles. A database seeded before 2026-12-02 can still hold the two
 * older labels below in an exercise's muscle lists; `muscleLabels` removes them wherever muscles are shown, so the
 * heart and lungs are never presented as a muscle whichever catalog the database holds.
 */

/** Labels that name a body system or a training goal, not a muscle. Never shown or drawn as a muscle. */
export const NON_MUSCLE_LABELS: ReadonlySet<string> = new Set(["cardiovascular system", "heart and lungs", "cardiovascular", "cardio", "heart", "lungs", "conditioning", "endurance"]);

/**
 * Labels that name a joint, a body region or a catch-all rather than a muscle ("hips", "spine", "full body"). The
 * catalog no longer uses them: each was replaced on 2026-12-02 by the muscles that actually work or are stretched.
 * They stay known to the drawing and filter maps only so that a database seeded from an older catalog still shows and
 * highlights something sensible. A test keeps them out of the catalog.
 */
export const IMPRECISE_LABELS: ReadonlySet<string> = new Set(["hips", "ankles", "spine", "thoracic spine", "full body", "legs", "grip"]);

/** The muscles among a list of catalog labels (systems and goals removed, order kept). */
export function muscleLabels(labels: readonly string[] | null | undefined): string[] {
  return (labels ?? []).filter((name) => name.trim() !== "" && !NON_MUSCLE_LABELS.has(name.trim().toLowerCase()));
}

export interface TrainingFocus {
  /** Short name shown beside the muscles, e.g. "Cardiovascular endurance". */
  label: string;
  /** One sentence saying what that means for this kind of exercise. */
  detail: string;
  /** True when the main aim is the heart and lungs rather than a muscle group. */
  cardiovascular: boolean;
}

const FOCUS: Record<string, TrainingFocus> = {
  cardio: { label: "Cardiovascular endurance", detail: "Trains the heart and lungs: the muscles listed do the work, but the aim is aerobic fitness.", cardiovascular: true },
  conditioning: { label: "Conditioning", detail: "Trains work capacity (the heart and lungs together with the muscles listed) through repeated hard efforts.", cardiovascular: true },
  plyometric: { label: "Power", detail: "Trains producing force quickly: jumps, bounds and throws done fast and fresh.", cardiovascular: false },
  mobility: { label: "Mobility", detail: "Trains comfortable range of motion and control at the joints named in the steps.", cardiovascular: false },
  core: { label: "Core strength and control", detail: "Trains the trunk to produce or resist movement.", cardiovascular: false },
  strength: { label: "Strength", detail: "Trains the muscles listed to produce force against resistance.", cardiovascular: false },
};

/** The training focus of an exercise, from its catalog category. */
export function trainingFocus(exercise: { category?: string | null }): TrainingFocus | null {
  return FOCUS[exercise.category ?? ""] ?? null;
}

/**
 * The heading over an exercise's muscle lists. A stretch or mobility drill lengthens and moves muscles rather than
 * loading them, so calling its muscles "target muscles" (worked) would misdescribe it.
 */
export function musclesHeading(category: string | null | undefined): string {
  return category === "mobility" ? "Muscles stretched and moved" : "Target muscles";
}

/** The two row labels to match: "Primary"/"Secondary" for loaded work, plainer words for a stretch. */
export function muscleRowLabels(category: string | null | undefined): { primary: string; secondary: string } {
  return category === "mobility" ? { primary: "Mainly", secondary: "Also" } : { primary: "Primary", secondary: "Secondary" };
}
