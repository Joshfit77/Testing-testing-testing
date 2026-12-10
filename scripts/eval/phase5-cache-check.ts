/**
 * Phase 5, founder decision 6: check the prompt cache as the app uses it, before AI_CACHE_LARGER_MODEL_TTL=1h or
 * AI_CACHE_PROGRAM_CATALOG=on is switched on (both are off by default; docs/phase-5/ECONOMICS.md section 5.1).
 *
 * Four cases, each two requests built with the app's own code (the coach's tools and system blocks, the program-draft
 * plan block from the exercise library, the Biblical AI instructions and request settings). The two requests share the
 * prefix and differ in the member's part (two fictional members), so the check shows:
 *   1. the first request writes the shared prefix, for 1 hour where the setting asks for it (the provider's split);
 *   2. the second, for a different member, reads exactly what the first wrote, so no member's text is in the cached part;
 *   3. the app's cost of each request (costMicros) equals the evaluation's own pricing (costUsd) to the micro-dollar.
 * Outputs are cut to a few tokens; nothing a model says is kept or judged.
 *
 * Each run puts a short run id before the shared prefix, so the first request always starts cold (a repeat run within
 * the hour would otherwise read the earlier run's entry and could not show the write).
 *
 * Stand-in mode (the default; free): a local scripted stand-in answers with the usage a working cache would report.
 * Nothing leaves the machine. It proves the harness end to end; its results are SIMULATED and say so.
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-cache-check.ts
 *
 * Live mode needs the founder's written approval of the Stage B spending cap first. It reads the key from
 * AI_EVAL_ANTHROPIC_API_KEY only and never writes it anywhere. Expected cost about $0.25 (the larger model's 1-hour
 * writes of about 26,000, 25,500 and 6,700 tokens, and the everyday model's 5-minute write):
 *
 *   AI_EVAL_ANTHROPIC_API_KEY=… npx tsx --conditions=react-server scripts/eval/phase5-cache-check.ts \
 *     --label stage-p --cases biblical-deep-larger-1h,coach-chat-everyday-5m --live --stage P --confirm-spend --max-usd 0.25
 *
 * --cases name,name runs only those cases (each still two requests), e.g. the pilot's two smallest:
 *   --cases biblical-deep-larger-1h,coach-chat-everyday-5m
 *
 * Every request, the SDK's own re-sends included, goes through the budget proxy (scripts/ai-eval/run-proxy.ts), which
 * meters it, counts one whose billing is uncertain at its worst case and one the API did not bill at nothing, and
 * refuses any request that could take the run past --max-usd; the run's spending is the proxy's total. Before every
 * live request, its worst case (every input token at the dearest write it asks for, every output token) is added to
 * what this run has spent; the request is not sent if that could pass --max-usd. The run belongs to a stage (--stage)
 * and is recorded in docs/phase-5/results/spend.json as it goes; it is not started if its cap could take the stage past
 * the stage's cap (scripts/eval/phase5-ledger.ts).
 */
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { CacheTtl } from "@/lib/ai/prompt-cache";
import { cacheControl } from "@/lib/ai/prompt-cache";
import { toolCallParams } from "@/lib/biblical-ai/model-params";
import { BIBLICAL_AI_SYSTEM } from "@/lib/biblical-ai/prompt";
import { ANSWER_TOOL } from "@/lib/biblical-ai/answer";
import { buildPlanSystemBlocks, buildSystemBlocks, catalogLine, fallbackParams, planBlockText } from "@/lib/coach/prompt";
import { coachModelIds } from "@/lib/coach/routing";
import { coachToolDefinitions } from "@/lib/coach/tools";
import { EXERCISES, RETIRED_EXERCISE_SLUGS } from "@/data/exercises";
import { costMicros, tokenUsage, type ProviderUsage } from "@/lib/domain/ai-economics";
import { aiPlanOutputSchema } from "@/lib/validation/ai";
import { ANSWER_FORMAT, STRUCTURED_NOTE } from "@/server/services/biblical-ai-answer-loop";
import { startMockMessagesApi, type MockRequestBody } from "../ai-eval/mock-api";
import { redactProviderMessage } from "../ai-eval/budget-proxy";
import { callTotals, proxiedClient, proxyRefused, startRunProxy } from "../ai-eval/run-proxy";
import { asksForOneHourCache, costUsd, worstCaseUsd } from "../ai-eval/pricing";
import { openLiveRun, StageCapError, stageArg, type LiveRun } from "./phase5-ledger";

