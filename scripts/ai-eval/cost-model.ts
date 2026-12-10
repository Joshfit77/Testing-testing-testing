/**
 * Monthly AI cost per Pro member, ESTIMATED from the app's real request sizes (measured with prompt-sizes.ts), its
 * routing and limits (src/lib/coach/routing.ts, src/lib/domain/plans.ts, src/lib/domain/ai-economics.ts), and verified
 * list prices (pricing.ts). Output-token counts, tool rounds and cache warmth are ASSUMPTIONS until a live run measures
 * them: pass a live run's results.json to use measured per-turn costs instead.
 *
 *   npx tsx scripts/ai-eval/cost-model.ts                      (estimated)
 *   npx tsx scripts/ai-eval/cost-model.ts ai-eval-results/<run>/results.json   (measured per-turn costs)
 */
import { readFileSync } from "node:fs";
import { EXPECTED_COST_MICROS } from "../../src/lib/domain/ai-economics";
import type { CacheTtl } from "../../src/lib/ai/prompt-cache";
import { costUsd, type Usage } from "./pricing";

const TOK = (chars: number) => Math.round(chars / 3.1); // 5.5-generation tokenizer: ~30% more tokens than 4 chars/token

/**
 * The part of a coach request every member shares, in characters: the tool definitions as the app sends them (as JSON)
 * and the instruction blocks it marks for the cache. Measured again on 2026-12-08 from the prompt and tools as they
 * are now; the 3 December figures were 21,084 and 58,340, and the instructions had grown by about 5% since, so every
 * cost built on them came out low. tests/unit/ai-cost-model.test.ts measures both on every run and fails when either
 * figure here is more than 3% from the live size. When it fails, put the live sizes it prints here, then re-run
 * tests/unit/phase5-economics.test.ts, which holds the dollar figures worked out from these.
 */
export const SHARED_REQUEST_CHARS = { date: "2026-12-08", tools: 21_815, cachedSystem: 61_539 };

/**
 * Measured 2026-12-03 on this branch with scripts/ai-eval/prompt-sizes.ts: every request the coach built for the
 * Fitness evaluation's development set (36 items, 8 synthetic members), in characters. Tokens are estimated (TOK).
 * The two shared sizes are the later measurement above.
 */
export const MEASURED = {
  date: "2026-12-03",
  /** Chat only: the tool definitions. Cached with the system blocks (they come first in the cached prefix). */
  toolTokens: TOK(SHARED_REQUEST_CHARS.tools),
  /** The coaching prompt and the Christian identity instructions (always on since Phase 2): cached, shared by every member. */
  cachedSystemTokens: TOK(SHARED_REQUEST_CHARS.cachedSystem),
  /** The member's own context block (not cached): a new member, the median member, the richest synthetic member. */
  contextTokens: { new: TOK(900), typical: TOK(3_132), rich: TOK(5_906) },
  /** Plan mode, not cached: the plan instructions and the exercise catalog, plus the structured-output schema. */
  planBlockTokens: TOK(18_771) + TOK(2_031),
  /** Median tool result (the app's tools on seeded data); the largest measured was 4,814 characters. */
  toolResultTokens: TOK(2_817),
  maxToolResultTokens: TOK(4_814),
};
/** Everything before the member's context, cached: chat sends tools + system; plan mode sends no tools. */
export const PREFIX = { chat: MEASURED.toolTokens + MEASURED.cachedSystemTokens, plan: MEASURED.cachedSystemTokens };

/** Assumptions (replace with measured values after a live run). */
export const ASSUME = {
  messageTokens: 60, // the member's message
  historyTokens: 1_200, // earlier turns re-sent with a typical question (cap: 24,000 chars ≈ 7,700 tokens)
  roundsPerTurn: 1.5, // one tool round on about half of the questions
  outputPerRound: { fast: 900, smart: 1_600 }, // visible reply + adaptive thinking at effort "medium"
  planOutput: 8_000, // Phase 4 program JSON (warm-ups, alternatives, deload, notes) + reply + thinking; was 6,000
};

/** The server's own bounds (src/lib/coach/prompt.ts, src/lib/domain/ai-economics.ts, src/server/services/ai-coach.ts). */
export const LIMITS = {
  chatMaxTokens: 12_000,
  planMaxTokens: 16_000,
  maxRounds: 6,
  finalRoundMinTokens: 2_000,
  ceilingUsd: { fast: 0.015, smart: 0.4 },
  historyCapTokens: TOK(24_000),
  messageCapTokens: TOK(4_000),
  memberBudgetUsd: 1.9, // the enforced member budget ($1.90 since 9 December 2026; was $1.40)
  pro: { requests: 150, larger: 10 },
};

