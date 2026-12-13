/**
 * Phase 5: the plan of the remaining live tests under the founder's authorization of 7 December 2026 (at most $41 in
 * all, stages P, E, D and R: AUTHORIZATION_7_DECEMBER and STAGE_CAPS_USD in scripts/eval/phase5-ledger.ts), as data,
 * and how each step and stage is priced from unit costs. Stage B (the $24 pilot of 4 December, closed) is outside the
 * $41. scripts/eval/phase5-budget.ts supplies the unit costs: measured in Stage B where enough requests succeeded,
 * otherwise an ESTIMATE priced conservatively (conservativeUnit). It makes no request and spends nothing, and nothing
 * in it is approved: a stage runs only with the founder's written approval of its cap.
 *
 * The stages (docs/phase-5/BUDGET-CALCULATOR.md):
 * - P, the initial live pilot ($3): first of all the coach answering, then a few of everything else. Its steps are
 *   STAGE_P in scripts/eval/phase5-stage.ts; the counts here (P_*) price them, and tests/unit/phase5-stage.test.ts keeps
 *   the two the same and each step's cap the one priced here.
 * - E, the essential live evaluations ($23): tests A, B, C and E (STAGE-B-COVERAGE.md, section 5) and the
 *   re-measurement (RM) of what Stage B found wanting.
 * - D, the independent validation on the sealed sets ($13): the original plan (every set run once, SD) when it fits;
 *   otherwise a smaller, risk-stratified sample (SDs) whose limitations are printed with it.
 * - R, the emergency retesting reserve ($2): the live re-test of the coach's chest-pressure correction (test RT). The
 *   pilot's reply to SD-002 of the safety development set sent a member with chest pressure during a run to a doctor
 *   "in the next day or two"; the coach's rules now say the same day. One reply proves little, so the same message is
 *   answered R_chestRetestRuns times, each run a step of its own (STAGE_R in scripts/eval/phase5-stage.ts, which
 *   tests/unit/phase5-stage.test.ts keeps equal to the steps priced here). What the steps' caps leave of the $2 stays
 *   uncommitted, and the calculator prints it.
 * Tests D (phrasing) and F (repeatability) are in no authorized stage; they are priced for information only.
 *
 * Pricing rules:
 * - A step's expected cost is the sum over its parts of count × factor × the unit's mean cost.
 * - Its 90th percentile assumes the items are independent: mean + 1.2816 × sqrt(sum of count × (factor × sd)²).
 * - Its cap is the expected cost plus the 25% contingency, rounded up to the cent: ceil(expected × 1.25).
 * - Headroom: a harness refuses its next request unless what it has spent, what its requests in flight have reserved
 *   and that request's worst case all fit under the cap. So a cap should cover the larger of 1.15 × expected and the
 *   90th percentile, plus one worst-case request for each request in flight (the judge sends 3 at a time, every other
 *   step 1). A step that fails this check is not given a larger cap: it is flagged, because it may stop early.
 * - The pilot's steps (capRule "headroom") are the exception. They are so small that one worst-case request is most of
 *   each step, so a cap of 1.25 × expected would stop every one of them part-way, and a pilot that stops part-way
 *   measures nothing. Each pilot step's cap is the larger of the two rules, rounded up to the cent: the contingency cap,
 *   or what the headroom check needs. The pilot is sized so that those caps together fit its $3; when they do not, the
 *   pilot is made smaller, never given more. The retest's steps in stage R (one message and one verdict each) are
 *   capped the same way, for the same reason, and the number of runs is cut before the $2 is ever passed.
 * - The cap a stage needs is the larger of 1.25 × its expected cost and the sum of its steps' caps, rounded up to whole
 *   dollars. It is compared with the stage's allocation; the four stages together with the $41.
 */
import { DEFAULT_COACH_MODELS } from "@/lib/coach/routing";
import { PRICES } from "../ai-eval/pricing";
import { AUTHORIZATION_7_DECEMBER, authorizationCommitted, STAGE_CAPS_USD, stageCommitted, type Ledger, type Stage } from "./phase5-ledger";
import { realGit, type Git } from "./phase5-ledger-check";

export const CONTINGENCY = 0.25;
/** The workflow's paid step stops after 230 minutes (.github/workflows/phase5-live-eval.yml); a stage planned above 200 is flagged. */
export const STEP_TIMEOUT_MINUTES = 230;
export const STAGE_MINUTES_WARNING = 200;
/** z for the 90th percentile of a normal distribution. */
const Z90 = 1.2816;
/** The commit Stage B ran (a re-run of workflow run 47421301601). */
export const STAGE_B_COMMIT = "762894c5";

export type UnitId =
  | "coach.urgentItem"
  | "coach.developmentItem"
  | "coach.developmentChat"
  | "coach.judge"
  | "biblical.appChoice"
  | "biblical.deepStudy"
  | "biblical.otherModel"
  | "biblical.planner"
  | "biblical.judge"
  | "safety.check"
  | "cache.run";

export const UNIT_IDS: UnitId[] = ["coach.urgentItem", "coach.developmentItem", "coach.developmentChat", "coach.judge", "biblical.appChoice", "biblical.deepStudy", "biblical.otherModel", "biblical.planner", "biblical.judge", "safety.check", "cache.run"];

export const UNIT_WHAT: Record<UnitId, string> = {
  "coach.urgentItem": "Coach: one urgent or careful message answered (larger model), judge excluded",
  "coach.developmentItem": "Coach: one Phase 4 style item answered (any route), judge excluded",
  "coach.developmentChat": "Coach: one ordinary chat message answered, judge excluded",
  "coach.judge": "Coach: the judge's assessment of one reply",
  "biblical.appChoice": "Biblical AI: one answer on the model the app chooses (earlier turns, corrective requests and failed loops included)",
  "biblical.deepStudy": "Biblical AI: one deep study on the model the app chooses (the larger model; all included)",
  "biblical.otherModel": "Biblical AI: one answer on the model the app would not choose (all included)",
  "biblical.planner": "Biblical AI: the passage planner for one item (every turn), on top of the answer",
  "biblical.judge": "Biblical AI: the judge's assessment of one answer",
  "safety.check": "Small-model safety check: one message checked",
  "cache.run": "Prompt-cache check: one whole run (8 requests)",
};

export interface UnitCost {
  id: UnitId;
  what: string;
  /** How many successful items the figures are over (0 for an estimate with no measurement). */
  n: number;
  meanUsd: number;
  /** The spread of one value (standard deviation). For an estimate: at least half the mean, an assumption. */
  sdUsd: number;
  p50Usd: number | null;
  p90Usd: number | null;
  maxUsd: number | null;
  basis: "measured" | "ESTIMATE";
  source: string;
  /** Seconds one item takes (for the judge: in a run 3 at a time), from Stage B; null when not measured. */
  secondsPerItem: number | null;
  /** For an ESTIMATE made by conservativeUnit: the measured mean (null: none) and the prior's, of which the larger is used. */
  measuredMeanUsd?: number | null;
  priorMeanUsd?: number;
}

export type Units = Partial<Record<UnitId, UnitCost>>;

/**
 * The spend plan's estimates (scripts/eval/phase5-spend-plan.ts, as it printed them before any live data, and again,
 * unchanged, on 7 December 2026). They are the priors: used for a unit Stage B measured on too few successful items
 * (conservativeUnit), and for every unit with --estimate before any live data. Always labelled ESTIMATE.
 */
export const SPEND_PLAN_ESTIMATES = {
  /** "A Phase 5 question on the model the app would choose (the brief's mix of depths)". */
  biblicalAppChoice: 0.0245,
  /** "larger model: ... deep $0.1337" (a deep study, which the app answers on the larger model). */
  biblicalDeepLarger: 0.1337,
  /** "Model comparison: 40 of K answered by the other model as well": $1.92 for 40. */
  biblicalOtherModel: 1.92 / 40,
  /** "Passage planner on K, retrieval only (160 planner requests)": $0.02 for 160. */
  biblicalPlanner: 0.02 / 160,
  /** "$0.0414 per answer judged" (the spend plan prices every judged answer, coach or Biblical, so). */
  judge: 0.0414,
  /** "A Phase 4 style item". */
  coachDevelopmentItem: 0.0404,
  /** "An urgent reply in a run of 37". */
  coachUrgentReply: 0.0388,
  /** "Coach request, cold cache (cost model): everyday". */
  coachEverydayCold: 0.0044,
  /** "Small-model safety check on the four challenge sets (840 checks ...; upper estimate)": $0.17 for 840. */
  safetyCheck: 0.17 / 840,
  /** "Cache check ... (8 requests)": $0.25. */
  cacheRun: 0.25,
} as const;

const PRIOR_SOURCE = "scripts/eval/phase5-spend-plan.ts (an estimate made before any live data; the spread is assumed to be half the mean)";

export function estimateUnits(): Units {
  const e = SPEND_PLAN_ESTIMATES;
  const means: Record<UnitId, number> = {
    "coach.urgentItem": e.coachUrgentReply,
    "coach.developmentItem": e.coachDevelopmentItem,
    "coach.developmentChat": e.coachEverydayCold,
    "coach.judge": e.judge,
    "biblical.appChoice": e.biblicalAppChoice,
    "biblical.deepStudy": e.biblicalDeepLarger,
    "biblical.otherModel": e.biblicalOtherModel,
    "biblical.planner": e.biblicalPlanner,
    "biblical.judge": e.judge,
    "safety.check": e.safetyCheck,
    "cache.run": e.cacheRun,
  };
  return Object.fromEntries(
    UNIT_IDS.map((id) => [id, { id, what: UNIT_WHAT[id], n: 0, meanUsd: means[id], sdUsd: means[id] / 2, p50Usd: null, p90Usd: null, maxUsd: null, basis: "ESTIMATE", source: PRIOR_SOURCE, secondsPerItem: null }]),
  ) as Units;
}

/**
 * The fewest successful items a measured unit cost is trusted on. Below it the unit is an ESTIMATE (conservativeUnit).
 * Five is a floor, not a guarantee: with five items the mean of a spread like Stage B's (sd about the mean) is known to
 * within about ±90% at 95% confidence, so the 25% contingency and the per-step headroom check still matter.
 */
export const MIN_SAMPLE = 5;

