/**
 * Body-area filter for the exercise library (SPEC §6): plain groups mapped onto the muscle names used in the
 * catalog's `primary_muscles`.
 *
 * Two of the chips are kinds of training rather than muscles: cardio and conditioning work, and mobility work. They
 * match on the exercise's category, because the heart and lungs are not a muscle and "hips" or "spine" are joints
 * (see src/lib/exercise-muscles.ts). Their ids are unchanged because they are used in links. The older labels stay
 * in `muscles` only so a database seeded from a catalog before 2026-12-02 still filters correctly.
 */
export interface MuscleGroup {
  id: string;
  label: string;
  /** Catalog muscle names that put an exercise in this group. */
  muscles: readonly string[];
  /** Exercise categories that put an exercise in this group whatever its muscles. */
  categories?: readonly string[];
}

export const MUSCLE_GROUPS = [
  { id: "chest", label: "Chest", muscles: ["chest", "upper chest"] },
  { id: "back", label: "Back", muscles: ["lats", "upper back", "traps", "spinal erectors", "lower back"] },
  { id: "shoulders", label: "Shoulders", muscles: ["shoulders", "front delts", "front deltoids", "side delts", "side deltoids", "rear delts", "rear deltoids", "rotator cuff"] },
  { id: "arms", label: "Arms & grip", muscles: ["biceps", "triceps", "forearms", "brachialis", "grip"] },
  { id: "quads", label: "Quads", muscles: ["quadriceps", "legs"] },
  { id: "glutes-hamstrings", label: "Glutes & hamstrings", muscles: ["glutes", "hamstrings", "adductors", "hip rotators"] },
  { id: "calves", label: "Calves & ankles", muscles: ["calves", "calves (soleus)", "calves (gastrocnemius)", "ankles", "foot and ankle stabilizers"] },
  { id: "core", label: "Core", muscles: ["core", "obliques", "abdominals", "abs", "hip flexors"] },
  { id: "full-body", label: "Cardio & conditioning", muscles: ["full body", "cardiovascular system"], categories: ["cardio", "conditioning"] },
  { id: "mobility", label: "Mobility & neck", muscles: ["neck", "hips", "thoracic spine", "spine"], categories: ["mobility"] },
] as const satisfies readonly MuscleGroup[];
export type MuscleGroupId = (typeof MUSCLE_GROUPS)[number]["id"];

export function muscleGroup(id: string | null | undefined): MuscleGroup | undefined {
  return MUSCLE_GROUPS.find((g) => g.id === id);
}

/**
 * True when any of the exercise's primary muscles is in the group, or (for the two training-type chips) when the
 * exercise's category is.
 */
export function inMuscleGroup(primary: readonly string[], id: MuscleGroupId, category?: string | null): boolean {
  const g = muscleGroup(id)!;
  if (category && g.categories?.includes(category)) return true;
  return primary.some((m) => g.muscles.includes(m));
}
