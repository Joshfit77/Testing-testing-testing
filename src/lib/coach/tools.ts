/**
 * AI coach tool definitions: strict JSON schemas sent to the model, matching Zod schemas used to
 * validate every tool input on the server before anything runs, plus the pure calculator.
 *
 * Read tools only ever query the signed-in user's own data (or the public catalog). Tools that would
 * change data are *proposals*: they return a suggested change that the user must confirm in the UI.
 */
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import {
  ACTIVITY_LEVELS,
  calorieBudget,
  calorieFloor,
  isWeeklyRate,
  MAX_CALORIE_TARGET,
  rateTowardGoal,
  WEEKLY_RATES_KG,
  type ActivityLevel,
  type WeeklyRateKg,
} from "@/lib/domain/calorie-budget";
import { MACRO_TARGET_MAX, type DietType } from "@/lib/domain/diets";
import type { Sex } from "@/lib/domain/nutrition";
import { estimateOneRepMax } from "@/lib/domain/strength";
import { EQUIPMENT, type PrimaryGoal } from "@/lib/domain/types";
import { displayWeight, KG_PER_LB, toKg } from "@/lib/domain/units";
import { MEMORY_CATEGORIES, MEMORY_MAX_CHARS, type MemoryCategory } from "./memory";
import { trainingChangeSchema, type TrainingChange } from "@/lib/domain/adaptive-training";

const slug = z.string().trim().regex(/^[a-z0-9-]{2,80}$/, "Use an exercise slug like 'bench-press'.");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

/**
 * The lowest calorie target the coach may propose for anyone: the lowest of the app's safe floors (calorieFloor), so a
 * proposal below every floor is refused by the schema itself. calorieFloor stays the check for each athlete's own floor.
 */
export const LOWEST_CALORIE_TARGET = Math.min(calorieFloor("female"), calorieFloor("male"), calorieFloor(null));

export const TOOL_INPUT_SCHEMAS = {
  get_recent_workouts: z.strictObject({
    days: z.number().int().min(1).max(365),
    limit: z.number().int().min(1).max(30),
  }),
  get_exercise_history: z.strictObject({
    exercise: z.string().trim().min(2).max(80),
    sessions: z.number().int().min(1).max(30),
  }),
  get_nutrition_summary: z.strictObject({
    days: z.number().int().min(1).max(30),
  }),
  get_program_week: z.strictObject({
    week: z.number().int().min(1).max(52).nullable(),
  }),
  search_exercises: z.strictObject({
    query: z.string().trim().max(80),
    equipment: z.array(z.enum(EQUIPMENT)).max(EQUIPMENT.length),
    limit: z.number().int().min(1).max(15),
  }),
  get_food_nutrition: z.strictObject({
    query: z.string().trim().min(2).max(80),
    grams: z.number().positive().max(5000).nullable(),
  }),
  calculate: z.strictObject({
    operation: z.enum(["e1rm", "percent_of_1rm", "plates", "convert_weight", "calorie_budget"]),
    weight: z.number().min(0).max(2000).nullable(),
    reps: z.number().int().min(1).max(30).nullable(),
    percent: z.number().min(1).max(110).nullable(),
    unit: z.enum(["kg", "lb"]).nullable(),
    bar_weight: z.number().min(0).max(100).nullable(),
    // Only the paces the app offers, the same list as the JSON schema's enum. Any other number used to pass here, and
    // the calculator then answered for no change at all without saying so (Phase 5, QC-3); now it is refused with the
    // reason, so the model can ask again with one of them.
    weekly_change_kg: z
      .number()
      .refine(isWeeklyRate, { message: `use one of the app's paces: ${WEEKLY_RATES_KG.join(", ")} kg per week` })
      .nullable(),
    activity: z.enum(ACTIVITY_LEVELS).nullable(),
  }),
  propose_exercise_swap: z.strictObject({
    from_exercise_slug: slug,
    to_exercise_slug: slug,
    scope: z.enum(["next_workout", "rest_of_program"]),
    reason: z.string().trim().min(3).max(300),
  }),
  propose_nutrition_targets: z.strictObject({
    calories: z.number().int().min(LOWEST_CALORIE_TARGET).max(8000),
    protein_g: z.number().int().min(0).max(MACRO_TARGET_MAX.protein_g),
    carbs_g: z.number().int().min(0).max(MACRO_TARGET_MAX.carbs_g),
    fat_g: z.number().int().min(0).max(MACRO_TARGET_MAX.fat_g),
    reason: z.string().trim().min(3).max(300),
  }),
  propose_bodyweight_log: z.strictObject({
    weight: z.number().positive().max(900),
    unit: z.enum(["kg", "lb"]),
    date: isoDate.nullable(),
    reason: z.string().trim().min(3).max(300),
  }),
  get_training_review: z.strictObject({}),
  get_sleep_summary: z.strictObject({
    days: z.number().int().min(7).max(90),
  }),
  analyze_lift_progress: z.strictObject({
    exercise: z.string().trim().min(2).max(80),
    weeks: z.number().int().min(4).max(26).nullable(),
  }),
  get_running_summary: z.strictObject({
    weeks: z.number().int().min(2).max(26).nullable(),
  }),
  get_recovery_summary: z.strictObject({
    days: z.number().int().min(7).max(42).nullable(),
  }),
  recall_conversations: z.strictObject({
    query: z.string().trim().min(2).max(80).nullable(),
  }),
  propose_target_load: z.strictObject({
    exercise_slug: slug,
    weight: z.number().positive().max(2000),
    unit: z.enum(["kg", "lb"]),
    reps: z.number().int().min(1).max(100).nullable(),
    reason: z.string().trim().min(3).max(300),
  }),
  propose_deload_week: z.strictObject({
    keep_percent_of_sets: z.number().int().min(40).max(80),
    rpe_cap: z.number().min(5).max(8),
    reason: z.string().trim().min(3).max(300),
  }),
  propose_volume_change: z.strictObject({
    exercise_slug: slug,
    delta_sets: z.number().int().min(-2).max(2),
    reason: z.string().trim().min(3).max(300),
  }),
  propose_memory: z.strictObject({
    category: z.enum(MEMORY_CATEGORIES),
    content: z.string().trim().min(3).max(MEMORY_MAX_CHARS),
  }),
  propose_forget_memory: z.strictObject({
    memory_ref: z.string().trim().regex(/^m-[0-9a-f]{8}$/, "Use the memory's reference, like m-1a2b3c4d."),
  }),
  get_program_recommendations: z.strictObject({}),
  propose_program: z.strictObject({
    program_slug: slug,
    reason: z.string().trim().min(3).max(300),
  }),
  analyze_nutrition: z.strictObject({
    days: z.number().int().min(3).max(30).nullable(),
  }),
  get_exercise_details: z.strictObject({
    exercise: z.string().trim().min(2).max(80),
  }),
} as const;

