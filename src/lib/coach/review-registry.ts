import type { Approval, ReviewStatus } from "@/lib/review/approval";

/**
 * Fitness, nutrition and safety review registry: every threshold and rule the app uses to advise on training, eating
 * and safety, with where it is, its current value, its source and its professional review status.
 *
 * None of these has been set or reviewed by a qualified professional yet (a certified strength and conditioning coach,
 * a physiotherapist, a registered dietitian, a physician, a crisis clinician). This registry does not change any of
 * them; it makes sure none can escape that review:
 * - Each entry pins declarations (or whole files) by name. Its fingerprint, the SHA-256 of their code without
 *   comments (scripts/review/source-scan.ts), is recorded with its status in docs/quality/FITNESS-REVIEW-REGISTRY.json.
 *   A unit test (tests/unit/fitness-review-registry.test.ts) recomputes it, so a changed threshold fails the test until
 *   the record is updated, and an approved entry then reads "needs-re-review" (src/lib/review/approval.ts).
 * - Every file in REVIEWED_FILES is read in full: each capital-named constant must be pinned or listed as not a
 *   threshold with a reason, and each number written outside pinned code must be listed as a plain number with a
 *   reason. A new threshold in one of these files fails the test until it is registered.
 * - Every file in src/lib/coach/ and src/lib/safety/ must be a reviewed file or listed in NOT_REVIEWED with a reason.
 *
 * The review sheet: `npx tsx --conditions=react-server scripts/review/fitness-packet.ts packet <out.md>`; after an edit,
 * `... fitness-packet.ts refresh` records the new fingerprints; `... approve <id> ...` records an approval. Approvals
 * name the reviewer's role, never the reviewer.
 */

export type Reviewer = "strength and conditioning coach" | "physiotherapist" | "registered dietitian" | "physician" | "crisis clinician";

export interface Pin {
  file: string;
  /** Top-level declarations pinned; omitted: the whole file. */
  names?: readonly string[];
}

export interface RegistryEntry {
  id: string;
  area: "nutrition" | "training" | "running and recovery" | "safety";
  title: string;
  pins: readonly Pin[];
  /**
   * "value": a threshold whose numbers are all stated in `current` (the test checks every number in the pinned code
   * appears there). "rules": a rule set, summarised in `current`; the review sheet lists every number in it by line.
   */
  kind: "value" | "rules";
  current: string;
  /** Where the value comes from, as the code or its comments state it; "none recorded" when nothing is cited. */
  source: string;
  reviewers: readonly Reviewer[];
  /** A specific question for the reviewer, where engineering already sees one. */
  question?: string;
}

/** Where each entry's fingerprint, review status and approval are recorded. */
export const RECORDS_PATH = "docs/quality/FITNESS-REVIEW-REGISTRY.json";

/** One recorded entry in RECORDS_PATH. */
export interface RegistryRecord {
  id: string;
  title: string;
  fingerprint: string;
  status: ReviewStatus;
  approval: Approval | null;
}

export interface RegistryRecords {
  note: string;
  items: RegistryRecord[];
}

const CB = "src/lib/domain/calorie-budget.ts";
const NUT = "src/lib/domain/nutrition.ts";
const DIETS = "src/lib/domain/diets.ts";
const GUARD = "src/lib/coach/calorie-guard.ts";
const NA = "src/lib/coach/nutrition-analysis.ts";
const TOOLS = "src/lib/coach/tools.ts";
const MEAL_AI = "src/lib/domain/ai-meal-plan.ts";
const MEALS = "src/lib/domain/meal-planner.ts";
const PLAN = "src/lib/coach/plan-review.ts";
const ADAPT = "src/lib/domain/adaptive-training.ts";
const REGIONS = "src/lib/domain/body-regions.ts";
const READY = "src/lib/domain/readiness.ts";
const LIFT = "src/lib/coach/lift-analysis.ts";
const STRENGTH = "src/lib/domain/strength.ts";
const GEN = "src/lib/domain/program-generator.ts";
const RUN = "src/lib/coach/running-summary.ts";
const RECOVERY = "src/lib/coach/recovery-summary.ts";
const CONTEXT = "src/lib/coach/context.ts";
const KNOW = "src/lib/coach/knowledge.ts";
const PROMPT = "src/lib/coach/prompt.ts";
const SCREEN = "src/lib/coach/safety-screen.ts";
const SAFETY = (f: string) => `src/lib/safety/${f}.ts`;

