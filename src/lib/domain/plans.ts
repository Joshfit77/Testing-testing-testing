import type { Plan } from "./types";

/**
 * What each plan unlocks. The Faith & Discipline section is free for everyone and is never gated, so it has no
 * feature here. Owner decision of 2026-10-26: new customers choose between two memberships only.
 *
 *   Free            — workout logging, starter programs, all exercise demonstrations, up to five saved workouts,
 *                     basic history and calendar viewing; food diary, calories and macros, barcode scanning, food
 *                     search, manual entry, saved meals and basic insights; manual run and walk logging; basic sleep
 *                     logging and goals; weight and basic progress; every Fitness, Food and Faith badge.
 *   Pro All Access  — everything in Free plus every premium feature: the full program library and custom builder,
 *                     unlimited templates, scheduling, live GPS run and walk recording with route maps and splits,
 *                     recipes, meal planning and grocery lists, food comparisons and filters, advanced sleep and
 *                     recovery analytics, Body Scan, progress-photo comparisons, advanced analytics and the AI coach
 *                     (a monthly allowance). Monthly ($24.99) and yearly ($149.99) unlock exactly the same features.
 *
 *   Plus (legacy)   — no longer sold. Kept only so that members who subscribed to Plus before the change keep exactly
 *                     the access they paid for (including live GPS, which every plan had then) until their
 *                     subscription ends or the owner changes its terms with notice. See docs/MEMBERSHIPS.md.
 */
export const FEATURES = [
  // Free
  "workout_logging",
  "starter_programs",
  "basic_progress",
  "nutrition_tracking",
  // Pro (and legacy Plus subscriptions)
  "full_program_library",
  "custom_program_builder",
  "unlimited_templates",
  "meal_planning",
  "advanced_analytics",
  "advanced_calendar",
  "food_comparisons",
  // Sleep & Recovery analytics (nightly score breakdown, comparisons, sleep debt, windows, energy estimate).
  "sleep_analytics",
  // Live GPS run and walk recording, route maps and splits. Manual run and walk logging stays free.
  "live_gps",
  // Pro only
  "ai_coach",
  "ai_plan_generation",
  "advanced_recommendations",
  "food_goal_analysis",
  // AI sleep coaching and sleep-and-training insights.
  "sleep_ai_coaching",
  // Weekly progress report (training, nutrition, running, sleep, body weight) every Sunday.
  "weekly_reports",
  // AI Bible study (Pro since 2026-11-13: Free has no generative AI; reading, prayer, journeys and the 40-day
  // challenge stay free). The older helper that first carried this row was retired (E-13b); Biblical AI is the
  // AI Bible study now.
  "ai_bible_study",
] as const;
export type Feature = (typeof FEATURES)[number];

const FREE_FEATURES: Feature[] = ["workout_logging", "starter_programs", "basic_progress", "nutrition_tracking"];
/** What a legacy Plus subscription keeps: the paid toolkit it had, without AI (its AI allowance comes from legacy terms). */
const LEGACY_PLUS_FEATURES: Feature[] = [
  ...FREE_FEATURES,
  "full_program_library",
  "custom_program_builder",
  "unlimited_templates",
  "meal_planning",
  "advanced_analytics",
  "advanced_calendar",
  "food_comparisons",
  "sleep_analytics",
  "live_gps",
];

export interface PlanConfig {
  id: Plan;
  name: string;
  /** Display price in US cents per month. Billing uses the configured Stripe price. */
  priceCents: number;
  /** Yearly option (US cents per year) granting the same plan. Web checkout also needs the plan's yearly Stripe price. */
  yearlyPriceCents?: number;
  tagline: string;
  /** Offered to new customers. Legacy plans are kept only for existing subscriptions. */
  purchasable: boolean;
  features: Feature[];
  /** AI coach requests per calendar month (chat messages and plan generations together). */
  aiMonthlyLimit: number;
  /** AI plan generations per calendar month (part of `aiMonthlyLimit`). */
  aiPlanMonthlyLimit: number;
  /**
   * Requests per calendar month that may use the larger model (plan generation and complex coaching tasks).
   * Everything else runs on the fast model, so this caps the larger model's share of `aiMonthlyLimit`.
   */
  aiSmartMonthlyLimit: number;
  /** Saved workout templates allowed, or null for unlimited. */
  templateLimit: number | null;
  highlights: string[];
}