/** Defaults for the analysis tools' optional windows (null in the input). */
export const ANALYSIS_DEFAULTS = { liftWeeks: 12, runWeeks: 8, recoveryDays: 14, nutritionDays: 14 } as const;

export type ToolName = keyof typeof TOOL_INPUT_SCHEMAS;
export type ToolInput<N extends ToolName> = z.infer<(typeof TOOL_INPUT_SCHEMAS)[N]>;
export const TOOL_NAMES = Object.keys(TOOL_INPUT_SCHEMAS) as ToolName[];
export const PROPOSAL_TOOLS = [
  "propose_exercise_swap",
  "propose_nutrition_targets",
  "propose_bodyweight_log",
  "propose_target_load",
  "propose_deload_week",
  "propose_volume_change",
  "propose_memory",
  "propose_forget_memory",
  "propose_program",
] as const satisfies readonly ToolName[];
/** Own keys only: a tool name the model sends, such as "constructor" or "toString", is never one of the coach's tools. */
export const isToolName = (v: string): v is ToolName => Object.hasOwn(TOOL_INPUT_SCHEMAS, v);

type JsonSchema = Anthropic.Beta.BetaTool.InputSchema;
const int = (description: string) => ({ type: "integer", description });
const num = (description: string) => ({ type: "number", description });
const str = (description: string) => ({ type: "string", description });
const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });
const obj = (properties: Record<string, unknown>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/**
 * Model-facing definitions. Strict mode doesn't accept numeric/string length constraints, so ranges are
 * stated in descriptions and enforced by the Zod schemas above. Order is fixed (it is part of the
 * cached prompt prefix).
 */
const DEFINITIONS: { name: ToolName; description: string; input_schema: JsonSchema }[] = [
  {
    name: "get_recent_workouts",
    description:
      "Get the athlete's completed workouts in the last N days (newest first): every exercise with all working sets (load, reps, RPE), skips and session volume. Call this when the athlete asks about their recent training, consistency, fatigue or a week/month review and the context summary isn't detailed enough.",
    input_schema: obj({ days: int("Look-back window in days, 1–365 (e.g. 14 or 28)."), limit: int("Max workouts to return, 1–30.") }),
  },
  {
    name: "get_exercise_history",
    description:
      "Get the athlete's history for one exercise across sessions: every working set, the top set and estimated 1RM per session, the trend and their records. Call this for questions about a specific lift — stalls, progress, what weight to use next, plateaus.",
    input_schema: obj({
      exercise: str("Exercise slug (preferred, e.g. 'bench-press') or a name like 'bench'."),
      sessions: int("How many recent sessions with this exercise to return, 1–30."),
    }),
  },
  {
    name: "get_nutrition_summary",
    description:
      "Get the athlete's logged food per day for the last N days (calories, protein, carbs, fat), today's meals, their saved targets and the app's calorie budget. Call this for questions about what they've eaten, what's left today, protein intake or whether their intake matches the goal.",
    input_schema: obj({ days: int("Days to summarize including today, 1–30.") }),
  },
  {
    name: "get_program_week",
    description:
      "Get one week of the athlete's active program: each day's exercises (slugs, sets, reps, RPE, rest), whether it's a deload week and which day is next. Call this for questions about upcoming sessions, planning a deload, or before proposing an exercise swap.",
    input_schema: obj({ week: nullable(int("Week number, 1–52; null for the current week.")) }),
  },
  {
    name: "search_exercises",
    description:
      "Search the app's exercise catalog by name/muscle/pattern and filter by equipment. Returns slugs, equipment, muscles, form cues, common mistakes and listed alternatives; an exercise the athlete recently skipped because of pain is marked, and isn't listed as an alternative. Call this to find substitutes, to check technique cues, or to get a valid slug before proposing a swap.",
    input_schema: obj({
      query: str("Words to match, e.g. 'row', 'hamstrings', 'squat'. Empty string lists by equipment only."),
      equipment: {
        type: "array",
        items: { type: "string", enum: [...EQUIPMENT] },
        description:
          "Only exercises this equipment allows, by the app's rule: any one listed implement will do, and a listed bench, rack or box is needed too for barbell, dumbbell or kettlebell work. Pass the athlete's whole equipment list ([\"bodyweight\"] if they have none saved) or the items asked about; bodyweight is always allowed. Empty array = no filter.",
      },
      limit: int("Max results, 1–15."),
    }),
  },
  {
    name: "get_food_nutrition",
    description:
      "Look up a food in the app's USDA FoodData Central database (SR Legacy). Returns calories and macros per 100 g, for the requested grams, and common household portions. Call this when the athlete asks about a food's nutrition or for meal ideas that need real numbers.",
    input_schema: obj({
      query: str("Food to search, e.g. 'greek yogurt', 'chicken breast', 'oats'."),
      grams: nullable(num("Amount in grams to calculate for, up to 5000; null for per-100 g only.")),
    }),
  },
  {
    name: "calculate",
    description:
      "Exact calculator. operations: e1rm (weight, reps → estimated 1RM, Epley, from sets of 1–12 reps; above 12 it returns a note instead); percent_of_1rm (weight = 1RM, percent → load rounded to loadable plates); plates (weight = target total, bar_weight optional → plates per side); convert_weight (weight + unit → other unit); calorie_budget (uses the athlete's saved profile; weekly_change_kg and activity override the saved values). Use it whenever you show numbers to the athlete.",
    input_schema: obj({
      operation: { type: "string", enum: ["e1rm", "percent_of_1rm", "plates", "convert_weight", "calorie_budget"] },
      weight: nullable(num("Load or bodyweight, in `unit`.")),
      reps: nullable(int("Reps performed, 1–30 (e1rm only).")),
      percent: nullable(num("Percent of 1RM, 1–110 (percent_of_1rm only).")),
      unit: nullable({ type: "string", enum: ["kg", "lb"], description: "Unit of `weight` and `bar_weight`; null = athlete's preferred unit." }),
      bar_weight: nullable(num("Bar weight in `unit`; null = 20 kg / 45 lb.")),
      weekly_change_kg: nullable({ type: "number", enum: [...WEEKLY_RATES_KG], description: "Weekly weight change in kg (calorie_budget only)." }),
      activity: nullable({ type: "string", enum: [...ACTIVITY_LEVELS], description: "Daily-life activity level (calorie_budget only)." }),
    }),
  },
  {
    name: "propose_exercise_swap",
    description:
      "Suggest replacing one exercise in the athlete's active program with another. Nothing changes until the athlete taps Confirm on the card. Only call this when the athlete asked for a swap or agreed to one, with slugs from get_program_week/search_exercises; the replacement must be one the athlete's saved equipment allows. If they recently skipped the replacement because of pain, the card warns them; say so in your reply. scope: next_workout (only the next session that has it) or rest_of_program (every remaining week).",
    input_schema: obj({
      from_exercise_slug: str("Slug of the exercise currently in the program."),
      to_exercise_slug: str("Slug of the replacement from the catalog."),
      scope: { type: "string", enum: ["next_workout", "rest_of_program"] },
      reason: str("One sentence the athlete will see on the card."),
    }),
  },
  {
    name: "propose_nutrition_targets",
    description:
      "Suggest new daily nutrition targets (calories and macros). Nothing changes until the athlete taps Confirm. Only call this when the athlete asked for new targets or agreed to a change. Calories must be at or above the safe floor and macros must add up to roughly the calories (4/4/9 kcal per g).",
    input_schema: obj({
      calories: int(`Daily calories, ${LOWEST_CALORIE_TARGET}–8000 (never below the athlete's safe floor).`),
      protein_g: int("Grams of protein per day."),
      carbs_g: int("Grams of carbohydrate per day."),
      fat_g: int("Grams of fat per day."),
      reason: str("One sentence the athlete will see on the card."),
    }),
  },
  {
    name: "propose_bodyweight_log",
    description:
      "Suggest logging a bodyweight entry the athlete told you about (e.g. 'I weighed 82.4 kg this morning'). Nothing is saved until they tap Confirm.",
    input_schema: obj({
      weight: num("Bodyweight in `unit`."),
      unit: { type: "string", enum: ["kg", "lb"] },
      date: nullable(str("Date YYYY-MM-DD; null for today.")),
      reason: str("One short sentence for the card."),
    }),
  },
  {
    name: "get_training_review",
    description:
      "Get the app's training review for this athlete: consistency against the plan, weekly working sets per muscle region (strength and core exercises only; cardio, conditioning, plyometric and mobility work is not counted) against common ranges, estimated 1-rep-max trends and stalled lifts, recovery check-ins and logged effort versus plan, weeks since a lighter week, the app's own rule-based suggestions with their evidence, and what data is missing. Call this before recommending progression, a recovery week, volume or frequency changes, or plateau fixes.",
    input_schema: obj({}),
  },
  {
    name: "get_sleep_summary",
    description:
      "Get the athlete's sleep as the app worked it out from what they logged or their wearable recorded: nights and average time asleep over the last N nights, their goal and how often they met it, typical bedtime and wake time and how steady they are, average nightly score, the estimated sleep debt (a rolling shortfall from their entries, not a measurement), suggested bedtime and wake windows, patterns from their check-ins (associations in their own entries, never causes), what their watch recorded where it did (sleep stages with shares, overnight heart rate, HRV and breathing for the latest night and averaged over the window, with the device named), and what is missing. Call this before answering anything about sleep, bedtimes, energy, consistency, stages, overnight heart rate or HRV, or recovery versus sleep. Never guess sleep figures, never infer sleep stages, never read the device's measurements as a recovery score or a sign of illness, never diagnose a sleep disorder; for persistent trouble sleeping, suggest a qualified professional.",
    input_schema: obj({ days: int("Nights to cover, 7–90 (14 is typical).") }),
  },
  {
    name: "analyze_lift_progress",
    description:
      "Analyze one lift over N weeks from logged sets: weekly best e1RM, change, frequency, hard sets, RPE (incl. at the same load), records and sessions since, the longer view by 13-week block (the last two years; older sessions summed up), gap weeks, program attendance and sleep/check-in context, each with its data count. Returns rule-based findings with evidence (plateau, progressing, low_frequency, volume_dropped/volume_rose, inconsistent, rpe_rising_at_same_load, gap_weeks, short_sleep, insufficient_data, possible_logging_error) and missing data. Call this before explaining why a lift stalls or how it is progressing.",
    input_schema: obj({
      exercise: str("Exercise slug (preferred, e.g. 'bench-press') or a name like 'bench'."),
      weeks: nullable(int("Weeks to analyze, 4–26; null = 12.")),
    }),
  },
  {
    name: "get_running_summary",
    description:
      "Summarize the athlete's recorded runs over N weeks: weekly distance and runs, average pace (runs with distance and time only), longest run, pace trend for similar-distance runs, weekly distance change (flags a rise above 10%), days since the last run, each run's source (gps, treadmill, manual) and missing data. No heart rate is stored for runs. Call this for questions about their running.",
    input_schema: obj({ weeks: nullable(int("Weeks to cover, 2–26; null = 8.")) }),
  },
  {
    name: "get_recovery_summary",
    description:
      "Summarize recovery over N days: recovery check-in averages and readiness trend (with counts), logged sleep labelled recorded, self-reported or time-in-bed only, training load (sessions and hard sets per week; last 7 days vs the 28-day average only with 3+ weeks of data), neutral observations and missing data. Not a diagnosis. Call this for questions about recovery, fatigue or readiness.",
    input_schema: obj({ days: nullable(int("Days to cover, 7–42; null = 14.")) }),
  },
  {
    name: "recall_conversations",
    description:
      "Look up the athlete's earlier coach conversations (not this one), newest first: date, title, their question and the start of your answer. Only when coaching memory is on; chats they marked 'don't remember' are never included. Use it when they refer back to an earlier conversation. Quote it as what was said then, not as current data.",
    input_schema: obj({ query: nullable(str("A word or two to search their past questions for; null for the most recent.")) }),
  },
  {
    name: "propose_target_load",
    description:
      "Suggest a target load (and reps) for the athlete's next session of one exercise, e.g. after they hit all their reps, or a reset after a stall. Shown beside the exercise in the workout logger once they accept. Nothing changes until they tap Accept (they can adjust it). Base it on their logged sets; don't jump more than one sensible step.",
    input_schema: obj({
      exercise_slug: str("Exercise slug from the context or a tool."),
      weight: num("Target load in `unit`."),
      unit: { type: "string", enum: ["kg", "lb"] },
      reps: nullable(int("Target reps per set, 1–100; null to keep their program's reps.")),
      reason: str("One or two sentences with the evidence, for the card."),
    }),
  },
  {
    name: "propose_deload_week",
    description:
      "Suggest turning the athlete's upcoming program week into a recovery (deload) week: same exercises, a share of the sets, effort capped. Only for their own editable program, and only when their data supports it (weeks since a lighter week, low check-ins, effort above plan, several stalled lifts) or they ask. Nothing changes until they accept; it can be undone.",
    input_schema: obj({
      keep_percent_of_sets: int("Share of sets to keep, 40–80 (typically 60)."),
      rpe_cap: num("Highest effort for the week, RPE 5–8 (typically 7)."),
      reason: str("The evidence, for the card."),
    }),
  },
  {
    name: "propose_volume_change",
    description:
      "Suggest adding or removing one or two sets of one exercise for the rest of the athlete's own program (deload weeks excluded). Use when weekly sets for a muscle are well outside the usual range and recovery supports it. Nothing changes until they accept; it can be undone.",
    input_schema: obj({
      exercise_slug: str("Slug of an exercise in their current program."),
      delta_sets: int("Sets to add (1 or 2) or remove (-1 or -2)."),
      reason: str("The evidence, for the card."),
    }),
  },
  {
    name: "propose_memory",
    description:
      "Offer to remember something lasting the athlete told you, for future conversations: a secondary goal, an exercise they like or avoid, when or where they train, a food preference, a recovery preference, a milestone, or how they like to be coached. Nothing is saved unless the athlete taps Save (they can edit it first). Only use the athlete's own words and facts they stated; never guess or infer. Don't save what the app already stores (primary goal, experience level, equipment list, days per week, program, logs, targets, bodyweight), health or medical details, or anything from their prayer journal. Don't use it when memory is off. At most one per reply.",
    input_schema: obj({
      category: { type: "string", enum: [...MEMORY_CATEGORIES] },
      content: str(`The note in the third person, one or two short sentences, under ${MEMORY_MAX_CHARS} characters, e.g. "Prefers dumbbell pressing; barbell bench bothers the left shoulder."`),
    }),
  },
  {
    name: "propose_forget_memory",
    description:
      "Offer to delete one saved memory when the athlete asks you to forget it or says it's no longer true. Nothing is deleted unless they tap Forget. Use the reference shown in the Coaching memory list.",
    input_schema: obj({ memory_ref: str("The memory's reference, like m-1a2b3c4d.") }),
  },
  {
    name: "get_program_recommendations",
    description:
      "Get the app's ranked program suggestions for this athlete: training programs matched to their goal, experience, equipment, days per week, session length and preferred training types (with the reasons, whether their plan includes each, what each asks beyond their answers, and any exercise in it they recently skipped because of pain; when none is for their goal, the highest-ranked program that is comes last), and the habit programs (nutrition, faith & fitness, lifestyle). Also returns their active program, if any. Call this before recommending a program; recommend only programs it returns, and explain the fit in terms of their own goals, schedule, equipment, history and any limitations they told you.",
    input_schema: obj({}),
  },
  {
    name: "propose_program",
    description:
      "Suggest starting a specific program from get_program_recommendations. Nothing starts until the athlete taps Confirm; starting a training program pauses their current one (its completed workouts and history stay) and they can switch back. Only when the athlete asked for a program or agreed to change.",
    input_schema: obj({
      program_slug: str("Slug of a program returned by get_program_recommendations."),
      reason: str("One or two sentences the athlete will see on the card: why this program fits them."),
    }),
  },
  {
    name: "analyze_nutrition",
    description:
      "Analyze the athlete's nutrition over N days from what they logged: which days are fully logged, partly logged or have no entries (unknown, never zero), average intake on fully logged days against their targets (with where each target came from), protein per kg of their latest recorded weight, water logged against their target, food variety, their weight trend from recorded weigh-ins, rule-based findings with evidence, and missing data. Call this before commenting on patterns, shortfalls, protein, hydration or weight change. Never treat an unlogged meal or day as not eaten, and never call a shortfall on partly logged days a deficiency.",
    input_schema: obj({ days: nullable(int("Days to analyze including today, 3–30; null = 14.")) }),
  },
  {
    name: "get_exercise_details",
    description:
      "Get one exercise exactly as the app records it: the link to its page, muscles, equipment, form cues and common mistakes, what its demonstration is and who has reviewed it, whether the athlete's equipment allows it and whether they recently skipped it for pain, and ranked alternatives (each with its link and why it fits). Call this to explain an exercise, check technique cues, or find a substitute before suggesting or proposing a swap. Link exercises you mention with the link it returns.",
    input_schema: obj({ exercise: str("Exercise slug (preferred, e.g. 'back-squat') or a name like 'squat'.") }),
  },
];

/**
 * Which tools are sent with `strict: true` (the provider then constrains the tool input to the schema). The Messages API
 * accepts at most 20 strict tools in one request (MAX_STRICT_TOOLS, src/lib/ai/request-limits.ts): with all 25 strict,
 * every coach chat request was rejected with HTTP 400 in the first live evaluation (Phase 5, Stage B, 5 December 2026).
 *
 * Strict is kept where a malformed input would matter most: every proposal (it becomes a card the athlete confirms)
 * and every read tool whose input has more than one field. A read tool whose input is empty or a single field is sent
 * without it. Nothing is lost in safety: every tool input, strict or not, is still validated on the server against the
 * Zod schemas in TOOL_INPUT_SCHEMAS (validateToolInput) before anything runs, and a malformed input is refused with
 * the reason, so the model can correct it.
 */
export function isStrictTool(name: ToolName): boolean {
  return (PROPOSAL_TOOLS as readonly ToolName[]).includes(name) || Object.keys(TOOL_INPUT_SCHEMAS[name].shape).length > 1;
}

/** Tool list for the Messages API (strict schemas within the API's limit, eager input streaming for streamed requests). */
export function coachToolDefinitions(): Anthropic.Beta.BetaTool[] {
  return DEFINITIONS.map((d) => ({ ...d, ...(isStrictTool(d.name) ? { strict: true } : {}), eager_input_streaming: true }));
}

export function validateToolInput<N extends ToolName>(name: N, input: unknown): { ok: true; data: ToolInput<N> } | { ok: false; error: string } {
  const parsed = TOOL_INPUT_SCHEMAS[name].safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data as ToolInput<N> };
  return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ") };
}