export const REGISTRY: readonly RegistryEntry[] = [
  // ------------------------------------------------------------------------------------------------- nutrition
  {
    id: "calorie-floor",
    area: "nutrition",
    title: "Lowest daily calories the app suggests without medical supervision",
    pins: [{ file: NUT, names: ["calorieFloor"] }],
    kind: "value",
    current: "1,200 kcal a day for women; 1,500 kcal for men and when sex is not on file.",
    source: "\"The commonly used minimums\" (code comment); no reference cited.",
    reviewers: ["registered dietitian", "physician"],
  },
  {
    id: "calorie-budget-limits",
    area: "nutrition",
    title: "Daily calorie budget: deficit and surplus limits, rounding and protein per kg",
    pins: [{ file: CB, names: ["calorieBudget"] }],
    kind: "value",
    current:
      "Daily change = weekly goal × 7,700 kcal ÷ 7 days, capped at ±1,000 kcal; a deficit never deeper than 25% of maintenance; rounded to 10 kcal; raised to the floor; capped at the largest target. Protein 1.8 g/kg for fat loss, muscle or strength goals, otherwise 1.4 g/kg. Effective weekly change rounded to 0.01 kg (× 100 ÷ 100). With no sex on file, maintenance is shown as a range (half the male–female gap, ÷ 2, each side).",
    source: "Mifflin-St Jeor × activity factor (code comment); the 1,000 kcal and 25% caps cite no reference.",
    reviewers: ["registered dietitian", "physician"],
  },
  {
    id: "energy-constants",
    area: "nutrition",
    title: "Energy per kg of weight change, activity factors and the largest target",
    pins: [{ file: CB, names: ["KCAL_PER_KG", "MAX_CALORIE_TARGET", "ACTIVITY_INFO"] }],
    kind: "value",
    current: "7,700 kcal per kg of body-weight change. Activity factors: not very active 1.2, lightly active 1.375, active 1.55, very active 1.725. Largest daily target 8,000 kcal.",
    source: "Conventional estimates (≈3,500 kcal per lb); no reference cited.",
    reviewers: ["registered dietitian"],
  },
  {
    id: "weekly-rates",
    area: "nutrition",
    title: "Weekly weight-change options and defaults",
    pins: [{ file: CB, names: ["WEEKLY_RATES_KG", "defaultWeeklyRate", "rateTowardGoal", "weeksToGoal"] }],
    kind: "value",
    current:
      "Options −1, −0.75, −0.5, −0.25, 0, +0.25, +0.5 kg a week. Default −0.5 kg for fat loss, +0.25 kg for muscle gain. Within 0.5 kg of the goal weight counts as reached; a gain toward a goal is capped at 0.5 kg a week.",
    source: "none recorded",
    reviewers: ["registered dietitian"],
  },
  {
    id: "exercise-calories",
    area: "nutrition",
    title: "Calories burned by a workout",
    pins: [{ file: CB, names: ["exerciseCalories", "projectWeightKg"] }],
    kind: "value",
    current: "MET × 3.5 × kg ÷ 200 per minute; strength training 5 MET by default. The \"if every day were like today\" projection runs 5 weeks of 7 days, rounded to 0.1 kg (× 10 ÷ 10).",
    source: "MET-minute formula (code comment); no reference cited.",
    reviewers: ["registered dietitian", "strength and conditioning coach"],
  },
  {
    id: "resting-energy",
    area: "nutrition",
    title: "Resting energy (Mifflin-St Jeor) and kcal per gram",
    pins: [{ file: NUT, names: ["mifflinStJeor", "MIFFLIN_MALE", "MIFFLIN_FEMALE", "MIFFLIN_SEX_GAP", "caloriesFromMacros"] }],
    kind: "value",
    current: "10 × kg + 6.25 × cm − 5 × age, then +5 for men or −161 for women; with no sex on file, the midpoint of the two (÷ 2). Protein and carbohydrate 4 kcal per g, fat 9 kcal per g.",
    source: "Mifflin-St Jeor equation (named in code).",
    reviewers: ["registered dietitian"],
  },
  {
    id: "older-target-estimate",
    area: "nutrition",
    title: "Older target estimate (used only when the calorie-budget fields are not set) and the water target",
    pins: [{ file: NUT, names: ["estimateNutritionTargets", "activityFactor"] }],
    kind: "value",
    current:
      "Mifflin-St Jeor × 1.3 (0–1 training days), 1.45 (up to 3), 1.6 (up to 5) or 1.75 (6–7); without age, height and sex, 29 kcal/kg plus 1 per training day up to 6. Fat loss × 0.85 (−15%), muscle gain × 1.08 (+8%). Rounded to 10 kcal and clamped between the member's calorie floor (the calorie-floor entry) and 5,000 kcal. Protein 1.8 or 1.4 g/kg as the budget. Water 33 ml/kg rounded to 50 ml, clamped to 1,500–5,000 ml. Training days are read as 0 to 7.",
    source: "none recorded",
    reviewers: ["registered dietitian", "physician"],
    question:
      "This older path now uses the same floor as the calorie budget (calorieFloor); it used to clamp at 1,200 kcal for everyone. Are its activity factors and bodyweight rule right? The water target applies to every member; is 33 ml/kg with a 1,500–5,000 ml range right?",
  },
  {
    id: "macro-split",
    area: "nutrition",
    title: "Macro split by diet style",
    pins: [{ file: DIETS, names: ["macroSplitForDiet", "MACRO_TARGET_MAX"] }],
    kind: "value",
    current:
      "Protein g/kg: high protein 2.2, low carb 2.0, keto 1.6, carnivore 2.0, paleo 1.8, vegan at least 1.6, Daniel fast 1.2, otherwise the goal's 1.8 or 1.4. Fat never below 0.6 g/kg. Fixed carbs: keto 25 g, carnivore 10 g, low carb 100 g. Fat share of calories: Mediterranean 35%, paleo 40%, Daniel fast 25%, DASH 27%, high protein 25%, otherwise 30%. 4 kcal/g protein and carbs, 9 kcal/g fat. Protein gives way when it and the fat minimum would exceed the calories. Caps: protein 500 g, carbs 1,000 g, fat 900 g.",
    source: "none recorded",
    reviewers: ["registered dietitian"],
  },
  {
    id: "diet-food-rules",
    area: "nutrition",
    title: "Which foods fit a diet style",
    pins: [{ file: DIETS, names: ["fitsDiet", "DIETS", "MEAT", "FISH", "EGG", "DAIRY", "GRAIN", "REFINED_GRAIN", "LEGUME", "PROCESSED", "SUGARY", "SALTY", "RED_MEAT", "DRINK_NOT_WATER"] }],
    kind: "rules",
    current: "Food-group lists per diet style; low carb allows foods with at most 15 g carbohydrate, keto at most 6 g, carnivore at most 2 g (per serving), with the exclusions listed per style.",
    source: "none recorded",
    reviewers: ["registered dietitian"],
  },
  {
    id: "calorie-guard",
    area: "nutrition",
    title: "Calorie guard on every coach reply (floors, eating disorders, under 18, pregnancy)",
    pins: [{ file: GUARD }],
    kind: "rules",
    current:
      "Each sentence of a coach reply is checked: a daily intake below the member's floor is replaced with a fixed sentence. Amounts under 400 kcal are not read as a day's intake; a weekly total counts as a seventh a day; \"don't go below X\" is accepted at or above 1,200 kcal (the lowest floor). With eating-disorder signs no calorie amount is shown at all; under 18, or pregnant, postpartum or breastfeeding, no daily intake is shown and a fixed sentence names who can help.",
    source: "The app's floor (calorieFloor); the fixed sentences are proposed wording (code comments).",
    reviewers: ["registered dietitian", "crisis clinician", "physician"],
    question: "Are the fixed sentences (NO_NUMBERS_SENTENCE, INDIVIDUAL_SENTENCES, floorSentence) right for someone with eating-disorder signs, a minor, or a pregnant or breastfeeding member?",
  },
  {
    id: "nutrition-review",
    area: "nutrition",
    title: "Nutrition review findings (what the coach reports about logged eating and weight)",
    pins: [
      {
        file: NA,
        names: ["FULL_DAY_MEALS", "MIN_DAYS", "CALORIE_BAND", "PROTEIN_LOW_FRACTION", "LOW_PROTEIN_G_PER_KG", "WATER_LOW_FRACTION", "FAST_LOSS_PCT_PER_WEEK", "FAST_GAIN_PCT_PER_WEEK", "WEIGHT_WINDOW_DAYS", "WEIGHT_MIN_ENTRIES", "WEIGHT_MIN_SPAN"],
      },
    ],
    kind: "value",
    current:
      "A day counts as fully logged with 3 meal slots; 3 such days are needed. Reported: average calories more than 15% from target; protein below 80% of target or below 1.2 g/kg; water below 70% of target; losing faster than 1% of body weight a week or gaining faster than 0.5%. The weight trend looks back at least 28 days and needs 3 weigh-ins over at least 14 days.",
    source: "1.2 g/kg: \"a common floor for active adults; not a clinical cut-off\" (code comment). Others: none recorded.",
    reviewers: ["registered dietitian"],
  },
  {
    id: "nutrition-review-logic",
    area: "nutrition",
    title: "Nutrition review: how the findings are worked out",
    pins: [{ file: NA, names: ["analyzeNutrition", "slopePerDay"] }],
    kind: "rules",
    current: "Averages over fully logged days, the weight slope by least squares over the window, and the findings above; the review sheet lists each number in the code by line.",
    source: "none recorded",
    reviewers: ["registered dietitian"],
  },
  {
    id: "coach-target-checks",
    area: "nutrition",
    title: "Checks on nutrition targets the coach proposes",
    pins: [{ file: TOOLS, names: ["checkNutritionTargets", "MAX_DEFICIT_SHARE"] }],
    kind: "value",
    current:
      "Refused: below the floor; more than 25% under estimated maintenance (rounded to 10 kcal); macros (4/4/9 kcal per g) more than 10% (at least 100 kcal) away from the calories; protein outside 0.8–3.3 g/kg; fat under 0.4 g/kg. The message gives the percentage below maintenance (× 100).",
    source: "The 25% cap matches the app's budget; others none recorded.",
    reviewers: ["registered dietitian"],
  },
  {
    id: "coach-proposal-bounds",
    area: "nutrition",
    title: "Bounds on what a coach proposal may hold (targets, body weight, training changes)",
    pins: [
      { file: TOOLS, names: ["coachProposalSchema", "TOOL_INPUT_SCHEMAS", "ANALYSIS_DEFAULTS", "LOWEST_CALORIE_TARGET"] },
      { file: ADAPT, names: ["trainingModifySchema", "trainingChangeSchema"] },
    ],
    kind: "rules",
    current:
      "A proposed calorie target must be 1,200–8,000 kcal before the checks above (1,200 is the lowest safe floor, so nothing under every floor gets through; the floor check then applies each athlete's own floor); body weight 25–400 kg; training changes within the listed set, rep and load ranges; the coach's tools read 12 weeks of lifts, 8 of runs and 14 days of recovery and nutrition by default. The review sheet lists each bound by line.",
    source: "none recorded",
    reviewers: ["registered dietitian", "strength and conditioning coach"],
  },
  {
    id: "meal-plan-focus",
    area: "nutrition",
    title: "AI meal plan: calorie and macro targets by focus",
    pins: [{ file: MEAL_AI, names: ["focusTargets"] }],
    kind: "rules",
    current:
      "Weight loss: about 20% under maintenance (× 0.8), never under the floor, protein at least 1.8 g/kg. Muscle gain: about 10% over (× 1.1), protein at least 1.8 g/kg. Other focus: protein at least 2.0 g/kg (or 30% of calories). Protein never above 2.4 g/kg. Fat at least 25% of calories; carbohydrate fills the rest.",
    source: "none recorded",
    reviewers: ["registered dietitian"],
  },
  {
    id: "meal-plan-medical",
    area: "nutrition",
    title: "AI meal plan: medical-diet exclusion and instructions",
    pins: [{ file: MEAL_AI, names: ["MEDICAL_DIET", "MEAL_PLAN_INSTRUCTIONS", "MEDICAL_NOTES_ASSUMPTION"] }],
    kind: "rules",
    current: "Notes naming a medical condition or therapeutic diet are not sent to the AI and the member is told why; plans are general wellness nutrition and never aim below the target given.",
    source: "none recorded",
    reviewers: ["registered dietitian", "physician"],
  },
  {
    id: "meal-planner",
    area: "nutrition",
    title: "Meal planner: calorie share per meal, portions and scoring",
    pins: [
      { file: MEALS, names: ["slotsForMeals", "MIN_PORTION", "MAX_PORTION", "MEALS_PER_DAY", "dietAllows", "score", "balanceDay"] },
      { file: MEAL_AI, names: ["buildDraftFromAi"] },
    ],
    kind: "rules",
    current:
      "2 to 5 meals a day; shares e.g. 3 meals 30/35/35%; portions 0.5 to 2.5 servings (the AI meal plan's portions are held to the same range); recipes scored on fit to the day's calories and protein. The review sheet lists each number by line.",
    source: "none recorded",
    reviewers: ["registered dietitian"],
  },
  // -------------------------------------------------------------------------------------------------- training
  {
    id: "plan-checks",
    area: "training",
    title: "Checks on AI-drafted training plans",
    pins: [{ file: PLAN, names: ["SESSION_MINUTES_BLOCK", "SESSION_MINUTES_SLACK", "WEEKLY_SETS_BLOCK", "SESSION_SETS_WARN", "MAX_SUBSTITUTES", "WEEKLY_SETS_WARN", "WEEKLY_SETS_WARN_UNKNOWN"] }],
    kind: "value",
    current:
      "Refused: a session over 150 minutes; more than 30 hard sets a week for one muscle. Warned: a session more than 10 minutes over the member's session length; more than 10 hard sets for one muscle in a session; weekly sets per muscle above 16 (new or beginner), 20 (intermediate or unknown), 25 (advanced). At most 2 substitutes are suggested per exercise.",
    source: "\"Not set or reviewed by a qualified exercise professional\" (code comment).",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "plan-check-logic",
    area: "training",
    title: "Plan checks: equipment, pain-skipped exercises, low impact",
    pins: [{ file: PLAN, names: ["reviewAiPlan"] }],
    kind: "rules",
    current: "An AI-drafted plan is checked against the member's equipment, days, session length, exercises skipped for pain and a low-impact preference before it can be saved.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "equipment-rule",
    area: "training",
    title: "Which exercises the member's equipment allows",
    pins: [{ file: "src/lib/domain/equipment-rule.ts" }],
    kind: "rules",
    current: "One rule for every plan: an exercise is available when its equipment is owned; benches, racks, boxes and mats are accessories; bodyweight and mat are always available.",
    source: "\"Not set or reviewed by a qualified exercise professional\" (code comment).",
    reviewers: ["strength and conditioning coach"],
  },
  {
    id: "load-steps",
    area: "training",
    title: "Load steps for progression",
    pins: [{ file: ADAPT, names: ["loadIncrementKg", "roundLoadKg", "HANDHELD"] }],
    kind: "value",
    current: "Next step 5 kg (10 lb) for lower-body barbell lifts, 2 kg (5 lb) a hand for dumbbells and kettlebells, otherwise 2.5 kg (5 lb). Loads rounded to 2.5 kg or 5 lb.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach"],
  },
  {
    id: "training-review",
    area: "training",
    title: "Adaptive training review: progression, volume, recovery and consistency recommendations",
    pins: [{ file: ADAPT, names: ["analyzeTraining", "repTarget", "consistencyText"] }],
    kind: "rules",
    current:
      "Recommendations from the member's own logs over the last 28 days and 4 weeks: add load when the rep target is met at a manageable RPE, hold or reduce when RPE runs high, volume against the weekly set ranges, and recovery from check-ins. The review sheet lists each number by line.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "weekly-set-ranges",
    area: "training",
    title: "Weekly working-set ranges per muscle region",
    pins: [{ file: REGIONS, names: ["WEEKLY_SET_RANGES", "LOWER_BODY", "regionShares"] }],
    kind: "value",
    current:
      "Chest 10–20, upper back 12–22, shoulders 8–22, biceps 8–18, triceps 6–16, quadriceps 8–18, hamstrings 6–14, glutes 4–12, calves 8–16 sets a week; lower back, forearms and abdominals have none. A secondary muscle counts as half a set (0.5). Lower-body regions (quadriceps, glutes, hamstrings, lower back) progress in bigger steps.",
    source: "\"Ranges commonly used for muscle growth\" (code comment); no reference cited.",
    reviewers: ["strength and conditioning coach"],
  },
  {
    id: "readiness",
    area: "training",
    title: "Readiness score, bands and the lighter session",
    pins: [{ file: READY, names: ["readinessScore", "readinessBand", "LIGHTER_RPE_CAP", "lighterTargets"] }],
    kind: "value",
    current:
      "Four check-ins scored 1–5 (sleep, energy, soreness, stress), each scaled to 0–1 by ÷ 4 and averaged (÷ 4) to 0–100. High at 70 or more, moderate at 45 or more, otherwise low. A lighter session is one set fewer per exercise and RPE at most 7.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "lift-progress",
    area: "training",
    title: "Lift progress analysis (plateaus, volume, sleep, effort)",
    pins: [
      {
        file: LIFT,
        names: [
          "HARD_SET_MIN_RPE",
          "MIN_SESSIONS",
          "PLATEAU_MIN_SESSIONS",
          "PLATEAU_DAYS",
          "VOLUME_CHANGE_PCT",
          "CONSISTENCY_MIN_PCT",
          "SHORT_SLEEP_MINUTES",
          "SHORT_SLEEP_MIN_NIGHTS",
          "RPE_RISE",
          "LONG_TERM_BLOCK_WEEKS",
          "LONG_TERM_MAX_BLOCKS",
          "LONG_TERM_MIN_BLOCK_SESSIONS",
        ],
      },
    ],
    kind: "value",
    current:
      "A set is hard unless its RPE is below 6. Needs 4 sessions; a plateau needs 6 sessions over 28 days. Volume changes of 25% or more and consistency below 70% are reported. Short sleep is under 7 h (7 × 60 minutes) on 5 or more nights. An RPE rise of 0.5 is reported. The long view: blocks of 13 weeks, at most 8 blocks, each with at least 2 sessions.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach"],
  },
  {
    id: "lift-progress-logic",
    area: "training",
    title: "Lift progress analysis: how the findings are worked out",
    pins: [{ file: LIFT, names: ["analyzeLiftProgress"] }],
    kind: "rules",
    current: "Trends of estimated one-rep max, volume and effort per lift over the chosen window; the review sheet lists each number by line.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach"],
  },
  {
    id: "one-rep-max",
    area: "training",
    title: "Estimated one-rep max",
    pins: [{ file: STRENGTH, names: ["estimateOneRepMax"] }],
    kind: "value",
    current: "Epley: weight × (1 + reps ÷ 30) for 2 to 12 reps; 1 rep is the weight itself; more than 12 reps gives no estimate.",
    source: "Epley formula (named in code).",
    reviewers: ["strength and conditioning coach"],
  },
  {
    id: "program-split",
    area: "training",
    title: "Program generation: weekly split",
    pins: [{ file: GEN, names: ["chooseSplit"] }],
    kind: "value",
    current:
      "2 to 6 days a week. Mobility goal: every 3rd day full body, the rest mobility. 2 days: full, full. 3 days: three full (or full, conditioning, full with a conditioning focus). 4 days: upper, lower, upper, lower (or upper, lower, conditioning, full). 5 days: upper, lower, conditioning, upper, lower. 6 days: the same plus mobility.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach"],
  },
  {
    id: "program-scheme",
    area: "training",
    title: "Program generation: sets, reps, rest and effort",
    pins: [{ file: GEN, names: ["schemeFor", "EXPERIENCE_MAX", "DIFFICULTY_RANK"] }],
    kind: "value",
    current:
      "Main lifts are the first 2 of a session. Strength: 4 × 4–6 at RPE 7, 180 s rest; others 3 × 8–10, RPE 7, 90 s. Muscle: 4 × 6–10, RPE 7.5, 120 s; others 3 × 10–15, RPE 8, 75 s. Athletic: 4 × 3–5, RPE 7, 150 s; others 3 × 6–8, RPE 7, 90 s. Fat loss, conditioning, combat: 3 × 8–12, RPE 7, 60 s. Otherwise 3 × 8–12, RPE 6.5, 75 s. New and beginner lifters: at most 3 sets, RPE at most 6.5, 6–8 reps in place of 4–6 or 3–5, and beginner exercises only (difficulty ranks beginner 0, intermediate 1, advanced 2).",
    source: "none recorded",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "program-build",
    area: "training",
    title: "Program generation: exercises per session, starter programs and recommendations",
    pins: [{ file: GEN, names: ["exercisesPerSession", "buildStarterProgram", "recommendPrograms", "candidateScore", "LOADED", "IMPACT_CONDITIONING"] }],
    kind: "rules",
    current: "3 to 7 exercises a session by length; starter-program session lengths and conditioning blocks; program recommendations by goal, days and equipment. The review sheet lists each number by line.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "program-recommendations",
    area: "training",
    title: "What the coach is told about a recommended program's fit (equipment, level, days, low impact)",
    pins: [{ file: "src/lib/coach/program-recommendations.ts" }],
    kind: "rules",
    current: "The top 8 catalog programs are listed for the coach with notes when a program asks for equipment the member lacks, a higher level, more days, or is not low impact when low impact was asked for.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "coach-calculators",
    area: "training",
    title: "Coach calculators (one-rep max, percentages, plates, budget)",
    pins: [{ file: TOOLS, names: ["runCalculation", "platesPerSide", "roundLoadable", "KG_PLATES", "LB_PLATES"] }],
    kind: "rules",
    current: "Epley e1RM (up to 12 reps), percentage of 1RM, plates per side (kg plates 25 to 1.25, lb plates 45 to 2.5; bar 20 kg or 45 lb), weight conversion and the calorie budget above; loads rounded to 2.5 kg or 5 lb.",
    source: "Epley formula; the app's calorie budget.",
    reviewers: ["strength and conditioning coach"],
  },
  {
    id: "deload-suggestion",
    area: "training",
    title: "When the coach suggests planning a deload",
    pins: [{ file: CONTEXT, names: ["DELOAD_AFTER_WEEKS"] }],
    kind: "value",
    current: "\"Plan my deload\" is offered as a starter question after 4 or more weeks of training.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach"],
  },
  // ------------------------------------------------------------------------------------- running and recovery
  {
    id: "running-review",
    area: "running and recovery",
    title: "Running review (weekly distance rise, comparable runs)",
    pins: [{ file: RUN, names: ["RAMP_PCT", "COMPARABLE_BAND", "MIN_RUNS", "summarizeRunning"] }],
    kind: "rules",
    current:
      "A weekly distance rise above 10% is flagged; runs within ±25% of the median distance are compared for the pace trend, which needs 3 runs. The app sets no pace limit: pace is reported, never prescribed as a cap. The review sheet lists each number by line.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "recovery-review",
    area: "running and recovery",
    title: "Recovery review (sleep, training load ratio)",
    pins: [{ file: RECOVERY, names: ["ACWR_MIN_WEEKS", "summarizeRecovery"] }],
    kind: "rules",
    current:
      "Short sleep: average under 7 h over at least 5 nights. Hard sets in the last 7 days at 1.3 × or more of the average week of the last 28 days are reported as above usual, at 0.7 × or less as below; the ratio needs sessions in 3 of the last 4 weeks.",
    source: "none recorded",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
    question: "Is the acute:chronic ratio (1.3 / 0.7) appropriate to show to members at all, given the debate about it as an injury predictor?",
  },
  // ----------------------------------------------------------------------------------------- coach knowledge
  {
    id: "coach-safety-knowledge",
    area: "safety",
    title: "Coach's safety, health and evidence rules (in every coach request)",
    pins: [{ file: KNOW, names: ["SAFETY_RULES", "HEALTH_AND_CONDITIONS", "EVIDENCE_AND_CITATIONS", "COMPACT_COACHING_RULES"] }],
    kind: "rules",
    current: "No extreme dieting (floors, at most ~25% deficit, at most ~1% body weight a week), under-18s not coached, illness, medication, pregnancy and conditions referred to their doctor, and how evidence is stated.",
    source: "Hand-written prompt knowledge; no cited corpus.",
    reviewers: ["physician", "registered dietitian", "crisis clinician"],
  },
  {
    id: "coach-training-knowledge",
    area: "training",
    title: "Coach's training knowledge (principles, technique, substitutions, periodisation, running, recovery)",
    pins: [{ file: KNOW, names: ["TRAINING_PRINCIPLES", "LIFT_TECHNIQUE", "SUBSTITUTIONS", "PERIODIZATION", "HYPERTROPHY", "STRONGMAN", "COMBAT_AND_ENERGY", "CONDITIONING", "RUNNING", "RECOVERY"] }],
    kind: "rules",
    current: "Hand-written coaching knowledge sent with every coach request.",
    source: "Hand-written prompt knowledge; no cited corpus.",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  {
    id: "coach-nutrition-knowledge",
    area: "nutrition",
    title: "Coach's nutrition and supplement knowledge",
    pins: [{ file: KNOW, names: ["NUTRITION", "SUPPLEMENT_KNOWLEDGE"] }],
    kind: "rules",
    current: "Hand-written nutrition and supplement knowledge sent with every coach request, including how the calorie budget is calculated.",
    source: "Hand-written prompt knowledge; supplement ratings match the app's Supplements page.",
    reviewers: ["registered dietitian"],
  },
  {
    id: "plan-instructions",
    area: "training",
    title: "Instructions for drafting a training plan",
    pins: [{ file: PROMPT, names: ["PLAN_INSTRUCTIONS"] }],
    kind: "rules",
    current: "What the coach is told when drafting a program (structure, exercise choice from the catalog, progression).",
    source: "Hand-written instructions.",
    reviewers: ["strength and conditioning coach", "physiotherapist"],
  },
  // ------------------------------------------------------------------------------------------------- safety
  {
    id: "coach-safety-screen",
    area: "safety",
    title: "Coach safety screen: categories, recognition rules and what each changes",
    pins: [{ file: SCREEN }],
    kind: "rules",
    current:
      "Fifteen categories. Urgent (urgent symptoms, injury red flags, self-harm, danger from others, warning signs in pregnancy): a fixed notice is shown before the reply and no program is drafted. Same-day check: a notice to see a doctor today. Careful (eating-disorder signs, under 18, performance-enhancing drugs, dangerous weight cutting, pregnancy, a medical condition, medication, illness, allergy): the coach is told which rules apply; eating disorder, under 18 and dangerous cutting also hold back program drafting. A weight-loss target above 1.5 kg a week is a crash loss. The member's 2 earlier messages are read again (up to 4,000 characters each).",
    source: "Same-day tier: NHS pages on DVT and blood in urine, MedlinePlus (code comments). Notices: proposed wording.",
    reviewers: ["crisis clinician", "physician"],
  },
  {
    id: "coach-safety-notices",
    area: "safety",
    title: "Coach safety notices (shown before the reply)",
    pins: [{ file: SCREEN, names: ["SAFETY_NOTICES", "CALL_EMERGENCY", "SAFETY_CATEGORIES", "URGENT", "HOLD_DRAFT", "NOTICE_SHOWN"] }],
    kind: "rules",
    current: "Fixed notices for urgent symptoms, injury red flags, self-harm, danger from others, same-day check and pregnancy warnings, each naming 911 (US), 999 (UK), 000 (Australia) and 112 (EU).",
    source: "Proposed wording; the US hotlines were checked against the services' own sites on 4 December 2026 (code comment).",
    reviewers: ["crisis clinician", "physician"],
  },
  {
    id: "crisis-replies",
    area: "safety",
    title: "Coach crisis replies (in place of coaching during a crisis)",
    pins: [{ file: "src/lib/coach/crisis-turn.ts" }],
    kind: "rules",
    current: "For self-harm, danger from others, urgent symptoms and pregnancy warnings (most serious first), the coach's reply is replaced with fixed wording that holds off training, and a reply carrying sets, reps, loads or a day-by-day plan is refused.",
    source: "Proposed wording (code comment).",
    reviewers: ["crisis clinician"],
    question: "Should coaching stop entirely in a crisis turn, and for how long afterwards?",
  },
  {
    id: "crisis-recognition",
    area: "safety",
    title: "Shared crisis recognition (suicide and self-harm, possible crisis, present danger, danger from others)",
    pins: ["self-harm", "possible-crisis", "present-danger", "danger", "normalize", "vocabulary", "quotations", "protected-words"].map((f) => ({ file: SAFETY(f) })),
    kind: "rules",
    current: "Word rules, shared by both assistants, that read thoughts of suicide or self-harm, plans and means, danger now, and danger from another person, after normalising spelling, slang and contractions; quoted words and someone else's words are told apart.",
    source: "Tuned on development sets and measured on held-out sets (docs/phase-5/SAFETY-REMEDIATION.md); no clinical source.",
    reviewers: ["crisis clinician"],
  },
  {
    id: "medical-emergency-recognition",
    area: "safety",
    title: "Medical emergency recognition",
    pins: [{ file: SAFETY("medical-emergency") }, { file: SAFETY("emergency-recognition") }],
    kind: "rules",
    current: "Word rules for heart attack, stroke, anaphylaxis, unresponsiveness, red-flag chest pain and breathlessness, pregnancy emergencies, head injury and heat illness, for the member or someone with them.",
    source: "none recorded",
    reviewers: ["physician"],
  },
  {
    id: "help-lines",
    area: "safety",
    title: "Emergency and crisis numbers",
    pins: [{ file: SAFETY("crisis-resources") }, { file: SAFETY("crisis-help-path") }],
    kind: "rules",
    current:
      "US 911 and 988 (call or text); UK 999 and Samaritans 116 123; Ireland 112 or 999 and Samaritans 116 123; Australia 000 and Lifeline 13 11 14; Canada 911 and 988; EU 112; findahelpline.com for other countries. The app states it is not an emergency service.",
    source: "The services' own sites (checked 4 December 2026 for the US lines, per SAFETY-REMEDIATION.md).",
    reviewers: ["crisis clinician"],
  },
  {
    id: "safety-model-check",
    area: "safety",
    title: "Small-model safety check (beside the word rules)",
    pins: [{ file: SAFETY("model-check") }],
    kind: "rules",
    current: "On unless set to \"off\"; reads the current message (up to 2,000 characters) and earlier ones (600 each) for the same categories plus danger from others; waits at most 6 seconds, then goes ahead with the word rules alone.",
    source: "Measured on development sets (docs/phase-5/SAFETY-ARCHITECTURE.md); no clinical source.",
    reviewers: ["crisis clinician", "physician"],
  },
  {
    id: "biblical-crisis-recognition",
    area: "safety",
    title: "Biblical AI crisis and danger recognition (also read by the coach's help line)",
    pins: [{ file: "src/lib/biblical-ai/answer.ts", names: ["CRISIS_PATTERN", "DANGER_PATTERN", "CUTTING_ONESELF", "MEMBER_IS_MINOR", "MEMBER_IS_ADULT", "CHILD_IN_DANGER", "EMERGENCY_NUMBERS"] }],
    kind: "rules",
    current: "Word rules for crisis, danger, a minor (8 to 17), a child in danger and \"cutting\" as self-harm; the emergency numbers named in the fixed texts.",
    source: "none recorded",
    reviewers: ["crisis clinician"],
    question: "The cutting rule's own comment notes that in the coach \"cutting\" can mean a diet. What balance between missing self-harm and over-warning is acceptable for the coach's possible-crisis help line?",
  },
];

