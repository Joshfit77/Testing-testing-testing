import { z } from "zod";
import { ACTIVITY_LEVELS, WEEKLY_RATES_KG, type WeeklyRateKg } from "@/lib/domain/calorie-budget";
import { COMBINABLE_TYPES } from "@/lib/domain/custom-program-types";
import { DIET_TYPES, type DietType } from "@/lib/domain/diets";
import { EQUIPMENT_PRESETS } from "@/lib/domain/equipment-presets";
import { BIOLOGICAL_SEXES } from "@/lib/domain/nutrition";
import { SESSION_MINUTES, STARTER_PROGRAM, starterWeek } from "@/lib/domain/starter-program-basics";
import {
  EQUIPMENT,
  EXPERIENCE_LEVELS,
  GOAL_LABELS,
  PRIMARY_GOALS,
  SECONDARY_GOAL_LABELS,
  SECONDARY_GOALS,
  type DietaryPreference,
  type Equipment,
  type ExperienceLevel,
  type PrimaryGoal,
  type SecondaryGoal,
} from "@/lib/domain/types";

/**
 * The first-time questionnaire (Phase 2): its stages, the plain-language descriptions shown with each choice, the
 * rules that keep a member's answers from contradicting each other, and the shape of an unfinished set of answers
 * kept on the account so it can be picked up again on any device.
 *
 * Everything here is pure and shared by the questionnaire (client) and the server actions, so what the member is
 * shown is what the server checks.
 */

export const ONBOARDING_STAGES = [
  { id: "welcome", title: "Welcome" },
  { id: "about", title: "About you" },
  { id: "goals", title: "Your goals" },
  { id: "experience", title: "Experience" },
  { id: "equipment", title: "Where you train" },
  { id: "schedule", title: "Your week" },
  { id: "nutrition", title: "Nutrition" },
  { id: "faith", title: "Faith" },
  { id: "review", title: "Review" },
] as const;
export type OnboardingStageId = (typeof ONBOARDING_STAGES)[number]["id"];
/** The numbered steps: everything after the welcome screen. */
export const ONBOARDING_STEP_COUNT = ONBOARDING_STAGES.length - 1;

// ------------------------------------------------------------------------------------------------------ goals

/** One line on what each goal means in this app (what the program and the calorie budget do with it). */
export const GOAL_DESCRIPTIONS: Record<SecondaryGoal, string> = {
  build_strength: "Get measurably stronger on the main lifts.",
  build_muscle: "Muscle growth: enough training volume and food to grow.",
  lose_fat: "Fat loss, while keeping your strength.",
  improve_conditioning: "Endurance: a bigger engine and faster recovery.",
  athletic_performance: "Speed, power and agility for sport.",
  combat_sports: "Fight-ready conditioning for striking and grappling.",
  general_health: "General fitness, health and steady physical discipline.",
  mobility: "Move better: range of motion, control and resilience.",
  run_5k: "Running: build up to five kilometres without stopping.",
};

export type GoalPairingKind = "none" | "combined" | "supported" | "tension" | "noted";
export interface GoalPairing {
  kind: GoalPairingKind;
  /** What the app does with this pair, in one or two sentences. Empty for "none". */
  text: string;
}

const OPPOSED: ReadonlyArray<readonly [SecondaryGoal, SecondaryGoal]> = [["lose_fat", "build_muscle"]];
const SUPPORTED: ReadonlyArray<readonly [SecondaryGoal, SecondaryGoal]> = [
  ["build_strength", "build_muscle"],
  ["build_strength", "athletic_performance"],
  ["improve_conditioning", "combat_sports"],
  ["improve_conditioning", "athletic_performance"],
  ["general_health", "mobility"],
  ["general_health", "lose_fat"],
];
const pairIn = (list: ReadonlyArray<readonly [SecondaryGoal, SecondaryGoal]>, a: SecondaryGoal, b: SecondaryGoal) => list.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/**
 * What the app does with a main goal and a second goal together, so a member is never promised two things that pull
 * against each other. The starter program always follows the main goal; a running or conditioning second goal becomes
 * two of the week's days when there are at least four (starterProgramInput).
 */