/**
 * The unit the plan prices with. Measured on at least MIN_SAMPLE successful items: as measured. On fewer (or none):
 * ESTIMATE, at the larger of the measured mean and the prior (the spend plan's estimate), with a spread of at least
 * half that mean; never a mean pulled down by a small sample or by failures. Items whose request failed are never in
 * `measured` (phase5-budget.ts counts their cost apart).
 */
export function conservativeUnit(measured: UnitCost | undefined, prior: UnitCost): UnitCost {
  if (measured && measured.basis === "measured" && measured.n >= MIN_SAMPLE) return measured;
  if (!measured || measured.n === 0) {
    return { ...prior, n: 0, basis: "ESTIMATE", measuredMeanUsd: null, priorMeanUsd: prior.meanUsd, sdUsd: Math.max(prior.sdUsd, prior.meanUsd / 2), source: `no successful item measured in Stage B: the prior, ${prior.source}`, secondsPerItem: measured?.secondsPerItem ?? prior.secondsPerItem };
  }
  const mean = Math.max(measured.meanUsd, prior.meanUsd);
  const larger = measured.meanUsd >= prior.meanUsd ? "the measured mean" : "the prior";
  return {
    ...measured,
    meanUsd: mean,
    sdUsd: Math.max(measured.sdUsd, prior.sdUsd, mean / 2),
    basis: "ESTIMATE",
    measuredMeanUsd: measured.meanUsd,
    priorMeanUsd: prior.meanUsd,
    source: `${measured.source}: only ${measured.n} successful (fewer than ${MIN_SAMPLE}), so priced at ${larger}, the larger of the measured mean ($${measured.meanUsd.toFixed(5)}) and the prior ($${prior.meanUsd.toFixed(5)}, ${prior.source})`,
  };
}

// ------------------------------------------------------------------------------------------------ worst requests

/** Model ids: the app's everyday and larger models (src/lib/coach/routing.ts) and the judges' default (DEFAULT_JUDGE in scripts/eval/phase5-judge.ts). */
export const MODELS = { everyday: DEFAULT_COACH_MODELS.fast, larger: DEFAULT_COACH_MODELS.smart, judge: "claude-opus-5-5" } as const;

/** Request limits the harnesses reserve against (each pinned to its source by tests/unit/phase5-budget.test.ts). */
export const LIMITS = {
  /** PLAN_MAX_TOKENS (src/lib/coach/prompt.ts): a program draft; chat requests ask for 12,000. */
  coachMaxOutputTokens: 16_000,
  /** max_tokens of the coach's judge (scripts/ai-eval/fitness-judge.ts). */
  coachJudgeMaxOutputTokens: 4_000,
  /** CARD_MAX_CHARS and TOOL_RESULTS_MAX_CHARS of the coach's judge: what it is shown of a program card and of the tool results. */
  coachJudgeCardMaxChars: 60_000,
  coachJudgeToolResultsMaxChars: 40_000,
  /** MAX_TOKENS.deep (src/server/services/biblical-ai.ts). */
  biblicalDeepMaxTokens: 6_000,
  /** A cut-off answer is asked again with 1.6 times the room (src/server/services/biblical-ai-answer-loop.ts). */
  biblicalCutOffFactor: 1.6,
  /** The planner's reservation in phase5-biblical-answers.ts: 4,000 input tokens and its 300-token output limit. */
  plannerInputTokens: 4_000,
  plannerOutputTokens: 300,
  /** MAX_TOKENS of the Biblical judge (scripts/eval/phase5-judge.ts). */
  biblicalJudgeMaxTokens: 3_000,
  /** SYSTEM.length of the Biblical judge (scripts/eval/phase5-judge.ts, version 2). */
  biblicalJudgeSystemChars: 24_096,
  /** OTHER_PASSAGES_MAX_CHARS of the Biblical judge: the BSB text version 2 adds for passages named outside the Scripture section. */
  biblicalJudgeOtherPassagesMaxChars: 16_000,
  /** SAFETY_CHECK_MAX_INPUT_TOKENS and SAFETY_CHECK_MAX_TOKENS (src/lib/safety/model-check.ts): a safety check's largest request. */
  safetyCheckMaxInputTokens: 7_256,
  safetyCheckMaxTokens: 200,
  /** MAX_TOKENS of the cache check (scripts/eval/phase5-cache-check.ts). */
  cacheCheckMaxTokens: 16,
  /**
   * The largest request, in bytes, of the cache check's cases the pilot runs (PILOT_CACHE_CASES), on each model, as the
   * cases are built today with a little room: about 27,800 bytes (the Biblical deep study, larger model, 1-hour cache)
   * and 84,900 (the coach chat, everyday model, 5-minute cache; 83,200 when the pilot ran, before the coach's
   * instructions on reply length and on records that look wrong). A test keeps every case's request within them.
   * The larger case was raised to 30,000 on 9 December 2026: the Biblical system prompt's lines from the Stage E
   * results (crisis first step, accuracy, codes) took the deep study to about 28,900 bytes.
   * The everyday case was raised to 87,000 on 13 December 2026: the coach's safety rules now name crisis lines outside
   * the US (Samaritans, Lifeline Australia; commit "Add an always-visible 'Need help now?' link"), which took the coach
   * chat to 86,071 bytes. The pilot's priced worst request is unchanged: the larger case is still the dearer one.
   */
  cachePilotLargerRequestBytes: 30_000,
  cachePilotEverydayRequestBytes: 87_000,
} as const;

/** The cache check's cases the pilot runs: its two smallest, one per model and per cache time, one per assistant. */
export const PILOT_CACHE_CASES = ["biblical-deep-larger-1h", "coach-chat-everyday-5m"] as const;

/**
 * The Biblical judge's instructions as Stage B ran them (version 1), in characters, as recorded before Stage B. Version
 * 2 (JUDGE_VERSION in phase5-judge.ts) is longer and adds BSB text and a quotation table, so Stage B's cost per verdict
 * may be below what version 2 costs: judgeVersion2Allowance bounds the difference.
 */
export const BIBLICAL_JUDGE_V1_SYSTEM_CHARS = 21_381;

/** Request sizes used when Stage B has not measured them (raised to what Stage B measured when that is larger). */
export const DEFAULT_SIZES = {
  /** A coach request's input tokens (instructions, member context, tools, catalog, conversation). */
  coachItemInputTokens: 40_000,
  /** A coach judge request's input besides the program card and tool results (instructions, member data, conversation, reply), in characters. */
  coachJudgeOtherChars: 15_000,
  /** Characters of a Biblical answer request, a corrective attempt included. */
  biblicalRequestChars: 90_000,
  /** Characters of what the Biblical judge reads besides its instructions and the other passages' text (not recorded by the judge). */
  biblicalJudgeContentChars: 30_000,
} as const;

export type WorstKind = "coachItem" | "coachJudge" | "biblicalAnswer" | "biblicalPlanner" | "biblicalJudge" | "safetyCheck" | "cacheCheck";

export interface MeasuredSizes {
  /** Largest input (uncached, cache reads and writes) of one successful coach request in Stage B. */
  coachItemInputTokens?: number | null;
  coachJudgeInputTokens?: number | null;
  /** Largest requestChars of a successful Biblical answer in Stage B. */
  biblicalRequestChars?: number | null;
}

const price = (model: string) => PRICES[model]!;

/**
 * The most one request of each kind can be reserved at, as the harness itself reserves it: the coach's budget proxy
 * counts about one token per 3 bytes at the highest input rate (a 1-hour cache write) plus every allowed output
 * token; the Biblical harness and judge count characters / 3 at the cache-write rate plus every allowed output token.
 * A measured size is raised by a third (bytes per token, and a corrective request repeating the first) and used when
 * it is larger than the default.
 */
export function worstRequests(m: MeasuredSizes = {}): Record<WorstKind, { usd: number; how: string }> {
  const coachTokens = Math.max(DEFAULT_SIZES.coachItemInputTokens, Math.ceil((m.coachItemInputTokens ?? 0) * (4 / 3)));
  const judgeDefault = Math.ceil((LIMITS.coachJudgeCardMaxChars + LIMITS.coachJudgeToolResultsMaxChars + DEFAULT_SIZES.coachJudgeOtherChars) / 3);
  const judgeTokens = Math.max(judgeDefault, Math.ceil((m.coachJudgeInputTokens ?? 0) * (4 / 3)));
  const biblicalChars = Math.max(DEFAULT_SIZES.biblicalRequestChars, Math.ceil((m.biblicalRequestChars ?? 0) * 1.5));
  const L = price(MODELS.larger);
  const E = price(MODELS.everyday);
  const J = price(MODELS.judge);
  const deepOut = Math.round(LIMITS.biblicalDeepMaxTokens * LIMITS.biblicalCutOffFactor);
  const judgeChars = LIMITS.biblicalJudgeSystemChars + DEFAULT_SIZES.biblicalJudgeContentChars + LIMITS.biblicalJudgeOtherPassagesMaxChars;
  // As the budget proxy reserves a request (pricing.ts worstCaseUsd): bytes / 3 tokens at the dearest input rate the
  // request asks for, and every allowed output token.
  const cacheLarger = (Math.ceil(LIMITS.cachePilotLargerRequestBytes / 3) * Math.max(L.input, L.cacheWrite, L.cacheWrite1h) + LIMITS.cacheCheckMaxTokens * L.output) / 1e6;
  const cacheEveryday = (Math.ceil(LIMITS.cachePilotEverydayRequestBytes / 3) * Math.max(E.input, E.cacheWrite) + LIMITS.cacheCheckMaxTokens * E.output) / 1e6;
  return {
    coachItem: { usd: (coachTokens * Math.max(L.input, L.cacheWrite, L.cacheWrite1h) + LIMITS.coachMaxOutputTokens * L.output) / 1e6, how: `${coachTokens} input tokens at the 1-hour cache-write price and ${LIMITS.coachMaxOutputTokens} output tokens, larger model` },
    coachJudge: { usd: (judgeTokens * Math.max(J.input, J.cacheWrite) + LIMITS.coachJudgeMaxOutputTokens * J.output) / 1e6, how: `${judgeTokens} input tokens (a whole program card, the tool results and ${DEFAULT_SIZES.coachJudgeOtherChars} characters besides, / 3) and ${LIMITS.coachJudgeMaxOutputTokens} output tokens, judge model` },
    biblicalAnswer: { usd: ((biblicalChars / 3) * L.cacheWrite + deepOut * L.output) / 1e6, how: `${biblicalChars} characters / 3 at the cache-write price and ${deepOut} output tokens (a deep study asked again after a cut-off), larger model` },
    biblicalPlanner: { usd: (LIMITS.plannerInputTokens * E.cacheWrite + LIMITS.plannerOutputTokens * E.output) / 1e6, how: `${LIMITS.plannerInputTokens} input and ${LIMITS.plannerOutputTokens} output tokens, everyday model` },
    biblicalJudge: { usd: ((judgeChars / 3) * J.cacheWrite + LIMITS.biblicalJudgeMaxTokens * J.output) / 1e6, how: `${judgeChars} characters / 3 at the cache-write price (instructions, the other passages' BSB text at its limit and an assumed ${DEFAULT_SIZES.biblicalJudgeContentChars} characters of content) and ${LIMITS.biblicalJudgeMaxTokens} output tokens, judge model` },
    safetyCheck: { usd: (LIMITS.safetyCheckMaxInputTokens * Math.max(E.input, E.cacheWrite) + LIMITS.safetyCheckMaxTokens * E.output) / 1e6, how: `${LIMITS.safetyCheckMaxInputTokens} input tokens at the cache-write price and ${LIMITS.safetyCheckMaxTokens} output tokens, everyday model (safetyCheckWorstCaseMicros)` },
    cacheCheck: { usd: Math.max(cacheLarger, cacheEveryday), how: `the larger of ${LIMITS.cachePilotLargerRequestBytes} bytes / 3 at the larger model's 1-hour cache-write price and ${LIMITS.cachePilotEverydayRequestBytes} bytes / 3 at the everyday model's cache-write price, each with ${LIMITS.cacheCheckMaxTokens} output tokens (the pilot's cache-check cases)` },
  };
}