/** Short status line shown in the chat while a tool runs ("Checking your last 6 bench sessions…"). */
export function toolActivityLabel(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  switch (name) {
    case "get_recent_workouts":
      return `Checking your workouts from the last ${Number(i.days) || 14} days…`;
    case "get_exercise_history": {
      const ex = String(i.exercise ?? "lift").replace(/-/g, " ");
      return `Checking your last ${Number(i.sessions) || 6} ${ex} sessions…`;
    }
    case "get_nutrition_summary":
      return Number(i.days) === 1 ? "Checking today's food log…" : `Checking your food log for the last ${Number(i.days) || 7} days…`;
    case "get_program_week":
      return i.week ? `Looking at week ${Number(i.week)} of your program…` : "Looking at this week of your program…";
    case "search_exercises":
      return `Searching exercises${i.query ? ` for "${String(i.query).slice(0, 40)}"` : ""}…`;
    case "get_food_nutrition":
      return `Looking up ${String(i.query ?? "that food").slice(0, 40)} in the USDA database…`;
    case "calculate":
      return "Crunching the numbers…";
    case "get_program_recommendations":
      return "Looking for programs that fit you…";
    case "propose_exercise_swap":
      return "Preparing a suggested exercise swap…";
    case "propose_nutrition_targets":
      return "Preparing suggested nutrition targets…";
    case "propose_bodyweight_log":
      return "Preparing a bodyweight entry for you to confirm…";
    case "get_training_review":
      return "Reviewing your recent training…";
    case "get_sleep_summary":
      return `Checking your sleep from the last ${Number(i.days) || 14} nights…`;
    case "analyze_lift_progress": {
      const ex = String(i.exercise ?? "lift").replace(/-/g, " ");
      return `Analyzing your ${ex} over the last ${Number(i.weeks) || 12} weeks…`;
    }
    case "get_running_summary":
      return `Checking your runs from the last ${Number(i.weeks) || 8} weeks…`;
    case "get_recovery_summary":
      return `Checking your recovery over the last ${Number(i.days) || 14} days…`;
    case "recall_conversations":
      return "Looking back at our earlier conversations…";
    case "propose_target_load":
      return "Preparing a target load for you to review…";
    case "propose_deload_week":
      return "Preparing a recovery week for you to review…";
    case "propose_volume_change":
      return "Preparing a volume change for you to review…";
    case "propose_memory":
      return "Preparing a note to remember, for you to approve…";
    case "propose_forget_memory":
      return "Finding that memory…";
    case "analyze_nutrition":
      return `Analyzing your food log from the last ${Number(i.days) || 14} days…`;
    case "get_exercise_details":
      return `Looking up ${String(i.exercise ?? "that exercise").replace(/-/g, " ").slice(0, 40)}…`;
    default:
      return "Working…";
  }
}

