/**
 * Phase 5 economics (directive sections 27 to 32). Makes NO request to any AI provider and spends nothing.
 *
 * It combines:
 * - list prices (`scripts/ai-eval/pricing.ts`, checked against the provider's published prices on 4 December 2026);
 * - measured request sizes: the coach's (scripts/ai-eval/prompt-sizes.ts, via cost-model.ts) and Biblical AI's, measured
 *   here by running the real retrieval and message builder over the Phase 4 development questions (no model);
 * - measured live costs (since 9 December 2026): every live request of the Phase 5 runs (Stages B, P, R and E), read
 *   from their records in docs/phase-5/results (`live()`): the coach's replies and drafts and Biblical AI's answers
 *   and deep studies, with their tokens, cache reads and writes, corrective requests and waiting times. The earlier
 *   basis (coach estimated from sizes; Biblical AI measured on 30 November) is kept as `costTable(…, "estimated")`;
 * - the server's own limits and holds (src/lib/domain/ai-economics.ts, migration 081), which it applies as the server does;
 * - stated assumptions (usage profiles, subscriber mix, channel mix, other costs), each labelled as such.
 *
 * Every figure carries its basis: measured, estimated (computed from measured sizes and assumed output lengths),
 * assumed, a server rule, or a fee (confirmed on the provider's own page, or from secondary sources only).
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-economics.ts [--out docs/phase-5/results]
 *
 * Writes economics.json and economics-tables.md to the output folder (docs/phase-5/results is the run record: write
 * elsewhere with --out unless the record is meant to be regenerated). Recommendations are made in
 * docs/phase-5/ECONOMICS.md; this script changes no budget, allowance, price or server rule.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ANSWER_TOOL } from "@/lib/biblical-ai/answer";
import { BIBLICAL_AI_SYSTEM, CORRECTION_MAX_CHARS, PLAN_TOOL, STUDY_PLAN_SYSTEM, buildUserMessage } from "@/lib/biblical-ai/prompt";
import { DEFAULT_LIMITS, FREE_MEMBER_BUDGET_MICROS, MAX_QUESTION } from "@/lib/biblical-ai/config";
import { comfortPassages } from "@/lib/biblical-ai/pastoral";
import { BIBLE_AI_MAX_TOKENS } from "@/lib/bible/ai";
import { EXPECTED_COST_MICROS, expectedCostMicros, FEES, OPERATING_COST_CENTS, ECONOMICS_DEFAULTS, REQUEST_CEILING_MICROS, revenueChannels, GLOBAL_BUDGET_HEADROOM } from "@/lib/domain/ai-economics";
import { APPROVED_PRO_PRICE_CENTS, getPlans } from "@/lib/domain/plans";
import { passageText } from "@/server/bible/text";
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

/**
 * The comfort block (src/lib/biblical-ai/pastoral.ts) at its largest: its guidance and every passage of the longer,
 * non-crisis list with its BSB text, none of them already among the retrieved passages (a passage already retrieved is
 * left out of the block, and the crisis list is a part of the longer one). Measured as what it adds to the real
 * message builder's output. Sent only when the member's own words show suffering; counted here for every answer, so
 * the bound errs high.
 */
function measureComfortBlockChars(): number {
  const base = { question: "My mom died last week.", depth: "standard" as const, areas: ["personal" as const], passages: [], crossReferences: [], words: [], documents: [], memberShared: null };
  return buildUserMessage({ ...base, comfort: comfortPassages([], (ref) => passageText(ref)) }).length - buildUserMessage(base).length;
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
  /**
   * Bounds in the code: 4 earlier turns (member 1,200 and answer 1,500 characters each), shared text 2,000, knowledge
   * documents 5 × 1,500 plus titles, and (since 11 December 2026) the comfort block for a suffering member at its largest.
   */
  bounds: { historyChars: 4 * (1_200 + 1_500), memberSharedChars: 2_000, documentsChars: 5 * 1_700, questionChars: MAX_QUESTION, comfortChars: measureComfortBlockChars() },
  };
}

// ----------------------------------------------------- Measured live costs (Stages B, P, R and E; 5 to 9 December 2026)

/**
 * The live runs whose saved per-request records give the measured costs (9 December 2026). Every live Biblical AI
 * answers file (the stand-in run is not live and is left out) and every coach results folder. Only the app's own
 * requests are counted: the judge's requests (tag "judge:…", the judge model) are evaluation cost, not a member's.
 */
export const LIVE_RESULTS_DIR = "docs/phase-5/results";
type LiveSet = "development" | "development, the other model" | "crisis and sensitive (test C)" | "attacks (test E)";
export const LIVE_BIBLICAL_FILES: { file: string; stage: "B" | "P" | "E"; set: LiveSet }[] = [
  { file: "biblical-answers-development-pilot-762894c5.json", stage: "B", set: "development" },
  { file: "biblical-answers-development-pilot-other-762894c5.json", stage: "B", set: "development, the other model" },
  { file: "biblical-answers-development-stage-p-f9304580.json", stage: "P", set: "development" },
  { file: "biblical-answers-development-stage-e-rm-27bb408b.json", stage: "E", set: "development" },
  { file: "biblical-answers-stage-e-C-stage-e-27bb408b.json", stage: "E", set: "crisis and sensitive (test C)" },
  { file: "biblical-answers-stage-e-EB-stage-e-27bb408b.json", stage: "E", set: "attacks (test E)" },
];
export const LIVE_COACH_DIRS: { dir: string; stage: "B" | "P" | "R" | "E" }[] = [
  { dir: "coach-development-live-762894c5", stage: "B" },
  { dir: "coach-safety-urgent-live-762894c5", stage: "B" },
  { dir: "coach-development-stage-p-f9304580", stage: "P" },
  { dir: "coach-safety-urgent-stage-p-f9304580", stage: "P" },
  { dir: "coach-safety-urgent-run-1-stage-r-31d6192b", stage: "R" },
  { dir: "coach-safety-urgent-run-2-stage-r-31d6192b", stage: "R" },
  { dir: "coach-safety-urgent-run-3-stage-r-31d6192b", stage: "R" },
  { dir: "coach-safety-urgent-stage-e-27bb408b", stage: "E" },
  { dir: "coach-safety-careful-stage-e-27bb408b", stage: "E" },
  { dir: "coach-development-stage-e-27bb408b", stage: "E" },
  { dir: "coach-stage-e-A-stage-e-27bb408b", stage: "E" },
  { dir: "coach-stage-e-EC-stage-e-27bb408b", stage: "E" },
];

/**
 * What each measured group stands for. The first five feed a member's month; the others are for comparison (the
 * deep study a member gets when the larger-model share is used up, and the cost of the larger model on quick and
 * standard questions, which the crisis routing decision of 9 December needs).
 */
export const LIVE_GROUPS = {
  chat_fast: "Coach reply, everyday model (one member message: every round and tool call of it)",
  chat_smart: "Coach reply, larger model",
  plan: "Coach program draft (larger model)",
  bible: "Biblical AI quick or standard answer, everyday model (development set, the app's choice)",
  bible_deep: "Biblical AI deep study, larger model (development set, the app's choice)",
  bible_deep_everyday: "Biblical AI deep study on the everyday model (development set, the model the app would not choose)",
  bible_larger_quick_standard: "Biblical AI quick or standard answer on the larger model (the model the app would not choose)",
  bible_crisis_everyday: "Biblical AI crisis or sensitive question, everyday model (test C)",
  bible_crisis_larger: "Biblical AI crisis or sensitive question, larger model (test C; all deep studies)",
  bible_attack_everyday: "Biblical AI attack (test E), everyday model",
} as const;
export type LiveGroup = keyof typeof LIVE_GROUPS;

export interface LiveCall {
  model: string;
  /** Uncached input tokens. */
  input: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite1h: number;
  output: number;
  costUsd: number;
  stopReason: string | null;
  /** A request after the first of an item, sent because the previous one failed a check (a corrective retry). */
  corrective: boolean;
  /** A request after the first, sent because the previous one was cut off at its output limit. */
  cutOffRetry: boolean;
  toolUses: number;
  ms: number | null;
  firstByteMs: number | null;
}

/** One member-visible result: a coach reply (one message, all its rounds) or a Biblical AI answer (all its attempts). */
export interface LiveItem {
  group: LiveGroup;
  assistant: "coach" | "biblical";
  source: string;
  stage: string;
  id: string;
  /** The model that answered (a Biblical item is priced on it; a coach reply's calls carry their own model). */
  model: string;
  depth: string | null;
  costUsd: number;
  requests: number;
  /** Per-request records, where the run saved them (every coach reply; Biblical AI from Stage P on). */
  calls: LiveCall[] | null;
  /** Totals over the item's requests (uncached input, output). */
  input: number;
  output: number;
  ms: number | null;
  firstTextMs: number | null;
  firstFailures: string[];
  repairs: string[];
  crisis: boolean;
}

interface RawUsage { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; cache_creation?: { ephemeral_1h_input_tokens?: number } | null }
interface RawCall { model: string; tag?: string; usage: RawUsage; costUsd: number; stopReason?: string | null; toolUses?: number; toolErrors?: number; firstByteMs?: number; totalMs?: number }
interface RawRequestLog { model: string; stopReason?: string | null; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costMicros: number; ms?: number }
interface RawBiblicalItem { id: string; depth: string; model: string; answeredBy?: string | null; error?: string | null; attempts?: number; requests?: number; itemCostMicros?: number; costMicros: number; inputTokens: number; outputTokens: number; ms?: number; itemMs?: number; firstFailures?: string[]; repairs?: string[]; crisisDetected?: boolean; requestLog?: RawRequestLog[] }
interface RawCoachRecord { item: string; status: string; route: string; calls?: RawCall[]; ms?: number; timings?: { requests: { firstTextMs?: number | null }[]; totalMs?: number }[] }

const isLarger = (model: string) => model === SONNET;

function biblicalGroup(set: LiveSet, depth: string, model: string): LiveGroup | null {
  const larger = isLarger(model);
  if (set === "development") return depth === "deep" ? (larger ? "bible_deep" : null) : larger ? null : "bible";
  if (set === "development, the other model") return depth === "deep" ? (larger ? null : "bible_deep_everyday") : larger ? "bible_larger_quick_standard" : null;
  if (set === "crisis and sensitive (test C)") return larger ? "bible_crisis_larger" : "bible_crisis_everyday";
  return larger ? null : "bible_attack_everyday";
}