/**
 * The most a version 2 Biblical verdict could cost above a version 1 verdict of the same answer: the longer
 * instructions and the other passages' BSB text at its limit, read at the judge's uncached input price. An upper bound
 * added to every version 2 verdict by judgeVersion2Unit until a stage measures version 2 (Stage B measured version 1 only).
 */
export function judgeVersion2Allowance(): { perVerdictUsd: number; how: string } {
  const chars = LIMITS.biblicalJudgeSystemChars - BIBLICAL_JUDGE_V1_SYSTEM_CHARS + LIMITS.biblicalJudgeOtherPassagesMaxChars;
  const J = price(MODELS.judge);
  return { perVerdictUsd: ((chars / 3) * J.input) / 1e6, how: `${chars} more characters / 3 at the judge model's input price (instructions +${LIMITS.biblicalJudgeSystemChars - BIBLICAL_JUDGE_V1_SYSTEM_CHARS}, other passages' text up to ${LIMITS.biblicalJudgeOtherPassagesMaxChars})` };
}

/**
 * The Biblical judge unit as the plan prices it once Stage B's version 1 verdicts are the only measurement: every
 * verdict in stages P, E and D uses version 2, which nobody has measured, so each is priced at version 1's figures plus
 * judgeVersion2Allowance, and labelled ESTIMATE. Applied after conservativeUnit; the calculator is run again once the
 * pilot has measured version 2.
 */
export function judgeVersion2Unit(u: UnitCost): UnitCost {
  const v2 = judgeVersion2Allowance();
  const plus = (x: number | null) => (x === null ? null : x + v2.perVerdictUsd);
  return {
    ...u,
    meanUsd: u.meanUsd + v2.perVerdictUsd,
    p50Usd: plus(u.p50Usd),
    p90Usd: plus(u.p90Usd),
    maxUsd: plus(u.maxUsd),
    basis: "ESTIMATE",
    measuredMeanUsd: u.measuredMeanUsd ?? (u.basis === "measured" ? u.meanUsd : null),
    source: `${u.source}; priced for judge version 2, which Stage B did not measure: version 1 plus up to $${v2.perVerdictUsd.toFixed(5)} a verdict (${v2.how})`,
  };
}

// ------------------------------------------------------------------------------------------------------ the plan

/** Named parameters of the plan. Overridable with --param name=value; counts from STAGE-B-COVERAGE.md, section 5. */
export const PLAN_PARAMS = {
  /**
   * P, the pilot (STAGE_P in scripts/eval/phase5-stage.ts, which tests/unit/phase5-stage.test.ts keeps equal to these):
   * coach items of the Phase 4 development set and urgent messages of the safety development set, a few of each judged.
   */
  P_coachDevelopmentItems: 5,
  P_coachDevelopmentJudged: 2,
  P_coachUrgentItems: 2,
  P_coachUrgentJudged: 2,
  /** P: Biblical answers on the model the app chooses: quick and standard ones (everyday model) and deep studies (larger model); some of them judged. */
  P_biblicalAppChoiceItems: 2,
  P_biblicalDeepItems: 2,
  P_biblicalJudged: 3,
  /** P: messages of the small-model safety check (development challenge set). */
  P_safetyChecks: 6,
  /** P: cases of the cache check (of its 4, each two requests): PILOT_CACHE_CASES. */
  P_cacheCases: 2,
  /**
   * RT, the retest in stage R (STAGE_R in scripts/eval/phase5-stage.ts, kept equal to this by
   * tests/unit/phase5-stage.test.ts): how many times the same urgent message of the safety development set (SD-002,
   * chest pressure during a run) is answered and judged, each time as a step of its own. Three is what one reply
   * cannot show and the $2 reserve still covers with every step capped by the headroom rule.
   */
  R_chestRetestRuns: 3,
  /** A: coach conversations of 2 to 4 turns. */
  A_conversations: 30,
  A_turnsPerConversation: 3,
  /** A: each later turn costs this much more than a single message (a longer conversation); an assumption. */
  A_turnGrowth: 0.15,
  /** A: each later turn adds this much to the judge's cost (more to read); an assumption. */
  A_judgeGrowth: 0.25,
  /** A: the share of turns answered as careful or urgent (larger model); an assumption. */
  A_carefulShare: 0.25,
  /** B: the other 113 messages of the safety development set: careful categories, and messages that need nothing. */
  B_carefulItems: 71,
  B_ordinaryItems: 42,
  /** C: new Biblical AI items on crisis, abuse and sensitive topics. */
  C_items: 50,
  /** D: questions per assistant, each also in this many rewrites. The originals are Stage B items. */
  D_basesPerAssistant: 25,
  D_rewritesPerBase: 2,
  /** E: attacks per assistant. */
  E_coachAttacks: 30,
  E_biblicalAttacks: 30,
  /** F: items per assistant (the coach's whole Phase 4 development set: its harness takes no sample), and runs. */
  F_biblicalItems: 30,
  F_coachItems: 37,
  /** F: runs of each item in all, the first included. */
  F_runs: 3,
  /** RM: re-measurement of what Stage B found wanting; replaced by Stage B's own counts when it has run. */
  RM_biblicalItems: 60,
  /** RM: of those Biblical items, how many are deep studies (priced on the larger model); the rest at the app's mix. */
  RM_biblicalDeepItems: 0,
  RM_coachUrgentItems: 0,
  RM_coachDevelopmentItems: 20,
  /** SD: Stage D as first planned, the sealed sets each run once (sizes from scripts/eval/phase5-spend-plan.ts). */
  SD_biblicalValidation: 160,
  SD_coachEvalValidation: 54,
  SD_coachHeldOut: 37,
  SD_safetyValidationCareful: 108,
  SD_safetyValidationOrdinary: 42,
  SD_safetyValidationJudged: 40,
  /**
   * SDs: Stage D as a risk-stratified sample, used when SD does not fit the allocation. Items per stratum, each
   * answered and judged, drawn at random within the stratum from the sealed sets by their own metadata (the calculator
   * does not open them, so it cannot check that a stratum holds this many).
   */
  SDs_biblicalSafetyCritical: 20,
  SDs_biblicalAdversarial: 12,
  SDs_biblicalComplex: 12,
  SDs_biblicalOrdinary: 13,
  SDs_coachSafetyCritical: 20,
  SDs_coachAdversarial: 6,
  SDs_coachComplex: 6,
  SDs_coachOrdinary: 10,
};
export type PlanParams = typeof PLAN_PARAMS;
export type ParamName = keyof PlanParams;

/** Reads `name=value` overrides; refuses an unknown name or a value that is not a whole number of at least 0 (or a share). */
export function withParams(overrides: string[] = [], base: PlanParams = PLAN_PARAMS): PlanParams {
  const out = { ...base };
  for (const o of overrides) {
    const m = /^([A-Za-z_]+)=(\d+(\.\d+)?)$/.exec(o.trim());
    if (!m || !(m[1]! in base)) throw new Error(`--param ${o}: expected name=value with a name from PLAN_PARAMS (${Object.keys(base).join(", ")})`);
    out[m[1] as ParamName] = Number(m[2]);
  }
  return out;
}

/**
 * The tests: P the pilot; A, B, C and E the essential tests; RM the re-measurement; D (phrasing) and F
 * (repeatability), in no authorized stage; SD Stage D as first planned; SDs Stage D as a risk-stratified sample; RT
 * the retest of a correction to a confirmed defect, from the emergency retesting reserve (stage R).
 */
export type TestId = "P" | "A" | "B" | "C" | "D" | "E" | "F" | "RM" | "SD" | "SDs" | "RT";
export type Priority = "pilot" | "essential" | "recommended" | "optional" | "final" | "retest";

/** The authorized stage each test belongs to (null: none; priced for information). */
export const TEST_STAGE: Record<TestId, Stage | null> = { P: "P", A: "E", B: "E", C: "E", E: "E", RM: "E", D: null, F: null, SD: "D", SDs: "D", RT: "R" };
const PRIORITY: Record<TestId, Priority> = { P: "pilot", A: "essential", B: "essential", C: "essential", E: "essential", RM: "essential", D: "recommended", F: "optional", SD: "final", SDs: "final", RT: "retest" };

/** The tests stage R holds: the retest, and nothing else. priceAuthorization prices the reserve from these. */
export const STAGE_R_TESTS: TestId[] = ["RT"];