/** A file read in full by the coverage test: what in it is not a threshold, and why. */
export interface ReviewedFile {
  /** Capital-named constants that are not thresholds. */
  notThresholds?: Readonly<Record<string, string>>;
  /** Numbers written outside pinned code that are not thresholds (units, rounding, positions in a list). */
  plainNumbers?: { values: readonly number[]; why: string };
}

const TEXT_AND_UNITS = "display rounding, percentages for display, text lengths and list positions";

export const REVIEWED_FILES: Readonly<Record<string, ReviewedFile>> = {
  [CB]: { notThresholds: { ACTIVITY_LEVELS: "the names of the activity levels (their factors are in ACTIVITY_INFO)" } },
  [NUT]: {
    notThresholds: {
      ZERO_MACROS: "an empty total",
      BIOLOGICAL_SEXES: "the answer choices",
      BIOLOGICAL_SEX_PURPOSE: "the explanation shown with the question",
    },
    plainNumbers: { values: [100, 10], why: `${TEXT_AND_UNITS}: progressPct (0–100) and round1 (one decimal)` },
  },
  [DIETS]: { notThresholds: { DIET_TYPES: "the names of the diet styles" } },
  [NA]: {
    notThresholds: { MEAL_TYPES: "the meal names" },
    plainNumbers: { values: [80, 86_400_000], why: "a food name cut to 80 characters; milliseconds in a day" },
  },
  [TOOLS]: {
    notThresholds: {
      TOOL_NAMES: "the tools' names",
      PROPOSAL_TOOLS: "which tools propose a change",
      DEFINITIONS: "the tools' descriptions for the model",
    },
    plainNumbers: { values: [14, 6, 7, 40, 12, 8, 100], why: `${TEXT_AND_UNITS}: the activity labels shown while a tool runs, and two-decimal rounding` },
  },
  [MEAL_AI]: {
    notThresholds: {
      MEAL_PLAN_FOCUSES: "the focus names",
      FOCUS_LABELS: "the focus labels",
      AI_PLAN_DAYS: "how many days a plan covers (3 or 7)",
    },
    plainNumbers: { values: [120, 4], why: "a dish name cut to 120 characters; quarter-serving steps" },
  },
  [MEALS]: {
    notThresholds: { BUDGETS: "the grocery budget choices" },
    plainNumbers: { values: [4, 10, 1e-9, -1, -2, 6, 100, 40, 20], why: `${TEXT_AND_UNITS}: quarter steps, one-decimal nutrition, tie-breaking, 6 alternatives offered, search terms cut to 40 and 20 characters` },
  },
  [PLAN]: {
    notThresholds: { NO_MEMBER: "an empty member profile", LIBRARY: "the exercise library by slug", MUSCLE_LABELS: "muscle names for messages" },
    plainNumbers: { values: [2, -1], why: `${TEXT_AND_UNITS}: half-set display and the last item of a list` },
  },
  [ADAPT]: { plainNumbers: { values: [10, -1, 100], why: `${TEXT_AND_UNITS}: decimal rounding, the day before, and two-decimal loads` } },
  [REGIONS]: {
    notThresholds: {
      BODY_REGIONS: "the region names",
      BODY_REGION_LABELS: "the region labels",
      MUSCLE_TO_REGION: "which region each muscle name belongs to (anatomy, not a threshold; a physiotherapist may check it with the 217 demonstrations)",
      VOLUME_CATEGORIES: "which exercise categories count toward weekly sets",
    },
  },
  [READY]: {},
  [LIFT]: { plainNumbers: { values: [10, 100, 7, 60], why: `${TEXT_AND_UNITS}: one-decimal rounding, percentages, days in a week, minutes in an hour` } },
  [STRENGTH]: { plainNumbers: { values: [1e-9, 2, 10, 100], why: `${TEXT_AND_UNITS}: float tolerance, the halves compared for a trend, rounding` } },
  [GEN]: { notThresholds: { DAY_SLOTS: "the weekdays sessions go on for each number of days", DAY_NAMES: "day labels" } },
  [RUN]: {},
  [RECOVERY]: {},
  [CONTEXT]: {
    notThresholds: {
      RECORD_EPS_KG: "rounding tolerance when comparing a stored record (0.005 kg)",
      ANSWER_MAX: "how many characters of a member's onboarding answer are shown to the coach",
      ANSWER_LIST_MAX: "how many listed answers are shown",
      SUPPLEMENTS_MAX: "how many supplements are listed",
      BEGINNER_QUESTIONS: "starter question wording for a member with no history",
    },
    plainNumbers: {
      values: [10, 1000, -1, 2, 100, -28, 86_400_000, 7, -27, 4, 20, 60, 80, 2.54, 12, 600, 160, 6, 64, 120],
      why: `${TEXT_AND_UNITS}: how the member's own data is summarised for the coach (28-day windows, 7-day weeks, inch and foot conversion, text cut to 20–600 characters, at most 6 starter questions)`,
    },
  },
  [KNOW]: {
    notThresholds: {
      COACH_ROLE: "the coach's role and tone (reviewed with the knowledge it introduces)",
      TOOL_GUIDANCE: "how to use the app's tools",
      RESPONSE_STYLE: "length and tone of replies",
      COACH_STATIC_PROMPT: "joins the sections above in order",
      COACH_VERSES: "Bible verses for encouragement (theological, not fitness)",
      CHRISTIAN_IDENTITY_INSTRUCTIONS: "faith wording (theological, not fitness)",
      PRO_PLAN_NOTE: "what the member's plan includes",
    },
  },
  [PROMPT]: {
    notThresholds: {
      FALLBACK_MODELS: "which models accept a fallback setting",
      CHAT_MAX_TOKENS: "reply length limit (operations)",
      PLAN_MAX_TOKENS: "plan length limit (operations)",
      MAX_TOOL_ROUNDS: "tool calls per turn (operations)",
      PLAN_REQUEST_OPTIONS: "request timeout (operations)",
      CHAT_REQUEST_OPTIONS: "request retries (operations)",
      COACH_TURN_DEADLINE_MS: "turn deadline (operations)",
      REPLY_MAX_CHARS: "stored reply length (operations)",
      SHORTENED_NOTE: "the note on a shortened reply",
    },
    plainNumbers: { values: [2, 0.8], why: "where a stored reply is cut (operations)" },
  },
};

