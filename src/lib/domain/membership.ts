import { mealPhotoCopy } from "./meal-photo-copy";
import { getPlans, yearlySavingsPercent, type Feature } from "./plans";

/**
 * What the membership screen compares. Each Pro row names the feature key the server enforces, so a test can
 * check the screen never promises a Free member something the server refuses, or hides something Free includes.
 */
export interface ComparisonRow {
  label: string;
  /** What Free includes: true, false, or a short limit ("5", "View"). */
  free: boolean | string;
  /** What Pro All Access includes. */
  pro: true | string;
  /** The feature key that gates the Pro part (absent when both plans include it in full). */
  feature?: Feature;
}

export interface ComparisonSection {
  title: string;
  rows: ComparisonRow[];
}

/**
 * Which AI assistants a member can actually use here, decided on the server from the same switches that gate the AI
 * requests themselves (report 16, E-13a and NEW-NAV). While both are off, nothing a member sees may promise or link to
 * them: the membership rows, plan highlights, onboarding text and navigation all follow this. Turning the switches on
 * brings the original wording back with no screen edited.
 */
export interface AiRelease {
  /**
   * The AI Coach and every AI feature that runs under its kill switch and live-AI rule: AI programs, meal plans,
   * nutrition-label reading, AI food explanations and the older Bible study helper (/faith/ask).
   */
  coach: boolean;
  /** Narrow Gate Biblical AI (its own `biblical_ai` flag, on top of the same kill switch and live-AI rule). */
  biblical: boolean;
  /**
   * Released only through the founder's own approved live test (migration 134), not to members: the coach and Biblical
   * AI are open to this account while the public switches stay off. Every other AI feature stays closed for it.
   */
  founderOnly?: boolean;
}

/** Nothing released: the safe default for any caller that has not read the switches. */
export const AI_OFF: AiRelease = Object.freeze({ coach: false, biblical: false });

/**
 * The decision, from what the server read (pure, unit-tested):
 * - `killSwitch`: the `ai_coach` flag (isFlagEnabled, fail-closed when flags can't be read). Every AI request checks it.
 * - `liveOpen`: the founder-only live-AI rule (liveAiAllowed in src/server/services/ai-live-testers.ts): true when no
 *   real provider is involved (demo script, local test stand-in), when `ai_coach_public` is on, or, for a member, when
 *   the account is on the live AI tester list. Signed out, the tester list does not apply.
 * - `biblicalFlag`: the strict `biblical_ai` flag (biblicalAiFlagOn).
 * - `founderTest`: this account is the founder with an approved, unspent live test (founderRoute, migration 134). It
 *   opens the coach and Biblical AI for this account only, without `ai_coach_public` or `biblical_ai`; the kill switch
 *   still applies.
 * Biblical AI requests pass the same kill switch and live-AI rule as the coach, so it is released only when both are.
 */
export function aiReleaseFrom({ killSwitch, liveOpen, biblicalFlag, founderTest = false }: { killSwitch: boolean; liveOpen: boolean; biblicalFlag: boolean; founderTest?: boolean }): AiRelease {
  const released = killSwitch && liveOpen;
  if (!released && killSwitch && founderTest) return { coach: true, biblical: true, founderOnly: true };
  return { coach: released, biblical: released && biblicalFlag };
}

/** Which AI assistants a member can use on their own screens right now (memberAiAvailability in src/server/ai-release.ts). */
export interface AiAvailability {
  /** The AI Coach (/coach and its usage and memory pages). */
  coach: boolean;
  /** Narrow Gate Biblical AI (/faith/biblical-ai and its pages). */
  biblical: boolean;
  /** The older Bible study helper (/faith/ask). */
  bibleHelper: boolean;
}

/**
 * An assistant is available to members only when its requests could be answered: it is released (aiReleaseFrom: the
 * kill switch and the live-AI rule, plus the `biblical_ai` flag for Biblical AI) and the server has an AI provider
 * (`configured`: isAiConfigured, true in the demo, whose answers are simulated). The older Bible study helper also
 * refuses every question in the demo (answerBible in src/server/services/bible-ai.ts), so it is unavailable there, and
 * founder live testing doesn't cover it (`founderOnly`).
 * Unavailable, an AI screen shows aiNotOpenText for every plan and no offer of Pro (pure, unit-tested).
 */
export function aiAvailabilityFrom({ release, configured, demo }: { release: AiRelease; configured: boolean; demo: boolean }): AiAvailability {
  const coach = release.coach && configured;
  return { coach, biblical: release.biblical && configured, bibleHelper: coach && !demo && !release.founderOnly };
}

/** Features whose rows describe generative AI: hidden while AI is not released. */
const AI_FEATURES: ReadonlySet<Feature> = new Set<Feature>(["ai_coach", "ai_plan_generation", "ai_bible_study", "sleep_ai_coaching"]);

/** Wording that promises an AI feature. Used by the tests that keep it off member screens while AI is off. */
export const AI_PROMISE = /\bAI\b|\bcoach(es|ing)?\b|\bassistant\b/i;

/** Does this comparison describe any AI feature? (The plan cards follow the table, so the two never disagree.) */
export function comparisonPromisesAi(sections: readonly ComparisonSection[]): boolean {
  return sections.some((s) => s.rows.some((r) => r.feature !== undefined && AI_FEATURES.has(r.feature)));
}