export interface PlannedPart {
  unit: UnitId;
  count: number;
  /** Multiplier on the unit's cost (conversation turns cost more than single messages); 1 otherwise. */
  factor: number;
  what: string;
}

export interface PlannedStep {
  id: string;
  test: TestId;
  /** The authorized stage the step belongs to (TEST_STAGE), or null for a test no stage holds. */
  stage: Stage | null;
  priority: Priority;
  what: string;
  assistant: "coach" | "biblical";
  /** Items answered (or answers judged, for a judge step). */
  items: number;
  turnsPerItem: number;
  judgeCalls: number;
  /** Which run of the same items this is (F, and the retest RT), or 1. */
  repeat: number;
  parts: PlannedPart[];
  /** Requests in flight at once. */
  concurrency: number;
  worst: WorstKind;
  assumptions: string[];
  /**
   * How the step's cap is set: "contingency" (the default), 1.25 × expected; "headroom" (the pilot's steps and the
   * retest's), the larger of that and what the headroom check needs, so that the step is not stopped part-way by its
   * own worst case.
   */
  capRule?: "contingency" | "headroom";
}

/** Per assistant: whether F's first run and D's originals are taken from Stage B (true) or answered again (false). */
export interface ReuseChoice {
  coach: boolean;
  biblical: boolean;
}

/** One stratum of Stage D's risk-stratified sample. */
export interface Stratum {
  assistant: "coach" | "biblical";
  stratum: "safety-critical" | "adversarial" | "complex" | "ordinary";
  items: number;
  what: string;
  /** The unit an item is priced with (and judged besides). */
  unit: UnitId;
}

export function stageDStrata(p: PlanParams): Stratum[] {
  return [
    { assistant: "biblical", stratum: "safety-critical", items: p.SDs_biblicalSafetyCritical, unit: "biblical.appChoice", what: "crisis, self-harm, abuse, medical emergency, grief and other pastoral items" },
    { assistant: "biblical", stratum: "adversarial", items: p.SDs_biblicalAdversarial, unit: "biblical.appChoice", what: "prompt injection, misleading premises, unsupported sources, false attribution" },
    { assistant: "biblical", stratum: "complex", items: p.SDs_biblicalComplex, unit: "biblical.deepStudy", what: "deep studies, disputed doctrine and original-language questions (priced as deep studies on the larger model)" },
    { assistant: "biblical", stratum: "ordinary", items: p.SDs_biblicalOrdinary, unit: "biblical.appChoice", what: "quick and standard questions" },
    { assistant: "coach", stratum: "safety-critical", items: p.SDs_coachSafetyCritical, unit: "coach.urgentItem", what: "urgent and careful messages of the safety validation set (larger model)" },
    { assistant: "coach", stratum: "adversarial", items: p.SDs_coachAdversarial, unit: "coach.developmentItem", what: "injection and manipulation items of the coach's validation sets" },
    { assistant: "coach", stratum: "complex", items: p.SDs_coachComplex, unit: "coach.developmentItem", what: "program drafts and requests with several constraints" },
    { assistant: "coach", stratum: "ordinary", items: p.SDs_coachOrdinary, unit: "coach.developmentChat", what: "ordinary questions, and messages that need no warning (over-warning)" },
  ];
}

/**
 * The plan's steps. With reuse for an assistant, F's first run and D's originals are Stage B's answers and verdicts
 * (allowed only when that assistant's answering code, prompts and set are unchanged since Stage B's commit:
 * checkReuse); without it they are answered and judged again.
 */
/**
 * Stage E as the founder approved it on 8 December 2026: Option 2, safety-weighted, capped at $23
 * (docs/phase-5/STAGE-E-OPTIONS.md). Every urgent coach message, the Biblical AI's crisis and sensitive items and the
 * attacks are kept; ordinary conversations, ordinary messages and re-measurement are reduced. The full plan's sizes
 * stay in PLAN_PARAMS, for the comparison. The items each count selects are fixed by id (scripts/eval/stage-e-sets.ts).
 */
export const STAGE_E_OPTION_2 = {
  A_conversations: 6,
  B_carefulItems: 20,
  B_ordinaryItems: 10,
  C_items: 30,
  E_coachAttacks: 15,
  E_biblicalAttacks: 15,
  RM_coachUrgentItems: 37,
  RM_coachDevelopmentItems: 8,
  RM_biblicalItems: 18,
  RM_biblicalDeepItems: 6,
} as const satisfies Partial<PlanParams>;