function envInt(name: string, fallback: number): number {
  const raw = typeof process !== "undefined" ? process.env[name] : undefined;
  const n = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * THE single source of truth for what Pro All Access costs (US cents): $24.99 a month and $149.99 a year, the yearly
 * price saving $149.89 (49.98%, about half) over 12 monthly payments. Approved by the founder on 2026-11-27, replacing
 * $17.99 / $119.99 (2026-11-13), which replaced $19.99 / $149.99 (2026-10-26).
 * Changed in code and test configuration only: the live App Store, Google Play and Stripe products are configured by
 * the owner (docs/production-consolidation/PAYMENT_VERIFICATION.md), and until the Stripe price matches, web checkout
 * refuses to start (see approvedCents in src/server/services/billing.ts) rather than charge a different amount.
 * Existing subscriptions keep the price they were bought at: earlier Stripe prices go in STRIPE_PRICE_PRO_LEGACY, and
 * store price changes are made "for new subscribers only".
 * These are the prices shown when the store or Stripe price can't be read; the in-app paywall always shows the store's own localized price, and web
 * checkout shows the amount of the configured Stripe price (see src/server/services/billing.ts).
 */
export const APPROVED_PRO_PRICE_CENTS = { month: 2499, year: 14999 } as const;

/** Paid plans offered to new customers. */
export const PURCHASABLE_PLANS = ["pro"] as const;
/** Plans shown to new customers, in order. */
export const PUBLIC_PLAN_ORDER: Plan[] = ["free", "pro"];

/**
 * Plan definitions. Limits are defaults that can be overridden with environment variables without a code change.
 * Pro's prices can't: they are APPROVED_PRO_PRICE_CENTS (in the app the store's localized price is shown instead).
 */
export function getPlans(): Record<Plan, PlanConfig> {
  const proAi = envInt("PLAN_PRO_AI_MONTHLY_LIMIT", 150);
  // Plan generations run on the larger model, so they are also bounded by aiSmartMonthlyLimit.
  const proPlans = envInt("PLAN_PRO_AI_PLAN_MONTHLY_LIMIT", 10);
  // Pro prices are always the approved ones: an environment value can't show a different price (an old value copied
  // from a template would contradict checkout). PLAN_PRO_YEARLY_PRICE_CENTS=0 only hides the yearly option.
  const proYearly = envInt("PLAN_PRO_YEARLY_PRICE_CENTS", APPROVED_PRO_PRICE_CENTS.year) === 0 ? 0 : APPROVED_PRO_PRICE_CENTS.year;
  return {
    free: {
      id: "free",
      name: "Free",
      priceCents: 0,
      tagline: "Build your foundation.",
      purchasable: true,
      features: FREE_FEATURES,
      aiMonthlyLimit: 0,
      aiPlanMonthlyLimit: 0,
      aiSmartMonthlyLimit: 0,
      templateLimit: envInt("PLAN_FREE_TEMPLATE_LIMIT", 5),
      highlights: [
        "Workout logging, a personal starter plan & 5 saved workouts",
        "200+ exercises with demonstrations",
        "Food diary, calories & macros, barcode scanning and food search",
        "Manual run & walk logging",
        "Basic sleep logging, weight and progress history",
        "Every Fitness, Food & Faith badge",
        "Bible reading, prayer journal, devotionals and reading journeys (the AI Bible study helper is part of Pro)",
      ],
    },
    plus: {
      id: "plus",
      name: "Plus",
      // What legacy Plus subscribers were charged; shown only to them. Billing uses their existing Stripe or store price.
      priceCents: envInt("PLAN_PLUS_PRICE_CENTS", 1199),
      tagline: "Your earlier membership, kept as you subscribed to it.",
      purchasable: false,
      features: LEGACY_PLUS_FEATURES,
      aiMonthlyLimit: 0,
      aiPlanMonthlyLimit: 0,
      aiSmartMonthlyLimit: 0,
      templateLimit: null,
      highlights: [
        "Everything in Free",
        "Full program library & custom program builder",
        "Unlimited workout templates and calendar scheduling",
        "Live GPS runs & walks, meal planning, food comparisons",
        "Advanced progress, strength and sleep analytics",
      ],
    },
    pro: {
      id: "pro",
      name: "Pro All Access",
      priceCents: APPROVED_PRO_PRICE_CENTS.month,
      ...(proYearly > 0 ? { yearlyPriceCents: proYearly } : {}),
      tagline: "One membership. Every premium feature.",
      purchasable: true,
      features: [...FEATURES],
      aiMonthlyLimit: proAi,
      aiPlanMonthlyLimit: Math.min(proAi, proPlans),
      // 10 larger-model requests (plans and complex questions): with 140 fast requests this fits the sustainable
      // monthly AI budget per member even with a cold cache (sustainableAllowance in ai-economics.ts, AI_COST.md).
      aiSmartMonthlyLimit: Math.min(proAi, envInt("PLAN_PRO_AI_SMART_MONTHLY_LIMIT", 10)),
      templateLimit: null,
      highlights: [
        "Everything in Free",
        `AI personal coaching: ${proAi} AI requests a month`,
        "A weekly progress report every Sunday",
        "Every structured program (strength, running, mobility, habit programs) and the custom program builder",
        "Live GPS runs & walks with route maps and splits",
        "Recipes, meal planning, grocery lists & food comparisons",
        "Advanced sleep & recovery insights",
        "Body Scan, progress-photo comparisons & advanced analytics",
      ],
    },
  };
}

export const PLAN_ORDER: Plan[] = ["free", "plus", "pro"];

export function planRank(plan: Plan): number {
  return PLAN_ORDER.indexOf(plan);
}

export function hasFeature(plan: Plan, feature: Feature): boolean {
  return getPlans()[plan].features.includes(feature);
}

/** Can a user on `plan` access a program published at `tier`? */
export function canAccessTier(plan: Plan, tier: Plan): boolean {
  return planRank(plan) >= planRank(tier);
}

export type SubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "incomplete"
  | "incomplete_expired"
  | "paused";

/** How long access continues after a renewal payment fails (`past_due`), counted from the start of the unpaid period. */
export const PAST_DUE_GRACE_DAYS = 14;

/**
 * Stripe statuses in which the subscription still exists and Stripe may still charge the card (it retries a failed
 * payment for weeks). While one is open the member must be able to reach Manage billing, whatever plan the entitlement
 * shows after the grace period, and must not be offered a second, in-app subscription.
 */
export const OPEN_STRIPE_STATUSES = ["active", "trialing", "past_due", "unpaid", "paused", "incomplete"] as const;
export function stripeSubscriptionOpen(status: string | null | undefined): boolean {
  return (OPEN_STRIPE_STATUSES as readonly string[]).includes(status ?? "");
}

/**
 * When the billing period that ends at `periodEnd` began: one interval earlier, on the same day of the month (or
 * the month's last day when it has no such day, as Stripe anchors renewals).
 */
export function periodStartFromEnd(periodEnd: string | null, interval: "month" | "year"): string | null {
  if (!periodEnd) return null;
  const end = new Date(periodEnd);
  if (Number.isNaN(end.getTime())) return null;
  const start = new Date(end);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - (interval === "year" ? 12 : 1));
  const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(end.getUTCDate(), lastDay));
  return start.toISOString();
}