export function goalPairing(primary: PrimaryGoal | null, secondary: SecondaryGoal | null, daysPerWeek: number | null = null): GoalPairing {
  if (!primary || !secondary || secondary === primary) return { kind: "none", text: "" };
  const main = GOAL_LABELS[primary].toLowerCase();
  const second = SECONDARY_GOAL_LABELS[secondary].toLowerCase();
  const running = secondary === "run_5k" || secondary === "improve_conditioning";
  if (running && COMBINABLE_TYPES.includes(STARTER_PROGRAM[primary].type)) {
    const what = secondary === "run_5k" ? "run days" : "conditioning days";
    // A muscle program keeps three days at least, so with four days asked for it keeps three and adds the two
    // (starterWeek): five sessions, said here rather than "two of your four days" (Phase 5, QC-3).
    const atFour = starterWeek(primary, 4, secondary);
    if (daysPerWeek === null) {
      return {
        kind: "combined",
        text:
          atFour.sessions === 4
            ? `With four or more training days a week, two of them become ${what}. With fewer, your program stays on ${main} and this is noted on your plan.`
            : `With five or more training days a week, two of them become ${what}. With four, your program keeps its ${atFour.mainDays} days of ${main} and adds two ${what}: ${atFour.sessions} sessions a week. With fewer, it stays on ${main} and this is noted on your plan.`,
      };
    }
    if (daysPerWeek < 4) {
      return { kind: "noted", text: `With ${daysPerWeek} training ${daysPerWeek === 1 ? "day" : "days"} a week your program stays on ${main}. Choose four or more days to add ${what}.` };
    }
    const week = starterWeek(primary, daysPerWeek, secondary);
    return week.sessions === Math.round(daysPerWeek)
      ? { kind: "combined", text: `Two of your ${daysPerWeek} training days become ${what}; the rest follow ${main}.` }
      : { kind: "combined", text: `With ${daysPerWeek} training days, your program keeps its ${week.mainDays} days of ${main} and adds two ${what}: ${week.sessions} sessions a week.` };
  }
  if (pairIn(OPPOSED, primary, secondary)) {
    return {
      kind: "tension",
      text: `These two pull in opposite directions on calories. Your calorie budget and program follow your main goal (${main}); expect slower progress on ${second}.`,
    };
  }
  if (pairIn(SUPPORTED, primary, secondary)) return { kind: "supported", text: `These work well together. Your program is built around ${main} and supports ${second}.` };
  return { kind: "noted", text: `Your program is built around ${main}. ${SECONDARY_GOAL_LABELS[secondary]} is noted on your plan so you can keep it in view.` };
}

/** A weekly pace that works against the main goal (shown as a notice, never applied silently). Null when it fits. */
export function paceConflict(goal: PrimaryGoal | null, weeklyRateKg: number): string | null {
  if (goal === "lose_fat" && weeklyRateKg > 0) return "Your main goal is fat loss, but this pace gains weight. Choose a losing pace or maintenance.";
  if (goal === "build_muscle" && weeklyRateKg <= -0.75) return "Losing this fast makes building muscle unlikely. A slower pace or maintenance suits this goal better.";
  return null;
}

// ------------------------------------------------------------------------------------------------- experience

/** Each level by what the member has actually done, not by how they would label themselves. */
export const EXPERIENCE_INFO: Record<ExperienceLevel, { title: string; description: string }> = {
  new: { title: "New to training", description: "You haven't followed a training program before, or it has been years. We start with the basics and light loads." },
  beginner: { title: "Beginner", description: "Under a year of consistent training. You know the main movements and are still learning technique." },
  intermediate: { title: "Intermediate", description: "One to three years of consistent training. You track your weights and no longer add load every session." },
  advanced: { title: "Advanced", description: "Three or more years of structured training. Progress comes slowly and you plan it in phases." },
};

// -------------------------------------------------------------------------------------------------- equipment

