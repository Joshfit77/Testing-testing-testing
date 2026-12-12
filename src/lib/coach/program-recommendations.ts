import { EXERCISES } from "@/data/exercises";
import { HABIT_PROGRAMS, getHabitProgram } from "@/data/habit-programs";
import { PROGRAMS, programDayMinutes } from "@/data/programs";
import { isListedProgram, programRetirement } from "@/data/program-retirements";
import { EQUIPMENT_PHRASES, isExerciseAvailable } from "@/lib/domain/equipment-rule";
import { canAccessTier, hasFeature } from "@/lib/domain/plans";
import { canUseHabitPrograms } from "@/lib/domain/habit-programs";
import { sessionLengthLabel, sessionMinutesRange } from "@/lib/domain/program-catalog";
import { expandProgram } from "@/lib/domain/program-expansion";
import { recommendPrograms, suitsLowImpact, type GeneratorAnswers } from "@/lib/domain/program-generator";
import type { Equipment, Plan } from "@/lib/domain/types";
import type { CoachProposal } from "./tools";

/**
 * Program suggestions for the AI coach. The ranking is the app's own (recommendPrograms: goal, preferred training
 * types, equipment, experience, days per week, session length); the coach only explains it. Nothing here starts a program: the
 * proposal becomes a card the member must confirm, and confirming re-checks access on the server.
 */

const TOP_TRAINING = 8;

/** Added to the note when a listed program asks more than the member's answers (Phase 5, QC-3). */
export const TELL_THEM =
  "If you suggest a program with equipment they lack, a level above theirs, more sessions a week than the days they train or, when they asked for low impact, one that isn't a low-impact program, say so; a program's sessions per week also set their calendar and any workout reminders they have on.";

/**
 * Added to the note when they asked for low impact and a listed program isn't marked low impact (Phase 5, QC-3). A
 * library program starts as written: nothing in the app leaves its jumps or throws out for a member who asked for low
 * impact.
 */
export const LOW_IMPACT_NOTE =
  "not_a_low_impact_program: the library doesn't mark it low impact. explosive_exercises: its jumps, throws and other explosive exercises, which stay in it as written unless they swap them.";

const EXERCISE_EQUIPMENT = new Map<string, readonly Equipment[]>(EXERCISES.map((e) => [e.slug, e.equipment]));
const EXERCISE_NAME = new Map(EXERCISES.map((e) => [e.slug, e.name]));
const EXERCISE_BY_SLUG = new Map(EXERCISES.map((e) => [e.slug, e]));
const sessionsCache = new Map<string, readonly (readonly string[])[]>();
const prescribedCache = new Map<string, readonly { slug: string; equipment: readonly Equipment[] }[]>();

/** Every session of a library program, week by week, as the exercises it prescribes (worked out once per program). */
function programSessions(programSlug: string): readonly (readonly string[])[] {
  const cached = sessionsCache.get(programSlug);
  if (cached) return cached;
  const seed = PROGRAMS.find((p) => p.slug === programSlug);
  const sessions = seed ? expandProgram(seed).flatMap((w) => w.days.map((d) => d.exercises.map((e) => e.ex))) : [];
  sessionsCache.set(programSlug, sessions);
  return sessions;
}

/** Every catalog exercise a library program prescribes in any week, with its equipment (worked out once per program). */
export function prescribedExercises(programSlug: string): readonly { slug: string; equipment: readonly Equipment[] }[] {
  const cached = prescribedCache.get(programSlug);
  if (cached) return cached;
  const slugs = new Set(programSessions(programSlug).flat());
  const list = [...slugs].flatMap((slug) => {
    const equipment = EXERCISE_EQUIPMENT.get(slug);
    return equipment ? [{ slug, equipment }] : [];
  });
  prescribedCache.set(programSlug, list);
  return list;
}

/**
 * The smallest set of `items` for which `enough` holds, every smaller set tried first; among sets of the same size, the
 * first in the items' own order. All of `items` when no smaller set will do.
 */
function fewestItems<T>(items: readonly T[], enough: (pick: T[]) => boolean): T[] {
  const pick: T[] = [];
  const choose = (from: number, left: number): boolean => {
    if (!left) return enough(pick);
    for (let i = from; i <= items.length - left; i++) {
      pick.push(items[i]!);
      if (choose(i + 1, left - 1)) return true;
      pick.pop();
    }
    return false;
  };
  for (let size = 0; size < items.length; size++) if (choose(0, size)) return [...pick];
  return [...items];
}

/**
 * What a program the member's equipment doesn't allow asks of them, by the app's equipment rule (Phase 5, QC-3): how many
 * of the exercises its own equipment list allows their equipment allows too, how many of its sessions they could do as
 * written (none of its exercises blocked for them), and the fewest items on its list they don't have that would let them
 * do all of it. A program none of whose exercises are known here was judged by its list (recommendPrograms), so the items
 * on it they don't have are named instead.
 */