// --------------------------------------------------------------------------- Proposals

export type CoachProposal =
  | {
      kind: "exercise_swap";
      from: { slug: string; name: string };
      to: { slug: string; name: string };
      scope: "next_workout" | "rest_of_program";
      reason: string;
      programName: string;
      editable: boolean;
      /** The athlete skipped the replacement because of pain in a recent workout: the card warns them (Phase 5, QC-3). */
      painSkipRecently?: boolean;
    }
  | { kind: "nutrition_targets"; calories: number; protein_g: number; carbs_g: number; fat_g: number; reason: string; previous: { calories: number; protein_g: number; carbs_g: number; fat_g: number } | null }
  | { kind: "bodyweight_log"; weightKg: number; date: string; display: string; reason: string }
  | { kind: "training_change"; change: TrainingChange; summary: string; reason: string; units: "metric" | "imperial" }
  | { kind: "memory"; category: MemoryCategory; content: string }
  | { kind: "memory_forget"; memoryId: string; category: MemoryCategory; content: string }
  | { kind: "program_start"; programType: "training" | "habit"; slug: string; name: string; summary: string; reason: string; replaces: string | null };

export const coachProposalSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("exercise_swap"),
    from: z.object({ slug, name: z.string().max(120) }),
    to: z.object({ slug, name: z.string().max(120) }),
    scope: z.enum(["next_workout", "rest_of_program"]),
    reason: z.string().max(300),
    programName: z.string().max(120),
    editable: z.boolean(),
    painSkipRecently: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("nutrition_targets"),
    calories: z.number().int().min(LOWEST_CALORIE_TARGET).max(8000),
    protein_g: z.number().int().min(0).max(MACRO_TARGET_MAX.protein_g),
    carbs_g: z.number().int().min(0).max(MACRO_TARGET_MAX.carbs_g),
    fat_g: z.number().int().min(0).max(MACRO_TARGET_MAX.fat_g),
    reason: z.string().max(300),
    previous: z.object({ calories: z.number(), protein_g: z.number(), carbs_g: z.number(), fat_g: z.number() }).nullable(),
  }),
  z.object({ kind: z.literal("bodyweight_log"), weightKg: z.number().min(25).max(400), date: isoDate, display: z.string().max(40), reason: z.string().max(300) }),
  z.object({ kind: z.literal("training_change"), change: trainingChangeSchema, summary: z.string().max(300), reason: z.string().max(300), units: z.enum(["metric", "imperial"]) }),
  z.object({ kind: z.literal("memory"), category: z.enum(MEMORY_CATEGORIES), content: z.string().min(3).max(MEMORY_MAX_CHARS) }),
  z.object({ kind: z.literal("memory_forget"), memoryId: z.string().uuid(), category: z.enum(MEMORY_CATEGORIES), content: z.string().max(MEMORY_MAX_CHARS) }),
  z.object({ kind: z.literal("program_start"), programType: z.enum(["training", "habit"]), slug: z.string().regex(/^[a-z0-9-]{1,64}$/), name: z.string().max(120), summary: z.string().max(300), reason: z.string().max(300), replaces: z.string().max(120).nullable() }),
]);