interface SubscriptionAccess {
  plan: Exclude<Plan, "free">;
  status: SubscriptionStatus;
  current_period_end: string | null;
  access_revoked_at?: string | null;
  /**
   * When the current billing period began, for a Stripe subscription whose renewal failed. Stripe moves
   * `current_period_end` on to the end of the new, unpaid period as soon as the renewal is due, so on its own it
   * would keep a `past_due` member on their plan for a whole further month or year. The stored row has no "payment
   * failed at" time (and its `updated_at` moves with every webhook), so the start of the unpaid period, which is
   * when the failed renewal was due, is derived from the period end and the price's interval (billing.ts). Store
   * subscriptions leave this unset: their period end already is the store's own grace period (revenuecat.ts).
   */
  period_started_at?: string | null;
}

/**
 * When a subscription's access ends (null = no end): its period end, or for a failed renewal the end of the
 * PAST_DUE_GRACE_DAYS grace period when that comes first.
 */
export function subscriptionAccessEnd(sub: Pick<SubscriptionAccess, "status" | "current_period_end" | "period_started_at">): string | null {
  if (sub.status !== "past_due" || !sub.period_started_at) return sub.current_period_end;
  const graceEnd = new Date(sub.period_started_at).getTime() + PAST_DUE_GRACE_DAYS * 86_400_000;
  if (Number.isNaN(graceEnd)) return sub.current_period_end;
  if (sub.current_period_end && new Date(sub.current_period_end).getTime() <= graceEnd) return sub.current_period_end;
  return new Date(graceEnd).toISOString();
}