/**
 * Plan highlights (getPlans().*.highlights, or a screen's own short list) as they may be shown: unchanged when the AI
 * Coach is released; otherwise without the lines that promise AI, and without an AI aside such as "(the AI Bible study
 * helper is part of Pro)" in a line that is otherwise about something else.
 */
export function planHighlights(highlights: readonly string[], ai: AiRelease): string[] {
  if (ai.coach) return [...highlights];
  return highlights.map((h) => h.replace(/\s*\([^)]*\bAI\b[^)]*\)/g, "")).filter((h) => !AI_PROMISE.test(h));
}

/**
 * `mealPhotoReleased`: whether Meal photo is available to members; unreleased, no row may promise it.
 * `ai`: which AI assistants are released (default: none). Unreleased, the AI section and the AI Bible study row are
 * left out, so the screen promises nothing a member can't use.
 */
export function membershipComparison({ mealPhotoReleased = false }: { mealPhotoReleased?: boolean } = {}, ai: AiRelease = AI_OFF): ComparisonSection[] {
  const sections = allSections(mealPhotoReleased);
  if (ai.coach) return sections;
  return sections.map((s) => ({ ...s, rows: s.rows.filter((r) => !(r.feature && AI_FEATURES.has(r.feature))) })).filter((s) => s.rows.length > 0);
}

function allSections(mealPhotoReleased: boolean): ComparisonSection[] {
  const pro = getPlans().pro;
  const free = getPlans().free;
  return [
    {
      title: "AI personal coaching",
      rows: [
        { label: "AI fitness coach", free: false, pro: `${pro.aiMonthlyLimit} requests / month`, feature: "ai_coach" },
        { label: "Personalized AI workout plans, saved only when you approve", free: false, pro: `Up to ${pro.aiPlanMonthlyLimit} / month`, feature: "ai_plan_generation" },
        { label: mealPhotoCopy(mealPhotoReleased).comparisonRow, free: false, pro: "From your monthly allowance", feature: "ai_coach" },
      ],
    },
    {
      title: "Training",
      rows: [
        { label: "Workout logging, history and personal records", free: true, pro: true },
        { label: "Exercise library: 200+ exercises with demonstrations and form guides", free: true, pro: true },
        { label: "A personal starter plan built from your answers, plus your own workouts", free: true, pro: true },
        { label: "Saved workout templates", free: String(free.templateLimit ?? "Unlimited"), pro: "Unlimited", feature: "unlimited_templates" },
        { label: "Every structured program: strength, hypertrophy, powerlifting, running, mobility, combat sports, calisthenics and more, with week-by-week progression", free: false, pro: true, feature: "full_program_library" },
        { label: "Habit programs: nutrition, faith-and-fitness and a 90-day journey", free: false, pro: true, feature: "full_program_library" },
        { label: "Custom program builder", free: false, pro: true, feature: "custom_program_builder" },
        { label: "Training calendar", free: "View", pro: "Schedule & reschedule", feature: "advanced_calendar" },
        { label: "Strength progression and advanced workout analytics", free: false, pro: true, feature: "advanced_analytics" },
        { label: "Adaptive training adjustments and deload guidance", free: false, pro: true, feature: "advanced_recommendations" },
      ],
    },
    {
      title: "Running & walking",
      rows: [
        { label: "Manual run and walk logging with pace and totals", free: true, pro: true },
        { label: "Live GPS recording with route maps, distance, pace and splits", free: false, pro: true, feature: "live_gps" },
      ],
    },
    {
      title: "Nutrition",
      rows: [
        { label: "Food diary, calories, protein, carbs and fat", free: true, pro: true },
        { label: "Barcode scanning, food search, manual entry and saved meals", free: true, pro: true },
        { label: "Recipes, meal planning and grocery lists", free: false, pro: true, feature: "meal_planning" },
        { label: "Food comparisons and personal food filters", free: false, pro: true, feature: "food_comparisons" },
      ],
    },
    {
      title: "Sleep & recovery",
      rows: [
        { label: "Sleep logging, duration and goal tracking", free: true, pro: true },
        { label: "Sleep quality breakdowns, trends, sleep debt and schedule insights", free: false, pro: true, feature: "sleep_analytics" },
      ],
    },
    {
      title: "Progress",
      rows: [
        { label: "Weight, measurements and progress history", free: true, pro: true },
        { label: "Every Fitness, Food and Faith badge", free: true, pro: true },
        { label: "Progress-photo comparisons and detailed progress analytics", free: false, pro: true, feature: "advanced_analytics" },
        { label: "A weekly progress report every Sunday", free: false, pro: true, feature: "weekly_reports" },
        // Body Scan has its own check (canUseBodyScan, and has_plan('pro') with consent in the database).
        { label: "Body Scan with private, consent-based photo storage", free: false, pro: true },
      ],
    },
    {
      title: "Faith & Discipline",
      rows: [
        { label: "Scripture, daily devotionals, prayer journal, challenges and the 40-day challenge", free: true, pro: true },
        { label: "AI Bible study helper (answers from Scripture, every passage shown)", free: false, pro: true, feature: "ai_bible_study" },
      ],
    },
  ];
}

/** The Pro prices shown before the store or Stripe price has loaded (approved US prices). */
export function proPriceSummary(): { monthCents: number; yearCents: number | null; savingsPercent: number } {
  const pro = getPlans().pro;
  const yearCents = pro.yearlyPriceCents ?? null;
  return { monthCents: pro.priceCents, yearCents, savingsPercent: yearCents ? yearlySavingsPercent(pro.priceCents, yearCents) : 0 };
}