export function equipmentShortfall(program: { slug: string; equipment: readonly Equipment[] }, owned: readonly Equipment[]) {
  const have = new Set<Equipment>([...owned, "bodyweight", "mat"]);
  const lacking = program.equipment.filter((e) => !have.has(e));
  const exercises = prescribedExercises(program.slug).filter((e) => isExerciseAvailable(e, program.equipment));
  if (!exercises.length) return { needs_equipment_they_lack: lacking.map((e) => EQUIPMENT_PHRASES[e]) };
  const blocked = exercises.filter((e) => !isExerciseAvailable(e, owned));
  // All the items on its list they lack allow every exercise the list allows; smaller sets of them are tried first. So
  // where an exercise can be done with either of two items, one is named, not both, and one item that does for two
  // exercises is named alone (a weight machine for a lat pulldown and a chest-supported row, not a cable machine and
  // dumbbells); among sets of the same size, the one listed first.
  const needs = fewestItems(lacking, (items) => blocked.every((e) => isExerciseAvailable(e, [...owned, ...items])));
  const blockedSlugs = new Set(blocked.map((e) => e.slug));
  const sessions = programSessions(program.slug);
  return {
    their_equipment_allows: `${exercises.length - blocked.length} of its ${exercises.length} exercises`,
    sessions_they_could_do_as_written: `${sessions.filter((s) => !s.some((slug) => blockedSlugs.has(slug))).length} of its ${sessions.length}`,
    needs_equipment_they_lack: needs.map((e) => EQUIPMENT_PHRASES[e]),
  };
}

/** "~45 min" or "35–70 min": each session's own estimate, as the library's cards show it (Phase 5, QC-3). */
const sessionLength = (p: { slug: string; sessionMinutes: number }) => sessionLengthLabel(sessionMinutesRange(programDayMinutes(p.slug) ?? [], p.sessionMinutes));

/**
 * A program's jumps, throws and other explosive exercises not marked low impact (suitsLowImpact), named for a member who
 * asked for low impact (Phase 5, QC-3). They stay in the program as written unless the member swaps them.
 */
function explosiveExercises(programSlug: string): string[] {
  return prescribedExercises(programSlug).flatMap((e) => {
    const exercise = EXERCISE_BY_SLUG.get(e.slug);
    return exercise && !suitsLowImpact(exercise) ? [exercise.name] : [];
  });
}

export interface ProgramSuggestionContext {
  answers: GeneratorAnswers | null;
  plan: Plan;
  activeProgram: string | null;
  activeHabitPrograms: string[];
  /** Exercises the athlete skipped because of pain in a recent workout (slugs). */
  painSkipped?: readonly string[];
}