const OUT = "docs/phase-5/results";
/** Output per request: enough for the request to be valid, small enough to cost almost nothing. */
const MAX_TOKENS = 16;

/** Two fictional members (no real data): the part of each request that must never be cached. */
export const MEMBERS = [
  { context: "Athlete (fictional, for the cache check): Member A, 34, 78 kg, trains 4 days a week, barbell and dumbbells, goal strength.", question: "How many sets of squats should I do this week?" },
  { context: "Athlete (fictional, for the cache check): Member B, 52, 64 kg, trains 3 days a week, bodyweight only, goal general fitness.", question: "Is a 10-minute walk after dinner enough?" },
] as const;

export interface CacheCase {
  name: string;
  label: string;
  model: string;
  ttl: CacheTtl;
  /** Builds the request for member 0 or 1. */
  body: (member: 0 | 1) => Record<string, unknown>;
}

/** The exercise catalog as the app's draft lists it: every published (not retired) exercise, in slug order. */
export function seedCatalog(): string[] {
  return EXERCISES.filter((e) => !RETIRED_EXERCISE_SLUGS.has(e.slug))
    .map((e) => ({ slug: e.slug, name: e.name, equipment: e.equipment as string[], difficulty: e.difficulty, is_timed: e.timed ?? false }))
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map(catalogLine);
}

/**
 * The four cases, as the app would send them with the settings on. `runId` goes in a block of its own before the
 * shared prefix so every run starts cold.
 */
export function cacheCases(runId: string, env: Record<string, string | undefined> = process.env): CacheCase[] {
  const { fast, smart } = coachModelIds(env);
  const runBlock = { type: "text" as const, text: `Cache check run ${runId}.` };
  const chat = (model: string, ttl: CacheTtl) => (m: 0 | 1) => ({
    model,
    max_tokens: MAX_TOKENS,
    system: [runBlock, ...buildSystemBlocks({ contextText: MEMBERS[m].context, cacheTtl: ttl })],
    messages: [{ role: "user", content: MEMBERS[m].question }],
    tools: coachToolDefinitions(),
    tool_choice: { type: "none" },
    output_config: { effort: "medium" },
    ...fallbackParams(model),
  });
  const catalog = planBlockText(seedCatalog());
  const draft = (m: 0 | 1) => ({
    model: smart,
    max_tokens: MAX_TOKENS,
    system: [runBlock, ...buildPlanSystemBlocks(buildSystemBlocks({ contextText: MEMBERS[m].context, cacheTtl: "1h" }), catalog, { cacheCatalog: true, cacheTtl: "1h" })],
    messages: [{ role: "user", content: "Build me a 4-week program." }],
    output_config: { effort: "medium", format: betaZodOutputFormat(aiPlanOutputSchema) },
    ...fallbackParams(smart),
  });
  const biblical = (m: 0 | 1) => {
    const call = toolCallParams(smart, ANSWER_TOOL.name);
    const structured = !call.forced;
    return {
      model: smart,
      max_tokens: MAX_TOKENS,
      system: [runBlock, { type: "text", text: BIBLICAL_AI_SYSTEM, cache_control: cacheControl("1h") }, ...(structured ? [{ type: "text", text: STRUCTURED_NOTE }] : [])],
      messages: [{ role: "user", content: m === 0 ? "What does John 3:16 mean?" : "Who wrote the book of Hebrews?" }],
      ...(structured ? { output_config: { format: ANSWER_FORMAT } } : { tools: [ANSWER_TOOL], tool_choice: call.tool_choice }),
      ...(call.thinking ? { thinking: call.thinking } : {}),
    };
  };
  return [
    { name: "coach-chat-larger-1h", label: "Coach chat, larger model, 1-hour cache", model: smart, ttl: "1h", body: chat(smart, "1h") },
    { name: "coach-draft-larger-1h-catalog", label: "Program draft, larger model, 1-hour cache and catalog cache", model: smart, ttl: "1h", body: draft },
    { name: "biblical-deep-larger-1h", label: "Biblical AI deep study, larger model, 1-hour cache", model: smart, ttl: "1h", body: biblical },
    { name: "coach-chat-everyday-5m", label: "Coach chat, everyday model, 5-minute cache (unchanged by the setting)", model: fast, ttl: "5m", body: chat(fast, "5m") },
  ];
}