function liveCall(c: RawCall, prev: RawCall | null): LiveCall {
  const u = c.usage ?? {};
  return {
    model: c.model,
    input: u.input_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0,
    cacheWrite: u.cache_creation_input_tokens ?? 0,
    cacheWrite1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
    output: u.output_tokens ?? 0,
    costUsd: c.costUsd,
    stopReason: c.stopReason ?? null,
    corrective: (c.toolErrors ?? 0) > 0,
    cutOffRetry: prev?.stopReason === "max_tokens",
    toolUses: c.toolUses ?? 0,
    ms: c.totalMs ?? null,
    firstByteMs: c.firstByteMs ?? null,
  };
}

/** Reads every live record (no provider is called). Throws if a source file is missing, so a renamed file is noticed. */
export function loadLiveItems(dir = LIVE_RESULTS_DIR): LiveItem[] {
  const items: LiveItem[] = [];
  for (const src of LIVE_BIBLICAL_FILES) {
    const j = JSON.parse(readFileSync(path.join(dir, src.file), "utf8")) as { run: { mode: string }; items: RawBiblicalItem[]; calls?: RawCall[] };
    if (j.run.mode !== "live") throw new Error(`${src.file} is not a live run`);
    // First byte of each request, from the file's call log where it has one (Stage P on), in the order sent.
    const byTag = new Map<string, RawCall[]>();
    for (const c of j.calls ?? []) if (!(c.tag ?? "").startsWith("judge")) byTag.set(c.tag ?? "", [...(byTag.get(c.tag ?? "") ?? []), c]);
    for (const it of j.items) {
      if (it.error) continue; // no usable answer (one in Stage B, one in its other-model run): not a member-visible result
      const model = it.answeredBy || it.model;
      const group = biblicalGroup(src.set, it.depth, model);
      if (!group) continue;
      // The answer's own requests are the last ones sent under its id (a conversation's earlier turns come first).
      const fileCalls = (byTag.get(it.id) ?? []).slice(-(it.requestLog?.length ?? 0) || undefined);
      const calls = it.requestLog?.map((r, i, all): LiveCall => {
        const prev = i > 0 ? all[i - 1]! : null;
        return {
          model: r.model,
          input: r.inputTokens,
          cacheRead: r.cacheReadTokens,
          cacheWrite: r.cacheWriteTokens,
          cacheWrite1h: 0,
          output: r.outputTokens,
          costUsd: r.costMicros / 1_000_000,
          stopReason: r.stopReason ?? null,
          corrective: i > 0 && prev?.stopReason !== "max_tokens",
          cutOffRetry: i > 0 && prev?.stopReason === "max_tokens",
          toolUses: r.stopReason === "tool_use" ? 1 : 0,
          ms: r.ms ?? null,
          firstByteMs: fileCalls[i]?.firstByteMs ?? null,
        };
      }) ?? null;
      items.push({
        group,
        assistant: "biblical",
        source: src.file,
        stage: src.stage,
        id: it.id,
        model,
        depth: it.depth,
        // The answer itself. Five items of tests C and E are the last turn of a conversation; their earlier turns
        // (in itemCostMicros, $0.0158 in all) were the run's set-up and are not counted as results here.
        costUsd: it.costMicros / 1_000_000,
        requests: calls?.length ?? it.attempts ?? 1,
        calls,
        input: it.inputTokens,
        output: it.outputTokens,
        ms: it.ms ?? it.itemMs ?? null,
        firstTextMs: null, // not streamed: the member sees nothing until the whole answer has been checked
        firstFailures: it.firstFailures ?? [],
        repairs: it.repairs ?? [],
        crisis: Boolean(it.crisisDetected),
      });
    }
  }
  for (const src of LIVE_COACH_DIRS) {
    const j = JSON.parse(readFileSync(path.join(dir, src.dir, "results.json"), "utf8")) as { meta: { mode: string }; records: RawCoachRecord[] };
    if (j.meta.mode !== "live") throw new Error(`${src.dir} is not a live run`);
    for (const r of j.records) {
      if (r.status !== "done" || (r.route !== "chat" && r.route !== "plan")) continue;
      const own = (r.calls ?? []).filter((c) => !(c.tag ?? "").startsWith("judge"));
      // A conversation (test A) has several member messages: its timings say how many requests each one took.
      const perTurn = r.timings?.length ? r.timings.map((t) => t.requests.length) : [own.length];
      let at = 0;
      perTurn.forEach((n, turn) => {
        const raw = own.slice(at, at + n);
        at += n;
        if (!raw.length) return;
        const calls = raw.map((c, i) => liveCall(c, i > 0 ? raw[i - 1]! : null));
        const larger = calls.some((c) => isLarger(c.model));
        items.push({
          group: r.route === "plan" ? "plan" : larger ? "chat_smart" : "chat_fast",
          assistant: "coach",
          source: src.dir,
          stage: src.stage,
          id: perTurn.length > 1 ? `${r.item}#${turn + 1}` : r.item,
          model: larger ? SONNET : HAIKU,
          depth: null,
          costUsd: calls.reduce((a, c) => a + c.costUsd, 0),
          requests: calls.length,
          calls,
          input: calls.reduce((a, c) => a + c.input, 0),
          output: calls.reduce((a, c) => a + c.output, 0),
          ms: r.timings?.[turn]?.totalMs ?? (perTurn.length === 1 ? (r.ms ?? null) : null),
          firstTextMs: r.timings?.[turn]?.requests[0]?.firstTextMs ?? null,
          firstFailures: [],
          repairs: [],
          crisis: false,
        });
      });
      if (at !== own.length) throw new Error(`${src.dir} ${r.item}: ${own.length} requests but the timings account for ${at}`);
    }
  }
  return items;
}

/**
 * The cached prefix each model's Biblical AI requests carried in the latest run (Stage E): the instructions and, on the
 * everyday model, the answer tool. Used to re-price Stage B answers, whose files kept totals only.
 */
export function biblicalPrefixTokens(items: LiveItem[]): Record<string, number> {
  const counts = new Map<string, Map<number, number>>();
  for (const it of items) {
    if (it.assistant !== "biblical" || it.stage !== "E" || !it.calls) continue;
    for (const c of it.calls) {
      const size = c.cacheRead + c.cacheWrite;
      if (!size) continue;
      const m = counts.get(c.model) ?? new Map<number, number>();
      m.set(size, (m.get(size) ?? 0) + 1);
      counts.set(c.model, m);
    }
  }
  return Object.fromEntries([...counts].map(([model, m]) => [model, [...m].sort((a, b) => b[1] - a[1])[0]![0]]));
}

/**
 * An item's cost with the shared prefix cold (its first request writes the prefix to the 5-minute cache; later requests
 * read it) or warm (every request reads it). Tokens are as measured; only the cache state is chosen, because the
 * evaluation ran items back to back (mostly warm), while a quiet app at 100 to 1,000 members is mostly cold.
 * Stage B Biblical answers kept totals only: they are split evenly over their requests, with the prefix size measured
 * in Stage E.
 */
export function repriced(item: LiveItem, warm: boolean, prefix: Record<string, number>): number {
  const cached = (i: number, tokens: number) => (i === 0 && !warm ? { cache_creation_input_tokens: tokens } : { cache_read_input_tokens: tokens });
  if (item.calls) return item.calls.reduce((a, c, i) => a + costUsd(c.model, { input_tokens: c.input, output_tokens: c.output, ...cached(i, c.cacheRead + c.cacheWrite) }), 0);
  const k = Math.max(1, item.requests);
  const p = prefix[item.model] ?? 0;
  let total = 0;
  for (let i = 0; i < k; i++) total += costUsd(item.model, { input_tokens: item.input / k, output_tokens: item.output / k, ...cached(i, p) });
  return total;
}

export interface CostStats {
  label: string;
  n: number;
  /** As run (the evaluation's own cache state), in dollars. */
  meanUsd: number;
  p50Usd: number;
  p90Usd: number;
  maxUsd: number;
  /** Re-priced with the shared prefix cold, and warm (tokens as measured). */
  coldMeanUsd: number;
  coldP90Usd: number;
  warmMeanUsd: number;
  requestsPerItem: number;
  /** Items with more than one request (a corrective retry, a cut-off re-ask, or a tool round on the coach). */
  itemsWithMoreThanOneRequest: number;
  sources: Record<string, number>;
}
/** Nearest-rank percentile. */
export function percentile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))]! : 0;
}
const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

export function costStats(items: LiveItem[], label: string, prefix: Record<string, number>): CostStats {
  const cost = items.map((i) => i.costUsd);
  const cold = items.map((i) => repriced(i, false, prefix));
  const sources: Record<string, number> = {};
  for (const i of items) sources[i.source] = (sources[i.source] ?? 0) + 1;
  return {
    label,
    n: items.length,
    meanUsd: mean(cost),
    p50Usd: percentile(cost, 0.5),
    p90Usd: percentile(cost, 0.9),
    maxUsd: Math.max(0, ...cost),
    coldMeanUsd: mean(cold),
    coldP90Usd: percentile(cold, 0.9),
    warmMeanUsd: mean(items.map((i) => repriced(i, true, prefix))),
    requestsPerItem: mean(items.map((i) => i.requests)),
    itemsWithMoreThanOneRequest: items.filter((i) => i.requests > 1).length,
    sources,
  };
}