export const TRAINING_PLACES = ["gym", "home", "limited", "bodyweight"] as const;
export type TrainingPlace = (typeof TRAINING_PLACES)[number];

const preset = (label: string): Equipment[] => {
  const p = EQUIPMENT_PRESETS.find((x) => x.label === label);
  if (!p) throw new Error(`Unknown equipment preset: ${label}`);
  return [...p.items];
};

/** Where the member trains, and the equipment that place starts with (the same lists as the program builder's presets). */
export const TRAINING_PLACE_INFO: Record<TrainingPlace, { title: string; description: string; equipment: Equipment[] }> = {
  gym: { title: "Commercial gym", description: "Barbells, racks, machines, cables and dumbbells.", equipment: preset("Full gym") },
  home: { title: "Home gym", description: "Barbell and rack, bench, dumbbells and a pull-up bar.", equipment: preset("Home gym") },
  limited: { title: "Limited equipment", description: "A pair of dumbbells, a bench and bands.", equipment: preset("Dumbbells only") },
  bodyweight: { title: "Bodyweight only", description: "No equipment: just you and a mat.", equipment: preset("Bodyweight only") },
};

/** The equipment a member ends up with: what they ticked, always including bodyweight (every program can use it). */
export function normaliseEquipment(items: readonly string[]): Equipment[] {
  const chosen = new Set(items);
  chosen.add("bodyweight");
  return EQUIPMENT.filter((e) => chosen.has(e));
}

// --------------------------------------------------------------------------------------------------- schedule

export interface FittedSchedule {
  /** Sessions a week the starter program will actually have, a combined week's run or conditioning days included
   *  (starterWeek): the days the calendar plans. */
  programDays: number;
  /** Null when the program has exactly the days the member asked for. */
  note: string | null;
}

/**
 * The week the starter program will really have for an answer of `daysPerWeek`. Each kind of program supports a range
 * of days (CUSTOM_TYPES): asking for fewer or more is fitted to it, and the member is told rather than surprised.
 * Sessions are done in order, so fewer days means the program takes longer. The calendar, the missed-session prompt
 * and workout reminders (off until the member turns them on) still follow the program's own days (training-schedule.ts),
 * so the note says so: a session the member doesn't get to waits for their next workout, unless they choose to skip it
 * (Phase 5, QC-3). With a running or conditioning second goal the week is the combined one the builder makes
 * (starterWeek): its run or conditioning days count, so seven days asked for with a strength program are seven
 * sessions (five and two runs), not "five at most", and four with a muscle program are five (three and two runs).
 */
export function fittedSchedule(goal: PrimaryGoal | null, daysPerWeek: number, experience: ExperienceLevel | null = null, secondaryGoal: SecondaryGoal | null = null): FittedSchedule {
  const asked = Math.round(daysPerWeek);
  if (!goal) return { programDays: asked, note: null };
  const week = starterWeek(goal, asked, secondaryGoal);
  const programDays = week.sessions;
  if (asked < programDays) {
    const has = week.combine
      ? `With its two ${week.combine.goal === "5k" ? "run" : "conditioning"} days, your program has ${programDays} sessions in its week`
      : `This kind of program has ${programDays} sessions in its week`;
    return {
      programDays,
      note: `${has}, and your calendar plans them on ${programDays} days a week (so do workout reminders, if you turn them on). Training ${asked} ${asked === 1 ? "day" : "days"} a week still works: sessions are done in order, so it takes longer, and a session you miss waits for your next workout.`,
    };
  }
  if (asked > programDays) {
    return { programDays, note: `This kind of program trains ${programDays} days a week at most. The other ${asked - programDays === 1 ? "day is" : "days are"} for rest, a walk or a run.` };
  }
  if ((experience === "new" || experience === "beginner") && asked >= 5) {
    return { programDays, note: "Five or more days is a lot when you're starting out. Three or four leaves room to recover and is easier to keep up." };
  }
  return { programDays, note: null };
}