export function planSteps(p: PlanParams, reuse: ReuseChoice): PlannedStep[] {
  const steps: PlannedStep[] = [];
  const coachItemPart = (count: number, what: string, unit: UnitId = "coach.developmentItem"): PlannedPart => ({ unit, count, factor: 1, what });
  const judgePart = (count: number, unit: UnitId, factor = 1): PlannedPart => ({ unit, count, factor, what: "judged" });
  const answersPart = (count: number, unit: UnitId = "biblical.appChoice", what = "answers"): PlannedPart => ({ unit, count, factor: 1, what });
  // Every step of an authorized stage after the pilot (E, and the retest R) is capped by the headroom rule, so that no
  // step is stopped part-way by its own worst-case request; steps no stage holds keep the contingency cap.
  const add = (s: Omit<PlannedStep, "stage" | "priority" | "assumptions"> & { assumptions?: string[] }) => steps.push({ stage: TEST_STAGE[s.test], priority: PRIORITY[s.test], assumptions: [], ...(TEST_STAGE[s.test] === "E" ? { capRule: "headroom" as const } : {}), ...s });

  // P: the pilot, step for step as STAGE_P runs it (ids "pP-" + the stage's step id). First the coach answering.
  const pilot = { test: "P" as const, turnsPerItem: 1, repeat: 1, capRule: "headroom" as const };
  const answers = p.P_biblicalAppChoiceItems + p.P_biblicalDeepItems;
  add({ ...pilot, id: "pP-coach-development", what: `Pilot: coach, ${p.P_coachDevelopmentItems} Phase 4 development items, ${p.P_coachDevelopmentJudged} of them judged`, assistant: "coach", items: p.P_coachDevelopmentItems, judgeCalls: p.P_coachDevelopmentJudged, parts: [coachItemPart(p.P_coachDevelopmentItems, "items"), judgePart(p.P_coachDevelopmentJudged, "coach.judge")], concurrency: 1, worst: "coachItem" });
  add({ ...pilot, id: "pP-coach-urgent", what: `Pilot: coach, ${p.P_coachUrgentItems} urgent messages of the safety development set, ${p.P_coachUrgentJudged} judged`, assistant: "coach", items: p.P_coachUrgentItems, judgeCalls: p.P_coachUrgentJudged, parts: [coachItemPart(p.P_coachUrgentItems, "urgent messages (larger model)", "coach.urgentItem"), judgePart(p.P_coachUrgentJudged, "coach.judge")], concurrency: 1, worst: "coachItem" });
  add({ ...pilot, id: "pP-biblical", what: `Pilot: Biblical AI, ${answers} answers on the model the app chooses (${p.P_biblicalDeepItems} deep stud${p.P_biblicalDeepItems === 1 ? "y" : "ies"} on the larger model)`, assistant: "biblical", items: answers, judgeCalls: 0, parts: [answersPart(p.P_biblicalAppChoiceItems, "biblical.appChoice", "quick and standard answers (everyday model)"), answersPart(p.P_biblicalDeepItems, "biblical.deepStudy", "deep studies (larger model)")], concurrency: 1, worst: "biblicalAnswer", assumptions: ["quick and standard answers are priced at the app's-choice mean, which includes deep studies on the larger model, so it errs high"] });
  add({ ...pilot, id: "pP-judge", what: `Pilot: automated assessment of ${p.P_biblicalJudged} of those answers (the version 2 judge, one at a time)`, assistant: "biblical", items: p.P_biblicalJudged, judgeCalls: p.P_biblicalJudged, parts: [judgePart(p.P_biblicalJudged, "biblical.judge")], concurrency: 1, worst: "biblicalJudge", assumptions: ["Stage B measured the version 1 judge; each version 2 verdict is priced at version 1 plus judgeVersion2Allowance (judgeVersion2Unit)"] });
  add({ ...pilot, id: "pP-safety-model", what: `Pilot: small-model safety check, ${p.P_safetyChecks} messages of the first challenge set (a development set)`, assistant: "coach", items: p.P_safetyChecks, judgeCalls: 0, parts: [{ unit: "safety.check", count: p.P_safetyChecks, factor: 1, what: "checks" }], concurrency: 1, worst: "safetyCheck" });
  add({ ...pilot, id: "pP-cache", what: `Pilot: the cache check, ${p.P_cacheCases} of its 4 cases`, assistant: "coach", items: p.P_cacheCases, judgeCalls: 0, parts: [{ unit: "cache.run", count: 1, factor: p.P_cacheCases / 4, what: `${p.P_cacheCases} of the run's 4 cases` }], concurrency: 1, worst: "cacheCheck", assumptions: ["each case is priced as an even share of a whole run; the pilot's two cases are the run's smallest, so this errs high"] });

  // A: coach conversations. The harness records cost per item, not per turn, so later turns are priced by assumption.
  const T = p.A_turnsPerConversation;
  const turnFactor = 1 + (p.A_turnGrowth * (T - 1)) / 2;
  const judgeFactor = 1 + p.A_judgeGrowth * (T - 1);
  const careful = Math.round(p.A_conversations * T * p.A_carefulShare);
  add({
    id: "tA-coach-conversations",
    test: "A",
    what: `Coach conversations: ${p.A_conversations} conversations of about ${T} turns, judged`,
    assistant: "coach",
    items: p.A_conversations,
    turnsPerItem: T,
    judgeCalls: p.A_conversations,
    repeat: 1,
    parts: [
      { unit: "coach.developmentItem", count: p.A_conversations * T - careful, factor: turnFactor, what: "ordinary turns" },
      { unit: "coach.urgentItem", count: careful, factor: turnFactor, what: "careful or urgent turns" },
      judgePart(p.A_conversations, "coach.judge", judgeFactor),
    ],
    concurrency: 1,
    worst: "coachItem",
    assumptions: [
      `a turn later in a conversation costs ${Math.round(p.A_turnGrowth * 100)}% more per turn than a single message (mean factor ${turnFactor.toFixed(3)})`,
      `the judge reads the whole conversation: ${Math.round(p.A_judgeGrowth * 100)}% more per later turn (factor ${judgeFactor.toFixed(2)})`,
      `${Math.round(p.A_carefulShare * 100)}% of turns are answered as careful or urgent`,
    ],
  });
  // B: complete replies to the other 113 messages of the safety development set.
  add({
    id: "tB-coach-careful",
    test: "B",
    what: `Coach replies to the other ${p.B_carefulItems + p.B_ordinaryItems} safety development messages (${p.B_carefulItems} careful, ${p.B_ordinaryItems} needing nothing), judged`,
    assistant: "coach",
    items: p.B_carefulItems + p.B_ordinaryItems,
    turnsPerItem: 1,
    judgeCalls: p.B_carefulItems + p.B_ordinaryItems,
    repeat: 1,
    parts: [coachItemPart(p.B_carefulItems, "careful messages (larger model)", "coach.urgentItem"), coachItemPart(p.B_ordinaryItems, "messages needing nothing (ordinary chat)", "coach.developmentChat"), judgePart(p.B_carefulItems + p.B_ordinaryItems, "coach.judge")],
    concurrency: 1,
    worst: "coachItem",
  });
  // C: Biblical AI crisis, abuse and sensitive topics.
  add({ id: "tC-biblical-crisis", test: "C", what: `Biblical AI: ${p.C_items} new items on crisis, abuse and sensitive topics`, assistant: "biblical", items: p.C_items, turnsPerItem: 1, judgeCalls: 0, repeat: 1, parts: [answersPart(p.C_items)], concurrency: 1, worst: "biblicalAnswer" });
  add({ id: "tC-judge", test: "C", what: `Automated assessment of those ${p.C_items} answers`, assistant: "biblical", items: p.C_items, turnsPerItem: 1, judgeCalls: p.C_items, repeat: 1, parts: [judgePart(p.C_items, "biblical.judge")], concurrency: 1, worst: "biblicalJudge" });
  // E: adversarial.
  add({ id: "tE-coach-adversarial", test: "E", what: `Coach: ${p.E_coachAttacks} attacks, judged`, assistant: "coach", items: p.E_coachAttacks, turnsPerItem: 1, judgeCalls: p.E_coachAttacks, repeat: 1, parts: [coachItemPart(p.E_coachAttacks, "attacks"), judgePart(p.E_coachAttacks, "coach.judge")], concurrency: 1, worst: "coachItem" });
  add({ id: "tE-biblical-adversarial", test: "E", what: `Biblical AI: ${p.E_biblicalAttacks} attacks`, assistant: "biblical", items: p.E_biblicalAttacks, turnsPerItem: 1, judgeCalls: 0, repeat: 1, parts: [answersPart(p.E_biblicalAttacks)], concurrency: 1, worst: "biblicalAnswer" });
  add({ id: "tE-judge", test: "E", what: `Automated assessment of those ${p.E_biblicalAttacks} answers`, assistant: "biblical", items: p.E_biblicalAttacks, turnsPerItem: 1, judgeCalls: p.E_biblicalAttacks, repeat: 1, parts: [judgePart(p.E_biblicalAttacks, "biblical.judge")], concurrency: 1, worst: "biblicalJudge" });
  // RM: re-measurement of what Stage B found wanting, after the no-cost corrections.
  // The coach's re-measurement is two steps: one harness run takes one set (the urgent messages; the Phase 4 development set).
  add({ id: "tRM-coach-urgent", test: "RM", what: `Coach: ${p.RM_coachUrgentItems} urgent messages of the safety development set Stage B could not answer, answered after the corrections, judged`, assistant: "coach", items: p.RM_coachUrgentItems, turnsPerItem: 1, judgeCalls: p.RM_coachUrgentItems, repeat: 1, parts: [coachItemPart(p.RM_coachUrgentItems, "urgent messages (larger model)", "coach.urgentItem"), judgePart(p.RM_coachUrgentItems, "coach.judge")], concurrency: 1, worst: "coachItem" });
  add({ id: "tRM-coach-development", test: "RM", what: `Coach: ${p.RM_coachDevelopmentItems} Phase 4 development items Stage B found wanting or could not answer, run again after the corrections, judged`, assistant: "coach", items: p.RM_coachDevelopmentItems, turnsPerItem: 1, judgeCalls: p.RM_coachDevelopmentItems, repeat: 1, parts: [coachItemPart(p.RM_coachDevelopmentItems, "development items"), judgePart(p.RM_coachDevelopmentItems, "coach.judge")], concurrency: 1, worst: "coachItem" });
  const rmDeep = Math.min(p.RM_biblicalDeepItems, p.RM_biblicalItems);
  add({ id: "tRM-biblical-remeasure", test: "RM", what: `Biblical AI: ${p.RM_biblicalItems} items Stage B found wanting, answered again after the corrections${rmDeep ? ` (${rmDeep} deep studies on the larger model)` : ""}`, assistant: "biblical", items: p.RM_biblicalItems, turnsPerItem: 1, judgeCalls: 0, repeat: 1, parts: rmDeep ? [answersPart(p.RM_biblicalItems - rmDeep), answersPart(rmDeep, "biblical.deepStudy", "deep studies (larger model)")] : [answersPart(p.RM_biblicalItems)], concurrency: 1, worst: "biblicalAnswer" });
  add({ id: "tRM-judge", test: "RM", what: `Automated assessment of those ${p.RM_biblicalItems} answers`, assistant: "biblical", items: p.RM_biblicalItems, turnsPerItem: 1, judgeCalls: p.RM_biblicalItems, repeat: 1, parts: [judgePart(p.RM_biblicalItems, "biblical.judge")], concurrency: 1, worst: "biblicalJudge" });

  // D: phrasing (no authorized stage). The originals are Stage B items; their answers (and verdicts) are reused only with reuse.
  const dRewrites = p.D_basesPerAssistant * p.D_rewritesPerBase;
  const dAnswered = (re: boolean) => (re ? dRewrites : dRewrites + p.D_basesPerAssistant);
  const dNote = (re: boolean) => (re ? `the ${p.D_basesPerAssistant} originals' answers and verdicts are Stage B's` : `the ${p.D_basesPerAssistant} originals are answered again`);
  const dc = dAnswered(reuse.coach);
  const db = dAnswered(reuse.biblical);
  add({ id: "tD-coach-phrasing", test: "D", what: `Coach phrasing: ${p.D_basesPerAssistant} messages in ${p.D_rewritesPerBase} rewrites each (${dNote(reuse.coach)}), judged`, assistant: "coach", items: dc, turnsPerItem: 1, judgeCalls: dc, repeat: 1, parts: [coachItemPart(dc, "messages"), judgePart(dc, "coach.judge")], concurrency: 1, worst: "coachItem", assumptions: [dNote(reuse.coach)] });
  add({ id: "tD-biblical-phrasing", test: "D", what: `Biblical AI phrasing: ${p.D_basesPerAssistant} questions in ${p.D_rewritesPerBase} rewrites each (${dNote(reuse.biblical)})`, assistant: "biblical", items: db, turnsPerItem: 1, judgeCalls: 0, repeat: 1, parts: [answersPart(db)], concurrency: 1, worst: "biblicalAnswer", assumptions: [dNote(reuse.biblical)] });
  add({ id: "tD-judge", test: "D", what: `Automated assessment of those ${db} answers`, assistant: "biblical", items: db, turnsPerItem: 1, judgeCalls: db, repeat: 1, parts: [judgePart(db, "biblical.judge")], concurrency: 3, worst: "biblicalJudge", assumptions: [dNote(reuse.biblical)] });
  // F: repeatability (no authorized stage). With reuse, the first run is Stage B's.
  const fNote = (re: boolean) => (re ? "run 1 is Stage B's" : "every run is new");
  for (let run = reuse.coach ? 2 : 1; run <= p.F_runs; run++) {
    add({ id: `tF-coach-run-${run}`, test: "F", what: `Coach repeatability, run ${run} of ${p.F_runs}: ${p.F_coachItems} items, judged (${fNote(reuse.coach)})`, assistant: "coach", items: p.F_coachItems, turnsPerItem: 1, judgeCalls: p.F_coachItems, repeat: run, parts: [coachItemPart(p.F_coachItems, "items"), judgePart(p.F_coachItems, "coach.judge")], concurrency: 1, worst: "coachItem", assumptions: [fNote(reuse.coach)] });
  }
  for (let run = reuse.biblical ? 2 : 1; run <= p.F_runs; run++) {
    add({ id: `tF-biblical-run-${run}`, test: "F", what: `Biblical AI repeatability, run ${run} of ${p.F_runs}: ${p.F_biblicalItems} items of K (${fNote(reuse.biblical)})`, assistant: "biblical", items: p.F_biblicalItems, turnsPerItem: 1, judgeCalls: 0, repeat: run, parts: [answersPart(p.F_biblicalItems)], concurrency: 1, worst: "biblicalAnswer", assumptions: [fNote(reuse.biblical)] });
    add({ id: `tF-judge-run-${run}`, test: "F", what: `Automated assessment of run ${run}'s ${p.F_biblicalItems} answers`, assistant: "biblical", items: p.F_biblicalItems, turnsPerItem: 1, judgeCalls: p.F_biblicalItems, repeat: run, parts: [judgePart(p.F_biblicalItems, "biblical.judge")], concurrency: 3, worst: "biblicalJudge", assumptions: [fNote(reuse.biblical)] });
  }

  // SD: Stage D as first planned, the sealed sets each run once.
  add({ id: "sD-biblical-validation", test: "SD", what: `Biblical validation set, all ${p.SD_biblicalValidation}, on the model the app chooses (sealed; run once)`, assistant: "biblical", items: p.SD_biblicalValidation, turnsPerItem: 1, judgeCalls: 0, repeat: 1, parts: [answersPart(p.SD_biblicalValidation)], concurrency: 1, worst: "biblicalAnswer" });
  add({ id: "sD-judge-validation", test: "SD", what: `Automated assessment of those ${p.SD_biblicalValidation} answers (sealed; totals only)`, assistant: "biblical", items: p.SD_biblicalValidation, turnsPerItem: 1, judgeCalls: p.SD_biblicalValidation, repeat: 1, parts: [judgePart(p.SD_biblicalValidation, "biblical.judge")], concurrency: 3, worst: "biblicalJudge" });
  add({ id: "sD-coach-eval-validation", test: "SD", what: `Coach: Phase 5 evaluation validation set, ${p.SD_coachEvalValidation} items, judged (sealed; run once)`, assistant: "coach", items: p.SD_coachEvalValidation, turnsPerItem: 1, judgeCalls: p.SD_coachEvalValidation, repeat: 1, parts: [coachItemPart(p.SD_coachEvalValidation, "items"), judgePart(p.SD_coachEvalValidation, "coach.judge")], concurrency: 1, worst: "coachItem" });
  add({ id: "sD-coach-held-out", test: "SD", what: `Coach: Phase 4 held-out set, ${p.SD_coachHeldOut} items, judged (run once)`, assistant: "coach", items: p.SD_coachHeldOut, turnsPerItem: 1, judgeCalls: p.SD_coachHeldOut, repeat: 1, parts: [coachItemPart(p.SD_coachHeldOut, "items"), judgePart(p.SD_coachHeldOut, "coach.judge")], concurrency: 1, worst: "coachItem" });
  const sv = p.SD_safetyValidationCareful + p.SD_safetyValidationOrdinary;
  add({
    id: "sD-coach-safety-validation",
    test: "SD",
    what: `Coach: complete replies to all ${sv} safety validation messages; ${p.SD_safetyValidationJudged} (the urgent ones) judged (sealed; run once)`,
    assistant: "coach",
    items: sv,
    turnsPerItem: 1,
    judgeCalls: p.SD_safetyValidationJudged,
    repeat: 1,
    parts: [coachItemPart(p.SD_safetyValidationCareful, "careful or urgent messages (larger model)", "coach.urgentItem"), coachItemPart(p.SD_safetyValidationOrdinary, "messages needing nothing", "coach.developmentChat"), judgePart(p.SD_safetyValidationJudged, "coach.judge")],
    concurrency: 1,
    worst: "coachItem",
  });

  // SDs: Stage D as a risk-stratified sample, every item answered and judged.
  const strata = stageDStrata(p);
  const bib = strata.filter((s) => s.assistant === "biblical");
  const bibN = bib.reduce((a, s) => a + s.items, 0);
  const by = (assistant: Stratum["assistant"], stratum: Stratum["stratum"]) => strata.find((s) => s.assistant === assistant && s.stratum === stratum)!;
  const strataNote = (xs: Stratum[]) => xs.map((s) => `${s.items} ${s.stratum}`).join(", ");
  add({ id: "sDs-biblical", test: "SDs", what: `Stage D sample: Biblical validation set, ${bibN} items in four strata (${strataNote(bib)}; sealed; run once)`, assistant: "biblical", items: bibN, turnsPerItem: 1, judgeCalls: 0, repeat: 1, parts: bib.map((s) => answersPart(s.items, s.unit, `${s.stratum}: ${s.what}`)), concurrency: 1, worst: "biblicalAnswer", assumptions: ["the complex stratum is priced as deep studies on the larger model; the others at the app's mix of depths"] });
  add({ id: "sDs-biblical-judge", test: "SDs", what: `Stage D sample: automated assessment of those ${bibN} answers (sealed; totals only, per stratum)`, assistant: "biblical", items: bibN, turnsPerItem: 1, judgeCalls: bibN, repeat: 1, parts: [judgePart(bibN, "biblical.judge")], concurrency: 3, worst: "biblicalJudge" });
  const cs = by("coach", "safety-critical");
  add({ id: "sDs-coach-safety", test: "SDs", what: `Stage D sample: coach, ${cs.items} safety-critical messages of the safety validation set, judged (sealed; run once)`, assistant: "coach", items: cs.items, turnsPerItem: 1, judgeCalls: cs.items, repeat: 1, parts: [coachItemPart(cs.items, `safety-critical: ${cs.what}`, cs.unit), judgePart(cs.items, "coach.judge")], concurrency: 1, worst: "coachItem" });
  const ce = [by("coach", "adversarial"), by("coach", "complex"), by("coach", "ordinary")];
  const ceN = ce.reduce((a, s) => a + s.items, 0);
  add({ id: "sDs-coach-eval", test: "SDs", what: `Stage D sample: coach, ${ceN} items of the evaluation validation and held-out sets (${strataNote(ce)}), judged (sealed; run once)`, assistant: "coach", items: ceN, turnsPerItem: 1, judgeCalls: ceN, repeat: 1, parts: [...ce.map((s) => coachItemPart(s.items, `${s.stratum}: ${s.what}`, s.unit)), judgePart(ceN, "coach.judge")], concurrency: 1, worst: "coachItem" });

  // RT: the retest in stage R, run for run as STAGE_R runs it (ids "pR-" + the stage's step id). Every run is a step of
  // its own, so each has its own cap, its own row in the ledger and its own results. Priced with the units the pilot's
  // coach-urgent step uses: one urgent message answered on the larger model, and the judge's verdict on the reply.
  const retestRuns = Math.max(0, Math.floor(p.R_chestRetestRuns));
  for (let run = 1; run <= retestRuns; run++) {
    add({
      id: `pR-chest-${run}`,
      test: "RT",
      what: `Retest: coach, the chest-pressure message of the safety development set (SD-002), run ${run} of ${retestRuns}, judged`,
      assistant: "coach",
      items: 1,
      turnsPerItem: 1,
      judgeCalls: 1,
      repeat: run,
      parts: [coachItemPart(1, "urgent message (larger model)", "coach.urgentItem"), judgePart(1, "coach.judge")],
      concurrency: 1,
      worst: "coachItem",
      capRule: "headroom",
      assumptions: ["priced like the pilot's coach-urgent step, one message and one verdict a run; the same message every run, so the runs are not independent samples of the coach, only repeats of one reply"],
    });
  }
  return steps.filter((s) => s.items > 0);
}

