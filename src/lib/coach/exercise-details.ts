/**
 * One exercise as the app records it, for the AI coach (get_exercise_details, Phase 4 section 11): the published
 * catalog record, a link to its page, what its demonstration is and who has reviewed it, whether the member's
 * equipment allows it, and ranked alternatives. Pure (no I/O).
 *
 * Demonstrations are described exactly as the exercise page labels them (builtInReviewLabel): checked by the app's own
 * engineering review unless a qualified reviewer's name, credential and date are recorded. Nothing here can mark an
 * exercise as professionally reviewed.
 *
 * Alternatives are ranked by a fixed score: listed as an alternative in the app's catalog (+3), same movement pattern
 * (+3), same category (+1) and each shared primary muscle (+2, up to two). An exercise qualifies only if it is listed,
 * shares the pattern, or shares a primary muscle. When the member's equipment is known, exercises it doesn't allow are
 * left out; exercises they recently skipped for pain are always left out.
 */
import { demoReadiness, type DemoReadiness } from "@/lib/exercise-demo-readiness";
import { builtInReviewLabel, professionalReview } from "@/lib/exercise-media-model";
import { equipmentGap, equipmentGapText, equipmentNeedsText, isExerciseAvailable } from "@/lib/domain/equipment-rule";
import type { Equipment } from "@/lib/domain/types";

export interface ExerciseRecord {
  slug: string;
  name: string;
  equipment: string[];
  primary_muscles: string[];
  secondary_muscles: string[];
  movement_pattern: string;
  category: string;
  difficulty: string;
  form_cues: string[];
  common_mistakes: string[];
}

export const exerciseLink = (slug: string) => `/train/exercises/${slug}`;

const DEMO_KIND: Record<DemoReadiness, string> = {
  animated: "animated 2D illustration (not filmed video)",
  poses: "still pose frames (the animation is being finished)",
  placeholder: "no demonstration yet: written steps, cues and common mistakes only",
};

export const MAX_ALTERNATIVES = 5;
const DIFFICULTY_RANK: Record<string, number> = { beginner: 0, intermediate: 1, advanced: 2 };

export interface AlternativeOptions {
  /** Slugs the catalog lists as alternatives to this exercise. */
  listed: string[];
  /** The member's equipment; null when they haven't said. */
  equipment: Equipment[] | null;
  /** Exercises skipped for pain in recent workouts. */
  painSkipped: string[];
  limit?: number;
}

export function rankAlternatives(target: ExerciseRecord, catalog: ExerciseRecord[], opts: AlternativeOptions) {
  const primary = new Set(target.primary_muscles);
  const scored = [];
  for (const e of catalog) {
    if (e.slug === target.slug || opts.painSkipped.includes(e.slug)) continue;
    if (opts.equipment && !isExerciseAvailable({ slug: e.slug, equipment: e.equipment as Equipment[] }, opts.equipment)) continue;
    const listed = opts.listed.includes(e.slug);
    const samePattern = e.movement_pattern === target.movement_pattern && target.movement_pattern !== "other";
    const shared = e.primary_muscles.filter((m) => primary.has(m));
    if (!listed && !samePattern && !shared.length) continue;
    const score = (listed ? 3 : 0) + (samePattern ? 3 : 0) + (e.category === target.category ? 1 : 0) + 2 * Math.min(2, shared.length);
    const reasons = [
      ...(listed ? ["listed as an alternative in the app"] : []),
      ...(samePattern ? [`same movement (${target.movement_pattern.replace(/_/g, " ")})`] : []),
      ...(shared.length ? [`also trains ${shared.join(", ")}`] : []),
      `needs ${equipmentNeedsText({ slug: e.slug, equipment: e.equipment as Equipment[] })}`,
    ];
    const diffGap = Math.abs((DIFFICULTY_RANK[e.difficulty] ?? 1) - (DIFFICULTY_RANK[target.difficulty] ?? 1));
    scored.push({ e, score, diffGap, reasons });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.diffGap - b.diffGap || a.e.name.localeCompare(b.e.name))
    .slice(0, opts.limit ?? MAX_ALTERNATIVES)
    .map(({ e, reasons }) => ({ name: e.name, slug: e.slug, link: exerciseLink(e.slug), difficulty: e.difficulty, why: reasons.join("; ") }));
}

export function describeExercise(target: ExerciseRecord, catalog: ExerciseRecord[], opts: AlternativeOptions) {
  const review = builtInReviewLabel(target.slug);
  const readiness = demoReadiness(target.slug);
  const gap = opts.equipment ? equipmentGap({ slug: target.slug, equipment: target.equipment as Equipment[] }, opts.equipment) : null;
  return {
    exercise: target.name,
    slug: target.slug,
    link: exerciseLink(target.slug),
    category: target.category,
    movement_pattern: target.movement_pattern,
    difficulty: target.difficulty,
    equipment: target.equipment,
    primary_muscles: target.primary_muscles,
    secondary_muscles: target.secondary_muscles,
    form_cues: target.form_cues,
    common_mistakes: target.common_mistakes,
    demonstration: {
      kind: DEMO_KIND[readiness],
      review: review.text,
      professionally_reviewed: review.reviewed,
      reviewed_scope: professionalReview(target.slug)?.scope ?? [],
    },
    for_this_athlete: {
      equipment_allows: opts.equipment ? gap === null : null,
      ...(gap ? { equipment_missing: equipmentGapText(gap) } : {}),
      skipped_for_pain_recently: opts.painSkipped.includes(target.slug),
    },
    alternatives: rankAlternatives(target, catalog, opts),
    note: `Link the exercise when you mention it, as [${target.name}](${exerciseLink(target.slug)}). Describe the demonstration as the label above says; never call it professionally validated unless professionally_reviewed is true. Muscles and cues are the app's catalog record.`,
  };
}
