/**
 * Deterministic checks on a program the coach drafted (Phase 4, section 6), run on the server before the member
 * sees the draft and again before it is saved. No model is involved: the same plan and member details always give
 * the same result.
 *
 * What is checked, on the program exactly as it would be saved (aiPlanToProgramSeed, expanded week by week the way
 * the program library is):
 *  - Session length: the library's estimate (sets x work time + rest, about a minute to set up each exercise, ramp-up
 *    sets before heavy lifts, warm-up and cool-down). Over 150 minutes blocks the draft; more than 10 minutes over
 *    the time the member said they have is a warning.
 *  - Weekly hard sets per muscle group: the Phase 3 rule (strength sets only; 1 for the exercise's first primary
 *    muscle group, 0.5 for others). Above the suggestion for the member's experience is a warning (new or beginner
 *    16, intermediate 20, advanced 25, not given 20); above 30 blocks the draft.
 *  - Sets for one muscle group in one session: more than 10 is a warning (diminishing returns).
 *  - Equipment the member didn't list, an exercise twice in one day, more days than the member said they train, an
 *    exercise the member recently skipped for pain, and, for a member who asked for low impact (a training style), the
 *    jumps, throws, explosive lifts and on-foot sprint or jump drills the app's own plans leave out for them
 *    (suitsLowImpact): warnings. One warning names them all; nothing is blocked, since the member can still swap them.
 * Substitutes are cleaned rather than checked: unknown, repeated, the exercise itself, or not possible with the
 * member's equipment are dropped, and at most two are kept.
 *
 * The thresholds are the app's engineering limits drawn from the coach's knowledge base (src/lib/coach/knowledge.ts)
 * and the library audit; they have not been set or reviewed by a qualified exercise professional.
 */
import { auditProgram, setContribution, type AuditMuscle, AUDIT_MUSCLES } from "@/lib/domain/program-audit";
import { equipmentGap, equipmentGapText, isExerciseAvailable } from "@/lib/domain/equipment-rule";
import { suitsLowImpact } from "@/lib/domain/program-generator";
import { EXERCISES } from "@/data/exercises";
import type { Equipment } from "@/lib/domain/types";
import { aiPlanToProgramSeed, type AiPlan } from "@/lib/validation/ai";

export type PlanCheckLevel = "block" | "warn";
export type PlanCheckCode = "session_length" | "weekly_volume" | "session_volume" | "equipment" | "duplicate" | "days" | "pain_skip" | "low_impact";
export interface PlanCheck {
  level: PlanCheckLevel;
  code: PlanCheckCode;
  message: string;
}

/** Stored with the draft (ai_messages.proposal.review) and shown on the review card. */
export interface PlanReview {
  /** Estimated minutes for each day in the first week, in order. */
  dayMinutes: number[];
  /** Highest weekly hard sets per muscle group over the training (non-deload) weeks; groups with none are left out. */
  weeklySets: Partial<Record<AuditMuscle, number>>;
  checks: PlanCheck[];
}

export type AiPlanProposal = AiPlan & { review?: PlanReview };

export interface PlanCatalogEntry {
  name: string;
  equipment: Equipment[];
}

/** What the member told the app; null when they didn't say. */
export interface PlanMember {
  equipment: Equipment[] | null;
  daysPerWeek: number | null;
  sessionMinutes: number | null;
  experience: string | null;
  /** Exercises skipped for pain in recent workouts. */
  painSkipped: string[];
  /** "Low impact" is among their training styles (Training preferences). */
  lowImpact: boolean;
}

export const NO_MEMBER: PlanMember = { equipment: null, daysPerWeek: null, sessionMinutes: null, experience: null, painSkipped: [], lowImpact: false };

/** The library's exercises, for the low-impact check (the same marks the app's own plans use). */
const LIBRARY = new Map(EXERCISES.map((e) => [e.slug, e]));

export const SESSION_MINUTES_BLOCK = 150;
export const SESSION_MINUTES_SLACK = 10;
export const WEEKLY_SETS_BLOCK = 30;
export const SESSION_SETS_WARN = 10;
export const MAX_SUBSTITUTES = 2;
const WEEKLY_SETS_WARN: Record<string, number> = { new: 16, beginner: 16, intermediate: 20, advanced: 25 };
const WEEKLY_SETS_WARN_UNKNOWN = 20;