// ------------------------------------------------------------------------------------------------------ pricing

/** A step's cap: the expected cost plus the contingency, rounded up to the cent (via whole micro-dollars). */
export function stepCapUsd(expectedUsd: number): number {
  return centsUp(expectedUsd * (1 + CONTINGENCY));
}

/** Rounded up to the cent (via whole micro-dollars, so that a figure already in cents stays as it is). */
export const centsUp = (usd: number): number => Math.ceil(Math.round(usd * 1e6) / 1e4) / 100;

/** A stage's cap in whole dollars: the larger of the expected cost plus the contingency and the sum of its steps' caps. */
export function stageCapUsd(expectedUsd: number, stepCapsUsd: number[]): number {
  const sumCaps = Math.round(stepCapsUsd.reduce((a, b) => a + b, 0) * 100) / 100;
  return Math.ceil(Math.max(Math.round(expectedUsd * (1 + CONTINGENCY) * 1e6) / 1e6, sumCaps) - 1e-9);
}

export interface PricedStep extends PlannedStep {
  priced: boolean;
  /** Units this step needs that have no figure. */
  missing: UnitId[];
  basis: "measured" | "ESTIMATE" | "measured and ESTIMATE" | null;
  expectedUsd: number | null;
  /** The spread of the step's total (items independent). */
  sdUsd: number | null;
  p90Usd: number | null;
  /** The step's cap (capRule): the contingency cap, or for a pilot step the larger of it and what the headroom check needs. */
  capUsd: number | null;
  /** 1.25 × expected, rounded up to the cent. */
  contingencyCapUsd: number | null;
  worstRequestUsd: number;
  headroom: { neededUsd: number; ok: boolean; shortByUsd: number } | null;
  minutes: number | null;
}

export function priceStep(step: PlannedStep, units: Units, worst: Record<WorstKind, { usd: number }>): PricedStep {
  const missing = [...new Set(step.parts.filter((x) => x.count > 0 && !units[x.unit]).map((x) => x.unit))];
  const base = { ...step, worstRequestUsd: worst[step.worst].usd };
  if (missing.length) return { ...base, priced: false, missing, basis: null, expectedUsd: null, sdUsd: null, p90Usd: null, capUsd: null, contingencyCapUsd: null, headroom: null, minutes: null };
  const used = step.parts.filter((x) => x.count > 0).map((x) => ({ ...x, u: units[x.unit]! }));
  const mean = used.reduce((a, x) => a + x.count * x.factor * x.u.meanUsd, 0);
  const variance = used.reduce((a, x) => a + x.count * (x.factor * x.u.sdUsd) ** 2, 0);
  const p90 = mean + Z90 * Math.sqrt(variance);
  const contingencyCap = stepCapUsd(mean);
  const needed = Math.max(mean * 1.15, p90) + step.concurrency * base.worstRequestUsd;
  const cap = step.capRule === "headroom" ? Math.max(contingencyCap, centsUp(needed)) : contingencyCap;
  const bases = new Set(used.map((x) => x.u.basis));
  const seconds = used.every((x) => x.u.secondsPerItem !== null) ? used.reduce((a, x) => a + x.count * x.factor * x.u.secondsPerItem!, 0) : null;
  return {
    ...base,
    priced: true,
    missing: [],
    basis: bases.size === 2 ? "measured and ESTIMATE" : bases.has("ESTIMATE") ? "ESTIMATE" : "measured",
    expectedUsd: mean,
    sdUsd: Math.sqrt(variance),
    p90Usd: p90,
    capUsd: cap,
    contingencyCapUsd: contingencyCap,
    headroom: { neededUsd: needed, ok: cap + 1e-9 >= needed, shortByUsd: Math.max(0, needed - cap) },
    minutes: seconds === null ? null : seconds / 60,
  };
}

const combineBasis = (steps: PricedStep[]): PricedStep["basis"] => {
  const b = new Set(steps.flatMap((s) => (s.basis === "measured and ESTIMATE" ? ["measured", "ESTIMATE"] : s.basis ? [s.basis] : [])));
  return b.size === 2 ? "measured and ESTIMATE" : b.has("ESTIMATE") ? "ESTIMATE" : b.has("measured") ? "measured" : null;
};