/**
 * What the server holds for a request before it runs (EXPECTED_COST_MICROS), in dollars. The budget rules below compare
 * these holds, not the real cost, with the member's budget; the real cost replaces the hold when the request ends.
 */
export const HOLD = { fast: EXPECTED_COST_MICROS.chat_fast / 1_000_000, smart: EXPECTED_COST_MICROS.chat_smart / 1_000_000, plan: EXPECTED_COST_MICROS.plan / 1_000_000 };

type Tier = "fast" | "smart";
const MODEL: Record<Tier, string> = { fast: "claude-haiku-5-5", smart: "claude-sonnet-5-5" };

/**
 * One chat turn. `warm`: the shared prefix is already cached (steady traffic); otherwise the first round writes it.
 * `ttl`: the time-to-live it is written for (a 1-hour write costs 2× the input price, a 5-minute one 1.25×).
 */
export function chatTurnCost(tier: Tier, warm: boolean, ctx = MEASURED.contextTokens.typical, ttl: CacheTtl = "5m"): number {
  const model = MODEL[tier];
  const out = ASSUME.outputPerRound[tier];
  const fresh = ctx + ASSUME.historyTokens + ASSUME.messageTokens;
  const r1 = costUsd(model, { ...(warm ? { cache_read_input_tokens: PREFIX.chat } : writes(PREFIX.chat, ttl)), input_tokens: fresh, output_tokens: out });
  const r2 = costUsd(model, { cache_read_input_tokens: PREFIX.chat, input_tokens: fresh + out + MEASURED.toolResultTokens, output_tokens: out });
  return r1 + (ASSUME.roundsPerTurn - 1) * r2;
}

/**
 * One program draft. `ttl` as for a chat turn; `catalogCached`: the plan instructions and catalog are part of the cached
 * prefix (AI_CACHE_PROGRAM_CATALOG=on), so a warm draft reads them and a cold one writes them.
 */
export function planCost(warm: boolean, ctx = MEASURED.contextTokens.typical, output = ASSUME.planOutput, opts: { ttl?: CacheTtl; catalogCached?: boolean } = {}): number {
  const cached = PREFIX.plan + (opts.catalogCached ? MEASURED.planBlockTokens : 0);
  return costUsd(MODEL.smart, {
    ...(warm ? { cache_read_input_tokens: cached } : writes(cached, opts.ttl ?? "5m")),
    input_tokens: ctx + (opts.catalogCached ? 0 : MEASURED.planBlockTokens) + ASSUME.messageTokens + ASSUME.historyTokens,
    output_tokens: output,
  });
}

/** Cache-write usage fields for `tokens` written with a time-to-live (the 1-hour split as the API reports it). */
function writes(tokens: number, ttl: CacheTtl): Usage {
  return ttl === "1h" ? { cache_creation_input_tokens: tokens, cache_creation: { ephemeral_1h_input_tokens: tokens } } : { cache_creation_input_tokens: tokens };
}

/**
 * The most one chat request can cost within the server's bounds: rounds continue while the request is under its
 * ceiling (output is cut to what the ceiling has left), then one final round of 2,000 output tokens with no tools, on
 * the largest input it could have (cold prefix, the richest context, full history, the longest message, every earlier
 * round's output and the largest tool results). `ttl`: the cache time-to-live of the shared prefix (the 1-hour cache
 * writes it at 2× the input price).
 */
export function worstChatRequest(tier: Tier, ttl: CacheTtl = "5m"): number {
  const model = MODEL[tier];
  const base = MEASURED.contextTokens.rich + LIMITS.historyCapTokens + LIMITS.messageCapTokens;
  let spent = 0;
  let carried = 0;
  for (let round = 0; round < LIMITS.maxRounds - 1; round++) {
    const input: Usage = { ...(round === 0 ? writes(PREFIX.chat, ttl) : { cache_read_input_tokens: PREFIX.chat }), input_tokens: base + carried };
    const inputCost = costUsd(model, input);
    const affordable = Math.floor(((LIMITS.ceilingUsd[tier] - spent - inputCost) * 1_000_000) / (tier === "fast" ? 0.5 : 10));
    if (affordable < LIMITS.finalRoundMinTokens) break;
    const out = Math.min(LIMITS.chatMaxTokens, affordable);
    spent += costUsd(model, { ...input, output_tokens: out });
    carried += out + MEASURED.maxToolResultTokens;
  }
  return spent + costUsd(model, { ...writes(PREFIX.chat, ttl), input_tokens: base + carried, output_tokens: LIMITS.finalRoundMinTokens });
}