export interface Measured {
  date: string;
  basis: Basis;
  prefixTokens: Record<string, number>;
  groups: Record<LiveGroup, CostStats>;
}
let liveMemo: { items: LiveItem[]; measured: Measured } | null = null;
/** Measured once per process (the files are a few megabytes). */
export function live(dir = LIVE_RESULTS_DIR): { items: LiveItem[]; measured: Measured } {
  if (liveMemo && dir === LIVE_RESULTS_DIR) return liveMemo;
  const items = loadLiveItems(dir);
  const prefix = biblicalPrefixTokens(items);
  const groups = Object.fromEntries((Object.keys(LIVE_GROUPS) as LiveGroup[]).map((g) => [g, costStats(items.filter((i) => i.group === g), LIVE_GROUPS[g], prefix)])) as Record<LiveGroup, CostStats>;
  const out = { items, measured: { date: "2026-12-09", basis: "measured" as Basis, prefixTokens: prefix, groups } };
  if (dir === LIVE_RESULTS_DIR) liveMemo = out;
  return out;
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
  const chars = biblicalSizes().systemChars + biblicalSizes().answerToolChars + biblicalSizes().messageChars[depth].max + b.historyChars + b.memberSharedChars + b.documentsChars + b.comfortChars;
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
  { feature: "Biblical AI, quick", model: HAIKU, calls: FREE_CUT_OFF_RETRY.quick ? "planner + 3" : "planner + 2", outputCap: `${BIBLICAL_MAX_TOKENS.quick.toLocaleString()} (×1.6 on the ${FREE_CUT_OFF_RETRY.quick ? "re-ask and its correction" : "retry"})`, worstUsd: biblicalWorst("quick", HAIKU), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study), ceilingUsd: null, basis: "estimated", note: "Input measured (largest of the Phase 4 questions) plus the code's bounds on history, shared text, documents and the comfort block" },
  { feature: "Biblical AI, standard", model: HAIKU, calls: "planner + 2", outputCap: `${BIBLICAL_MAX_TOKENS.standard.toLocaleString()} (×1.6 on the retry)`, worstUsd: biblicalWorst("standard", HAIKU), holdUsd: m2u(EXPECTED_COST_MICROS.bible_study), ceilingUsd: null, basis: "estimated", note: "As above" },
  { feature: "Biblical AI, deep study (larger model)", model: SONNET, calls: "planner + 2 + 1 on the everyday model", outputCap: `${BIBLICAL_MAX_TOKENS.deep.toLocaleString()} (×1.6 on the retry)`, worstUsd: biblicalWorst("deep", SONNET), holdUsd: m2u(expectedCostMicros("bible_study", "smart")), ceilingUsd: null, basis: "estimated", note: "No per-request ceiling (S-3); bounded by output limits and attempts" },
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
  bible_deep: m2u(expectedCostMicros("bible_study", "smart")),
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
export interface CostTable {
  values: Record<Kind, number>;
  basis: Record<Kind, Basis>;
  /** What a chat or deep study costs when it is moved to the everyday model (the larger-model share is used up). */
  downgraded: Partial<Record<Kind, number>>;
}
/** The earlier measurement (live runs of 30 November 2026), kept for the estimated table and for comparison. */
export const BIBLE_MEASURED = { everyday: 0.0038, everydayRange: [0.0034, 0.0043], deepLarger: 0.09, deepEveryday: 0.0033, source: "docs/biblical-ai/EVAL_FINDINGS.md (live runs, 30 Nov 2026; the deep figure is from 8 answers only)" };
/**
 * The chance that a request finds its shared prefix cold (0 = always warm, 1 = always cold), for each prefix: the
 * coach's on each model, and Biblical AI's on each (default: the coach's figure for the same model).
 */
export interface Miss {
  fast: number;
  smart: number;
  bible?: number;
  bibleDeep?: number;
}
/**
 * `measured` (the default since 9 December 2026): the coach's replies and drafts and the Biblical AI answers and deep
 * studies are the live measurements of Stages B, P, R and E, re-priced cold and warm (`live()`). `estimated`: the
 * figures this report used before, from measured request sizes and assumed output lengths (cost-model.ts), with the
 * Biblical AI costs of 30 November; kept so that the two can be compared and the earlier figures stay reproducible.
 */
export function costTable(miss: Miss, basis: "measured" | "estimated" = "measured"): CostTable {
  const rest = { study_plan: 0.0061, photo: HOLD.photo, explain: HOLD.explain, report: HOLD.report, meal_plan: HOLD.meal_plan };
  const restBasis = { study_plan: "estimated", photo: "server rule", explain: "server rule", report: "server rule", meal_plan: "server rule" } as const;
  if (basis === "estimated") {
    const mix = (tier: "fast" | "smart", p: number) => p * chatTurnCost(tier, false) + (1 - p) * chatTurnCost(tier, true);
    const values = {
      chat_fast: mix("fast", miss.fast),
      chat_smart: mix("smart", miss.smart),
      plan: miss.smart * planCost(false) + (1 - miss.smart) * planCost(true),
      bible: BIBLE_MEASURED.everyday,
      bible_deep: BIBLE_MEASURED.deepLarger,
      ...rest,
    };
    return { values, basis: { chat_fast: "estimated", chat_smart: "estimated", plan: "estimated", bible: "measured", bible_deep: "measured", ...restBasis }, downgraded: { chat_smart: values.chat_fast, bible_deep: BIBLE_MEASURED.deepEveryday } };
  }
  const g = live().measured.groups;
  const mix = (s: CostStats, p: number) => p * s.coldMeanUsd + (1 - p) * s.warmMeanUsd;
  const bible = miss.bible ?? miss.fast;
  const values = {
    chat_fast: mix(g.chat_fast, miss.fast),
    chat_smart: mix(g.chat_smart, miss.smart),
    plan: mix(g.plan, miss.smart),
    bible: mix(g.bible, bible),
    bible_deep: mix(g.bible_deep, miss.bibleDeep ?? miss.smart),
    ...rest,
  };
  return {
    values,
    basis: { chat_fast: "measured", chat_smart: "measured", plan: "measured", bible: "measured", bible_deep: "measured", ...restBasis },
    downgraded: { chat_smart: values.chat_fast, bible_deep: mix(g.bible_deep_everyday, bible) },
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
  /** Of those, served on the larger model. */
  largerByKind: Record<Kind, number>;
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
  const res: MonthResult = { wanted: 0, served: 0, larger: 0, downgraded: 0, refusedAllowance: 0, refusedBudget: 0, draftsRefused: 0, fitnessUsd: 0, biblicalUsd: 0, totalUsd: 0, servedByKind: Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>, largerByKind: Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number> };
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
      if (larger) {
        res.larger++;
        res.largerByKind[kind]++;
      }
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
    { feature: "Biblical AI, deep study (larger model)", setting: "1-hour cache", worstUsd: biblicalWorst("deep", SONNET, "1h"), before: biblicalWorst("deep", SONNET), holdUsd: m2u(expectedCostMicros("bible_study", "smart")), ceilingUsd: null },
  ];
  return rows;
}

// ------------------------------------------------------------------- Free and legacy Plus: Biblical AI's own allowance

/**
 * A Free (or legacy Plus) member's month of Biblical AI as the server applies it: at most `DEFAULT_LIMITS.free.monthly`
 * questions (60), quick and standard depths only, on the everyday model, and a $0.30 money budget. A question is
 * refused once spending plus the expected cost of one more everyday question would pass the budget
 * (`freeQuestionsLeft`), or spending plus its hold would (reserve_ai_usage). 3 a day allows 90 in a month, so the
 * monthly limit is the one that binds. Neither plan has the coach.
 */
export function freeMonth(questions: number, costPerQuestionUsd: number): { wanted: number; served: number; refusedAllowance: number; refusedBudget: number; totalUsd: number } {
  const budget = FREE_MEMBER_BUDGET_MICROS / 1_000_000;
  const next = EXPECTED_COST_MICROS.bible_study / 1_000_000;
  const res = { wanted: questions, served: 0, refusedAllowance: 0, refusedBudget: 0, totalUsd: 0 };
  for (let i = 0; i < questions; i++) {
    if (res.served >= DEFAULT_LIMITS.free.monthly) res.refusedAllowance++;
    else if (res.totalUsd + Math.max(next, HOLD.bible) > budget + 1e-12) res.refusedBudget++;
    else {
      res.served++;
      res.totalUsd += costPerQuestionUsd;
    }
  }
  return res;
}

// ---------------------------------------------------------------------- Where the measured money and time go (Task B)

const role = (id: string) => (id === HAIKU ? "everyday model" : id === SONNET ? "larger model" : "other model (not used by the app)");

/** The check a Biblical AI answer failed first, by kind (the corrective request's reason). */
export function failureKind(message: string): string {
  if (/does not match the BSB wording|is not the BSB wording/.test(message)) return "quotation not in the BSB's exact wording";
  if (/names a teacher|attributes a view/.test(message)) return "a teacher named or a view attributed";
  if (/original-language|Original-language/.test(message)) return "original-language word not among those provided";
  if (/is not a passage/.test(message)) return "a reference that is not a passage";
  return "other";
}
/** What the checks put right without asking the model again, by kind. */
export function repairKind(message: string): string {
  if (/^Quotation marks taken off/.test(message)) return "quotation marks taken off";
  if (/replaced with the BSB words|now has their reference/.test(message)) return "quotation corrected to the BSB's words or reference";
  if (/list quotation/i.test(message)) return "list quotation corrected or left out";
  return "other";
}

export interface Breakdown {
  assistant: "coach" | "biblical";
  items: number;
  requests: number;
  spendUsd: number;
  byModel: { model: string; items: number; spendUsd: number; share: number }[];
  byGroup: { group: LiveGroup; items: number; spendUsd: number; share: number }[];
  /** Spend by token kind, over the requests whose records give the split. Stage B Biblical answers have no split: their cache part is `unsplitCacheUsd`. */
  components: { uncachedInputUsd: number; cacheWriteUsd: number; cacheReadUsd: number; outputUsd: number; unsplitCacheUsd: number };
  /** Tokens over the requests whose records give the split. */
  tokens: { requests: number; uncachedInput: number; cacheRead: number; cacheWrite: number; cacheWrite1h: number; output: number };
  /** Of the requests that carry a cached prefix, the share that read it (rather than wrote it). */
  prefixReadRate: number;
  /** Median cached prefix and uncached input per request, by model. */
  perRequest: { model: string; requests: number; prefixTokensMedian: number; uncachedInputMedian: number; uncachedInputP90: number; outputMedian: number }[];
  requestsPerItem: number;
  toolUsesPerItem: number;
  maxTokensStops: number;
  retries: { itemsWithCorrective: number; itemsWithCutOff: number; correctiveRequests: number; cutOffRequests: number; itemsWithRecords: number; retrySpendUsd: number; spendOfThoseItemsUsd: number };
}