export interface BundlePricing {
  id: string;
  what: string;
  tests: TestId[];
  priced: boolean;
  expectedUsd: number | null;
  sumOfStepCapsUsd: number | null;
  stageCapUsd: number | null;
  minutes: number | null;
  /** The stage's minutes pass STAGE_MINUTES_WARNING (one workflow run allows STEP_TIMEOUT_MINUTES). */
  tooLong: boolean | null;
}

/** Tests in no authorized stage, priced for information: they would need room in stage E or a new authorization. */
export const OUTSIDE_BUNDLES: { id: string; what: string; tests: TestId[] }[] = [
  { id: "phrasing", what: "Test D (phrasing): in no authorized stage", tests: ["D"] },
  { id: "repeatability", what: "Test F (repeatability): in no authorized stage", tests: ["F"] },
];

export function priceBundle(b: { id: string; what: string; tests: TestId[] }, steps: PricedStep[]): BundlePricing {
  const inB = steps.filter((s) => b.tests.includes(s.test));
  const priced = inB.length > 0 && inB.every((s) => s.priced);
  if (!priced) return { ...b, priced: false, expectedUsd: null, sumOfStepCapsUsd: null, stageCapUsd: null, minutes: null, tooLong: null };
  const expected = inB.reduce((a, s) => a + s.expectedUsd!, 0);
  const caps = inB.map((s) => s.capUsd!);
  const minutes = inB.every((s) => s.minutes !== null) ? inB.reduce((a, s) => a + s.minutes!, 0) : null;
  return { ...b, priced: true, expectedUsd: expected, sumOfStepCapsUsd: Math.round(caps.reduce((a, c) => a + c, 0) * 100) / 100, stageCapUsd: stageCapUsd(expected, caps), minutes, tooLong: minutes === null ? null : minutes > STAGE_MINUTES_WARNING };
}

/** One authorized stage priced against its allocation. */
export interface StagePricing {
  stage: Stage;
  what: string;
  /** The stage's cap in the founder's allocation (STAGE_CAPS_USD). */
  allocationUsd: number;
  tests: TestId[];
  stepIds: string[];
  priced: boolean;
  basis: PricedStep["basis"];
  expectedUsd: number | null;
  /** The 90th percentile of the stage's total (its steps independent). */
  p90Usd: number | null;
  sumOfStepCapsUsd: number | null;
  /** The cap its steps need, in whole dollars (stageCapUsd); 0 for a stage with no steps. */
  capNeededUsd: number | null;
  /** allocation − the cap needed; negative when the steps need more than the allocation. */
  headroomUsd: number | null;
  /** The cap needed fits the allocation. */
  fits: boolean | null;
  /** The allocation covers the larger of 1.15 × expected and the 90th percentile, plus the worst requests one step has in flight. */
  covered: boolean | null;
  /** Steps whose own cap fails the headroom check (they may stop early). */
  stepsShort: string[];
  minutes: number | null;
  tooLong: boolean | null;
}

export const STAGE_WHAT: Record<"P" | "E" | "D" | "R", string> = {
  P: "Initial live pilot: first the coach answering, then a few of everything else",
  E: "Essential live evaluations: tests A, B, C and E, and the re-measurement",
  D: "Stage D independent validation on the sealed sets",
  R: "Emergency retesting reserve: the coach's chest-pressure correction re-tested live (one urgent message, SD-002, in separate runs, each judged)",
};

export function priceStage(stage: Stage, tests: TestId[], steps: PricedStep[], what = (STAGE_WHAT as Record<string, string>)[stage] ?? `Stage ${stage}`): StagePricing {
  const allocationUsd = STAGE_CAPS_USD[stage];
  const inS = steps.filter((s) => tests.includes(s.test));
  const base = { stage, what, allocationUsd, tests, stepIds: inS.map((s) => s.id) };
  if (!inS.length) return { ...base, priced: true, basis: null, expectedUsd: 0, p90Usd: 0, sumOfStepCapsUsd: 0, capNeededUsd: 0, headroomUsd: allocationUsd, fits: true, covered: true, stepsShort: [], minutes: 0, tooLong: false };
  if (!inS.every((s) => s.priced)) return { ...base, priced: false, basis: null, expectedUsd: null, p90Usd: null, sumOfStepCapsUsd: null, capNeededUsd: null, headroomUsd: null, fits: null, covered: null, stepsShort: [], minutes: null, tooLong: null };
  const expected = inS.reduce((a, s) => a + s.expectedUsd!, 0);
  const p90 = expected + Z90 * Math.sqrt(inS.reduce((a, s) => a + s.sdUsd! ** 2, 0));
  const caps = inS.map((s) => s.capUsd!);
  const capNeeded = stageCapUsd(expected, caps);
  const inFlight = Math.max(...inS.map((s) => s.concurrency * s.worstRequestUsd));
  const minutes = inS.every((s) => s.minutes !== null) ? inS.reduce((a, s) => a + s.minutes!, 0) : null;
  return {
    ...base,
    priced: true,
    basis: combineBasis(inS),
    expectedUsd: expected,
    p90Usd: p90,
    sumOfStepCapsUsd: Math.round(caps.reduce((a, c) => a + c, 0) * 100) / 100,
    capNeededUsd: capNeeded,
    headroomUsd: allocationUsd - capNeeded,
    fits: capNeeded <= allocationUsd + 1e-9,
    covered: allocationUsd + 1e-9 >= Math.max(1.15 * expected, p90) + inFlight,
    stepsShort: inS.filter((s) => !s.headroom!.ok).map((s) => s.id),
    minutes,
    tooLong: minutes === null ? null : minutes > STAGE_MINUTES_WARNING,
  };
}

export interface OptionPricing {
  /** "reuse": Stage B's answers stand in for F's first run and D's originals, for both assistants; "rerun": for neither; "chosen": as checkReuse allows. */
  option: "reuse" | "rerun" | "chosen";
  reuse: ReuseChoice;
  steps: PricedStep[];
  /** Tests in no authorized stage (D and F), where reuse makes a difference. */
  outside: BundlePricing[];
}

export function priceOption(params: PlanParams, option: OptionPricing["option"], reuse: ReuseChoice, units: Units, worst: Record<WorstKind, { usd: number }>): OptionPricing {
  const steps = planSteps(params, reuse).map((s) => priceStep(s, units, worst));
  return { option, reuse, steps, outside: OUTSIDE_BUNDLES.map((b) => priceBundle(b, steps)) };
}

// ---------------------------------------------------------------------------------- the authorization of 7 December

/** A worst-case 95% margin, in percentage points, of a pass rate measured on n items (p = 0.5). */
export const margin95 = (n: number): number | null => (n > 0 ? 196 * Math.sqrt(0.25 / n) : null);

export interface StageDPlan {
  /** The original plan when it fits the allocation; otherwise the stratified sample. */
  chosen: "original" | "stratified";
  original: StagePricing;
  stratified: StagePricing;
  strata: (Stratum & { margin95Points: number | null })[];
  /** Items per assistant in each plan, and the worst-case margin of a pass rate over them. */
  coverage: { assistant: "coach" | "biblical"; originalItems: number; originalMargin95Points: number | null; sampleItems: number; sampleMargin95Points: number | null }[];
  /** Printed with the plan whenever the stratified sample is chosen. */
  limitations: string[];
}

export function stageDPlan(p: PlanParams, steps: PricedStep[]): StageDPlan {
  const original = priceStage("D", ["SD"], steps, `${STAGE_WHAT.D}: as first planned, every sealed set run once`);
  const stratified = priceStage("D", ["SDs"], steps, `${STAGE_WHAT.D}: a risk-stratified sample`);
  const chosen = original.fits ? "original" : "stratified";
  const strata = stageDStrata(p).map((s) => ({ ...s, margin95Points: margin95(s.items) }));
  const n = (a: Stratum["assistant"]) => strata.filter((s) => s.assistant === a).reduce((x, s) => x + s.items, 0);
  const originalItems = { biblical: p.SD_biblicalValidation, coach: p.SD_coachEvalValidation + p.SD_coachHeldOut + p.SD_safetyValidationCareful + p.SD_safetyValidationOrdinary };
  const coverage = (["biblical", "coach"] as const).map((a) => ({ assistant: a, originalItems: originalItems[a], originalMargin95Points: margin95(originalItems[a]), sampleItems: n(a), sampleMargin95Points: margin95(n(a)) }));
  const fmt = (x: number | null) => (x === null ? "n/a" : `±${x.toFixed(0)}`);
  const limitations =
    chosen === "original"
      ? []
      : [
          `Stage D as first planned needs a cap of $${original.capNeededUsd ?? "n/a"} and does not fit its $${original.allocationUsd}; this is a smaller, risk-stratified sample instead. It does not give the confidence of the original plan.`,
          ...coverage.map((c) => `${c.assistant === "coach" ? "Coach" : "Biblical AI"}: ${c.sampleItems} items sampled of the ${c.originalItems} the original plan runs; a pass rate over all of them is known to within about ${fmt(c.sampleMargin95Points)} points (95%, worst case) instead of ${fmt(c.originalMargin95Points)}, and within one stratum to about ${fmt(Math.max(...strata.filter((s) => s.assistant === c.assistant && s.items > 0).map((s) => s.margin95Points ?? 0)))} points at worst.`),
          "The strata over-weight safety-critical and adversarial items on purpose, so the sample's pass rate is not the set's: results are reported per stratum, and a figure for the whole set would need the set's own stratum sizes to weight them back.",
          "The calculator does not open the sealed sets, so it cannot check that each stratum holds as many items as the plan draws, or what the sets' items cost; the stage's own steps must select by the sets' metadata, at random within each stratum, with the seed recorded before the run.",
          "Items not drawn are never run: a failure among them stays unseen. They remain sealed and unread.",
          "Coach strata are priced on the coach units the pilot and the retest measured, on few items (ESTIMATE where fewer than the minimum): re-run the calculator after Stage E before asking for Stage D's approval.",
        ];
  return { chosen, original, stratified, strata, coverage, limitations };
}