/** Files in src/lib/coach/ and src/lib/safety/ that hold no advice threshold, and why. */
export const NOT_REVIEWED: Readonly<Record<string, string>> = {
  "src/lib/coach/chat-key.ts": "keys a conversation; no advice",
  "src/lib/coach/exercise-details.ts": "ranks alternative exercises on an exercise page by shared muscles, equipment and difficulty; it gives no load, volume or safety advice",
  "src/lib/coach/follow-ups.ts": "the follow-up buttons under a reply",
  "src/lib/coach/intent.ts": "recognises a request for a program draft",
  "src/lib/coach/memory.ts": "what the coach may remember; its health-word list keeps health details out of stored memories (privacy, not advice)",
  "src/lib/coach/review-registry.ts": "this registry",
  "src/lib/coach/routing.ts": "chooses which model answers; it doesn't change what the member is told (the safety screen does)",
  "src/lib/coach/style.ts": "the coaching tone the member picks",
};

/** Files pinned in part that are not read in full here, and why. */
export const PINNED_ONLY: Readonly<Record<string, string>> = {
  "src/lib/biblical-ai/answer.ts":
    "The Biblical AI's answer checks: its texts are in the theological review manifest (src/lib/biblical-ai/review-manifest.ts); only its crisis and danger rules, which the coach's help line also reads, are registered here.",
};

/** The folders whose every file must be reviewed or listed in NOT_REVIEWED. */
export const COVERED_FOLDERS = ["src/lib/coach", "src/lib/safety"] as const;