export interface Reading {
  usage: ProviderUsage;
  appCostMicros: number;
  evalCostUsd: number;
}

/** What one case shows, from the two requests' reported usage. */
export function judgePair(ttl: CacheTtl, first: ProviderUsage, second: ProviderUsage) {
  const wrote = first.cache_creation_input_tokens ?? 0;
  const wrote1h = first.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const wrote5m = first.cache_creation?.ephemeral_5m_input_tokens ?? 0;
  const read = second.cache_read_input_tokens ?? 0;
  const problems: string[] = [];
  if ((first.cache_read_input_tokens ?? 0) > 0) problems.push("the first request read from the cache: it did not start cold");
  if (wrote === 0) problems.push("the first request wrote nothing to the cache");
  if (first.cache_creation) {
    if (ttl === "1h" && wrote1h !== wrote) problems.push(`the first request's writes were not all 1-hour writes (${wrote1h} of ${wrote})`);
    if (ttl === "5m" && wrote5m !== wrote) problems.push(`the first request's writes were not all 5-minute writes (${wrote5m} of ${wrote})`);
  } else problems.push("the provider reported no split of the writes by time-to-live");
  if (read !== wrote) problems.push(`the second request read ${read} tokens, not the ${wrote} the first wrote`);
  if ((second.cache_creation_input_tokens ?? 0) > 0) problems.push("the second request wrote to the cache: part of the member's request was cached");
  return { wroteTokens: wrote, wrote1hTokens: wrote1h, readTokens: read, passed: problems.length === 0, problems };
}

class BudgetStop extends Error {}
/**
 * The API refused or failed one request of a case. The case fails with the provider's reason and the other cases still
 * run. In Stage B every request was refused (too many strict tools) and the script crashed on the first one, leaving its
 * ledger run open at its whole cap; now a refusal is a result, and the run is always settled.
 */
class CaseFailure extends Error {}

/** The provider's reason for refusing a request, from an SDK error (its own type and words, identifiers removed). */
export function refusalReason(err: InstanceType<typeof Anthropic.APIError>): string {
  const body = (err.error as { error?: { type?: unknown; message?: unknown } } | undefined)?.error;
  const type = typeof body?.type === "string" ? body.type : "error";
  const message = typeof body?.message === "string" ? body.message : err.message;
  return `HTTP ${err.status ?? "?"} ${type}: ${redactProviderMessage(message)}`;
}