/**
 * Decide the effective plan for a subscription. Access continues during `past_due` (Stripe is retrying payment)
 * for at most PAST_DUE_GRACE_DAYS from the start of the unpaid period, and, for a subscription set to cancel at
 * the period end, until then (Stripe keeps it `active` meanwhile). A `canceled` subscription has ended: Stripe uses
 * it for immediate cancellations and after failed renewals, when the period end has already moved on although
 * nothing was paid.
 */
export function effectivePlanFromSubscription(sub: SubscriptionAccess | null, now: Date = new Date()): Plan {
  if (!sub) return "free";
  // The payment for the current period was fully refunded or disputed: that period's access ends (see billing.ts).
  if (sub.access_revoked_at) return "free";
  const end = subscriptionAccessEnd(sub);
  const periodActive = !end || new Date(end).getTime() > now.getTime();
  switch (sub.status) {
    case "active":
    case "trialing":
    case "past_due":
      return periodActive ? sub.plan : "free";
    default:
      return "free";
  }
}

export function formatPrice(cents: number): string {
  if (cents === 0) return "Free";
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** Percentage saved by paying yearly instead of 12 monthly payments (rounded down). */
/** What paying yearly saves over 12 monthly payments, in cents (0 when it saves nothing). $24.99 / $149.99 → 14989. */
export function yearlySavingsCents(monthlyCents: number, yearlyCents: number): number {
  if (monthlyCents <= 0 || yearlyCents <= 0) return 0;
  return Math.max(0, monthlyCents * 12 - yearlyCents);
}

export function yearlySavingsPercent(monthlyCents: number, yearlyCents: number): number {
  if (monthlyCents <= 0 || yearlyCents <= 0) return 0;
  return Math.max(0, Math.floor((1 - yearlyCents / (monthlyCents * 12)) * 100));
}

export type BillingInterval = "month" | "year";

/**
 * Best effective plan across all of a user's subscriptions (e.g. an old canceled one plus a new active one, or a
 * web subscription plus an App Store one). `from` is the subscription that grants it.
 */
export function entitlementFromSubscriptions<T extends SubscriptionAccess>(
  subs: T[],
  now: Date = new Date(),
): { plan: Plan; validUntil: string | null; from: T | null } {
  let best: Plan = "free";
  let validUntil: string | null = null;
  let from: T | null = null;
  for (const s of subs) {
    const p = effectivePlanFromSubscription(s, now);
    const end = subscriptionAccessEnd(s);
    // Same plan from two places (web and App Store): keep the one that lasts longer, so access doesn't end when the
    // earlier one does.
    const later =
      planRank(p) === planRank(best) &&
      p !== "free" &&
      (end === null || (validUntil !== null && Date.parse(end) > Date.parse(validUntil)));
    if (planRank(p) > planRank(best) || later) {
      best = p;
      validUntil = end;
      from = s;
    }
  }
  return { plan: best, validUntil, from };
}

/**
 * The subscription Plans & billing describes, from rows ordered newest `updated_at` first: the one that grants the
 * member's plan now, else the newest. Every webhook sync touches `updated_at`, so the newest row alone can be an old,
 * ended subscription that a late Stripe retry just re-synced.
 */
export function subscriptionToShow<T extends SubscriptionAccess>(rows: T[], now: Date = new Date()): T | null {
  return entitlementFromSubscriptions(rows, now).from ?? rows[0] ?? null;
}

/**
 * AI allowance a subscription kept from before the October 2026 plan change (`legacy_plan_terms`). Existing Plus
 * subscribers had an AI coach allowance, so it stays with that subscription while it remains active on the same
 * plan; new Plus subscriptions have no AI.
 */
export interface LegacyAiTerms {
  plan: Exclude<Plan, "free">;
  aiMonthlyLimit: number;
  aiPlanMonthlyLimit: number;
  aiSmartMonthlyLimit: number;
}

export interface AiAllowance {
  chatLimit: number;
  planLimit: number;
  smartLimit: number;
  /** True when kept legacy terms raise the allowance above the current plan's. */
  legacy: boolean;
}

/** The monthly AI allowance for a plan, raised by any legacy terms still in force (the caller checks they apply). */
export function aiAllowance(plan: Plan, legacy: LegacyAiTerms[] = []): AiAllowance {
  const c = getPlans()[plan];
  const entitled = hasFeature(plan, "ai_coach");
  const base = {
    chatLimit: entitled ? c.aiMonthlyLimit : 0,
    planLimit: hasFeature(plan, "ai_plan_generation") ? c.aiPlanMonthlyLimit : 0,
    smartLimit: entitled ? c.aiSmartMonthlyLimit : 0,
  };
  const out = { ...base, legacy: false };
  for (const t of legacy) {
    // Legacy terms belong to a paid plan the member still has (F-17): never to someone whose access has lapsed to Free,
    // whatever the terms row says.
    if (!canAccessTier(plan, t.plan)) continue;
    out.chatLimit = Math.max(out.chatLimit, t.aiMonthlyLimit);
    out.planLimit = Math.max(out.planLimit, t.aiPlanMonthlyLimit);
    out.smartLimit = Math.max(out.smartLimit, t.aiSmartMonthlyLimit);
  }
  out.legacy = out.chatLimit > base.chatLimit || out.planLimit > base.planLimit || out.smartLimit > base.smartLimit;
  return out;
}

/** Legacy terms apply while their subscription still gives access on the same plan and they haven't been ended. */
export function legacyTermsApply(
  terms: { plan: Exclude<Plan, "free">; ends_at: string | null },
  sub: { plan: Exclude<Plan, "free">; status: SubscriptionStatus; current_period_end: string | null; access_revoked_at?: string | null; period_started_at?: string | null },
  now: Date = new Date(),
): boolean {
  if (terms.ends_at && new Date(terms.ends_at).getTime() <= now.getTime()) return false;
  return sub.plan === terms.plan && effectivePlanFromSubscription(sub, now) === terms.plan;
}

/** The plan an entitlement row grants now: its plan while `valid_until` hasn't passed, otherwise Free. */
export function planFromEntitlement(row: { plan: string | null; valid_until: string | null } | null, now: Date = new Date()): Plan {
  if (!row?.plan) return "free";
  if (row.valid_until && new Date(row.valid_until).getTime() < now.getTime()) return "free";
  return (PLAN_ORDER as string[]).includes(row.plan) ? (row.plan as Plan) : "free";
}