/**
 * The most one program draft can cost: a cold prefix, the richest context, full history and the 16,000-token output cap.
 * `ttl`: the cache time-to-live of the shared prefix; `catalogCached`: the plan instructions and catalog are part of the
 * cached prefix (AI_CACHE_PROGRAM_CATALOG=on), so a cold draft writes them at the cache-write price.
 */
export function worstPlanRequest(opts: { ttl?: CacheTtl; catalogCached?: boolean } = {}): number {
  const ttl = opts.ttl ?? "5m";
  const cached = PREFIX.plan + (opts.catalogCached ? MEASURED.planBlockTokens : 0);
  return costUsd(MODEL.smart, {
    ...writes(cached, ttl),
    input_tokens: MEASURED.contextTokens.rich + (opts.catalogCached ? 0 : MEASURED.planBlockTokens) + LIMITS.historyCapTokens + LIMITS.messageCapTokens,
    output_tokens: LIMITS.planMaxTokens,
  });
}

export interface PerTurn {
  fast: number;
  smart: number;
  plan: number;
}
export function perTurn(cache: { fast: boolean; smart: boolean }): PerTurn {
  return { fast: chatTurnCost("fast", cache.fast), smart: chatTurnCost("smart", cache.smart), plan: planCost(cache.smart) };
}

export function monthly(usage: { fast: number; smartChat: number; plans: number }, costs: PerTurn) {
  return usage.fast * costs.fast + usage.smartChat * costs.smart + usage.plans * costs.plan;
}

export const PROFILES = {
  light: { fast: 18, smartChat: 1, plans: 1 },
  typical: { fast: 54, smartChat: 4, plans: 2 },
  heavy: { fast: 140, smartChat: 5, plans: 5 }, // today's Pro limits: 150 requests, 10 of them on the larger model
};

/**
 * A member who uses the whole Pro allowance, larger-model requests first (the order that reaches the budget soonest),
 * under the server's money rules as reserve_ai_usage applies them (migration 081):
 *
 * - a larger-model request is granted only while the member's spending, plus its hold, plus a standard hold for every
 *   request the member has left after it, fits the budget (and the larger-model share isn't used up). Otherwise a chat
 *   runs on the fast model and a program draft is refused;
 * - any request is refused when the member's spending plus its hold would pass the budget.
 *
 * Until 4 December 2026 this function modelled a different rule (the larger model stopping at 75% of the budget), which
 * the server does not apply; the figures it gave are corrected in docs/phase-5.
 */
export function heavyMemberMonth(costs: PerTurn, budgetUsd = LIMITS.memberBudgetUsd, usage: { fast: number; smartChat: number; plans: number } = PROFILES.heavy) {
  let spent = 0;
  let served = 0;
  let larger = 0;
  let downgraded = 0;
  let plansRefused = 0;
  const queue: ("plan" | "smart" | "fast")[] = [...Array(usage.plans).fill("plan"), ...Array(usage.smartChat).fill("smart"), ...Array(usage.fast).fill("fast")];
  for (const kind of queue) {
    let tier: Tier = kind === "fast" ? "fast" : "smart";
    let hold = HOLD[kind];
    if (tier === "smart") {
      const leftAfter = Math.max(0, LIMITS.pro.requests - served - 1);
      if (larger >= LIMITS.pro.larger || spent + hold + leftAfter * HOLD.fast > budgetUsd) {
        if (kind === "plan") {
          plansRefused++;
          continue;
        }
        tier = "fast";
        hold = HOLD.fast;
        downgraded++;
      }
    }
    if (spent + hold > budgetUsd) break;
    spent += kind === "plan" ? costs.plan : tier === "smart" ? costs.smart : costs.fast;
    served++;
    if (tier === "smart") larger++;
  }
  return { served, spent, larger, downgraded, plansRefused, stoppedEarly: served + plansRefused < usage.fast + usage.smartChat + usage.plans };
}

/**
 * The most a member's month can cost: the budget is checked against holds, so the last requests granted can cost more
 * than was held for them. Worst case: the member's spending sits just under the point where a larger-model request is
 * still granted with no requests left after it, and the two requests that may run at once both run to their ceiling.
 */
export function worstMemberMonth(budgetUsd = LIMITS.memberBudgetUsd): number {
  return budgetUsd - 2 * HOLD.smart + 2 * worstChatRequest("smart");
}