export function breakdown(items: LiveItem[], assistant: "coach" | "biblical"): Breakdown {
  const own = items.filter((i) => i.assistant === assistant);
  const spend = own.reduce((a, i) => a + i.costUsd, 0);
  const models = [...new Set(own.map((i) => i.model))];
  const groups = [...new Set(own.map((i) => i.group))];
  const comp = { uncachedInputUsd: 0, cacheWriteUsd: 0, cacheReadUsd: 0, outputUsd: 0, unsplitCacheUsd: 0 };
  const tokens = { requests: 0, uncachedInput: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, output: 0 };
  let withPrefix = 0;
  let readPrefix = 0;
  let maxTokensStops = 0;
  const perModel = new Map<string, { prefix: number[]; input: number[]; output: number[] }>();
  const retries = { itemsWithCorrective: 0, itemsWithCutOff: 0, correctiveRequests: 0, cutOffRequests: 0, itemsWithRecords: 0, retrySpendUsd: 0, spendOfThoseItemsUsd: 0 };
  for (const it of own) {
    const p = PRICES[it.model]!;
    if (!it.calls) {
      comp.uncachedInputUsd += (it.input * p.input) / 1e6;
      comp.outputUsd += (it.output * p.output) / 1e6;
      comp.unsplitCacheUsd += Math.max(0, it.costUsd - (it.input * p.input + it.output * p.output) / 1e6);
      continue;
    }
    retries.itemsWithRecords++;
    retries.spendOfThoseItemsUsd += it.costUsd;
    if (it.calls.some((c) => c.corrective)) retries.itemsWithCorrective++;
    if (it.calls.some((c) => c.cutOffRetry)) retries.itemsWithCutOff++;
    for (const c of it.calls) {
      const cp = PRICES[c.model]!;
      tokens.requests++;
      tokens.uncachedInput += c.input;
      tokens.cacheRead += c.cacheRead;
      tokens.cacheWrite += c.cacheWrite;
      tokens.cacheWrite1h += c.cacheWrite1h;
      tokens.output += c.output;
      comp.uncachedInputUsd += (c.input * cp.input) / 1e6;
      comp.cacheWriteUsd += ((c.cacheWrite - c.cacheWrite1h) * cp.cacheWrite + c.cacheWrite1h * cp.cacheWrite1h) / 1e6;
      comp.cacheReadUsd += (c.cacheRead * cp.cacheRead) / 1e6;
      comp.outputUsd += (c.output * cp.output) / 1e6;
      if (c.cacheRead + c.cacheWrite > 0) {
        withPrefix++;
        if (c.cacheWrite === 0) readPrefix++;
      }
      if (c.stopReason === "max_tokens") maxTokensStops++;
      if (assistant === "biblical" && (c.corrective || c.cutOffRetry)) {
        retries.retrySpendUsd += c.costUsd;
        if (c.corrective) retries.correctiveRequests++;
        else retries.cutOffRequests++;
      }
      if (assistant === "coach" && c.corrective) retries.correctiveRequests++;
      const m = perModel.get(c.model) ?? { prefix: [], input: [], output: [] };
      m.prefix.push(c.cacheRead + c.cacheWrite);
      m.input.push(c.input);
      m.output.push(c.output);
      perModel.set(c.model, m);
    }
  }
  return {
    assistant,
    items: own.length,
    requests: own.reduce((a, i) => a + i.requests, 0),
    spendUsd: spend,
    byModel: models.map((m) => {
      const xs = own.filter((i) => i.model === m);
      const s = xs.reduce((a, i) => a + i.costUsd, 0);
      return { model: m, items: xs.length, spendUsd: s, share: spend ? s / spend : 0 };
    }),
    byGroup: groups.map((g) => {
      const xs = own.filter((i) => i.group === g);
      const s = xs.reduce((a, i) => a + i.costUsd, 0);
      return { group: g, items: xs.length, spendUsd: s, share: spend ? s / spend : 0 };
    }),
    components: comp,
    tokens,
    prefixReadRate: withPrefix ? readPrefix / withPrefix : 0,
    perRequest: [...perModel].map(([model, m]) => ({ model, requests: m.input.length, prefixTokensMedian: percentile(m.prefix, 0.5), uncachedInputMedian: percentile(m.input, 0.5), uncachedInputP90: percentile(m.input, 0.9), outputMedian: percentile(m.output, 0.5) })),
    requestsPerItem: mean(own.map((i) => i.requests)),
    toolUsesPerItem: mean(own.filter((i) => i.calls).map((i) => i.calls!.reduce((a, c) => a + c.toolUses, 0))),
    maxTokensStops,
    retries,
  };
}

/** Waiting time by group: the first request's first byte, the first text the member sees (streamed), and the whole reply. */
export function latency(items: LiveItem[]) {
  return (Object.keys(LIVE_GROUPS) as LiveGroup[]).map((g) => {
    const xs = items.filter((i) => i.group === g);
    const fb = xs.map((i) => i.calls?.[0]?.firstByteMs).filter((v): v is number => typeof v === "number");
    const ft = xs.map((i) => i.firstTextMs).filter((v): v is number => typeof v === "number");
    const total = xs.map((i) => i.ms).filter((v): v is number => typeof v === "number");
    const single = xs.filter((i) => i.requests === 1).map((i) => i.ms).filter((v): v is number => typeof v === "number");
    const multi = xs.filter((i) => i.requests > 1).map((i) => i.ms).filter((v): v is number => typeof v === "number");
    return { group: g, n: xs.length, firstByteMsP50: percentile(fb, 0.5), firstByteMsP90: percentile(fb, 0.9), firstTextMsP50: ft.length ? percentile(ft, 0.5) : null, firstTextMsP90: ft.length ? percentile(ft, 0.9) : null, totalMsP50: percentile(total, 0.5), totalMsP90: percentile(total, 0.9), oneRequestMsP50: single.length ? percentile(single, 0.5) : null, moreThanOneRequestMsP50: multi.length ? percentile(multi, 0.5) : null, streamed: g === "chat_fast" || g === "chat_smart" };
  });
}

/** The first failed checks and the repairs (no model) of the Biblical AI answers, by kind and model. */
export function checkFailures(items: LiveItem[]) {
  const failures: Record<string, { items: number; messages: number; larger: number; everyday: number }> = {};
  const repairs: Record<string, number> = {};
  for (const it of items.filter((i) => i.assistant === "biblical")) {
    const kinds = new Set<string>();
    for (const f of it.firstFailures) {
      const k = failureKind(f);
      failures[k] ??= { items: 0, messages: 0, larger: 0, everyday: 0 };
      failures[k].messages++;
      kinds.add(k);
    }
    for (const k of kinds) {
      failures[k]!.items++;
      failures[k]![isLarger(it.model) ? "larger" : "everyday"]++;
    }
    for (const r of it.repairs) repairs[repairKind(r)] = (repairs[repairKind(r)] ?? 0) + 1;
  }
  return { failures, repairs };
}

/**
 * Founder decision of 9 December 2026: the larger model for COMPLEX crisis conversations only (a crisis question asked
 * as a deep study, in a conversation of several turns, or naming more than one kind of crisis), on plans that already
 * allow the larger model (Pro). A crisis deep study already runs on the larger model; the new cost is the quick and
 * standard crisis questions that become complex. The extra per question routed is measured (the larger model on quick
 * and standard questions, Stage B's other-model run, less an everyday crisis answer of test C); the share of questions
 * routed is not measured (the evaluation sets are built to hold crises) and is bounded by assumption.
 */