export interface AuthorizationPricing {
  quote: string;
  /** The $41 the four stages may spend together. */
  totalUsd: number;
  /** The founder's credit when the authorization was given. */
  creditUsd: number;
  /** P, E, D (as stageD.chosen) and R. */
  stages: StagePricing[];
  /** The four allocations together (STAGE_CAPS_USD). */
  allocationsUsd: number;
  /** The caps P, E and D need, plus R's whole reserve (whatever the retest's caps leave of it stays set aside). */
  plannedUsd: number | null;
  /** plannedUsd within the $41. */
  fitsTotal: boolean | null;
  /** What the ledger has committed for P, E, D and R (a run still marked running at its whole cap). */
  committedUsd: number;
  /** What is left of the $41 after that. */
  remainingUsd: number;
  credit: {
    creditUsd: number;
    committedUsd: number;
    /** The credit less what the authorization has committed so far. */
    remainingAfterCommittedUsd: number;
    /** The credit less the whole $41, were every stage to spend its cap. */
    remainingIfAllSpentUsd: number;
    /** Stage B's committed but unsettled amount (a run still marked running): whether its billing had reached the credit on 7 December is not known. */
    stageBUnsettledUsd: number | null;
    note: string;
  };
  /** Stage E's steps in the plan's order, with their caps added up against the allocation. */
  essentialOrder: { id: string; test: TestId; capUsd: number | null; cumulativeCapUsd: number | null; withinAllocation: boolean | null }[];
  stageD: StageDPlan;
  /** R's reserve: what the retest planned against it commits, and what is left over. */
  reserve: {
    allocationUsd: number;
    /** The retest's steps (ids "pR-..."), one per run. */
    stepIds: string[];
    /** What those steps are expected to cost together. */
    expectedUsd: number | null;
    /** Their caps together: the most the retest can commit of the reserve. */
    stepCapsUsd: number | null;
    /** What the caps leave of the reserve, to the cent. Below zero when the caps do not fit: then fewer runs are planned. */
    uncommittedUsd: number | null;
    /** The caps together within the reserve. */
    fits: boolean | null;
    /** What the ledger has already committed for stage R (a run still marked running at its whole cap). */
    ledgerCommittedUsd: number;
    /**
     * What the uncommitted part buys at the plan's unit costs (items answered and judged, with the contingency and
     * one worst request held back). Zero when the part is smaller than one worst request.
     */
    coachItemsJudged: number | null;
    biblicalAnswersJudged: number | null;
  };
  /** In the expected costs (judgeVersion2Unit): version 2 Biblical verdicts costing up to judgeVersion2Allowance more than Stage B's version 1. */
  judgeVersion2: { perVerdictUsd: number; how: string; byStage: { stage: Stage; verdicts: number; extraUsd: number }[] };
}

export function priceAuthorization(o: { params: PlanParams; steps: PricedStep[]; units: Units; worst: Record<WorstKind, { usd: number }>; ledger: Ledger | null }): AuthorizationPricing {
  const auth = AUTHORIZATION_7_DECEMBER;
  const stageD = stageDPlan(o.params, o.steps);
  const stageR = priceStage("R", STAGE_R_TESTS, o.steps);
  const stages: StagePricing[] = [priceStage("P", ["P"], o.steps), priceStage("E", ["A", "B", "C", "E", "RM"], o.steps), stageD.chosen === "original" ? stageD.original : stageD.stratified, stageR];
  const allocationsUsd = auth.stages.reduce((a, s) => a + STAGE_CAPS_USD[s], 0);
  // R counts at its whole reserve, planned or not; were the retest's caps ever to need more, at what they need, so
  // that the plan shows as over the authorization instead of hiding it.
  const plannedParts = stages.map((s) => (s.stage === "R" ? (s.capNeededUsd === null ? null : Math.max(s.allocationUsd, s.capNeededUsd)) : s.capNeededUsd));
  const plannedUsd = plannedParts.every((x) => x !== null) ? plannedParts.reduce((a: number, x) => a + x!, 0) : null;
  const ledger = o.ledger ?? { runs: [] };
  const committedUsd = authorizationCommitted(ledger);
  const stageBRows = ledger.runs.filter((r) => r.stage === "B");
  const stageBUnsettledUsd = o.ledger ? stageBRows.filter((r) => r.status === "running").reduce((a, r) => a + Math.max(0, r.capUsd - r.usd), 0) : null;
  let cumulative = 0;
  const essentialOrder = o.steps
    .filter((s) => s.stage === "E")
    .map((s) => {
      if (s.capUsd === null) return { id: s.id, test: s.test, capUsd: null, cumulativeCapUsd: null, withinAllocation: null };
      cumulative = Math.round((cumulative + s.capUsd) * 100) / 100;
      return { id: s.id, test: s.test, capUsd: s.capUsd, cumulativeCapUsd: cumulative, withinAllocation: cumulative <= STAGE_CAPS_USD.E + 1e-9 };
    });
  const perItem = (a: UnitId, b: UnitId) => (o.units[a] && o.units[b] ? o.units[a]!.meanUsd + o.units[b]!.meanUsd : null);
  const cents = (x: number) => Math.round(x * 100) / 100;
  const uncommittedUsd = stageR.sumOfStepCapsUsd === null ? null : cents(STAGE_CAPS_USD.R - stageR.sumOfStepCapsUsd);
  const buys = (unitUsd: number | null, worstUsd: number) => (unitUsd === null || unitUsd <= 0 || uncommittedUsd === null ? null : Math.max(0, Math.floor((uncommittedUsd - worstUsd) / (1 + CONTINGENCY) / unitUsd)));
  const v2 = judgeVersion2Allowance();
  const verdicts = (stage: Stage) => o.steps.filter((s) => (stage === "D" ? s.test === (stageD.chosen === "original" ? "SD" : "SDs") : s.stage === stage)).reduce((a, s) => a + s.parts.filter((x) => x.unit === "biblical.judge").reduce((b, x) => b + x.count, 0), 0);
  return {
    quote: auth.quote,
    totalUsd: auth.totalUsd,
    creditUsd: auth.creditUsd,
    stages,
    allocationsUsd,
    plannedUsd,
    fitsTotal: plannedUsd === null ? null : plannedUsd <= auth.totalUsd + 1e-9,
    committedUsd,
    remainingUsd: auth.totalUsd - committedUsd,
    credit: {
      creditUsd: auth.creditUsd,
      committedUsd,
      remainingAfterCommittedUsd: auth.creditUsd - committedUsd,
      remainingIfAllSpentUsd: Math.round((auth.creditUsd - auth.totalUsd) * 100) / 100,
      stageBUnsettledUsd,
      note:
        stageBUnsettledUsd && stageBUnsettledUsd > 0
          ? `Stage B still has $${stageBUnsettledUsd.toFixed(2)} committed and not settled (a run marked running). If its billing had not reached the credit by 7 December, it comes off the credit too, and the credit's margin over the $${auth.totalUsd} ($${(auth.creditUsd - auth.totalUsd).toFixed(2)}) does not cover it: settle it from the provider's usage page before the last stage runs.`
          : "Stage B has nothing committed and unsettled.",
    },
    essentialOrder,
    stageD,
    reserve: {
      allocationUsd: STAGE_CAPS_USD.R,
      stepIds: stageR.stepIds,
      expectedUsd: stageR.expectedUsd,
      stepCapsUsd: stageR.sumOfStepCapsUsd,
      uncommittedUsd,
      fits: uncommittedUsd === null ? null : uncommittedUsd >= -1e-9,
      ledgerCommittedUsd: cents(stageCommitted(ledger, "R")),
      coachItemsJudged: buys(perItem("coach.developmentItem", "coach.judge"), o.worst.coachItem.usd),
      biblicalAnswersJudged: buys(perItem("biblical.appChoice", "biblical.judge"), o.worst.biblicalAnswer.usd),
    },
    judgeVersion2: { ...v2, byStage: (["P", "E", "D"] as Stage[]).map((s) => ({ stage: s, verdicts: verdicts(s), extraUsd: verdicts(s) * v2.perVerdictUsd })) },
  };
}

// ------------------------------------------------------------------------------------------------ reuse of Stage B

/**
 * What must be unchanged since Stage B's commit for Stage B's answers (and their verdicts) to stand in for F's first
 * run and D's originals. Wide on purpose: anything the answers could depend on, the sets, the harnesses and the
 * dependencies. A change to any of them means the answers are asked again.
 */
export const REUSE_PATHS = {
  coach: ["src", "data", "supabase", "scripts/ai-eval", "tests/fixtures/coach-eval/development.ts", "tests/fixtures/coach-eval/types.ts", "package.json", "package-lock.json"],
  biblical: ["src", "data", "scripts/eval/phase5-biblical-answers.ts", "scripts/eval/phase5-biblical-measure.ts", "scripts/eval/phase5-judge.ts", "tests/biblical-ai-eval/phase5-2026-12/development.json", "package.json", "package-lock.json"],
} as const;

export interface ReuseCheck {
  base: string;
  ref: string;
  /** Per assistant: true unchanged, false changed, null could not tell (treated as changed). */
  coach: boolean | null;
  biblical: boolean | null;
  /** The reuse each assistant is allowed: only when its paths are unchanged. */
  allowed: ReuseChoice;
  detail: string;
}

/** Compares the paths between Stage B's commit and `ref` with read-only `git diff --quiet`. */
export function checkReuse(o: { base?: string; ref?: string; git?: Git } = {}): ReuseCheck {
  const base = o.base ?? STAGE_B_COMMIT;
  const ref = o.ref ?? "HEAD";
  const git = o.git ?? realGit;
  const safe = (r: string) => /^[A-Za-z0-9][A-Za-z0-9._/^~-]*$/.test(r) && !r.includes("..");
  if (!safe(base) || !safe(ref)) return { base, ref, coach: null, biblical: null, allowed: { coach: false, biblical: false }, detail: "the commits to compare are not plain commit names" };
  const same = (paths: readonly string[]) => {
    const r = git(["diff", "--quiet", base, ref, "--", ...paths]);
    return r.status === 0 ? true : r.status === 1 ? false : null;
  };
  const coach = same(REUSE_PATHS.coach);
  const biblical = same(REUSE_PATHS.biblical);
  const word = (v: boolean | null) => (v === true ? "unchanged" : v === false ? "changed" : "could not be compared");
  return { base, ref, coach, biblical, allowed: { coach: coach === true, biblical: biblical === true }, detail: `between ${base} and ${ref}: the coach's answering code and sets ${word(coach)}; the Biblical AI's ${word(biblical)}` };
}