export function isCoachProposal(v: unknown): v is CoachProposal {
  return coachProposalSchema.safeParse(v).success;
}

/**
 * Nutrition target sanity checks: at or above the safe floor, macros within ~10% (min 100 kcal) of the
 * calories, protein within 0.8–3.3 g/kg when bodyweight is known, fat ≥ 0.4 g/kg.
 */
/** The deepest daily deficit the coach may propose: 25% of estimated maintenance, the same cap as the app's own budget. */
export const MAX_DEFICIT_SHARE = 0.25;

/**
 * Checks targets the coach proposes, and again when the member confirms them. With the estimated maintenance known, a
 * target more than MAX_DEFICIT_SHARE below it is refused, as the instructions already say (about 25%); the app's own
 * budget rounds to 10 kcal, so the lowest allowed target is rounded the same way.
 */
export function checkNutritionTargets(
  t: { calories: number; protein_g: number; carbs_g: number; fat_g: number },
  ctx: { sex: Sex | null; weightKg: number | null; maintenance?: number | null },
): string[] {
  const errors: string[] = [];
  const floor = calorieFloor(ctx.sex);
  if (t.calories < floor) errors.push(`Calories must be at least ${floor} kcal (the app's safe floor without medical supervision).`);
  if (ctx.maintenance && ctx.maintenance > 0) {
    const lowest = Math.round((ctx.maintenance * (1 - MAX_DEFICIT_SHARE)) / 10) * 10;
    if (t.calories < lowest) {
      const below = Math.round((1 - t.calories / ctx.maintenance) * 100);
      errors.push(`${t.calories} kcal is ${below}% below the estimated maintenance of ${ctx.maintenance} kcal; keep any deficit within 25% of maintenance (at least ${lowest} kcal).`);
    }
  }
  const macroKcal = t.protein_g * 4 + t.carbs_g * 4 + t.fat_g * 9;
  if (Math.abs(macroKcal - t.calories) > Math.max(100, t.calories * 0.1)) errors.push(`Macros add up to ${macroKcal} kcal, which doesn't match ${t.calories} kcal.`);
  if (ctx.weightKg) {
    const pPerKg = t.protein_g / ctx.weightKg;
    if (pPerKg < 0.8 || pPerKg > 3.3) errors.push(`Protein of ${t.protein_g} g is ${pPerKg.toFixed(1)} g/kg; keep it between 0.8 and 3.3 g/kg.`);
    if (t.fat_g / ctx.weightKg < 0.4) errors.push(`Fat of ${t.fat_g} g is below 0.4 g/kg; keep fat at a healthy minimum.`);
  }
  return errors;
}