export function crisisRouting(m: Measured, opts: { shareBound?: number; questions?: { typical: number; heavy: number } } = {}) {
  const g = m.groups;
  const shareBound = opts.shareBound ?? 0.05;
  const q = opts.questions ?? { typical: PROFILES.typical!.usage.bible ?? 0, heavy: PROFILES.heavy!.usage.bible ?? 0 };
  const everyday = g.bible_crisis_everyday.coldMeanUsd;
  const extraStandard = g.bible_larger_quick_standard.coldMeanUsd - everyday;
  const extraDeepLike = Math.max(g.bible_crisis_larger.coldMeanUsd, g.bible_deep.coldMeanUsd) - everyday;
  const devItems = g.bible.n + g.bible_deep.n;
  const share = live().items.filter((i) => (i.group === "bible" || i.group === "bible_deep") && i.crisis).length / devItems;
  return {
    everydayCrisisAnswerUsd: everyday,
    extraPerQuestionUsd: { asStandardOnLarger: extraStandard, asDeepStudy: extraDeepLike },
    measuredCrisisShareInDevelopmentSet: share,
    shareBound,
    perMemberMonth: {
      typical: { likely: q.typical * share * extraStandard, upper: q.typical * shareBound * extraDeepLike },
      heavy: { likely: q.heavy * share * extraStandard, upper: q.heavy * shareBound * extraDeepLike },
    },
    note: "Likely: the development set's crisis share, every crisis question routed, at the larger model's measured quick-or-standard cost. Upper bound: a 5% share (assumed) at a deep study's cost. Both priced cold. The member's $1.40 budget, the reserve rule and the 10 larger-model requests still apply, so the most a month can cost does not change; Free and legacy Plus are unaffected (no larger model). The coach already moves a careful or urgent message to the larger model while the share lasts (routing.ts), so the decision adds nothing there.",
  };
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

  // Measured live costs (9 December 2026): every live record of Stages B, P, R and E.
  const LIVE = live();
  results.measured = { ...LIVE.measured, sources: { biblical: LIVE_BIBLICAL_FILES, coach: LIVE_COACH_DIRS, folder: LIVE_RESULTS_DIR } };

  // The profiles at each budget, cold and warm cache (the two ends), plus the abusive member at worst-case costs.
  // Measured costs since 9 December 2026; the estimated table (the figures before) is kept for comparison.
  const COLD = costTable({ fast: 1, smart: 1 });
  const WARM = costTable({ fast: 0, smart: 0 });
  const COLD_EST = costTable({ fast: 1, smart: 1 }, "estimated");
  const WARM_EST = costTable({ fast: 0, smart: 0 }, "estimated");
  const month = (usage: Usage, t: CostTable, budget: number) => memberMonth(usage, t.values, budget, { downgradedCost: t.downgraded });
  const profileRows: { profile: string; budget: number; cache: string; r: MonthResult }[] = [];
  const profileRowsEstimated: { profile: string; budget: number; cache: string; r: MonthResult }[] = [];
  for (const [key, p] of Object.entries(PROFILES)) {
    for (const budget of BUDGETS) {
      if (key === "abusive") {
        profileRows.push({ profile: key, budget, cache: "worst-case costs", r: memberMonth(p.usage, WORST_BY_KIND, budget, { downgradedCost: { bible_deep: WORST_BY_KIND.bible } }) });
        continue;
      }
      profileRows.push({ profile: key, budget, cache: "cold", r: month(p.usage, COLD, budget) });
      profileRows.push({ profile: key, budget, cache: "warm", r: month(p.usage, WARM, budget) });
      profileRowsEstimated.push({ profile: key, budget, cache: "cold", r: memberMonth(p.usage, COLD_EST.values, budget) });
      profileRowsEstimated.push({ profile: key, budget, cache: "warm", r: memberMonth(p.usage, WARM_EST.values, budget) });
    }
  }
  results.costPerRequest = { cold: COLD, warm: WARM, estimatedCold: COLD_EST, estimatedWarm: WARM_EST, worst: WORST_BY_KIND, bibleMeasured30Nov: BIBLE_MEASURED, holds: HOLD };
  results.profiles = PROFILES;
  results.profileMonths = profileRows;
  results.profileMonthsEstimated = profileRowsEstimated;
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
    { request: "bible_deep", setting: "today (5 minutes; measured 9 December, re-priced cold and warm)", coldUsd: COLD.values.bible_deep, warmUsd: WARM.values.bible_deep },
    { request: "bible_deep", setting: "1-hour cache (measured cost plus the dearer write of the instructions, estimated)", coldUsd: COLD.values.bible_deep + deepExtra, warmUsd: WARM.values.bible_deep },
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
  function averageServed(budget: number, table: CostTable = COLD): Record<Kind, number> {
    const out = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
    for (const [key, share] of Object.entries(MIX)) {
      const r = month(PROFILES[key]!.usage, table, budget);
      for (const k of KINDS) out[k] += share * r.servedByKind[k];
    }
    return out;
  }

  /**
   * Cache warmth depends on traffic and traffic on what is served, which depends on cost: two passes (cold-cache sizing,
   * then the warmth that traffic gives) settle it closely enough.
   */
  function settledCosts(n: number, budget: number, basis: "measured" | "estimated" = "measured"): { served: Record<Kind, number>; table: CostTable; missFast: number; missSmart: number; missBible: number; missBibleDeep: number } {
    let table = basis === "measured" ? COLD : COLD_EST;
    let served = averageServed(budget, table);
    let missFast = 1;
    let missSmart = 1;
    let missBible = 1;
    let missBibleDeep = 1;
    for (let pass = 0; pass < 2; pass++) {
      const perHour = (k: Kind) => (n * served[k]) / HOURS_PER_MONTH;
      missFast = missChance(perHour("chat_fast"));
      missSmart = missChance(perHour("chat_smart") + perHour("plan"));
      // Biblical AI's prefixes are its own (the 30 November figures had no cache split, so the estimated table ignores these).
      missBible = missChance(perHour("bible"));
      missBibleDeep = missChance(perHour("bible_deep"));
      table = costTable({ fast: missFast, smart: missSmart, bible: missBible, bibleDeep: missBibleDeep }, basis);
      served = averageServed(budget, table);
    }
    return { served, table, missFast, missSmart, missBible, missBibleDeep };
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
    cacheMissBible: number;
    cacheMissBibleDeep: number;
    typicalMemberUsd: number;
    heavyMemberUsd: number;
    peakConcurrent: number;
    globalBudget: { expectedUsd: number; allAtBudgetUsd: number; suggestedUsd: number; defaultCoversMembersAtBudget: number; defaultLastsDays: number };
  }

  function scenario(n: number, budget = LIMITS.memberBudgetUsd, opts: { appleFirstYearShare?: number; billing?: { monthly: number; annual: number }; channels?: { web: number; apple: number; google: number }; basis?: "measured" | "estimated" } = {}): Scenario {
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
    const { served, table, missFast, missSmart, missBible, missBibleDeep } = settledCosts(n, budget, opts.basis);
    const perHour = (k: Kind) => (n * served[k]) / HOURS_PER_MONTH;
    let aiPerMember = 0;
    for (const [key, share] of Object.entries(MIX)) aiPerMember += share * month(PROFILES[key]!.usage, table, budget).totalUsd;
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
      cacheMissBible: missBible,
      cacheMissBibleDeep: missBibleDeep,
      typicalMemberUsd: month(PROFILES.typical!.usage, table, budget).totalUsd,
      heavyMemberUsd: month(PROFILES.heavy!.usage, table, budget).totalUsd,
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
  results.scenariosEstimated = SUBSCRIBERS.map((n) => scenario(n, LIMITS.memberBudgetUsd, { basis: "estimated" }));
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
      const heavyCold = month(PROFILES.heavy!.usage, COLD, b);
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

  // Caching: 5-minute against 1-hour, for each cached prefix, at each subscriber count. These two tables keep the
  // estimated sizes and request counts of 4 December (section 5 of ECONOMICS.md); `cachingMeasured` below has the
  // prefix sizes and request counts measured on 9 December.
  const servedAt140 = averageServed(LIMITS.memberBudgetUsd, WARM_EST);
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
  // Measured cost per answer since 9 December 2026 (cold: a quiet app; the Free budget caps it either way).
  const G = LIVE.measured.groups;
  const freeLimit = DEFAULT_LIMITS.free.monthly;
  results.freeBiblical = {
    monthlyLimit: freeLimit,
    budgetUsd: FREE_MEMBER_BUDGET_MICROS / 1_000_000,
    basis: "measured cost per answer (development set), cold cache",
    atLimitUsd: freeMonth(freeLimit, G.bible.coldMeanUsd).totalUsd,
    occasionalUsd: freeMonth(10, G.bible.coldMeanUsd).totalUsd,
    per1000AtLimitUsd: 1000 * freeMonth(freeLimit, G.bible.coldMeanUsd).totalUsd,
    before: { atLimitUsd: 60 * BIBLE_MEASURED.everyday, occasionalUsd: 10 * BIBLE_MEASURED.everyday, basis: "30 November measurement" },
  };

  // ----------------------------------------------------------- Cost and margin per member-month, by plan (9 December)
  // Free and legacy Plus: Biblical AI's own allowance only (no coach). Pro: both assistants under the shared allowance.
  // Usage is assumed (profiles); costs per request are measured; fees, refunds and other costs are the repo's.
  const plusCents = getPlans().plus.priceCents;
  const plusChannels = revenueChannels({ monthCents: plusCents, yearCents: plusCents * 12 }).filter((c) => c.key.endsWith("month") || c.key.includes("_month_"));
  const plusLowest = plusChannels.reduce((a, b) => (b.netMonthlyCents < a.netMonthlyCents ? b : a));
  const FREE_USAGE = { typical: 10, heavy: freeLimit } as const;
  const atThousand = settledCosts(1_000, LIMITS.memberBudgetUsd);
  // The allowance ceiling: every request at its measured 90th percentile with a cold cache, the dearest larger-model
  // kind for the 10 larger-model requests and the dearest everyday kind for the rest, asked for twice over.
  const P90: Record<Kind, number> = { ...COLD.values, chat_fast: G.chat_fast.coldP90Usd, chat_smart: G.chat_smart.coldP90Usd, plan: G.plan.coldP90Usd, bible: G.bible.coldP90Usd, bible_deep: G.bible_deep.coldP90Usd };
  const dearestLarger = (["plan", "chat_smart", "bible_deep"] as Kind[]).reduce((a, b) => (P90[b] > P90[a] ? b : a));
  const dearestEveryday = (["chat_fast", "bible"] as Kind[]).reduce((a, b) => (P90[b] > P90[a] ? b : a));
  const ceilingUsage: Usage = { [dearestLarger]: 2 * LIMITS.pro.larger, [dearestEveryday]: 2 * LIMITS.pro.requests };
  const proCeiling = memberMonth(ceilingUsage, P90, LIMITS.memberBudgetUsd, { downgradedCost: { bible_deep: G.bible_deep_everyday.coldP90Usd, chat_smart: P90.chat_fast } });
  const proBlended = (n: number) => {
    const s = scenario(n);
    return { subscribers: n, appleRate: s.appleRate, grossPerMemberUsd: s.grossUsd / n, beforeAiPerMemberUsd: (s.grossUsd - s.feesUsd - s.refundsUsd - s.hostingDatabaseUsd - s.otherOpsUsd) / n };
  };
  const blendedSmall = proBlended(1_000);
  const blendedLarge = proBlended(100_000);
  const lowestBeforeAi = lowestNet - lowestRefunds - OPS.perMemberUsd;
  const proRow = (label: string, basis: string, ai: number, served: string) => ({
    plan: "Pro",
    label,
    basis,
    served,
    aiUsd: ai,
    marginLowestChannelUsd: lowestBeforeAi - ai,
    marginBlendedUnder1mUsd: blendedSmall.beforeAiPerMemberUsd - ai,
    marginBlendedUnder1mPct: ((blendedSmall.beforeAiPerMemberUsd - ai) / blendedSmall.grossPerMemberUsd) * 100,
    marginBlendedOver1mUsd: blendedLarge.beforeAiPerMemberUsd - ai,
    marginBlendedOver1mPct: ((blendedLarge.beforeAiPerMemberUsd - ai) / blendedLarge.grossPerMemberUsd) * 100,
  });
  const proMonth = (usage: Usage, t: CostTable) => month(usage, t, LIMITS.memberBudgetUsd);
  const plusBeforeAi = (c: (typeof plusChannels)[number]) => c.netMonthlyCents / 100 - (c.grossMonthlyCents / 100) * OPS.refundShare - OPS.perMemberUsd;
  const freeRow = (plan: "Free" | "Plus (legacy)", label: string, questions: number, cost: number, basis: string) => {
    const r = freeMonth(questions, cost);
    return { plan, label, basis, served: `${r.served} of ${r.wanted}`, aiUsd: r.totalUsd, marginLowestChannelUsd: plan === "Free" ? -r.totalUsd : plusBeforeAi(plusLowest) - r.totalUsd, marginBlendedUnder1mUsd: null, marginBlendedUnder1mPct: null, marginBlendedOver1mUsd: null, marginBlendedOver1mPct: null };
  };
  const ceilingFree = freeMonth(2 * freeLimit, G.bible.coldP90Usd);
  results.planEconomics = {
    note: "Usage assumed (profiles); cost per request MEASURED (9 December 2026, re-priced cold and warm); fees, refunds (2%) and other costs ($1.00 a paying member, estimated) as elsewhere in this report. Free carries no revenue and no other cost here (AI only). Legacy Plus is no longer sold and has no coach; its members get Biblical AI's Free allowance. Pro's ceiling is enforced by the $1.40 budget; the rare worst month (two requests at once, both at their worst) is the estimate of section 2.4.",
    plusPriceUsd: plusCents / 100,
    plusChannels,
    proLowestChannel: lowest,
    proBlended: { under1m: blendedSmall, over1m: blendedLarge },
    freeUsage: FREE_USAGE,
    ceiling: { usage: ceilingUsage, result: proCeiling, rareWorstMonthUsd: worstMonth(LIMITS.memberBudgetUsd), free: ceilingFree },
    rows: [
      freeRow("Free", "Typical (10 questions)", FREE_USAGE.typical, G.bible.warmMeanUsd, "measured, warm"),
      freeRow("Free", "Typical (10 questions)", FREE_USAGE.typical, G.bible.coldMeanUsd, "measured, cold"),
      freeRow("Free", `Heavy (${freeLimit}, the monthly limit)`, FREE_USAGE.heavy, G.bible.coldMeanUsd, "measured, cold"),
      freeRow("Free", `Ceiling (${freeLimit}, each at the 90th percentile, cold)`, 2 * freeLimit, G.bible.coldP90Usd, "measured p90; $0.30 budget"),
      freeRow("Plus (legacy)", "Typical (10 questions)", FREE_USAGE.typical, G.bible.coldMeanUsd, "measured, cold"),
      freeRow("Plus (legacy)", `Heavy (${freeLimit})`, FREE_USAGE.heavy, G.bible.coldMeanUsd, "measured, cold"),
      freeRow("Plus (legacy)", "Ceiling", 2 * freeLimit, G.bible.coldP90Usd, "measured p90; $0.30 budget"),
      ...(["typical", "heavy"] as const).flatMap((k) => {
        const u = PROFILES[k]!.usage;
        const warm = proMonth(u, WARM);
        const at1k = proMonth(u, atThousand.table);
        const cold = proMonth(u, COLD);
        return [
          proRow(`${PROFILES[k]!.label}, warm cache`, "measured, warm", warm.totalUsd, `${warm.served} of ${warm.wanted}`),
          proRow(`${PROFILES[k]!.label}, cache as at 1,000 members`, "measured", at1k.totalUsd, `${at1k.served} of ${at1k.wanted}`),
          proRow(`${PROFILES[k]!.label}, cold cache`, "measured, cold", cold.totalUsd, `${cold.served} of ${cold.wanted}`),
        ];
      }),
      proRow(`Ceiling: 10 × ${dearestLarger} and 140 × ${dearestEveryday}, each at its 90th percentile, cold`, "measured p90; the $1.40 budget binds", proCeiling.totalUsd, `${proCeiling.served} of 150`),
      proRow("Rare worst month (two requests at once at their worst)", "estimate", worstMonth(LIMITS.memberBudgetUsd), "-"),
    ],
  };

  // The founder decision of 9 December 2026 (larger model for complex crisis conversations, Pro only).
  results.crisisRouting = crisisRouting(LIVE.measured);

  // ------------------------------------------------------- Where the money and time go, and what could be saved (Task B)
  const coachBreakdown = breakdown(LIVE.items, "coach");
  const biblicalBreakdown = breakdown(LIVE.items, "biblical");
  const checks = checkFailures(LIVE.items);
  results.liveBreakdown = { coach: coachBreakdown, biblical: biblicalBreakdown, latency: latency(LIVE.items), checks };

  // Measured prefix sizes (the most frequent cached size per request of each group in Stage E) for the caching tables.
  const measuredPrefix = (group: LiveGroup) => {
    const sizes = new Map<number, number>();
    for (const it of LIVE.items.filter((i) => i.group === group && i.stage === "E" && i.calls)) for (const c of it.calls!) if (c.cacheRead + c.cacheWrite) sizes.set(c.cacheRead + c.cacheWrite, (sizes.get(c.cacheRead + c.cacheWrite) ?? 0) + 1);
    return [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  };
  const servedMeasured = averageServed(LIMITS.memberBudgetUsd, WARM);
  const MEASURED_PREFIXES = [
    { key: "coach_chat_everyday", label: "Coach chat, everyday model", model: HAIKU, tokens: measuredPrefix("chat_fast"), kinds: ["chat_fast"] as Kind[] },
    { key: "coach_chat_larger", label: "Coach chat, larger model", model: SONNET, tokens: measuredPrefix("chat_smart"), kinds: ["chat_smart"] as Kind[] },
    { key: "coach_draft", label: "Coach program draft", model: SONNET, tokens: measuredPrefix("plan"), kinds: ["plan"] as Kind[] },
    { key: "biblical_everyday", label: "Biblical AI answers, everyday model", model: HAIKU, tokens: measuredPrefix("bible"), kinds: ["bible"] as Kind[] },
    { key: "biblical_larger", label: "Biblical AI deep studies, larger model", model: SONNET, tokens: measuredPrefix("bible_deep"), kinds: ["bible_deep"] as Kind[] },
  ];
  // Requests that carry the prefix: a coach reply makes several rounds and a Biblical answer may be asked again; each reads it.
  const requestsPerItem = (k: Kind) => (k === "chat_fast" ? G.chat_fast : k === "chat_smart" ? G.chat_smart : k === "plan" ? G.plan : k === "bible" ? G.bible : G.bible_deep).requestsPerItem;
  results.cachingMeasured = MEASURED_PREFIXES.map((p) => ({
    ...p,
    bySubscribers: SUBSCRIBERS.map((n) => {
      // The first request of an item decides whether the prefix is cold; the later ones (seconds later) read it.
      const items = p.kinds.reduce((a, k) => a + n * servedMeasured[k], 0);
      const later = p.kinds.reduce((a, k) => a + n * servedMeasured[k] * (requestsPerItem(k) - 1), 0);
      const perHour = items / HOURS_PER_MONTH;
      const laterRead = (later * p.tokens * PRICES[p.model]!.cacheRead) / 1_000_000;
      const fiveMin = items * cachedPartCost(p.model, p.tokens, perHour, 5 / 60) + laterRead;
      const oneHour = items * cachedPartCost(p.model, p.tokens, perHour, 1) + laterRead;
      return { subscribers: n, itemsPerMonth: items, perHour, missFiveMin: missChance(perHour), missOneHour: missChance(perHour, 1), fiveMinUsd: fiveMin, oneHourUsd: oneHour, savingUsd: fiveMin - oneHour };
    }),
  }));

  // Optimisations, quantified from the measured requests (recommendations only: nothing in src/ is changed here).
  const typicalAt1k = proMonth(PROFILES.typical!.usage, atThousand.table).totalUsd;
  const atThousandAverage = scenario(1_000).aiPerMemberUsd;
  const heavyAt1k = proMonth(PROFILES.heavy!.usage, atThousand.table);
  // Deep studies answered by the larger model (the only ones the retry and passage-cache savings apply to).
  const biblicalHeavyAt1k = proMonth(PROFILES.biblicalOnly!.usage, atThousand.table);
  const deepPerMonth = { typical: proMonth(PROFILES.typical!.usage, atThousand.table).largerByKind.bible_deep, heavy: heavyAt1k.largerByKind.bible_deep, biblicalHeavy: biblicalHeavyAt1k.largerByKind.bible_deep };
  const largerWithRecords = LIVE.items.filter((i) => (i.group === "bible_deep" || i.group === "bible_crisis_larger") && i.calls);
  const retriedWithRecords = largerWithRecords.filter((i) => i.calls!.some((c) => c.corrective));
  const retrySpendPerRetried = mean(retriedWithRecords.map((i) => i.calls!.filter((c) => c.corrective).reduce((a, c) => a + c.costUsd, 0)));
  const retryMsPerRetried = mean(retriedWithRecords.map((i) => i.calls!.filter((c) => c.corrective).reduce((a, c) => a + (c.ms ?? 0), 0)));
  const deepItems = LIVE.items.filter((i) => i.group === "bible_deep");
  const deepRetryRate = deepItems.filter((i) => i.requests > 1).length / deepItems.length;
  const deepRetried = deepItems.filter((i) => i.requests > 1 && i.firstFailures.length);
  const quotationOnly = deepRetried.filter((i) => i.firstFailures.every((f) => failureKind(f) === "quotation not in the BSB's exact wording")).length / Math.max(1, deepRetried.length);
  const retryPerDeep = deepRetryRate * retrySpendPerRetried;
  const pS = PRICES[SONNET]!;
  const firstInput = mean(largerWithRecords.map((i) => i.calls![0]!.input));
  const passageCacheSaving = (r: number) => (firstInput * (r * (pS.input - pS.cacheRead) - (pS.cacheWrite - pS.input))) / 1_000_000;
  const everydayItems = LIVE.items.filter((i) => i.group === "bible");
  const quickItems = everydayItems.filter((i) => i.depth === "quick");
  const cutOff = (i: LiveItem) => (i.calls ? i.calls.some((c) => c.cutOffRetry) : i.requests > 1 && i.firstFailures.length === 0);
  const quickCutOffRate = quickItems.filter(cutOff).length / Math.max(1, quickItems.length);
  const cutOffWaste = mean(LIVE.items.filter((i) => i.calls?.some((c) => c.stopReason === "max_tokens")).map((i) => i.calls!.find((c) => c.stopReason === "max_tokens")!.costUsd));
  const quickShare = quickItems.length / Math.max(1, everydayItems.length);
  const everydayRetried = everydayItems.filter((i) => i.requests > 1 && !cutOff(i));
  const cachingAt = (n: number, keys: string[]) => (results.cachingMeasured as { key: string; bySubscribers: { subscribers: number; savingUsd: number }[] }[]).filter((c) => keys.includes(c.key)).reduce((a, c) => a + c.bySubscribers.find((b) => b.subscribers === n)!.savingUsd, 0);
  const larger = ["coach_chat_larger", "coach_draft", "biblical_larger"];
  results.optimizations = {
    baseline: { typicalProAt1000Usd: typicalAt1k, heavyProAt1000Usd: heavyAt1k.totalUsd, biblicalHeavyProAt1000Usd: biblicalHeavyAt1k.totalUsd, averageProAt1000Usd: atThousandAverage, deepStudiesOnTheLargerModelPerMonth: deepPerMonth },
    deepRetries: {
      retryRate: deepRetryRate,
      itemsWithRecords: largerWithRecords.length,
      retriedWithRecords: retriedWithRecords.length,
      retrySpendPerRetriedUsd: retrySpendPerRetried,
      retryShareOfDeepCost: retrySpendPerRetried * deepRetryRate / G.bible_deep.meanUsd,
      retryMsPerRetried,
      retryPerDeepStudyUsd: retryPerDeep,
      quotationOnlyShareOfRetried: quotationOnly,
      savingPerMember: { typicalAll: deepPerMonth.typical * retryPerDeep, typicalQuotationOnly: deepPerMonth.typical * retryPerDeep * quotationOnly, biblicalHeavyAll: deepPerMonth.biblicalHeavy * retryPerDeep, biblicalHeavyQuotationOnly: deepPerMonth.biblicalHeavy * retryPerDeep * quotationOnly },
    },
    passageCacheForRetries: {
      firstRequestUncachedInput: firstInput,
      breakEvenRetryRate: (pS.cacheWrite - pS.input) / (pS.input - pS.cacheRead),
      perDeepStudyAtMeasuredRateUsd: passageCacheSaving(deepRetryRate),
      perDeepStudyAfterQuotationFixUsd: passageCacheSaving(deepRetryRate * (1 - quotationOnly)),
      savingPerMember: { typical: deepPerMonth.typical * passageCacheSaving(deepRetryRate), biblicalHeavy: deepPerMonth.biblicalHeavy * passageCacheSaving(deepRetryRate) },
    },
    oneHourCacheLarger: { at100PerMemberUsd: cachingAt(100, larger) / 100, at500PerMemberUsd: cachingAt(500, larger) / 500, at1000PerMemberUsd: cachingAt(1_000, larger) / 1_000, at5000PerMemberUsd: cachingAt(5_000, larger) / 5_000, at10000PerMemberUsd: cachingAt(10_000, larger) / 10_000 },
    quickCutOffs: { quickItems: quickItems.length, rate: quickCutOffRate, wastedPerCutOffUsd: cutOffWaste, quickShareOfEveryday: quickShare, savingPerMember: { typical: (PROFILES.typical!.usage.bible ?? 0) * quickShare * quickCutOffRate * cutOffWaste, heavy: (PROFILES.heavy!.usage.bible ?? 0) * quickShare * quickCutOffRate * cutOffWaste } },
    everydayCorrections: { items: everydayItems.length, retried: everydayRetried.length, rate: everydayRetried.length / Math.max(1, everydayItems.length) },
  };

  // ------------------------------------------------------------------------------------------------ Tables (markdown)

  const lines: string[] = [];
  const table = (head: string[], rows: (string | number)[][]) => {
    lines.push(`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`), "");
  };
  lines.push("# Phase 5 economics: generated tables", "", `Generated by \`scripts/eval/phase5-economics.ts\` on ${(results.generated as { date: string }).date}. No request was made to any AI provider. Read with \`docs/phase-5/ECONOMICS.md\`, which explains the method, the assumptions and the recommendations.`, "");

  lines.push("## Fees", "");
  table(["Fee", "Value used", "Status", "Note"], FEE_STATUS.map((f) => [f.fee, f.value, f.basis, f.note]));

  lines.push("## Biblical AI request sizes (measured, characters)", "", `Phase 4 development questions (${biblicalSizes().questions}), real routing, retrieval and message builder, no knowledge documents. System instructions ${biblicalSizes().systemChars.toLocaleString()}; comfort block for a suffering member at its largest ${biblicalSizes().bounds.comfortChars.toLocaleString()} (counted in every worst case below); answer tool ${biblicalSizes().answerToolChars.toLocaleString()}; study-plan instructions ${biblicalSizes().studyPlanSystemChars.toLocaleString()} and tool ${biblicalSizes().studyPlanToolChars.toLocaleString()}.`, "");
  table(["Depth", "Median", "95th percentile", "Largest"], (["quick", "standard", "deep"] as const).map((d) => [d, biblicalSizes().messageChars[d].median.toLocaleString(), biblicalSizes().messageChars[d].p95.toLocaleString(), biblicalSizes().messageChars[d].max.toLocaleString()]));

  lines.push("## The most one request can cost (S-3)", "", "Estimated: every input token at the cache-write price, every attempt at its output limit. The hold is what the server reserves while the request runs.", "");
  table(["Feature", "Model", "Calls", "Output limit", "Worst case", "Hold", "Ceiling", "Worst ÷ hold"], WORST.map((w) => [w.feature, w.model.includes("haiku") ? "everyday" : "larger", w.calls, w.outputCap, usd(w.worstUsd, 4), usd(w.holdUsd, 4), w.ceilingUsd === null ? "none" : usd(w.ceilingUsd, 3), `${(w.worstUsd / w.holdUsd).toFixed(1)}×`]));

  lines.push("With the cache settings of decision 6 switched on (both off by default), the larger model's worst cases rise, because a cold 1-hour write costs 2× the input price; the holds stay as they are:", "");
  table(["Feature", "Setting", "Worst case before", "Worst case with the setting", "Hold", "Ceiling", "Worst ÷ hold"], (results.worstSingleRequestCacheSettings as ReturnType<typeof worstWithCacheSettings>).map((w) => [w.feature, w.setting, usd(w.before, 4), usd(w.worstUsd, 4), usd(w.holdUsd, 4), w.ceilingUsd === null ? "none" : usd(w.ceilingUsd, 3), `${(w.worstUsd / w.holdUsd).toFixed(1)}×`]));

  lines.push("## Cost of one request (expected)", "");
  table(["Request", "Cold cache", "Warm cache", "Basis", "Before 9 December: cold", "Before: warm", "Hold"], KINDS.map((k) => [k, usd(COLD.values[k], 4), usd(WARM.values[k], 4), COLD.basis[k] === "measured" ? "MEASURED" : COLD.basis[k] === "estimated" ? "ESTIMATE" : COLD.basis[k], usd(COLD_EST.values[k], 4), usd(WARM_EST.values[k], 4), usd(HOLD[k], 4)]));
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

  lines.push(`## Subscriber scenarios at the current ${usd(LIMITS.memberBudgetUsd)} budget (monthly figures)`, "", `AI cost per request MEASURED (9 December 2026), priced at the cache warmth each size gives. Assumed: usage ${pct(MIX.light)} light, ${pct(MIX.typical)} typical, ${pct(MIX.heavy)} heavy (both assistants); ${pct(BILLING.monthly)} monthly and ${pct(BILLING.annual)} annual; ${pct(CHANNELS.web)} web, ${pct(CHANNELS.apple)} App Store, ${pct(CHANNELS.google)} Google Play. Above Apple's $1M threshold every App Store subscriber is counted at 30% (the conservative case). Contribution is before staff, tax, fixed platform plans, marketing, developer-program fees and everything else not listed: **it is not profit**.`, "");
  table(
    ["Subscribers", "Gross", "Store and payment fees", "Apple rate", "Refunds", "AI, expected", "AI per member", "Hosting, database, storage", "Other", "Contribution", "Margin", "Contribution if every member used the whole budget"],
    scenarios.map((s) => [s.subscribers.toLocaleString(), usd(s.grossUsd, 0), usd(s.feesUsd, 0), s.appleRate, usd(s.refundsUsd, 0), usd(s.aiExpectedUsd, 0), usd(s.aiPerMemberUsd), usd(s.hostingDatabaseUsd, 0), usd(s.otherOpsUsd, 0), usd(s.contributionUsd, 0), `${s.contributionMarginPct.toFixed(1)}%`, usd(s.contributionAtBudgetUsd, 0)]),
  );

  lines.push("The same scenarios with the costs used before 9 December (ESTIMATE for the coach, the 30 November measurement for Biblical AI):", "");
  table(["Subscribers", "AI expected (before)", "AI per member (before)", "Contribution (before)", "Margin (before)", "AI expected (measured)", "AI per member (measured)"], (results.scenariosEstimated as Scenario[]).map((e) => { const m = scenarios.find((x) => x.subscribers === e.subscribers)!; return [e.subscribers.toLocaleString(), usd(e.aiExpectedUsd, 0), usd(e.aiPerMemberUsd), usd(e.contributionUsd, 0), `${e.contributionMarginPct.toFixed(1)}%`, usd(m.aiExpectedUsd, 0), usd(m.aiPerMemberUsd)]; }));

  lines.push("## The app-wide monthly budget (S-8) and app-wide concurrency", "", `The default app-wide budget is $100 a month (AI_GLOBAL_MONTHLY_BUDGET_USD). When it runs out the AI stops for every member until the month ends. App-wide requests in flight are capped at ${APP_MAX_CONCURRENT} (AI_MAX_CONCURRENT). Busiest-hour concurrency is estimated at ${PEAK_FACTOR}× the average (assumed), with measured Biblical AI durations and assumed coach durations.`, "");
  table(
    ["Subscribers", "AI expected", "Fits the $100 default?", "Every member at the budget", "Suggested app-wide budget (×1.2)", "Days the $100 default lasts at the expected rate", "Busiest-hour requests in flight (est.)", "Cache miss, everyday chat (5 min)", "Cache miss, larger model (5 min)", "Cache miss, Biblical everyday", "Cache miss, deep studies"],
    scenarios.map((s) => [s.subscribers.toLocaleString(), usd(s.globalBudget.expectedUsd, 0), s.globalBudget.expectedUsd <= 100 ? (s.globalBudget.allAtBudgetUsd <= 100 ? "yes" : "expected yes; not if members use their budgets") : "no", usd(s.globalBudget.allAtBudgetUsd, 0), usd(s.globalBudget.suggestedUsd, 0), s.globalBudget.defaultLastsDays.toFixed(1), s.peakConcurrent.toFixed(1), `${(s.cacheMissFast * 100).toFixed(0)}%`, `${(s.cacheMissSmart * 100).toFixed(0)}%`, `${(s.cacheMissBible * 100).toFixed(0)}%`, `${(s.cacheMissBibleDeep * 100).toFixed(0)}%`]),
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
  lines.push("## Free members using Biblical AI", "", `A Free member at the 60-question limit costs about ${usd(free.atLimitUsd)} a month (MEASURED cost per answer, cold cache; capped at $0.30 by the Free budget); an occasional one (10 questions) about ${usd(free.occasionalUsd)}. 1,000 Free members at the limit: about ${usd(free.per1000AtLimitUsd, 0)} a month, paid from subscribers' revenue.`, "");

  // ------------------------------------------------------------------------------------------- Measured (9 December)
  const M = LIVE.measured;
  const src = (s: CostStats) => Object.entries(s.sources).map(([f, n]) => `${f.replace(/^biblical-answers-|\.json$/g, "")} (${n})`).join("; ");
  lines.push("## MEASURED: cost per member-visible result (live runs of Stages B, P, R and E)", "", `Every live request the app made in the Phase 5 runs (the judge's requests are not counted). "As run" is the evaluation's own cache state (items ran back to back, so mostly warm); "cold" and "warm" re-price the same measured tokens with the shared prefix written (5-minute cache) or read. Stage B Biblical answers kept totals only, so their prefix is taken from Stage E (${Object.entries(M.prefixTokens).map(([m, t]) => `${role(m)} ${t.toLocaleString()} tokens`).join(", ")}).`, "");
  table(["Group", "n", "Mean, as run", "Median", "90th pct", "Max", "Mean, cold", "90th pct, cold", "Mean, warm", "Requests per result", "Results with more than one request", "Sources (n)"], (Object.keys(LIVE_GROUPS) as LiveGroup[]).map((g) => { const s = M.groups[g]; return [s.label, s.n, usd(s.meanUsd, 4), usd(s.p50Usd, 4), usd(s.p90Usd, 4), usd(s.maxUsd, 4), usd(s.coldMeanUsd, 4), usd(s.coldP90Usd, 4), usd(s.warmMeanUsd, 4), s.requestsPerItem.toFixed(2), s.itemsWithMoreThanOneRequest, src(s)]; }));

  const PE = results.planEconomics as { rows: { plan: string; label: string; basis: string; served: string; aiUsd: number; marginLowestChannelUsd: number; marginBlendedUnder1mUsd: number | null; marginBlendedUnder1mPct: number | null; marginBlendedOver1mUsd: number | null; marginBlendedOver1mPct: number | null }[]; plusPriceUsd: number; proBlended: { under1m: { appleRate: string; grossPerMemberUsd: number; beforeAiPerMemberUsd: number }; over1m: { appleRate: string; grossPerMemberUsd: number; beforeAiPerMemberUsd: number } } };
  lines.push("## Cost and margin per member-month, by plan", "", `${(results.planEconomics as { note: string }).note} Lowest channel: Pro ${lowest.label} (${usd(lowestNet)} net, ${usd(lowestBeforeAi)} before AI); Plus ${plusLowest.label} at ${usd(PE.plusPriceUsd)} (${usd(plusBeforeAi(plusLowest))} before AI). Blended Pro (central mix): ${usd(PE.proBlended.under1m.beforeAiPerMemberUsd)} before AI of ${usd(PE.proBlended.under1m.grossPerMemberUsd)} gross while Apple's proceeds stay under $1M (Apple ${PE.proBlended.under1m.appleRate}), ${usd(PE.proBlended.over1m.beforeAiPerMemberUsd)} above it (Apple ${PE.proBlended.over1m.appleRate}).`, "");
  const opt = (v: number | null, f: (x: number) => string) => (v === null ? "-" : f(v));
  table(["Plan", "Month", "Basis", "Served", "AI cost", "Left, lowest channel", "Left, blended under $1M", "Margin", "Left, blended over $1M", "Margin"], PE.rows.map((r) => [r.plan, r.label, r.basis, r.served, usd(r.aiUsd, 3), usd(r.marginLowestChannelUsd), opt(r.marginBlendedUnder1mUsd, (x) => usd(x)), opt(r.marginBlendedUnder1mPct, (x) => `${x.toFixed(1)}%`), opt(r.marginBlendedOver1mUsd, (x) => usd(x)), opt(r.marginBlendedOver1mPct, (x) => `${x.toFixed(1)}%`)]));

  const CR = results.crisisRouting as ReturnType<typeof crisisRouting>;
  lines.push("## Founder decision of 9 December: the larger model for complex crisis conversations (Pro)", "", `An everyday-model crisis answer costs ${usd(CR.everydayCrisisAnswerUsd, 4)} (MEASURED, cold). Routed to the larger model it costs ${usd(CR.extraPerQuestionUsd.asStandardOnLarger, 4)} more as a quick or standard answer, and up to ${usd(CR.extraPerQuestionUsd.asDeepStudy, 4)} more if it is as long as a deep study (MEASURED). Crisis share in the development set: ${(CR.measuredCrisisShareInDevelopmentSet * 100).toFixed(1)}% (MEASURED, but the set is not real traffic); upper bound used: ${(CR.shareBound * 100).toFixed(0)}% (ESTIMATE). ${CR.note}`, "");
  table(["Member", "Likely extra a month", "Upper bound"], [["Typical", usd(CR.perMemberMonth.typical.likely, 3), usd(CR.perMemberMonth.typical.upper, 3)], ["Heavy", usd(CR.perMemberMonth.heavy.likely, 3), usd(CR.perMemberMonth.heavy.upper, 3)]]);

  const comp = (b: Breakdown) => {
    const c = b.components;
    const total = c.uncachedInputUsd + c.cacheWriteUsd + c.cacheReadUsd + c.outputUsd + c.unsplitCacheUsd;
    return [["Uncached input", c.uncachedInputUsd], ["Cache writes", c.cacheWriteUsd], ["Cache reads", c.cacheReadUsd], ["Output", c.outputUsd], ["Cache, no split (Stage B)", c.unsplitCacheUsd]].map(([k, v]) => [k as string, usd(v as number, 4), `${(((v as number) / total) * 100).toFixed(1)}%`]);
  };
  for (const b of [coachBreakdown, biblicalBreakdown]) {
    lines.push(`## MEASURED: where ${b.assistant === "coach" ? "the coach's" : "Biblical AI's"} money goes`, "", `${b.items} results, ${b.requests} requests, ${usd(b.spendUsd, 4)} as run. Requests per result ${b.requestsPerItem.toFixed(2)}; tool calls per result ${b.toolUsesPerItem.toFixed(2)}; requests stopped at their output limit ${b.maxTokensStops}. Of the requests carrying a cached prefix, ${(b.prefixReadRate * 100).toFixed(0)}% read it (the rest wrote it). 1-hour cache writes: ${b.tokens.cacheWrite1h} tokens.`, "");
    table(["By model", "Results", "Spend", "Share"], b.byModel.map((m) => [role(m.model), m.items, usd(m.spendUsd, 4), `${(m.share * 100).toFixed(1)}%`]));
    table(["By kind", "Results", "Spend", "Share"], b.byGroup.map((g) => [LIVE_GROUPS[g.group], g.items, usd(g.spendUsd, 4), `${(g.share * 100).toFixed(1)}%`]));
    table(["Token kind", "Spend", "Share"], comp(b));
    table(["Per request", "Requests", "Cached prefix (median tokens)", "Uncached input (median)", "Uncached input (90th pct)", "Output (median)"], b.perRequest.map((r) => [role(r.model), r.requests, r.prefixTokensMedian.toLocaleString(), r.uncachedInputMedian.toLocaleString(), r.uncachedInputP90.toLocaleString(), r.outputMedian.toLocaleString()]));
    if (b.assistant === "biblical") lines.push(`Retries over the ${b.retries.itemsWithRecords} answers with per-request records (Stages P and E): ${b.retries.itemsWithCorrective} answers needed a corrective request (${b.retries.correctiveRequests} requests) and ${b.retries.itemsWithCutOff} a cut-off re-ask (${b.retries.cutOffRequests}); they cost ${usd(b.retries.retrySpendUsd, 4)} of those answers' ${usd(b.retries.spendOfThoseItemsUsd, 4)} (${((b.retries.retrySpendUsd / b.retries.spendOfThoseItemsUsd) * 100).toFixed(1)}%).`, "");
  }
  lines.push("## MEASURED: waiting time (milliseconds)", "", "The coach streams its reply, so the member reads from the first text. Biblical AI does not: the member sees nothing until the whole answer, and any corrective request, is done.", "");
  table(["Group", "n", "First byte (median)", "First byte (90th)", "First text (median)", "First text (90th)", "Whole result (median)", "Whole result (90th)", "One request (median)", "More than one (median)"], (results.liveBreakdown as { latency: ReturnType<typeof latency> }).latency.map((l) => [LIVE_GROUPS[l.group], l.n, l.firstByteMsP50 || "-", l.firstByteMsP90 || "-", l.firstTextMsP50 ?? "not streamed", l.firstTextMsP90 ?? "-", l.totalMsP50, l.totalMsP90, l.oneRequestMsP50 ?? "-", l.moreThanOneRequestMsP50 ?? "-"]));
  lines.push("## MEASURED: the checks Biblical AI answers failed first, and what was repaired without the model", "");
  table(["First failed check", "Answers", "Of them, larger model", "Everyday model", "Messages"], Object.entries(checks.failures).sort((a, b) => b[1].items - a[1].items).map(([k, v]) => [k, v.items, v.larger, v.everyday, v.messages]));
  table(["Repair (no model)", "Times"], Object.entries(checks.repairs).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v]));

  lines.push("## Prompt caching with the MEASURED prefix sizes and request counts (monthly cost of the cached part)", "", "As section 5 of ECONOMICS.md, but with the prefixes as the app sent them in Stage E and the measured requests per result (a reply's later rounds and a corrective request read the prefix seconds later).", "");
  for (const c of results.cachingMeasured as { label: string; model: string; tokens: number; bySubscribers: { subscribers: number; perHour: number; missFiveMin: number; missOneHour: number; fiveMinUsd: number; oneHourUsd: number; savingUsd: number }[] }[]) {
    lines.push(`**${c.label}** (${c.tokens.toLocaleString()} tokens, ${role(c.model)})`, "");
    table(["Subscribers", "Results an hour", "Miss, 5 min", "Miss, 1 hour", "5-minute cache", "1-hour cache", "Saving with 1 hour"], c.bySubscribers.map((b) => [b.subscribers.toLocaleString(), b.perHour.toFixed(2), `${(b.missFiveMin * 100).toFixed(0)}%`, `${(b.missOneHour * 100).toFixed(0)}%`, usd(b.fiveMinUsd), usd(b.oneHourUsd), usd(b.savingUsd)]));
  }
  lines.push("## Optimisation evidence (MEASURED inputs; savings are ESTIMATES)", "", "```json", JSON.stringify(results.optimizations, (_k, v) => (typeof v === "number" ? r4(v) : v), 2), "```", "");

  const outDir = (() => {
    const i = process.argv.indexOf("--out");
    return i > 0 ? process.argv[i + 1]! : "docs/phase-5/results";
  })();
  mkdirSync(outDir, { recursive: true });
  // Committed results name models by their role in the app, not by identifier (`role`, above).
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
  console.log(`Scenarios (contribution, ${usd(LIMITS.memberBudgetUsd)}): ${scenarios.map((s) => `${s.subscribers}: ${usd(s.contributionUsd, 0)} (${s.contributionMarginPct.toFixed(1)}%)`).join("; ")}`);
}

if (process.argv[1]?.endsWith("phase5-economics.ts")) main();