export function programRecommendationsForCoach(ctx: ProgramSuggestionContext) {
  const pro = hasFeature(ctx.plan, "full_program_library");
  // Retired programs are never suggested (members already on one keep it).
  const library = PROGRAMS.filter((p) => p.category !== "custom" && isListedProgram(p.slug));
  const all = ctx.answers ? recommendPrograms(ctx.answers, library, ctx.plan, prescribedExercises) : [];
  const ranked = all.slice(0, TOP_TRAINING);
  // Phase 5, QC-3: among programs with the same score, ones the member's equipment allows come first, so the eight can lack
  // a program for their goal that the alphabet used to let in. When none of them is for it, the best-ranked program that
  // is comes last, with what it asks of them, so the coach can say what it would take instead of not knowing it exists.
  const bestForGoal = ranked.some((r) => r.forGoal) ? -1 : all.findIndex((r) => r.forGoal);
  const listed = bestForGoal < 0 ? ranked : [...ranked, all[bestForGoal]!];
  const owned = ctx.answers?.equipment ?? [];
  const bySlug = new Map(library.map((p) => [p.slug, p]));
  // Phase 5, QC-3: a program that prescribes an exercise the athlete recently skipped because of pain says which, so the
  // coach can mention it (and the swap option). The ranking itself doesn't change.
  const pain = new Set(ctx.painSkipped ?? []);
  const skippedForPain = (slug: string) => (pain.size ? prescribedExercises(slug).filter((e) => pain.has(e.slug)).map((e) => EXERCISE_NAME.get(e.slug) ?? e.slug) : []);
  const trainingPrograms = listed.map((r, i) => {
    const p = bySlug.get(r.slug)!;
    const painful = skippedForPain(p.slug);
    const explosive = r.notLowImpact ? explosiveExercises(p.slug) : [];
    return {
      slug: p.slug,
      name: p.name,
      summary: p.summary,
      level: p.difficulty,
      weeks: p.weeks,
      sessions_per_week: p.days.length,
      session_length: sessionLength(p),
      equipment: p.equipment,
      why_it_fits: r.reasons,
      // Phase 5, QC-3: a legacy Plus plan includes the library but not its Pro programs, which can't be started on it.
      ...(r.locked ? { not_included_in_their_plan: true } : {}),
      // Phase 5, QC-3: what it asks beyond their answers, from the checks behind the score.
      ...(r.worksWithEquipment ? {} : { equipment_they_lack: equipmentShortfall(p, owned) }),
      ...(r.levelsAbove ? { levels_above_theirs: r.levelsAbove } : {}),
      ...(r.extraDays ? { sessions_beyond_their_days_per_week: r.extraDays } : {}),
      ...(r.notLowImpact ? { not_a_low_impact_program: true } : {}),
      ...(explosive.length ? { explosive_exercises: explosive } : {}),
      ...(i === TOP_TRAINING
        ? { listed_because: `None of the ${TOP_TRAINING} above is for their primary goal; this is the highest-ranked program for it (${bestForGoal + 1} of ${all.length}).` }
        : {}),
      ...(p.needsSpecialistReview ? { not_yet_reviewed_by_a_qualified_coach: true } : {}),
      ...(painful.length ? { prescribes_exercises_skipped_for_pain: painful } : {}),
    };
  });
  // Phase 5, QC-3: the coach is asked to tell the member what a program asks of them only when one of them asks something.
  const asks = listed.some((r) => !r.worksWithEquipment || r.levelsAbove > 0 || r.extraDays > 0 || r.notLowImpact);
  return {
    note: ctx.answers
      ? `Ranked by the app from the athlete's onboarding answers. Recommend only from these lists; weigh their history, limitations and recovery from your context too.${asks ? ` ${TELL_THEM}` : ""}${listed.some((r) => r.notLowImpact) ? ` ${LOW_IMPACT_NOTE}` : ""}`
      : "No onboarding answers on file, so training programs are not ranked. Ask about goal, experience, days per week and equipment before recommending one.",
    plan_includes_programs: pro,
    // Phase 5, QC-3: a legacy Plus plan includes the library but not its Pro programs (marked on each one).
    starting_requires: !pro
      ? "Pro (programs they started before keep working)"
      : canAccessTier(ctx.plan, "pro")
        ? null
        : "Pro, for the programs marked not_included_in_their_plan (programs they started before keep working)",
    active_training_program: ctx.activeProgram,
    active_habit_programs: ctx.activeHabitPrograms,
    training_programs: trainingPrograms,
    habit_programs: HABIT_PROGRAMS.map((h) => ({
      slug: h.slug,
      name: h.name,
      category: h.category,
      summary: h.summary,
      days: h.days,
      schedule: h.schedule,
      ...(h.needsProfessionalReview ? { not_yet_reviewed_by: h.needsProfessionalReview.who } : {}),
      // Habit programs are Pro only: a legacy Plus plan includes the library but not them (canUseHabitPrograms).
      ...(pro && !canUseHabitPrograms(ctx.plan) ? { not_included_in_their_plan: true } : {}),
    })),
  };
}

/** Build the confirmation card for a program the coach suggests, or explain why it can't be suggested. */
export function buildProgramProposal(
  slug: string,
  reason: string,
  current: { activeProgram: string | null; activeHabitPrograms: string[] },
): { ok: true; proposal: Extract<CoachProposal, { kind: "program_start" }> } | { ok: false; error: string } {
  const training = PROGRAMS.find((p) => p.slug === slug && p.category !== "custom");
  const retired = training ? programRetirement(training.slug) : undefined;
  if (training && retired) return { ok: false, error: `${training.name} has been retired from the library; suggest ${retired.replacedBy} instead.` };
  if (training) {
    if (current.activeProgram === training.name) return { ok: false, error: `${training.name} is already their active program.` };
    return {
      ok: true,
      proposal: {
        kind: "program_start",
        programType: "training",
        slug,
        name: training.name,
        summary: `${training.weeks} weeks · ${training.days.length} sessions a week · ${sessionLength(training)}`,
        reason,
        replaces: current.activeProgram,
      },
    };
  }
  const habit = getHabitProgram(slug);
  if (habit) {
    if (current.activeHabitPrograms.includes(slug)) return { ok: false, error: `They're already doing ${habit.name}.` };
    return {
      ok: true,
      proposal: { kind: "program_start", programType: "habit", slug, name: habit.name, summary: `${habit.days} days · ${habit.schedule}`, reason, replaces: null },
    };
  }
  return { ok: false, error: `No program "${slug}". Use a slug from get_program_recommendations.` };
}