export const MUSCLE_LABELS: Record<AuditMuscle, string> = {
  chest: "chest",
  back: "back",
  delts: "shoulders",
  quads: "quads",
  glutes_hams: "glutes and hamstrings",
  biceps: "biceps",
  triceps: "triceps",
  calves: "calves",
};

const half = (n: number) => Math.round(n * 2) / 2;
const listText = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : (items[0] ?? ""));
const dayLabel = (plan: AiPlan, i: number) => `Day ${i + 1} (${plan.days[i]!.name})`;

/** Clean each exercise's substitutes (see the module comment). */
function cleanSubstitutes(plan: AiPlan, catalog: ReadonlyMap<string, PlanCatalogEntry>, equipment: Equipment[] | null): AiPlan {
  return {
    ...plan,
    days: plan.days.map((d) => ({
      ...d,
      exercises: d.exercises.map((e) => {
        const kept: string[] = [];
        for (const s of e.substitute_slugs) {
          const entry = catalog.get(s);
          if (!entry || s === e.exercise_slug || kept.includes(s)) continue;
          if (equipment && !isExerciseAvailable({ slug: s, equipment: entry.equipment }, equipment)) continue;
          kept.push(s);
          if (kept.length === MAX_SUBSTITUTES) break;
        }
        return { ...e, substitute_slugs: kept };
      }),
    })),
  };
}