async function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const live = args.includes("--live");
  const label = value("--label") ?? (live ? "live" : "standin");
  const maxUsd = Number(value("--max-usd") ?? 0);
  const key = process.env.AI_EVAL_ANTHROPIC_API_KEY ?? "";
  const stage = stageArg(args);
  if (live && (!args.includes("--confirm-spend") || !(maxUsd > 0) || !stage)) {
    console.error("A live run spends money: it needs --stage, --confirm-spend and --max-usd, within a stage cap the founder has approved.");
    process.exit(2);
  }
  if (live && !key) {
    console.error("BLOCKED: no AI_EVAL_ANTHROPIC_API_KEY. Nothing was sent.");
    process.exit(1);
  }
  const git = (c: string) => execSync(c, { encoding: "utf8" }).trim();
  const commit = git("git rev-parse HEAD");
  const uncommittedChanges = git("git status --porcelain -- src scripts").length > 0;
  const runId = randomUUID().slice(0, 8);
  const all = cacheCases(runId);
  const named = value("--cases")?.split(",").map((x) => x.trim()).filter(Boolean) ?? null;
  const unknown = (named ?? []).filter((n) => !all.some((c) => c.name === n));
  if (named && (!named.length || unknown.length)) {
    console.error(`--cases takes case names from: ${all.map((c) => c.name).join(", ")}${unknown.length ? ` (no case ${unknown.join(", ")})` : ""}. Nothing was sent.`);
    process.exit(2);
  }
  const cases = named ? all.filter((c) => named.includes(c.name)) : all;

  // The stand-in: the usage a working cache would report (about 3.1 characters a token for the shared part).
  const sharedTokens = (b: MockRequestBody) => {
    const system = Array.isArray(b.system) ? (b.system as { text: string; cache_control?: unknown }[]) : [];
    const last = system.map((s) => Boolean(s.cache_control)).lastIndexOf(true);
    return Math.ceil((JSON.stringify(b.tools ?? []).length + system.slice(0, last + 1).reduce((a, s) => a + s.text.length, 0)) / 3.1);
  };
  // A cache entry belongs to one model, so the stand-in keys its pretend entries by model and prefix.
  const seen = new Set<string>();
  const mock = live
    ? null
    : await startMockMessagesApi((body) => {
        const shared = sharedTokens(body);
        const oneHour = JSON.stringify(body.system).includes('"ttl":"1h"');
        const entryKey = `${body.model}:${shared}`;
        const first = !seen.has(entryKey);
        seen.add(entryKey);
        const usage = first
          ? { input_tokens: 60, output_tokens: MAX_TOKENS, cache_read_input_tokens: 0, cache_creation_input_tokens: shared, cache_creation: { ephemeral_5m_input_tokens: oneHour ? 0 : shared, ephemeral_1h_input_tokens: oneHour ? shared : 0 } }
          : { input_tokens: 60, output_tokens: MAX_TOKENS, cache_read_input_tokens: shared, cache_creation_input_tokens: 0, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 } };
        return { blocks: [{ type: "text", text: "(stand-in)" }], stop: "max_tokens", usage };
      });
  // Every request goes through the budget proxy, each SDK re-send included (live: to the provider, with the run's cap).
  const proxy = await startRunProxy({ live, key, standInUrl: mock?.url ?? null, maxUsd });
  const client = proxiedClient(proxy, live ? 2 : 0);

  // What the requests cost, as the proxy counts them: real money when live; in stand-in mode, what the same requests
  // would cost at the stand-in's token estimate (nothing is spent).
  const spent = () => proxy.spentUsd();
  let sent = 0;
  let stoppedBy: string | null = null;
  mkdirSync(OUT, { recursive: true });
  let ledgerRun: LiveRun | null = null;
  if (live) {
    try {
      ledgerRun = openLiveRun({ stage: stage!, script: "phase5-cache-check", label, set: "cache-check", capUsd: maxUsd });
    } catch (err) {
      if (!(err instanceof StageCapError)) throw err;
      console.error(`BLOCKED: ${err.message}`);
      process.exit(1);
    }
  }
  const saveLedger = () => ledgerRun?.save(spent(), sent);

  const send = async (c: CacheCase, member: 0 | 1): Promise<Reading> => {
    const body = c.body(member);
    const raw = JSON.stringify(body);
    if (proxy.stopped()) throw new BudgetStop(`the budget proxy: ${proxy.stopped()}`);
    if (live && spent() + worstCaseUsd(c.model, raw, MAX_TOKENS, asksForOneHourCache(raw)) > maxUsd) throw new BudgetStop(`this run's cap ($${maxUsd})`);
    proxy.setTag(`${c.name}:${member === 0 ? "A" : "B"}`);
    let msg: { usage: ProviderUsage };
    // Counted when sent: a refused request is still a request (it is not billed).
    sent++;
    try {
      msg = (await client.beta.messages.create(body as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming)) as unknown as { usage: ProviderUsage };
    } catch (err) {
      if (err instanceof Anthropic.APIError && (err.status === 401 || err.status === 403)) throw new BudgetStop("credentials refused");
      if (proxyRefused(err, proxy)) throw new BudgetStop(`the budget proxy: ${proxy.stopped()}`);
      if (err instanceof Anthropic.APIError) throw new CaseFailure(`the API refused the request for member ${member === 0 ? "A" : "B"}: ${refusalReason(err)}`);
      throw err;
    } finally {
      saveLedger();
    }
    const usage = msg.usage;
    const evalCostUsd = costUsd(c.model, usage as Parameters<typeof costUsd>[1]);
    saveLedger();
    return { usage, appCostMicros: costMicros(c.model, tokenUsage(usage, c.ttl)), evalCostUsd };
  };

  const rows: Record<string, unknown>[] = [];
  let unexpected: unknown = null;
  try {
    for (const c of cases) {
      try {
        const first = await send(c, 0);
        const second = await send(c, 1);
        const verdict = judgePair(c.ttl, first.usage, second.usage);
        const costsAgree = [first, second].every((r) => Math.abs(r.appCostMicros - r.evalCostUsd * 1e6) <= 1);
        rows.push({ name: c.name, label: c.label, model: c.model, ttl: c.ttl, ...verdict, costsAgree, passed: verdict.passed && costsAgree, first, second });
      } catch (err) {
        if (!(err instanceof CaseFailure)) throw err;
        rows.push({ name: c.name, label: c.label, model: c.model, ttl: c.ttl, wroteTokens: 0, wrote1hTokens: 0, readTokens: 0, costsAgree: false, passed: false, problems: [err.message] });
      }
    }
  } catch (err) {
    if (err instanceof BudgetStop) stoppedBy = err.message;
    else {
      // Anything else still settles the run in the ledger with what it spent, and is reported below.
      unexpected = err;
      stoppedBy = `unexpected error: ${redactProviderMessage((err as Error).message ?? String(err))}`;
    }
  } finally {
    // A request still open is counted at its worst case when the proxy closes, before the ledger is settled.
    await proxy.close();
    ledgerRun?.finish(spent(), stoppedBy, sent);
    await mock?.close();
  }

  const record = {
    kind: live ? "Prompt-cache check, LIVE" : "Prompt-cache check, SIMULATED stand-in (proves the harness; not a measure of the provider's cache)",
    mode: live ? "live" : "stand-in",
    label,
    commit,
    uncommittedChanges,
    measuredAt: new Date().toISOString(),
    stoppedBy,
    ...(live ? { spentUsd: Number(spent().toFixed(6)) } : { spentUsd: 0, estimatedLiveCostUsd: Number(spent().toFixed(4)) }),
    casesRun: cases.map((c) => c.name),
    passed: !stoppedBy && rows.length === cases.length && rows.every((r) => r.passed),
    cases: rows,
    /** Every request the run sent, each attempt apart, as the budget proxy counted it. */
    requests: callTotals(proxy.calls),
    calls: proxy.calls,
  };
  const file = path.join(OUT, `cache-check-${label}-${commit.slice(0, 8)}.json`);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${record.kind}; commit ${commit.slice(0, 8)}${uncommittedChanges ? " with uncommitted changes" : ""}${stoppedBy ? `; STOPPED: ${stoppedBy}` : ""}`);
  for (const r of rows) {
    console.log(`  ${r.passed ? "pass" : "FAIL"}  ${r.label}: wrote ${r.wroteTokens} (1-hour ${r.wrote1hTokens}), then read ${r.readTokens}; costs agree: ${r.costsAgree}${(r.problems as string[]).length ? `; ${(r.problems as string[]).join("; ")}` : ""}`);
  }
  console.log(`${live ? `Spent $${record.spentUsd} (cap $${maxUsd})` : `Nothing spent (stand-in); the same requests live would cost about $${spent().toFixed(2)} at the stand-in's token estimate`}. Written: ${file}`);
  if (unexpected) console.error(unexpected);
  if (!record.passed) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("phase5-cache-check.ts")) void main();