/** Total planned training time in a week, in words ("2 h 15 min"). */
export function weeklyTrainingTime(days: number, minutes: number): string {
  const total = Math.max(0, Math.round(days) * Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}

// -------------------------------------------------------------------------------------------------- nutrition

/** Things a member avoids that are not a diet style of their own (those are chosen as the diet style). */
export const FOOD_RESTRICTIONS = ["dairy_free", "gluten_free", "halal", "kosher"] as const satisfies readonly DietaryPreference[];
export type FoodRestriction = (typeof FOOD_RESTRICTIONS)[number];
export const FOOD_RESTRICTION_LABELS: Record<FoodRestriction, string> = { dairy_free: "Dairy-free", gluten_free: "Gluten-free", halal: "Halal", kosher: "Kosher" };

/**
 * The stored dietary preferences for a diet style and the things a member avoids. A vegetarian, vegan or pescatarian
 * diet style is also recorded as that preference, so the two can never contradict each other.
 */
export function dietaryPreferencesFor(dietType: DietType, avoid: readonly string[]): DietaryPreference[] {
  const out: DietaryPreference[] = [];
  if (dietType === "vegetarian" || dietType === "vegan" || dietType === "pescatarian") out.push(dietType);
  for (const r of FOOD_RESTRICTIONS) if (avoid.includes(r)) out.push(r);
  return out.length ? out : ["no_preference"];
}

// ------------------------------------------------------------------------------------------- unfinished answers

const shortNumber = z.string().regex(/^\d{0,3}(\.\d{0,2})?$/, "Not a number").max(7);

/**
 * An unfinished questionnaire, as kept on the account between visits (public.onboarding_drafts). It holds exactly
 * what the form holds, so the form is restored as the member left it. Every field is optional and bounded; anything
 * else is refused. It is deleted when the plan is built.
 */
export const onboardingDraftSchema = z
  .object({
    step: z.number().int().min(0).max(ONBOARDING_STAGES.length - 1),
    name: z.string().max(60),
    sex: z.enum(BIOLOGICAL_SEXES).nullable(),
    age: shortNumber,
    units: z.enum(["imperial", "metric"]),
    feet: shortNumber,
    inches: shortNumber,
    cm: shortNumber,
    weight: shortNumber,
    goal: z.enum(PRIMARY_GOALS).nullable(),
    secondGoal: z.enum(SECONDARY_GOALS).nullable(),
    experience: z.enum(EXPERIENCE_LEVELS).nullable(),
    place: z.enum(TRAINING_PLACES).nullable(),
    equipment: z.array(z.enum(EQUIPMENT)).max(EQUIPMENT.length),
    days: z.number().int().min(1).max(7),
    minutes: z.number().int().refine((m) => (SESSION_MINUTES as readonly number[]).includes(m)),
    activity: z.enum(ACTIVITY_LEVELS).nullable(),
    showGoalWeight: z.boolean(),
    goalWeight: shortNumber,
    pace: z.number().refine((r) => (WEEKLY_RATES_KG as readonly number[]).includes(r)),
    dietType: z.enum(DIET_TYPES),
    avoid: z.array(z.enum(FOOD_RESTRICTIONS)).max(FOOD_RESTRICTIONS.length),
    textSize: z.enum(["default", "large", "xlarge"]),
    reduceMotion: z.boolean(),
  })
  .partial()
  .strict();
export type OnboardingDraft = z.infer<typeof onboardingDraftSchema>;

/** A stored draft read back safely: unknown or out-of-range fields are dropped one by one, never the whole draft. */
export function readOnboardingDraft(raw: unknown): OnboardingDraft {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, unknown> = {};
  const shape = onboardingDraftSchema.shape as Record<string, z.ZodTypeAny>;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const field = shape[key];
    if (!field) continue;
    const parsed = field.safeParse(value);
    if (parsed.success && parsed.data !== undefined) out[key] = parsed.data;
  }
  return out as OnboardingDraft;
}

export function isWeeklyRateKg(v: unknown): v is WeeklyRateKg {
  return typeof v === "number" && (WEEKLY_RATES_KG as readonly number[]).includes(v);
}