export function reviewAiPlan(input: AiPlan, catalog: ReadonlyMap<string, PlanCatalogEntry>, member: PlanMember): { plan: AiPlan; review: PlanReview } {
  const plan = cleanSubstitutes(input, catalog, member.equipment);
  const name = (slug: string) => catalog.get(slug)?.name ?? slug;
  const audit = auditProgram(aiPlanToProgramSeed(plan, []));
  const work = audit.weeks.filter((w) => !w.isDeload);
  const checks: PlanCheck[] = [];

  // Session length, over every training week (sets added later in the block take time too).
  for (let i = 0; i < plan.days.length; i++) {
    const longest = Math.max(...work.map((w) => w.days[i]!.estimatedMinutes));
    if (longest > SESSION_MINUTES_BLOCK) {
      checks.push({ level: "block", code: "session_length", message: `${dayLabel(plan, i)} would take about ${longest} minutes; the longest session we allow is ${SESSION_MINUTES_BLOCK}.` });
    } else if (member.sessionMinutes && longest > member.sessionMinutes + SESSION_MINUTES_SLACK) {
      checks.push({ level: "warn", code: "session_length", message: `${dayLabel(plan, i)} takes about ${longest} minutes by our estimate; you said you have about ${member.sessionMinutes}.` });
    }
  }

  // Weekly hard sets per muscle group.
  const weeklySets: Partial<Record<AuditMuscle, number>> = {};
  const suggested = (member.experience && Object.hasOwn(WEEKLY_SETS_WARN, member.experience) && WEEKLY_SETS_WARN[member.experience]) || WEEKLY_SETS_WARN_UNKNOWN;
  for (const m of AUDIT_MUSCLES) {
    const sets = half(Math.max(0, ...work.map((w) => w.setsByMuscle[m])));
    if (sets <= 0) continue;
    weeklySets[m] = sets;
    if (sets > WEEKLY_SETS_BLOCK) {
      checks.push({ level: "block", code: "weekly_volume", message: `About ${sets} hard sets a week for the ${MUSCLE_LABELS[m]}: more than any program in the app allows (${WEEKLY_SETS_BLOCK}).` });
    } else if (sets > suggested) {
      checks.push({
        level: "warn",
        code: "weekly_volume",
        message: `About ${sets} hard sets a week for the ${MUSCLE_LABELS[m]} at the busiest point, above the ${suggested} we suggest${member.experience ? " for your experience" : ""}. Start lower and add sets only while you're recovering well.`,
      });
    }
  }

  // Sets for one muscle group in one session (the first week, as drafted).
  plan.days.forEach((d, i) => {
    const perMuscle: Partial<Record<AuditMuscle, number>> = {};
    for (const e of d.exercises) for (const [m, f] of Object.entries(setContribution(e.exercise_slug))) perMuscle[m as AuditMuscle] = (perMuscle[m as AuditMuscle] ?? 0) + f * e.sets;
    for (const [m, sets] of Object.entries(perMuscle))
      if (sets > SESSION_SETS_WARN)
        checks.push({ level: "warn", code: "session_volume", message: `${dayLabel(plan, i)} has about ${half(sets)} hard sets for the ${MUSCLE_LABELS[m as AuditMuscle]}; past about ${SESSION_SETS_WARN} in one session adds little.` });
  });

  // Days per week.
  if (member.daysPerWeek && plan.days.length > member.daysPerWeek)
    checks.push({ level: "warn", code: "days", message: `This plan has ${plan.days.length} training days a week; your profile says ${member.daysPerWeek}.` });

  // Equipment, repeats and pain skips, once per exercise.
  const flagged = new Set<string>();
  plan.days.forEach((d, i) => {
    const seen = new Set<string>();
    for (const e of d.exercises) {
      const slug = e.exercise_slug;
      if (seen.has(slug)) checks.push({ level: "warn", code: "duplicate", message: `${dayLabel(plan, i)} lists ${name(slug)} twice.` });
      seen.add(slug);
      if (flagged.has(slug)) continue;
      const entry = catalog.get(slug);
      const gap = member.equipment && entry ? equipmentGap({ slug, equipment: entry.equipment }, member.equipment) : null;
      if (gap) {
        flagged.add(slug);
        checks.push({ level: "warn", code: "equipment", message: `${name(slug)} needs ${equipmentGapText(gap)}, which your equipment list doesn't include.` });
      }
      if (member.painSkipped.includes(slug) && !flagged.has(`pain:${slug}`)) {
        flagged.add(`pain:${slug}`);
        checks.push({
          level: "warn",
          code: "pain_skip",
          message: `You recently skipped ${name(slug)} because of pain, and it's in ${dayLabel(plan, i)}. Use an alternative, or check with a qualified professional before doing it.`,
        });
      }
    }
  });

  // Low impact: one warning naming the exercises the app's own plans would leave out for them (Phase 5, QC-3 review).
  if (member.lowImpact) {
    const impact = [...new Set(plan.days.flatMap((d) => d.exercises.map((e) => e.exercise_slug)))].filter((slug) => {
      const e = LIBRARY.get(slug);
      return e !== undefined && !suitsLowImpact(e);
    });
    if (impact.length)
      checks.push({
        level: "warn",
        code: "low_impact",
        message: `You asked for low impact, and this plan includes ${listText(impact.map(name))}: jumps, throws, explosive lifts or on-foot sprint and jump drills, which the app leaves out of low-impact plans. Swap them for a gentler option in the workout logger, or ask for a low-impact version.`,
      });
  }

  checks.sort((a, b) => (a.level === b.level ? 0 : a.level === "block" ? -1 : 1));
  return { plan, review: { dayMinutes: audit.weeks[0]!.days.map((d) => d.estimatedMinutes), weeklySets, checks } };
}

/** The member details the checks use, from the coach's snapshot. Equipment counts as known once they've onboarded. */
export function planMemberFromSnapshot(s: {
  experience: string | null;
  daysPerWeek: number | null;
  sessionMinutes: number | null;
  equipment: string[];
  /** Training styles from Training preferences ("low_impact" among them). */
  preferredTypes?: readonly string[];
  workouts: { exercises: { slug: string; skipped: boolean; skipReason: string | null }[] }[];
}): PlanMember {
  const onboarded = s.experience !== null || s.daysPerWeek !== null;
  const painSkipped = [...new Set(s.workouts.flatMap((w) => w.exercises.filter((e) => e.skipped && e.skipReason === "pain").map((e) => e.slug)))];
  return { equipment: onboarded ? (s.equipment as Equipment[]) : null, daysPerWeek: s.daysPerWeek, sessionMinutes: s.sessionMinutes, experience: s.experience, painSkipped, lowImpact: (s.preferredTypes ?? []).includes("low_impact") };
}