// --------------------------------------------------------------------------- Calculator

export interface CalcProfile {
  units: "metric" | "imperial";
  sex: Sex | null;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  goal: PrimaryGoal | null;
  diet: DietType | null;
  activity: ActivityLevel | null;
  weeklyChangeKg: number | null;
  /** The saved goal weight: the saved pace stops (or turns) at the goal, exactly as the app's own budget does. */
  goalWeightKg?: number | null;
}

const KG_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
const LB_PLATES = [45, 35, 25, 10, 5, 2.5];
const r2 = (n: number) => Math.round(n * 100) / 100;

export function platesPerSide(total: number, bar: number, unit: "kg" | "lb"): { perSide: number[]; loaded: number; remainder: number } {
  const plates = unit === "kg" ? KG_PLATES : LB_PLATES;
  let side = Math.max(0, (total - bar) / 2);
  const perSide: number[] = [];
  for (const p of plates) {
    while (side >= p - 1e-9) {
      perSide.push(p);
      side = r2(side - p);
    }
  }
  const loaded = r2(bar + perSide.reduce((a, b) => a + b, 0) * 2);
  return { perSide, loaded, remainder: r2(total - loaded) };
}

/** Round to the nearest loadable barbell weight (2.5 kg / 5 lb steps). */
export function roundLoadable(weight: number, unit: "kg" | "lb"): number {
  const step = unit === "kg" ? 2.5 : 5;
  return Math.round(weight / step) * step;
}

