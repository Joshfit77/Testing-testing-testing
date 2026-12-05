/**
 * Phase 5 economics (directive sections 27 to 32). Makes NO request to any AI provider and spends nothing.
 *
 * It combines:
 * - list prices (`scripts/ai-eval/pricing.ts`, checked against the provider's published prices on 4 December 2026);
 * - measured request sizes: the coach's (scripts/ai-eval/prompt-sizes.ts, via cost-model.ts) and Biblical AI's, measured
 *   here by running the real retrieval and message builder over the Phase 4 development questions (no model);
 * - measured live costs per Biblical AI answer (docs/biblical-ai/EVAL_FINDINGS.md, runs of 30 November 2026);
 * - the server's own limits and holds (src/lib/domain/ai-economics.ts, migration 081), which it applies as the server does;
 * - stated assumptions (usage profiles, subscriber mix, channel mix, other costs), each labelled as such.
 *
 * Every figure carries its basis: measured, estimated (computed from measured sizes and assumed output lengths),
 * assumed, a server rule, or a fee (confirmed on the provider's own page, or from secondary sources only).
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-economics.ts [--out docs/phase-5/results]
 *
 * Writes economics.json and economics-tables.md to the output folder. Recommendations are made in
 * docs/phase-5/ECONOMICS.md; this script changes no budget, allowance, price or server rule.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ANSWER_TOOL } from "@/lib/biblical-ai/answer";
import { BIBLICAL_AI_SYSTEM, CORRECTION_MAX_CHARS, PLAN_TOOL, STUDY_PLAN_SYSTEM, buildUserMessage } from "@/lib/biblical-ai/prompt";
import { MAX_QUESTION } from "@/lib/biblical-ai/config";
import { BIBLE_AI_MAX_TOKENS } from "@/lib/bible/ai";
import { EXPECTED_COST_MICROS, FEES, OPERATING_COST_CENTS, ECONOMICS_DEFAULTS, REQUEST_CEILING_MICROS, revenueChannels, GLOBAL_BUDGET_HEADROOM } from "@/lib/domain/ai-economics";
import { APPROVED_PRO_PRICE_CENTS } from "@/lib/domain/plans";
import { FREE_CUT_OFF_RETRY, MAX_TOKENS as BIBLICAL_MAX_TOKENS } from "@/server/services/biblical-ai";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";
import { chatTurnCost, LIMITS, MEASURED, PREFIX, planCost, worstChatRequest, worstPlanRequest } from "../ai-eval/cost-model";
import { costUsd, PRICES } from "../ai-eval/pricing";

const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";
const BUDGETS = [1.4, 1.9, 2.5, 3.0];
const SUBSCRIBERS = [100, 500, 1_000, 5_000, 10_000, 25_000, 50_000, 100_000];
const HOURS_PER_MONTH = 730;
/** The same estimate the coach's measurements use (5.5-generation tokenizer). */
const CHARS_PER_TOKEN = 3.1;
/** For worst cases: fewer characters per token (Greek and Hebrew text cost more tokens), so the bound errs high. */
const WORST_CHARS_PER_TOKEN = 2.5;
const tok = (chars: number, perToken = CHARS_PER_TOKEN) => Math.ceil(chars / perToken);
const pct = (share: number) => `${Math.round(share * 100)}%`;
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
const usd = (n: number, d = 2) => `$${n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;

type Basis = "measured" | "estimated" | "assumed" | "server rule" | "list price" | "fee, confirmed" | "fee, unconfirmed";

// ------------------------------------------------------------------------------------------------------ Fees (§31)

/**
 * Fee status on 4 December 2026: every fee the model uses was read on the provider's own page that day (the Apple pages
 * through a fetch tool, the others downloaded directly). Quoted wording is in docs/phase-5/ECONOMICS.md section 7.
 * Not modelled: Stripe's surcharges for international cards (+1.5%) and currency conversion (+1%), so the web channel
 * is counted as if every web subscriber paid with a US card; and Apple's 10% rate on the EU's alternative terms.
 */
const FEE_STATUS: { fee: string; value: string; basis: Basis; note: string }[] = [
  { fee: "Apple App Store, Small Business Program", value: "15%", basis: "fee, confirmed", note: "developer.apple.com/app-store/small-business-program: 15% for developers with up to $1M proceeds in the prior calendar year; the standard rate applies to future sales once $1M is passed in the current year" },
  { fee: "Apple App Store, standard rate on subscriptions", value: "30% in a subscriber's first year, 15% after", basis: "fee, confirmed", note: "developer.apple.com/app-store/subscriptions: 70% of the price to the developer in a subscriber's first year, 85% after one year of paid service; 85% from the first billing cycle in the Small Business Program" },
  { fee: "Google Play, auto-renewing subscriptions", value: "15%", basis: "fee, confirmed", note: "support.google.com/googleplay/android-developer/answer/112622: 10% plus a 5% billing fee in the US, EEA and UK from 30 June 2026 (Australia and Japan from 30 September 2026); 15% in the other markets until the new fees roll out" },
  { fee: "Stripe card payment (US, domestic)", value: "2.9% + 30¢", basis: "fee, confirmed", note: "stripe.com/pricing: 2.9% + 30¢ per successful transaction for domestic cards; +1.5% for international cards and +1% if currency conversion is required (not modelled)" },
  { fee: "Stripe Billing (pay as you go)", value: "0.7% of billing volume", basis: "fee, confirmed", note: "stripe.com/billing/pricing: 0.7% of Billing volume, pay as you go" },
  { fee: "RevenueCat", value: "1% of monthly tracked revenue once it reaches $2,500", basis: "fee, confirmed", note: "revenuecat.com/pricing: nothing below $2,500 monthly tracked revenue, then 1% of what is tracked ($25 at $2,500); counted at 1% throughout, which is exact above the threshold and conservative below it" },
];

// --------------------------------------------------------------------------------- Biblical AI request sizes (measured)

interface SizeStats {
  n: number;
  median: number;
  p95: number;
  max: number;
}
function stats(values: number[]): SizeStats {
  const s = [...values].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))] ?? 0;
  return { n: s.length, median: at(0.5), p95: at(0.95), max: s.at(-1) ?? 0 };
}

/** The member message Biblical AI builds for each question, at each depth, with the app's real retrieval (no model). */
function measureBiblicalMessages(): Record<"quick" | "standard" | "deep", SizeStats> {
  const out = {} as Record<"quick" | "standard" | "deep", SizeStats>;
  for (const depth of ["quick", "standard", "deep"] as const) {
    const sizes = EVAL_QUESTIONS.map((q) => {
      const areas = routeWithData(q.question).areas;
      const r = retrieveScripture(q.question, { depth, areas });
      return buildUserMessage({ question: q.question, depth, areas, passages: r.passages, crossReferences: r.crossReferences, words: r.words, documents: [], memberShared: null }).length;
    });
    out[depth] = stats(sizes);
  }
  return out;
}

let sizesMemo: ReturnType<typeof measureSizes> | null = null;
/** Measured once, when first needed (a test that imports the member-month rules does not run the retrieval). */
const biblicalSizes = () => (sizesMemo ??= measureSizes());
function measureSizes() {
  const biblicalMessages = measureBiblicalMessages();
  return {
  date: "2026-12-04",
  basis: "measured" as Basis,
  questions: biblicalMessages.deep.n,
  systemChars: BIBLICAL_AI_SYSTEM.length,
  answerToolChars: JSON.stringify(ANSWER_TOOL).length,
  studyPlanSystemChars: STUDY_PLAN_SYSTEM.length,
  studyPlanToolChars: JSON.stringify(PLAN_TOOL).length,
  messageChars: biblicalMessages,
  /** Bounds in the code: 4 earlier turns (member 1,200 and answer 1,500 characters each), shared text 2,000, knowledge documents 5 × 1,500 plus titles. */
  bounds: { historyChars: 4 * (1_200 + 1_500), memberSharedChars: 2_000, documentsChars: 5 * 1_700, questionChars: MAX_QUESTION },
  };
}

// ------------------------------------------------------------------------------- Worst single request per feature (S-3)

interface WorstRow {
  feature: string;
  model: string;
  calls: string;
  outputCap: string;
  worstUsd: number;
  holdUsd: number;
  ceilingUsd: number | null;
  basis: Basis;
  note: string;
}

/** Input for one Biblical AI answer at the largest size the code allows (worst-case tokenisation). */
function biblicalWorstInputTokens(depth: "quick" | "standard" | "deep"): number {
  const b = biblicalSizes().bounds;
  const chars = biblicalSizes().systemChars + biblicalSizes().answerToolChars + biblicalSizes().messageChars[depth].max + b.historyChars + b.memberSharedChars + b.documentsChars;
  return tok(chars, WORST_CHARS_PER_TOKEN);
}

/**
 * The most one Biblical AI answer can cost: the passage planner (300 output tokens on the everyday model), the main
 * model cut off at its output limit and asked again with 1.6 times the room (both attempts paid); for a quick answer
 * (FREE_CUT_OFF_RETRY, Phase 5 Stage B C18), then the corrective request, carrying the re-asked answer; then, when
 * the main model is the larger one and nothing usable came back, one attempt on the everyday model. Input is counted
 * at the cache-write price every time (no cache).
 */
function biblicalWorst(depth: "quick" | "standard" | "deep", model: string, ttl: "5m" | "1h" = "5m"): number {
  const input = biblicalWorstInputTokens(depth);
  const cap = BIBLICAL_MAX_TOKENS[depth];
  const planner = costUsd(HAIKU, { cache_creation_input_tokens: tok(biblicalSizes().systemChars + biblicalSizes().bounds.historyChars + MAX_QUESTION, WORST_CHARS_PER_TOKEN), output_tokens: 300 });
  // With the 1-hour cache (larger model only), every input token is counted at the 1-hour write price instead.
  const write = { cache_creation_input_tokens: input, ...(ttl === "1h" && model !== HAIKU ? { cache_creation: { ephemeral_1h_input_tokens: input } } : {}) };
  const retry = Math.round(cap * 1.6);
  let main = costUsd(model, { ...write, output_tokens: cap }) + costUsd(model, { ...write, output_tokens: retry });
  if (FREE_CUT_OFF_RETRY[depth]) {
    // The corrective request carries the re-asked answer and its own message (at most CORRECTION_MAX_CHARS).
    const carried = input + retry + tok(CORRECTION_MAX_CHARS, WORST_CHARS_PER_TOKEN);
    main += costUsd(model, { cache_creation_input_tokens: carried, ...(ttl === "1h" && model !== HAIKU ? { cache_creation: { ephemeral_1h_input_tokens: carried } } : {}), output_tokens: retry });
  }
  const fallback = model === HAIKU ? 0 : costUsd(HAIKU, { cache_creation_input_tokens: input, output_tokens: cap });
  return planner + main + fallback;
}

/** A 90-day study plan: two attempts at the 20,000-token limit, the second carrying the first reply. */
function studyPlanWorst(): number {
  const base = tok(biblicalSizes().studyPlanSystemChars + biblicalSizes().studyPlanToolChars + 4_000, WORST_CHARS_PER_TOKEN);
  return costUsd(HAIKU, { cache_creation_input_tokens: base, output_tokens: 20_000 }) + costUsd(HAIKU, { cache_creation_input_tokens: base + 20_000, output_tokens: 20_000 });
}

/** The smaller features: one call each; input bounded generously at 20,000 tokens (a photo, the prompt and the member's data). */
const SMALL_FEATURE_INPUT_BOUND = 20_000;
function smallFeatureWorst(maxTokens: number): number {
  return costUsd(HAIKU, { cache_creation_input_tokens: SMALL_FEATURE_INPUT_BOUND, output_tokens: maxTokens });
}

const m2u = (micros: number) => micros / 1_000_000;
function worstRows(): WorstRow[] {
  return [
  { feature: "Coach chat, everyday model", model: HAIKU, calls: "up to 6 rounds, cut off at the ceiling, then one final round", outputCap: "12,000 a round", worstUsd: worstChatRequest("fast"), holdUsd: m2u(EXPECTED_COST_MICROS.chat_fast), ceilingUsd: m2u(REQUEST_CEILING_MICROS.fast), basis: "estimated", note: "Bounded by the per-request ceiling; the final round is allowed to finish" },
  { feature: "Coach chat, larger model", model: SONNET, calls: "as above", outputCap: "12,000 a round", worstUsd: worstChatRequest("smart"), holdUsd: m2u(EXPECTED_COST_MICROS.chat_smart), ceilingUsd: m2u(REQUEST_CEILING_MICROS.smart), basis: "estimated", note: "Bounded by the per-request ceiling" },
  { feature: "Coach program draft", model: SONNET, calls: "1 (no automatic retry)", outputCap: "16,000", worstUsd: worstPlanRequest(), holdUsd: m2u(EXPECTED_COST_MICROS.plan), ceilingUsd: null, basis: "estimated", note: "Bounded by its output limit only (S-3)" },
  { feature: "Biblical AI, quick", model: HAIKU, calls: FREE_CUT_OFF_RETRY.quick ? "planner + 3" : "planner + 2", outputCap: `${BIBLICAL_MAX_TOKENS.quick.toLocaleString()} (×1.6 on the ${FREE_CUT_OFF_RETRY.quick ? "re-ask and its correction" : "retry"})`, worstUsd: biblicalWorst("quick", HAIKU), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study), ceilingUsd: null, basis: "estimated", note: "Input measured (largest of the Phase 4 questions) plus the code's bounds on history, shared text and documents" },
  { feature: "Biblical AI, standard", model: HAIKU, calls: "planner + 2", outputCap: `${BIBLICAL_MAX_TOKENS.standard.toLocaleString()} (×1.6 on the retry)`, worstUsd: biblicalWorst("standard", HAIKU), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study), ceilingUsd: null, basis: "estimated", note: "As above" },
  { feature: "Biblical AI, deep study (larger model)", model: SONNET, calls: "planner + 2 + 1 on the everyday model", outputCap: `${BIBLICAL_MAX_TOKENS.deep.toLocaleString()} (×1.6 on the retry)`, worstUsd: biblicalWorst("deep", SONNET), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study * 20), ceilingUsd: null, basis: "estimated", note: "No per-request ceiling (S-3); bounded by output limits and attempts" },
  { feature: "Biblical AI, deep study (everyday model)", model: HAIKU, calls: "planner + 2", outputCap: `${BIBLICAL_MAX_TOKENS.deep.toLocaleString()} (×1.6 on the retry)`, worstUsd: biblicalWorst("deep", HAIKU), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study), ceilingUsd: null, basis: "estimated", note: "When the larger-model share is used up" },
  { feature: "Biblical AI study plan, 90 days", model: HAIKU, calls: "2", outputCap: "20,000", worstUsd: studyPlanWorst(), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study), ceilingUsd: null, basis: "estimated", note: "The second attempt carries the first reply" },
  { feature: "Older Bible helper", model: HAIKU, calls: "1", outputCap: BIBLE_AI_MAX_TOKENS.toLocaleString(), worstUsd: smallFeatureWorst(BIBLE_AI_MAX_TOKENS), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study), ceilingUsd: null, basis: "estimated", note: `Input bounded at ${SMALL_FEATURE_INPUT_BOUND.toLocaleString()} tokens (assumed)` },
  { feature: "Meal plan", model: HAIKU, calls: "1", outputCap: "8,000", worstUsd: smallFeatureWorst(8_000), holdUsd: m2u(EXPECTED_COST_MICROS.meal_plan), ceilingUsd: null, basis: "estimated", note: "As above" },
  { feature: "Meal photo", model: HAIKU, calls: "1", outputCap: "2,000", worstUsd: smallFeatureWorst(2_000), holdUsd: m2u(EXPECTED_COST_MICROS.food_photo), ceilingUsd: null, basis: "estimated", note: "As above" },
  { feature: "Label photo", model: HAIKU, calls: "1", outputCap: "2,500", worstUsd: smallFeatureWorst(2_500), holdUsd: m2u(EXPECTED_COST_MICROS.food_photo), ceilingUsd: null, basis: "estimated", note: "As above" },
  { feature: "Weekly report", model: HAIKU, calls: "1", outputCap: "1,500", worstUsd: smallFeatureWorst(1_500), holdUsd: m2u(EXPECTED_COST_MICROS.weekly_report), ceilingUsd: null, basis: "estimated", note: "As above" },
  { feature: "Ask AI about this food", model: HAIKU, calls: "1", outputCap: "1,200", worstUsd: smallFeatureWorst(1_200), holdUsd: m2u(EXPECTED_COST_MICROS.food_explain), ceilingUsd: null, basis: "estimated", note: "As above" },
  ];
}

// ----------------------------------------------------------------------------- A member's month under the server's rules

/** Request kinds, in the order the simulation spends them: larger-model requests first (the order that reaches the budget soonest). */
export const KINDS = ["plan", "chat_smart", "bible_deep", "chat_fast", "bible", "study_plan", "photo", "explain", "report", "meal_plan"] as const;
export type Kind = (typeof KINDS)[number];
const SMART: ReadonlySet<Kind> = new Set(["plan", "chat_smart", "bible_deep"]);
const FITNESS: ReadonlySet<Kind> = new Set(["plan", "chat_smart", "chat_fast", "photo", "explain", "report", "meal_plan"]);

/** What the server holds while each request runs (EXPECTED_COST_MICROS), in dollars. */
export const HOLD: Record<Kind, number> = {
  plan: m2u(EXPECTED_COST_MICROS.plan),
  chat_smart: m2u(EXPECTED_COST_MICROS.chat_smart),
  bible_deep: m2u(EXPECTED_COST_MICROS.bible_study * 20),
  chat_fast: m2u(EXPECTED_COST_MICROS.chat_fast),
  bible: m2u(EXPECTED_COST_MICROS.bible_study),
  study_plan: m2u(EXPECTED_COST_MICROS.bible_study),
  photo: m2u(EXPECTED_COST_MICROS.food_photo),
  explain: m2u(EXPECTED_COST_MICROS.food_explain),
  report: m2u(EXPECTED_COST_MICROS.weekly_report),
  meal_plan: m2u(EXPECTED_COST_MICROS.meal_plan),
};
const STANDARD_HOLD = m2u(EXPECTED_COST_MICROS.chat_fast);

/**
 * Expected cost of one request of each kind. Coach chat and drafts: estimated from measured sizes (cost-model.ts), with
 * the chance that the shared cached instructions have to be written again (`miss`, 0 = always warm, 1 = always cold).
 * Biblical AI answers and deep studies: measured live, planner and corrective attempts included. The smaller features:
 * the server's own expected cost (not measured).
 */
interface CostTable {
  values: Record<Kind, number>;
  basis: Record<Kind, Basis>;
}
export const BIBLE_MEASURED = { everyday: 0.0038, everydayRange: [0.0034, 0.0043], deepLarger: 0.09, deepEveryday: 0.0033, source: "docs/biblical-ai/EVAL_FINDINGS.md (live runs, 30 Nov 2026; the deep figure is from 8 answers only)" };
export function costTable(miss: { fast: number; smart: number }): CostTable {
  const mix = (tier: "fast" | "smart", p: number) => p * chatTurnCost(tier, false) + (1 - p) * chatTurnCost(tier, true);
  return {
    values: {
      chat_fast: mix("fast", miss.fast),
      chat_smart: mix("smart", miss.smart),
      plan: miss.smart * planCost(false) + (1 - miss.smart) * planCost(true),
      bible: BIBLE_MEASURED.everyday,
      bible_deep: BIBLE_MEASURED.deepLarger,
      study_plan: 0.0061,
      photo: HOLD.photo,
      explain: HOLD.explain,
      report: HOLD.report,
      meal_plan: HOLD.meal_plan,
    },
    basis: { chat_fast: "estimated", chat_smart: "estimated", plan: "estimated", bible: "measured", bible_deep: "measured", study_plan: "estimated", photo: "server rule", explain: "server rule", report: "server rule", meal_plan: "server rule" },
  };
}
/** What a request of each kind costs when it runs to its worst case (for the abusive member). */
function worstByKind(): Record<Kind, number> {
  return {
  plan: worstPlanRequest(),
  chat_smart: worstChatRequest("smart"),
  bible_deep: biblicalWorst("deep", SONNET),
  chat_fast: worstChatRequest("fast"),
  bible: biblicalWorst("deep", HAIKU),
  study_plan: studyPlanWorst(),
  photo: smallFeatureWorst(2_500),
  explain: smallFeatureWorst(1_200),
  report: smallFeatureWorst(1_500),
  meal_plan: smallFeatureWorst(8_000),
  };
}

export type Usage = Partial<Record<Kind, number>>;
/** Usage profiles (assumed: requests a member would make in a month if nothing stopped them). Directive section 30. */
export const PROFILES: Record<string, { label: string; usage: Usage }> = {
  light: { label: "Light (both assistants)", usage: { chat_fast: 15, chat_smart: 1, plan: 1, bible: 10, report: 4 } },
  typical: { label: "Typical (both assistants)", usage: { chat_fast: 45, chat_smart: 3, plan: 2, bible: 35, bible_deep: 2, study_plan: 1, photo: 8, explain: 4, report: 4 } },
  heavy: { label: "Heavy (both assistants)", usage: { chat_fast: 120, chat_smart: 5, plan: 5, bible: 80, bible_deep: 10, study_plan: 2, photo: 20, explain: 10, report: 4 } },
  fitnessOnly: { label: "Heavy, Fitness only (Phase 4's heavy member)", usage: { chat_fast: 140, chat_smart: 5, plan: 5 } },
  biblicalOnly: { label: "Heavy, Biblical AI only", usage: { bible: 300, bible_deep: 40, study_plan: 3 } },
  abusive: { label: "Abusive (every request built to cost the most)", usage: { chat_smart: 10, chat_fast: 140 } },
};

export interface MonthResult {
  wanted: number;
  served: number;
  larger: number;
  downgraded: number;
  refusedAllowance: number;
  refusedBudget: number;
  draftsRefused: number;
  fitnessUsd: number;
  biblicalUsd: number;
  totalUsd: number;
  servedByKind: Record<Kind, number>;
}

/**
 * The order a member's requests arrive in: larger-model requests first (the order that reaches the budget soonest, as
 * in the Phase 4 model), then everything else interleaved in proportion, as a member who uses both assistants through
 * the month would (so neither assistant is served first by construction).
 */
export function arrivalOrder(usage: Usage): Kind[] {
  const smart = KINDS.filter((k) => SMART.has(k)).flatMap((k) => Array<Kind>(usage[k] ?? 0).fill(k));
  const rest = KINDS.filter((k) => !SMART.has(k)).flatMap((k) => Array.from({ length: usage[k] ?? 0 }, (_, i) => ({ k, at: (i + 0.5) / (usage[k] ?? 1) })));
  rest.sort((a, b) => a.at - b.at || KINDS.indexOf(a.k) - KINDS.indexOf(b.k));
  return [...smart, ...rest.map((x) => x.k)];
}

/**
 * One member's month under the Pro rules as reserve_ai_usage applies them (migration 081): 150 requests shared by
 * every AI feature (S-7), 10 of them on the larger model; a larger-model request only while spending + its hold +
 * a standard hold for each request left fits the budget (otherwise a chat or deep study runs on the everyday model and a
 * draft is refused); any request refused when spending + its hold would pass the budget. The real cost replaces the
 * hold when a request ends. Requests run one at a time here (the concurrent overshoot is reported separately).
 */
export function memberMonth(usage: Usage, costs: Record<Kind, number>, budgetUsd: number, opts: { downgradedCost?: Partial<Record<Kind, number>> } = {}): MonthResult {
  const res: MonthResult = { wanted: 0, served: 0, larger: 0, downgraded: 0, refusedAllowance: 0, refusedBudget: 0, draftsRefused: 0, fitnessUsd: 0, biblicalUsd: 0, totalUsd: 0, servedByKind: Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number> };
  const fastCost: Record<string, number> = { chat_smart: costs.chat_fast, bible_deep: opts.downgradedCost?.bible_deep ?? BIBLE_MEASURED.deepEveryday };
  for (const kind of arrivalOrder(usage)) {
    {
      res.wanted++;
      if (res.served >= LIMITS.pro.requests) {
        res.refusedAllowance++;
        continue;
      }
      let hold = HOLD[kind];
      let cost = costs[kind];
      let larger = SMART.has(kind);
      if (larger) {
        const leftAfter = Math.max(0, LIMITS.pro.requests - res.served - 1);
        if (res.larger >= LIMITS.pro.larger || res.totalUsd + hold + leftAfter * STANDARD_HOLD > budgetUsd + 1e-12) {
          if (kind === "plan") {
            // The server also refuses a draft once the month's drafts reach PLAN_PRO_AI_PLAN_MONTHLY_LIMIT (default 10).
            // Every draft is a larger-model request, so drafts never outnumber larger-model requests, and while that
            // limit is at least the larger-model limit (10, the default) it can never be the one that refuses. It is
            // not modelled separately; a lower setting would refuse drafts earlier than this model does.
            res.draftsRefused++;
            continue;
          }
          larger = false;
          hold = kind === "bible_deep" ? HOLD.bible : HOLD.chat_fast;
          cost = fastCost[kind] ?? cost;
          res.downgraded++;
        }
      }
      if (res.totalUsd + hold > budgetUsd + 1e-12) {
        res.refusedBudget++;
        continue;
      }
      res.served++;
      res.servedByKind[kind]++;
      if (larger) res.larger++;
      if (FITNESS.has(kind)) res.fitnessUsd += cost;
      else res.biblicalUsd += cost;
      res.totalUsd += cost;
    }
  }
  return res;
}

/**
 * The most a member's month can cost (concurrent overshoot): holds are compared with the budget, so the last requests
 * granted can cost more than was held. Worst case: spending sits just under the point where a larger-model request
 * is still granted with nothing left after it, and the two requests a member may run at once both run to their worst.
 */
export function worstMonth(budgetUsd: number, cache: { ttl: "5m" | "1h"; catalogCached: boolean } = { ttl: "5m", catalogCached: false }): number {
  const worstPair = 2 * Math.max(worstChatRequest("smart", cache.ttl) - HOLD.chat_smart, worstPlanRequest(cache) - HOLD.plan, biblicalWorst("deep", SONNET, cache.ttl) - HOLD.bible_deep);
  return budgetUsd + worstPair;
}

/**
 * The larger model's three features at their worst with the cache settings of founder decision 6 switched on
 * (AI_CACHE_LARGER_MODEL_TTL=1h, and AI_CACHE_PROGRAM_CATALOG=on for drafts): a cold 1-hour write costs 2× the input
 * price, so the worst case rises; the holds do not change.
 */
function worstWithCacheSettings() {
  const rows = [
    { feature: "Coach chat, larger model", setting: "1-hour cache", worstUsd: worstChatRequest("smart", "1h"), before: worstChatRequest("smart"), holdUsd: m2u(EXPECTED_COST_MICROS.chat_smart), ceilingUsd: m2u(REQUEST_CEILING_MICROS.smart) },
    { feature: "Coach program draft", setting: "1-hour cache", worstUsd: worstPlanRequest({ ttl: "1h" }), before: worstPlanRequest(), holdUsd: m2u(EXPECTED_COST_MICROS.plan), ceilingUsd: null },
    { feature: "Coach program draft", setting: "1-hour cache and catalog cache", worstUsd: worstPlanRequest({ ttl: "1h", catalogCached: true }), before: worstPlanRequest(), holdUsd: m2u(EXPECTED_COST_MICROS.plan), ceilingUsd: null },
    { feature: "Coach program draft", setting: "catalog cache only (5 minutes)", worstUsd: worstPlanRequest({ catalogCached: true }), before: worstPlanRequest(), holdUsd: m2u(EXPECTED_COST_MICROS.plan), ceilingUsd: null },
    { feature: "Biblical AI, deep study (larger model)", setting: "1-hour cache", worstUsd: biblicalWorst("deep", SONNET, "1h"), before: biblicalWorst("deep", SONNET), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study * 20), ceilingUsd: null },
  ];
  return rows;
}

// -------------------------------------------------------------------------------------------- Caching (§29, F-9)

/**
 * Expected cost of the cached part of a request, for a cache with time-to-live `ttlHours`, when requests sharing that
 * prefix arrive at `perHour` on average (spread evenly over the day: real traffic has peaks and quiet hours, so this is
 * an approximation). A request finds the cache empty with probability exp(-perHour × ttl); then it pays the write price,
 * otherwise the read price. The provider may evict sooner than the time-to-live, so this is the best case for both.
 */
function cachedPartCost(model: string, tokens: number, perHour: number, ttlHours: number): number {
  const p = PRICES[model]!;
  const miss = Math.exp(-perHour * ttlHours);
  const write = ttlHours > 0.5 ? 2 * p.input : 1.25 * p.input;
  return (tokens * (miss * write + (1 - miss) * p.cacheRead)) / 1_000_000;
}
const missChance = (perHour: number, ttlHours = 5 / 60) => Math.exp(-perHour * ttlHours);

// ------------------------------------------------------------------------------------------------ Running it all

function main() {
  const WORST = worstRows();
  const WORST_BY_KIND = worstByKind();
  const results: Record<string, unknown> = {};
  results.generated = { date: new Date().toISOString().slice(0, 10), note: "No request was made to any AI provider. Figures are estimates unless marked measured." };
  results.prices = { source: "scripts/ai-eval/pricing.ts; checked against the provider's published model prices on 4 Dec 2026", models: PRICES, cacheWrite1hMultiplier: 2, cacheWrite5mMultiplier: 1.25, cacheReadMultiplier: "0.1 on the everyday model, 0.05 on the larger models (each model's cacheRead price)" };
  results.fees = FEE_STATUS;
  results.biblicalSizes = biblicalSizes();
  results.coachSizes = { ...MEASURED, prefixTokens: PREFIX };
  results.worstSingleRequest = WORST;

  // The profiles at each budget, cold and warm cache (the two ends), plus the abusive member at worst-case costs.
  const COLD = costTable({ fast: 1, smart: 1 });
  const WARM = costTable({ fast: 0, smart: 0 });
  const profileRows: { profile: string; budget: number; cache: string; r: MonthResult }[] = [];
  for (const [key, p] of Object.entries(PROFILES)) {
    for (const budget of BUDGETS) {
      if (key === "abusive") {
        profileRows.push({ profile: key, budget, cache: "worst-case costs", r: memberMonth(p.usage, WORST_BY_KIND, budget, { downgradedCost: { bible_deep: WORST_BY_KIND.bible } }) });
        continue;
      }
      profileRows.push({ profile: key, budget, cache: "cold", r: memberMonth(p.usage, COLD.values, budget) });
      profileRows.push({ profile: key, budget, cache: "warm", r: memberMonth(p.usage, WARM.values, budget) });
    }
  }
  results.costPerRequest = { cold: COLD, warm: WARM, worst: WORST_BY_KIND, bibleMeasured: BIBLE_MEASURED, holds: HOLD };
  results.profiles = PROFILES;
  results.profileMonths = profileRows;
  results.worstMonth = BUDGETS.map((b) => ({ budget: b, worstMonthUsd: worstMonth(b), overshootUsd: worstMonth(b) - b }));
  // The same with the cache settings of decision 6 on (both off by default).
  const CACHE_ON = { ttl: "1h" as const, catalogCached: true };
  results.worstSingleRequestCacheSettings = worstWithCacheSettings();
  // Expected cost of one larger-model request with the settings on: a cold request costs more (the 1-hour write), a warm
  // one the same, or less for a draft that reads the catalog. How often a request is cold is in the caching tables below.
  const deepExtra = (tok(biblicalSizes().systemChars) * (2 - 1.25) * PRICES[SONNET]!.input) / 1_000_000;
  results.expectedWithCacheSettings = [
    { request: "chat_smart", setting: "today (5 minutes)", coldUsd: chatTurnCost("smart", false), warmUsd: chatTurnCost("smart", true) },
    { request: "chat_smart", setting: "1-hour cache", coldUsd: chatTurnCost("smart", false, undefined, "1h"), warmUsd: chatTurnCost("smart", true, undefined, "1h") },
    { request: "plan", setting: "today (5 minutes)", coldUsd: planCost(false), warmUsd: planCost(true) },
    { request: "plan", setting: "1-hour cache", coldUsd: planCost(false, undefined, undefined, { ttl: "1h" }), warmUsd: planCost(true, undefined, undefined, { ttl: "1h" }) },
    { request: "plan", setting: "1-hour cache and catalog cache", coldUsd: planCost(false, undefined, undefined, { ttl: "1h", catalogCached: true }), warmUsd: planCost(true, undefined, undefined, { ttl: "1h", catalogCached: true }) },
    { request: "bible_deep", setting: "today (measured, no cache split)", coldUsd: BIBLE_MEASURED.deepLarger, warmUsd: BIBLE_MEASURED.deepLarger },
    { request: "bible_deep", setting: "1-hour cache (measured cost plus the dearer write of the instructions, estimated)", coldUsd: BIBLE_MEASURED.deepLarger + deepExtra, warmUsd: BIBLE_MEASURED.deepLarger },
  ];
  results.worstMonthCacheSettings = BUDGETS.map((b) => ({ budget: b, worstMonthUsd: worstMonth(b, CACHE_ON), overshootUsd: worstMonth(b, CACHE_ON) - b }));

  // Subscriber scenarios (§31). Assumptions, stated: who uses what, how members pay, and through which store.
  const MIX = { light: 0.5, typical: 0.35, heavy: 0.15 } as const;
  const BILLING = { monthly: 0.6, annual: 0.4 } as const;
  const CHANNELS = { web: 0.2, apple: 0.55, google: 0.25 } as const;
  const PRICE = { month: APPROVED_PRO_PRICE_CENTS.month / 100, year: APPROVED_PRO_PRICE_CENTS.year / 100 };
  const OPS = { perMemberUsd: ECONOMICS_DEFAULTS.opsCostPerMemberCents / 100, refundShare: ECONOMICS_DEFAULTS.refundShareOfGross, items: OPERATING_COST_CENTS };
  /** Average durations of a request, for the app-wide concurrency estimate (Biblical AI measured; the coach's assumed). */
  const DURATION_S = { chat_fast: 15, chat_smart: 30, plan: 90, bible: 18, bible_deep: 44, study_plan: 40, photo: 10, explain: 8, report: 10, meal_plan: 40 } satisfies Record<Kind, number>;
  const PEAK_FACTOR = 3; // busiest hour against the average hour (assumed)
  const APP_MAX_CONCURRENT = 20; // AI_MAX_CONCURRENT default (src/server/services/ai-budget.ts)

  /** Requests of each kind an average member is served in a month at a budget and request costs (the profile mix). */
  function averageServed(budget: number, costs: Record<Kind, number> = COLD.values): Record<Kind, number> {
    const out = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
    for (const [key, share] of Object.entries(MIX)) {
      const r = memberMonth(PROFILES[key]!.usage, costs, budget);
      for (const k of KINDS) out[k] += share * r.servedByKind[k];
    }
    return out;
  }

  /**
   * Cache warmth depends on traffic and traffic on what is served, which depends on cost: two passes (cold-cache sizing,
   * then the warmth that traffic gives) settle it closely enough.
   */
  function settledCosts(n: number, budget: number): { served: Record<Kind, number>; costs: Record<Kind, number>; missFast: number; missSmart: number } {
    let costs = COLD.values;
    let served = averageServed(budget, costs);
    let missFast = 1;
    let missSmart = 1;
    for (let pass = 0; pass < 2; pass++) {
      const perHour = (k: Kind) => (n * served[k]) / HOURS_PER_MONTH;
      missFast = missChance(perHour("chat_fast"));
      missSmart = missChance(perHour("chat_smart") + perHour("plan"));
      costs = costTable({ fast: missFast, smart: missSmart }).values;
      served = averageServed(budget, costs);
    }
    return { served, costs, missFast, missSmart };
  }

  function storeNet(gross: number, commission: number) {
    return gross * (1 - commission - FEES.revenueCatPercent);
  }

  interface Scenario {
    subscribers: number;
    grossUsd: number;
    feesUsd: number;
    refundsUsd: number;
    aiExpectedUsd: number;
    aiPerMemberUsd: number;
    aiAtBudgetUsd: number;
    hostingDatabaseUsd: number;
    otherOpsUsd: number;
    contributionUsd: number;
    contributionAtBudgetUsd: number;
    contributionMarginPct: number;
    appleRate: string;
    appleProceedsPerYearUsd: number;
    cacheMissFast: number;
    cacheMissSmart: number;
    peakConcurrent: number;
    globalBudget: { expectedUsd: number; allAtBudgetUsd: number; suggestedUsd: number; defaultCoversMembersAtBudget: number; defaultLastsDays: number };
  }

  function scenario(n: number, budget = LIMITS.memberBudgetUsd, opts: { appleFirstYearShare?: number; billing?: { monthly: number; annual: number }; channels?: { web: number; apple: number; google: number } } = {}): Scenario {
    const billing = opts.billing ?? BILLING;
    const channels = opts.channels ?? CHANNELS;
    const grossPerMember = billing.monthly * PRICE.month + (billing.annual * PRICE.year) / 12;
    const gross = n * grossPerMember;
    // Apple: the Small Business Program applies while the prior calendar year's proceeds stay at or under $1M (steady
    // state assumed). Above it, the standard rate: 30% in a subscriber's first year, 15% after (share in year one assumed).
    const appleGrossYear = gross * channels.apple * 12;
    const appleProceedsSbp = storeNet(appleGrossYear, FEES.appleReduced);
    const firstYear = opts.appleFirstYearShare ?? 1;
    const appleRate = appleProceedsSbp <= 1_000_000 ? FEES.appleReduced : firstYear * FEES.appleStandard + (1 - firstYear) * FEES.appleReduced;
    const webNetMonthly = billing.monthly * (PRICE.month * (1 - FEES.stripePercent - FEES.stripeBillingPercent) - FEES.stripeFixedCents / 100) + (billing.annual * (PRICE.year * (1 - FEES.stripePercent - FEES.stripeBillingPercent) - FEES.stripeFixedCents / 100)) / 12;
    const net = n * (channels.web * webNetMonthly + channels.apple * storeNet(grossPerMember, appleRate) + channels.google * storeNet(grossPerMember, FEES.google));
    const fees = gross - net;
    const refunds = gross * OPS.refundShare;

    // AI: the average member's requests, priced at the cache warmth this traffic gives.
    const { served, costs, missFast, missSmart } = settledCosts(n, budget);
    const perHour = (k: Kind) => (n * served[k]) / HOURS_PER_MONTH;
    let aiPerMember = 0;
    for (const [key, share] of Object.entries(MIX)) aiPerMember += share * memberMonth(PROFILES[key]!.usage, costs, budget).totalUsd;
    const ai = n * aiPerMember;
    const hostingDb = n * (OPS.items.hosting + OPS.items.database + OPS.items.storage) / 100;
    const other = n * (OPS.items.emailAndMonitoring + OPS.items.supportAndOther) / 100;
    const contribution = net - refunds - ai - hostingDb - other;
    const contributionAtBudget = net - refunds - n * budget - hostingDb - other;
    const avgConcurrent = KINDS.reduce((a, k) => a + (perHour(k) / 3600) * DURATION_S[k], 0);
    const defaultGlobal = 100;
    return {
      subscribers: n,
      grossUsd: gross,
      feesUsd: fees,
      refundsUsd: refunds,
      aiExpectedUsd: ai,
      aiPerMemberUsd: aiPerMember,
      aiAtBudgetUsd: n * budget,
      hostingDatabaseUsd: hostingDb,
      otherOpsUsd: other,
      contributionUsd: contribution,
      contributionAtBudgetUsd: contributionAtBudget,
      contributionMarginPct: (contribution / gross) * 100,
      appleRate: `${Math.round(appleRate * 1000) / 10}%`,
      appleProceedsPerYearUsd: appleProceedsSbp,
      cacheMissFast: missFast,
      cacheMissSmart: missSmart,
      peakConcurrent: avgConcurrent * PEAK_FACTOR,
      globalBudget: {
        expectedUsd: ai,
        allAtBudgetUsd: n * budget,
        suggestedUsd: Math.ceil(n * budget * GLOBAL_BUDGET_HEADROOM),
        defaultCoversMembersAtBudget: Math.floor(defaultGlobal / budget),
        defaultLastsDays: ai > 0 ? Math.min(30, (defaultGlobal / ai) * 30) : 30,
      },
    };
  }

  const scenarios = SUBSCRIBERS.map((n) => scenario(n));
  results.scenarioAssumptions = { usageMix: MIX, billing: BILLING, channels: CHANNELS, prices: PRICE, ops: OPS, durationsSeconds: DURATION_S, peakFactor: PEAK_FACTOR, appMaxConcurrent: APP_MAX_CONCURRENT, appleAboveThreshold: "every Apple subscriber in their first year (30%): the conservative case" };
  results.scenarios = scenarios;
  results.scenarioSensitivity = {
    budgets: BUDGETS.map((b) => ({ budget: b, at10k: scenario(10_000, b), at100k: scenario(100_000, b) })),
    allMonthly: scenario(10_000, LIMITS.memberBudgetUsd, { billing: { monthly: 1, annual: 0 } }),
    allAnnual: scenario(10_000, LIMITS.memberBudgetUsd, { billing: { monthly: 0, annual: 1 } }),
    allApple: scenario(10_000, LIMITS.memberBudgetUsd, { channels: { web: 0, apple: 1, google: 0 } }),
    allWeb: scenario(10_000, LIMITS.memberBudgetUsd, { channels: { web: 1, apple: 0, google: 0 } }),
    allGoogle: scenario(10_000, LIMITS.memberBudgetUsd, { channels: { web: 0, apple: 0, google: 1 } }),
    appleHalfRenewed100k: scenario(100_000, LIMITS.memberBudgetUsd, { appleFirstYearShare: 0.5 }),
  };

  // The lowest-revenue channel and an annual member who is a heavy user of both assistants (§31).
  const channels = revenueChannels();
  const lowest = channels.reduce((a, b) => (b.netMonthlyCents < a.netMonthlyCents ? b : a));
  const lowestNet = lowest.netMonthlyCents / 100;
  const lowestRefunds = (lowest.grossMonthlyCents / 100) * OPS.refundShare;
  results.lowestChannel = {
    channel: lowest,
    allChannels: channels,
    byBudget: BUDGETS.map((b) => {
      const heavyCold = memberMonth(PROFILES.heavy!.usage, COLD.values, b);
      const worst = worstMonth(b);
      return {
        budget: b,
        heavyBothCold: heavyCold,
        leftAfterHeavyUsd: lowestNet - lowestRefunds - OPS.perMemberUsd - heavyCold.totalUsd,
        leftAfterBudgetUsd: lowestNet - lowestRefunds - OPS.perMemberUsd - b,
        leftAfterWorstMonthUsd: lowestNet - lowestRefunds - OPS.perMemberUsd - worst,
        aiShareOfNetAtBudgetPct: (b / lowestNet) * 100,
      };
    }),
  };

  // Caching: 5-minute against 1-hour, for each cached prefix, at each subscriber count.
  const servedAt140 = averageServed(LIMITS.memberBudgetUsd, WARM.values);
  const PREFIXES = [
    { key: "coach_chat_everyday", label: "Coach chat, everyday model (tools + instructions)", model: HAIKU, tokens: PREFIX.chat, kinds: ["chat_fast"] as Kind[] },
    { key: "coach_chat_larger", label: "Coach chat, larger model", model: SONNET, tokens: PREFIX.chat, kinds: ["chat_smart"] as Kind[] },
    { key: "coach_draft", label: "Coach program draft (instructions; the catalog is added only with AI_CACHE_PROGRAM_CATALOG=on, F-9)", model: SONNET, tokens: PREFIX.plan, kinds: ["plan"] as Kind[] },
    { key: "biblical_everyday", label: "Biblical AI answers, everyday model", model: HAIKU, tokens: tok(biblicalSizes().systemChars + biblicalSizes().answerToolChars), kinds: ["bible"] as Kind[] },
    { key: "biblical_larger", label: "Biblical AI deep studies, larger model", model: SONNET, tokens: tok(biblicalSizes().systemChars), kinds: ["bible_deep"] as Kind[] },
  ];
  results.caching = PREFIXES.map((p) => ({
    ...p,
    bySubscribers: SUBSCRIBERS.map((n) => {
      const requests = p.kinds.reduce((a, k) => a + n * servedAt140[k], 0);
      const perHour = requests / HOURS_PER_MONTH;
      const fiveMin = requests * cachedPartCost(p.model, p.tokens, perHour, 5 / 60);
      const oneHour = requests * cachedPartCost(p.model, p.tokens, perHour, 1);
      return { subscribers: n, requestsPerMonth: requests, perHour, missFiveMin: missChance(perHour), missOneHour: missChance(perHour, 1), fiveMinUsd: fiveMin, oneHourUsd: oneHour, savingUsd: fiveMin - oneHour };
    }),
  }));
  // F-9: caching the program catalog (moving it ahead of the member's own context) on the larger model.
  const catalogTokens = MEASURED.planBlockTokens;
  results.catalogCaching = {
    tokens: catalogTokens,
    uncachedPerDraftUsd: (catalogTokens * PRICES[SONNET]!.input) / 1_000_000,
    cachedReadPerDraftUsd: (catalogTokens * PRICES[SONNET]!.cacheRead) / 1_000_000,
    coldFiveMinPerDraftUsd: (catalogTokens * PRICES[SONNET]!.cacheWrite) / 1_000_000,
    coldOneHourPerDraftUsd: (catalogTokens * PRICES[SONNET]!.cacheWrite1h) / 1_000_000,
    // Monthly cost of the catalog part of every draft: uncached (today), or cached for 5 minutes or 1 hour.
    bySubscribers: SUBSCRIBERS.map((n) => {
      const drafts = n * servedAt140.plan;
      const perHour = drafts / HOURS_PER_MONTH;
      const uncached = (drafts * catalogTokens * PRICES[SONNET]!.input) / 1_000_000;
      const fiveMin = drafts * cachedPartCost(SONNET, catalogTokens, perHour, 5 / 60);
      const oneHour = drafts * cachedPartCost(SONNET, catalogTokens, perHour, 1);
      return { subscribers: n, draftsPerMonth: drafts, perHour, uncachedUsd: uncached, fiveMinUsd: fiveMin, oneHourUsd: oneHour };
    }),
    note: "Built behind AI_CACHE_PROGRAM_CATALOG (off by default): the catalog moves before the member's context so it is part of the cached prefix. That changes the prompt order, so it must be measured live before it is switched on.",
  };

  // Free members who use Biblical AI (not covered by revenue; a founder decision recorded in docs/biblical-ai/PRODUCT_DECISIONS.md).
  results.freeBiblical = {
    monthlyLimit: 60,
    budgetUsd: 0.3,
    atLimitUsd: 60 * BIBLE_MEASURED.everyday,
    occasionalUsd: 10 * BIBLE_MEASURED.everyday,
    per1000AtLimitUsd: 1000 * Math.min(0.3, 60 * BIBLE_MEASURED.everyday),
  };

  // ------------------------------------------------------------------------------------------------ Tables (markdown)

  const lines: string[] = [];
  const table = (head: string[], rows: (string | number)[][]) => {
    lines.push(`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`), "");
  };
  lines.push("# Phase 5 economics: generated tables", "", `Generated by \`scripts/eval/phase5-economics.ts\` on ${(results.generated as { date: string }).date}. No request was made to any AI provider. Read with \`docs/phase-5/ECONOMICS.md\`, which explains the method, the assumptions and the recommendations.`, "");

  lines.push("## Fees", "");
  table(["Fee", "Value used", "Status", "Note"], FEE_STATUS.map((f) => [f.fee, f.value, f.basis, f.note]));

  lines.push("## Biblical AI request sizes (measured, characters)", "", `Phase 4 development questions (${biblicalSizes().questions}), real routing, retrieval and message builder, no knowledge documents. System instructions ${biblicalSizes().systemChars.toLocaleString()}; answer tool ${biblicalSizes().answerToolChars.toLocaleString()}; study-plan instructions ${biblicalSizes().studyPlanSystemChars.toLocaleString()} and tool ${biblicalSizes().studyPlanToolChars.toLocaleString()}.`, "");
  table(["Depth", "Median", "95th percentile", "Largest"], (["quick", "standard", "deep"] as const).map((d) => [d, biblicalSizes().messageChars[d].median.toLocaleString(), biblicalSizes().messageChars[d].p95.toLocaleString(), biblicalSizes().messageChars[d].max.toLocaleString()]));

  lines.push("## The most one request can cost (S-3)", "", "Estimated: every input token at the cache-write price, every attempt at its output limit. The hold is what the server reserves while the request runs.", "");
  table(["Feature", "Model", "Calls", "Output limit", "Worst case", "Hold", "Ceiling", "Worst ÷ hold"], WORST.map((w) => [w.feature, w.model.includes("haiku") ? "everyday" : "larger", w.calls, w.outputCap, usd(w.worstUsd, 4), usd(w.holdUsd, 4), w.ceilingUsd === null ? "none" : usd(w.ceilingUsd, 3), `${(w.worstUsd / w.holdUsd).toFixed(1)}×`]));

  lines.push("With the cache settings of decision 6 switched on (both off by default), the larger model's worst cases rise, because a cold 1-hour write costs 2× the input price; the holds stay as they are:", "");
  table(["Feature", "Setting", "Worst case before", "Worst case with the setting", "Hold", "Ceiling", "Worst ÷ hold"], (results.worstSingleRequestCacheSettings as ReturnType<typeof worstWithCacheSettings>).map((w) => [w.feature, w.setting, usd(w.before, 4), usd(w.worstUsd, 4), usd(w.holdUsd, 4), w.ceilingUsd === null ? "none" : usd(w.ceilingUsd, 3), `${(w.worstUsd / w.holdUsd).toFixed(1)}×`]));

  lines.push("## Cost of one request (expected)", "");
  table(["Request", "Cold cache", "Warm cache", "Basis", "Hold"], KINDS.map((k) => [k, usd(COLD.values[k], 4), usd(WARM.values[k], 4), COLD.basis[k], usd(HOLD[k], 4)]));
  lines.push("The larger-model requests with the cache settings of decision 6 (both off by default). Holds unchanged:", "");
  table(["Request", "Setting", "Cold cache", "Warm cache", "Hold"], (results.expectedWithCacheSettings as { request: Kind; setting: string; coldUsd: number; warmUsd: number }[]).map((e) => [e.request, e.setting, usd(e.coldUsd, 4), usd(e.warmUsd, 4), usd(HOLD[e.request], 4)]));

  lines.push("## A member's month, both assistants sharing one allowance (S-7)", "", "150 requests and 10 on the larger model, shared by every AI feature; larger-model requests spent first. Cold and warm cache are the two ends; the abusive member runs every request to its worst case.", "");
  table(
    ["Profile", "Budget", "Cache", "Wanted", "Served", "Larger model", "Moved to everyday", "Drafts refused", "Refused: allowance", "Refused: budget", "Fitness", "Biblical", "Total"],
    profileRows.map(({ profile, budget, cache, r }) => [PROFILES[profile]!.label, usd(budget), cache, r.wanted, r.served, r.larger, r.downgraded, r.draftsRefused, r.refusedAllowance, r.refusedBudget, usd(r.fitnessUsd), usd(r.biblicalUsd), usd(r.totalUsd)]),
  );

  lines.push("## Concurrent overshoot: the most one member's month can cost", "");
  table(["Budget", "Rare worst month", "Above the budget"], (results.worstMonth as { budget: number; worstMonthUsd: number; overshootUsd: number }[]).map((w) => [usd(w.budget), usd(w.worstMonthUsd), usd(w.overshootUsd)]));
  lines.push("With the 1-hour cache and the catalog cache switched on (decision 6; both off by default):", "");
  table(["Budget", "Rare worst month", "Above the budget"], (results.worstMonthCacheSettings as { budget: number; worstMonthUsd: number; overshootUsd: number }[]).map((w) => [usd(w.budget), usd(w.worstMonthUsd), usd(w.overshootUsd)]));

  lines.push("## Lowest-revenue channel", "", `${lowest.label}: ${usd(lowestNet)} a member-month after the store's commission and RevenueCat; refunds (2% of the price) and other costs (${usd(OPS.perMemberUsd)}, estimated) come off that.`, "");
  table(
    ["Budget", "Heavy member of both, cold cache: served", "Their AI cost", "Left after it", "Left if the whole budget is used", "Left in the rare worst month", "Budget as share of the channel's net"],
    (results.lowestChannel as { byBudget: { budget: number; heavyBothCold: MonthResult; leftAfterHeavyUsd: number; leftAfterBudgetUsd: number; leftAfterWorstMonthUsd: number; aiShareOfNetAtBudgetPct: number }[] }).byBudget.map((b) => [usd(b.budget), `${b.heavyBothCold.served} of ${b.heavyBothCold.wanted}`, usd(b.heavyBothCold.totalUsd), usd(b.leftAfterHeavyUsd), usd(b.leftAfterBudgetUsd), usd(b.leftAfterWorstMonthUsd), `${b.aiShareOfNetAtBudgetPct.toFixed(1)}%`]),
  );

  lines.push("## Subscriber scenarios at the current $1.40 budget (monthly figures)", "", `Assumed: usage ${pct(MIX.light)} light, ${pct(MIX.typical)} typical, ${pct(MIX.heavy)} heavy (both assistants); ${pct(BILLING.monthly)} monthly and ${pct(BILLING.annual)} annual; ${pct(CHANNELS.web)} web, ${pct(CHANNELS.apple)} App Store, ${pct(CHANNELS.google)} Google Play. Above Apple's $1M threshold every App Store subscriber is counted at 30% (the conservative case). Contribution is before staff, tax, fixed platform plans, marketing, developer-program fees and everything else not listed: **it is not profit**.`, "");
  table(
    ["Subscribers", "Gross", "Store and payment fees", "Apple rate", "Refunds", "AI, expected", "AI per member", "Hosting, database, storage", "Other", "Contribution", "Margin", "Contribution if every member used the whole budget"],
    scenarios.map((s) => [s.subscribers.toLocaleString(), usd(s.grossUsd, 0), usd(s.feesUsd, 0), s.appleRate, usd(s.refundsUsd, 0), usd(s.aiExpectedUsd, 0), usd(s.aiPerMemberUsd), usd(s.hostingDatabaseUsd, 0), usd(s.otherOpsUsd, 0), usd(s.contributionUsd, 0), `${s.contributionMarginPct.toFixed(1)}%`, usd(s.contributionAtBudgetUsd, 0)]),
  );

  lines.push("## The app-wide monthly budget (S-8) and app-wide concurrency", "", `The default app-wide budget is $100 a month (AI_GLOBAL_MONTHLY_BUDGET_USD). When it runs out the AI stops for every member until the month ends. App-wide requests in flight are capped at ${APP_MAX_CONCURRENT} (AI_MAX_CONCURRENT). Busiest-hour concurrency is estimated at ${PEAK_FACTOR}× the average (assumed), with measured Biblical AI durations and assumed coach durations.`, "");
  table(
    ["Subscribers", "AI expected", "Every member at the budget", "Suggested app-wide budget (×1.2)", "Days the $100 default lasts at the expected rate", "Busiest-hour requests in flight (est.)", "Cache miss, everyday chat (5 min)", "Cache miss, larger model (5 min)"],
    scenarios.map((s) => [s.subscribers.toLocaleString(), usd(s.globalBudget.expectedUsd, 0), usd(s.globalBudget.allAtBudgetUsd, 0), usd(s.globalBudget.suggestedUsd, 0), s.globalBudget.defaultLastsDays.toFixed(1), s.peakConcurrent.toFixed(1), `${(s.cacheMissFast * 100).toFixed(0)}%`, `${(s.cacheMissSmart * 100).toFixed(0)}%`]),
  );

  lines.push("## Sensitivity at 10,000 subscribers", "");
  const sens = results.scenarioSensitivity as Record<string, unknown>;
  table(
    ["Case", "Gross", "Fees", "AI expected", "Contribution", "Margin"],
    [
      ["Central assumptions", scenarios[4]!],
      ["Everyone monthly", sens.allMonthly as Scenario],
      ["Everyone annual", sens.allAnnual as Scenario],
      ["Everyone through the App Store", sens.allApple as Scenario],
      ["Everyone through Google Play", sens.allGoogle as Scenario],
      ["Everyone on the web", sens.allWeb as Scenario],
    ].map(([label, s]) => {
      const x = s as Scenario;
      return [label as string, usd(x.grossUsd, 0), usd(x.feesUsd, 0), usd(x.aiExpectedUsd, 0), usd(x.contributionUsd, 0), `${x.contributionMarginPct.toFixed(1)}%`];
    }),
  );
  table(
    ["Budget", "AI expected, 10,000", "Contribution, 10,000", "AI if all at budget, 10,000", "AI expected, 100,000", "Contribution, 100,000"],
    (sens.budgets as { budget: number; at10k: Scenario; at100k: Scenario }[]).map((b) => [usd(b.budget), usd(b.at10k.aiExpectedUsd, 0), usd(b.at10k.contributionUsd, 0), usd(b.at10k.aiAtBudgetUsd, 0), usd(b.at100k.aiExpectedUsd, 0), usd(b.at100k.contributionUsd, 0)]),
  );
  const half = sens.appleHalfRenewed100k as Scenario;
  lines.push(`At 100,000 subscribers with half of App Store subscribers past their first year (Apple at ${half.appleRate}): contribution ${usd(half.contributionUsd, 0)} a month (${half.contributionMarginPct.toFixed(1)}%).`, "");

  lines.push("## Prompt caching: 5-minute against 1-hour (§29, monthly cost of the cached part)", "", "1-hour writes cost 2× the input price, 5-minute writes 1.25×, reads 0.1× on the everyday model and 0.05× on the larger models. Traffic spread evenly (an approximation).", "");
  for (const c of results.caching as { label: string; model: string; tokens: number; bySubscribers: { subscribers: number; perHour: number; missFiveMin: number; missOneHour: number; fiveMinUsd: number; oneHourUsd: number; savingUsd: number }[] }[]) {
    lines.push(`**${c.label}** (${c.tokens.toLocaleString()} tokens, ${c.model.includes("haiku") ? "everyday" : "larger"} model)`, "");
    table(["Subscribers", "Requests an hour", "Miss, 5 min", "Miss, 1 hour", "5-minute cache", "1-hour cache", "Saving with 1 hour"], c.bySubscribers.map((b) => [b.subscribers.toLocaleString(), b.perHour.toFixed(2), `${(b.missFiveMin * 100).toFixed(0)}%`, `${(b.missOneHour * 100).toFixed(0)}%`, usd(b.fiveMinUsd), usd(b.oneHourUsd), usd(b.savingUsd)]));
  }
  const cat = results.catalogCaching as { tokens: number; uncachedPerDraftUsd: number; cachedReadPerDraftUsd: number; coldFiveMinPerDraftUsd: number; coldOneHourPerDraftUsd: number; bySubscribers: { subscribers: number; draftsPerMonth: number; perHour: number; uncachedUsd: number; fiveMinUsd: number; oneHourUsd: number }[] };
  lines.push(`**Program catalog (F-9):** about ${cat.tokens.toLocaleString()} tokens sent uncached with every draft: ${usd(cat.uncachedPerDraftUsd, 4)} a draft, against ${usd(cat.cachedReadPerDraftUsd, 4)} read from the cache, or ${usd(cat.coldFiveMinPerDraftUsd, 4)} (5 minutes) and ${usd(cat.coldOneHourPerDraftUsd, 4)} (1 hour) when the draft has to write it. Monthly cost of the catalog part of every draft:`, "");
  table(["Subscribers", "Drafts an hour", "Uncached (today)", "Cached 5 minutes", "Cached 1 hour"], cat.bySubscribers.map((b) => [b.subscribers.toLocaleString(), b.perHour.toFixed(2), usd(b.uncachedUsd), usd(b.fiveMinUsd), usd(b.oneHourUsd)]));

  const free = results.freeBiblical as { atLimitUsd: number; occasionalUsd: number; per1000AtLimitUsd: number };
  lines.push("## Free members using Biblical AI", "", `A Free member at the 60-question limit costs about ${usd(free.atLimitUsd)} a month (measured cost per answer; capped at $0.30 by the Free budget); an occasional one (10 questions) about ${usd(free.occasionalUsd)}. 1,000 Free members at the limit: about ${usd(free.per1000AtLimitUsd, 0)} a month, paid from subscribers' revenue.`, "");

  const outDir = (() => {
    const i = process.argv.indexOf("--out");
    return i > 0 ? process.argv[i + 1]! : "docs/phase-5/results";
  })();
  mkdirSync(outDir, { recursive: true });
  // Committed results name models by their role in the app, not by identifier.
  const role = (id: string) => (id === HAIKU ? "everyday model" : id === SONNET ? "larger model" : "other model (not used by the app)");
  const named = (v: unknown): unknown => {
    if (typeof v === "number") return r4(v);
    if (typeof v === "string" && v in PRICES) return role(v);
    if (v && typeof v === "object" && !Array.isArray(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k in PRICES ? role(k) : k, x]));
    return v;
  };
  const json = JSON.stringify(results, (_k, v) => named(v), 2);
  writeFileSync(path.join(outDir, "economics.json"), `${json}\n`);
  writeFileSync(path.join(outDir, "economics-tables.md"), `${lines.join("\n").trimEnd()}\n`);
  console.log(`Wrote ${path.join(outDir, "economics.json")} and economics-tables.md. No request was made.`);
  console.log(`Worst single request: ${WORST.map((w) => `${w.feature} ${usd(w.worstUsd, 3)}`).join("; ")}`);
  console.log(`Scenarios (contribution, $1.40): ${scenarios.map((s) => `${s.subscribers}: ${usd(s.contributionUsd, 0)} (${s.contributionMarginPct.toFixed(1)}%)`).join("; ")}`);
}

if (process.argv[1]?.endsWith("phase5-economics.ts")) main();