function main() {
  const file = process.argv[2];
  let measured: PerTurn | undefined;
  if (file) {
    const { meta, records } = JSON.parse(readFileSync(file, "utf8")) as { meta: { live: boolean }; records: { mode: string; status: string; models: string[]; calls: { tag: string; costUsd: number }[] }[] };
    if (!meta.live) throw new Error("That run is a self-test: its costs are scripted, not measured.");
    const avg = (rs: typeof records) => (rs.length ? rs.reduce((a, r) => a + r.calls.filter((c) => !c.tag.startsWith("judge:")).reduce((b, c) => b + c.costUsd, 0), 0) / rs.length : 0);
    const done = records.filter((r) => r.status === "done");
    measured = {
      fast: avg(done.filter((r) => r.mode === "chat" && !r.models.some((m) => m.includes("sonnet")))),
      smart: avg(done.filter((r) => r.mode === "chat" && r.models.some((m) => m.includes("sonnet")))),
      plan: avg(done.filter((r) => r.mode === "plan")),
    };
  }
  const $ = (n: number) => `$${n.toFixed(n < 0.01 ? 4 : 2)}`;
  const scenarios: [string, PerTurn][] = measured
    ? [["measured", measured]]
    : [
        ["cold", perTurn({ fast: false, smart: false })],
        ["mixed (fast warm, larger cold)", perTurn({ fast: true, smart: false })],
        ["warm", perTurn({ fast: true, smart: true })],
      ];
  console.log(`ESTIMATED. Source: ${measured ? `measured per-turn costs from ${file}` : `request sizes measured ${MEASURED.date} (the shared prompt and tools ${SHARED_REQUEST_CHARS.date}); outputs, rounds and cache warmth assumed (scripts/ai-eval/cost-model.ts)`}\n`);
  console.log(`Cached prefix: chat ${PREFIX.chat.toLocaleString()} tokens, plan ${PREFIX.plan.toLocaleString()}; plan catalog and schema ${MEASURED.planBlockTokens.toLocaleString()} (uncached).\n`);
  console.log(`| Per request | ${scenarios.map(([n]) => n).join(" | ")} |\n|---|${scenarios.map(() => "---").join("|")}|`);
  console.log(`| Chat, fast (Haiku 5.5) | ${scenarios.map(([, c]) => $(c.fast)).join(" | ")} |`);
  console.log(`| Chat, larger (Sonnet 5.5) | ${scenarios.map(([, c]) => $(c.smart)).join(" | ")} |`);
  console.log(`| Program draft (Sonnet 5.5) | ${scenarios.map(([, c]) => $(c.plan)).join(" | ")} |`);
  console.log(`\n| Member per month | Requests | ${scenarios.map(([n]) => n).join(" | ")} |\n|---|---|${scenarios.map(() => "---").join("|")}|`);
  for (const [name, u] of Object.entries(PROFILES)) {
    console.log(`| ${name} | ${u.fast} fast + ${u.smartChat} larger + ${u.plans} drafts | ${scenarios.map(([, c]) => $(monthly(u, c))).join(" | ")} |`);
  }
  for (const budget of [LIMITS.memberBudgetUsd, 1.9, 2.5, 3]) {
    console.log(`\nHeavy member against a $${budget.toFixed(2)} budget (larger-model requests first; the server's rule, migration 081):`);
    for (const [name, c] of scenarios) {
      const h = heavyMemberMonth(c, budget);
      console.log(`- ${name}: ${h.served} of 150 requests served for ${$(h.spent)}; ${h.larger} on the larger model${h.downgraded ? `, ${h.downgraded} larger-model chats ran on the fast model` : ""}${h.plansRefused ? `, ${h.plansRefused} program drafts refused` : ""}${h.stoppedEarly ? "; stopped by the money budget before the request allowance" : "; the whole allowance fits"}.`);
    }
    console.log(`- most the month can cost: about ${$(worstMemberMonth(budget))} (two larger-model chats at their ceiling, started while the holds still fit).`);
  }
  console.log(`\nMost one request can cost within the server's bounds: ${$(worstChatRequest("fast"))} fast chat, ${$(worstChatRequest("smart"))} larger-model chat, ${$(worstPlanRequest())} program draft.`);
  const typical = scenarios.map(([n, c]) => `${n} ${$(100 * monthly(PROFILES.typical, c))} / ${$(1000 * monthly(PROFILES.typical, c))}`).join("; ");
  console.log(`Fleet, 100 / 1,000 typical members a month: ${typical}.`);
}

if (process.argv[1]?.endsWith("cost-model.ts")) main();