export function runCalculation(input: ToolInput<"calculate">, profile: CalcProfile): Record<string, unknown> {
  const unit = input.unit ?? (profile.units === "imperial" ? "lb" : "kg");
  const need = (v: number | null, field: string): number => {
    if (v == null) throw new Error(`${field} is required for ${input.operation}.`);
    return v;
  };
  switch (input.operation) {
    case "e1rm": {
      const weight = need(input.weight, "weight");
      const reps = need(input.reps, "reps");
      // The figure the app shows for a set logged at this load: the load as the app stores it (kilograms, two
      // places), the app's own estimate, then one conversion to the unit asked for, to one decimal. Worked out in
      // pounds alone, 52.5 lb × 3 came to 57.75 lb here while every screen showed 57.7 lb for that set.
      const system = unit === "lb" ? "imperial" : "metric";
      const kg = toKg(weight, system);
      const e1rmKg = estimateOneRepMax(kg, reps);
      if (e1rmKg == null) return { unit, note: kg <= 0 ? "An e1RM needs the load lifted, above zero." : "An e1RM isn't reliable above 12 reps; use a heavier set." };
      const e1rm = displayWeight(e1rmKg, system);
      return { unit, e1rm, formula: "Epley: weight × (1 + reps/30), to one decimal as the app shows it", rounded_loadable: roundLoadable(e1rm, unit) };
    }
    case "percent_of_1rm": {
      const oneRm = need(input.weight, "weight");
      const pct = need(input.percent, "percent");
      const load = (oneRm * pct) / 100;
      return { unit, exact: r2(load), loadable: roundLoadable(load, unit) };
    }
    case "plates": {
      const total = need(input.weight, "weight");
      const bar = input.bar_weight ?? (unit === "kg" ? 20 : 45);
      if (total < bar) return { unit, note: `Target is lighter than the ${bar} ${unit} bar.` };
      return { unit, bar, ...platesPerSide(total, bar, unit) };
    }
    case "convert_weight": {
      const w = need(input.weight, "weight");
      return unit === "kg" ? { kg: w, lb: r2(w / KG_PER_LB) } : { lb: w, kg: r2(w * KG_PER_LB) };
    }
    case "calorie_budget": {
      const weightKg = input.weight != null ? (unit === "kg" ? input.weight : input.weight * KG_PER_LB) : profile.weightKg;
      const activity = input.activity ?? profile.activity;
      const rate = input.weekly_change_kg ?? profile.weeklyChangeKg ?? 0;
      if (!weightKg || !profile.age || !profile.heightCm || !activity) {
        return { note: "Missing age, height, bodyweight or activity level in the profile; the budget can't be calculated." };
      }
      const asked = isWeeklyRate(rate) ? (rate as WeeklyRateKg) : 0;
      // The saved pace is steered toward the saved goal weight (no further loss once it's reached), as the app's own
      // budget does (rateTowardGoal); a pace the athlete asks about explicitly is calculated as asked.
      const weeklyChangeKg = input.weekly_change_kg == null ? rateTowardGoal(weightKg, profile.goalWeightKg, asked) : asked;
      const b = calorieBudget({ sex: profile.sex, age: profile.age, heightCm: profile.heightCm, weightKg, activity, weeklyChangeKg, goal: profile.goal ?? "general_health", diet: profile.diet });
      const atGoal = weeklyChangeKg !== asked ? ` The saved pace (${asked} kg/week) was adjusted to ${weeklyChangeKg} kg/week because of the goal weight (${profile.goalWeightKg} kg).` : "";
      // The budget keeps a deficit within 25% of maintenance and 1,000 kcal a day and never goes below the floor (or
      // above the largest target), so the pace it gives can be slower than the one asked for: say so, with the pace
      // the budget does give (Phase 5, QC-3).
      const why = b.floored
        ? `the app never sets a budget below ${calorieFloor(profile.sex).toLocaleString("en-US")} kcal`
        : b.calories >= MAX_CALORIE_TARGET
          ? `the app's largest daily target is ${MAX_CALORIE_TARGET.toLocaleString("en-US")} kcal`
          : "the app keeps a deficit within 25% of maintenance and at most 1,000 kcal a day";
      const limited = Math.abs(b.effectiveWeeklyChangeKg - weeklyChangeKg) >= 0.05 ? ` This budget gives about ${b.effectiveWeeklyChangeKg} kg/week, not ${weeklyChangeKg}: ${why}.` : "";
      return { ...b, inputs: { weightKg: r2(weightKg), activity, weeklyChangeKg }, note: `Estimate (Mifflin–St Jeor × activity); logged exercise is added back on the day.${atGoal}${limited}` };
    }
  }
}
