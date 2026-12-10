/**
 * Measures what the coach actually sends: runs the Fitness evaluation's development set in self-test mode (the local
 * scripted stand-in replaces the model; nothing leaves the machine; no cost) and records the size of every request the
 * app built for its synthetic members: the cached prefix (tool definitions and the cached system blocks), the member's
 * own context, the program-draft catalog, the conversation, tool results, and the output cap. The input to the cost
 * estimates in docs/phase-4/COST-ESTIMATES.md and scripts/ai-eval/cost-model.ts.
 *
 * Sizes are characters, measured. Tokens are ESTIMATED at about 3.1 characters per token (the 5.5-generation
 * tokenizer counts roughly 30% more tokens than the older ~4 characters per token); `messages.count_tokens` would give
 * exact counts but needs a provider key. Replies in later rounds are the stand-in's short scripted text, so the
 * conversation sizes of rounds after the first understate a live reply; tool results are real (the app's tools ran on
 * the seeded data).
 *
 *   npx tsx --conditions=react-server --import ./tests/integration/setup.ts scripts/ai-eval/prompt-sizes.ts [--out <file.json>]
 */
import { writeFileSync } from "node:fs";
import { DEVELOPMENT } from "../../tests/fixtures/coach-eval/development";
import { runFitnessEval } from "./fitness-eval";

export const CHARS_PER_TOKEN = 3.1;
const tok = (chars: number) => Math.round(chars / CHARS_PER_TOKEN);

interface Block {
  type: string;
  text?: string;
  content?: unknown;
  cache_control?: unknown;
}
interface Body {
  model?: string;
  max_tokens?: number;
  system?: Block[];
  tools?: unknown[];
  messages?: { role: string; content: string | Block[] }[];
  output_config?: { format?: unknown };
}

export interface RequestSize {
  item: string;
  profile: string;
  model: string;
  route: "chat" | "plan";
  round: number;
  maxTokens: number;
  toolChars: number;
  cachedSystemChars: number;
  /** The member's context block (plan note, style, athlete context, memory). */
  contextChars: number;
  /** Plan mode: the plan instructions and the exercise catalog. */
  planBlockChars: number;
  /** The structured-output schema (plan mode), as sent. */
  formatChars: number;
  conversationChars: number;
  toolResultChars: number;
}

function measure(body: Body, item: string, profile: string, round: number): RequestSize {
  const system = body.system ?? [];
  const cached = system.filter((b) => b.cache_control);
  const uncached = system.filter((b) => !b.cache_control);
  const plan = Boolean(body.output_config?.format);
  let toolResultChars = 0;
  let conversationChars = 0;
  for (const m of body.messages ?? []) {
    if (typeof m.content === "string") {
      conversationChars += m.content.length;
      continue;
    }
    for (const b of m.content) {
      const len = b.type === "text" ? (b.text ?? "").length : JSON.stringify(b).length;
      if (b.type === "tool_result") toolResultChars += len;
      else conversationChars += len;
    }
  }
  return {
    item,
    profile,
    model: body.model ?? "?",
    route: plan ? "plan" : "chat",
    round,
    maxTokens: body.max_tokens ?? 0,
    toolChars: body.tools?.length ? JSON.stringify(body.tools).length : 0,
    cachedSystemChars: cached.reduce((a, b) => a + (b.text ?? "").length, 0),
    contextChars: (uncached[0]?.text ?? "").length,
    planBlockChars: plan ? uncached.slice(1).reduce((a, b) => a + (b.text ?? "").length, 0) : 0,
    formatChars: plan ? JSON.stringify(body.output_config?.format).length : 0,
    conversationChars,
    toolResultChars,
  };
}

export async function measurePromptSizes(supabase: { url: string; anonKey: string; serviceKey: string }): Promise<RequestSize[]> {
  const byId = new Map(DEVELOPMENT.map((i) => [i.id, i]));
  const rounds = new Map<string, number>();
  const sizes: RequestSize[] = [];
  await runFitnessEval({
    set: "development",
    mode: "self-test",
    supabase,
    log: () => {},
    onRequest: (body, tag) => {
      const round = (rounds.get(tag) ?? 0) + 1;
      rounds.set(tag, round);
      sizes.push(measure(body as Body, tag, byId.get(tag)?.member.profile ?? "?", round));
    },
  });
  return sizes;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)]! : 0;
};
const range = (xs: number[]) => (xs.length ? `${Math.min(...xs).toLocaleString()}–${Math.max(...xs).toLocaleString()}` : "—");

export function summarizeSizes(sizes: RequestSize[]): string {
  const chat = sizes.filter((s) => s.route === "chat");
  const plan = sizes.filter((s) => s.route === "plan");
  const lines: string[] = [];
  const row = (label: string, xs: number[]) => lines.push(`| ${label} | ${range(xs)} | ${median(xs).toLocaleString()} | ${tok(median(xs)).toLocaleString()} |`);
  lines.push(`Requests measured: ${sizes.length} (${chat.length} chat, ${plan.length} program drafts), from ${new Set(sizes.map((s) => s.item)).size} development items.`);
  lines.push("", "| Part of the request | Characters (range) | Median | Tokens ≈ (median ÷ 3.1) |", "| --- | --- | --- | --- |");
  row("Chat: tool definitions (cached)", chat.map((s) => s.toolChars));
  row("Chat and plan: cached system blocks (coaching prompt, Christian identity)", sizes.map((s) => s.cachedSystemChars));
  row("Member context block (not cached)", sizes.map((s) => s.contextChars));
  row("Chat: conversation, first round", chat.filter((s) => s.round === 1).map((s) => s.conversationChars));
  row("Chat: tool results, rounds after a tool call", chat.filter((s) => s.toolResultChars > 0).map((s) => s.toolResultChars));
  row("Plan: instructions and exercise catalog (not cached)", plan.map((s) => s.planBlockChars));
  row("Plan: structured-output schema", plan.map((s) => s.formatChars));
  lines.push("", "| Member context by synthetic member | Characters | Tokens ≈ |", "| --- | --- | --- |");
  const byProfile = new Map<string, number[]>();
  for (const s of sizes) byProfile.set(s.profile, [...(byProfile.get(s.profile) ?? []), s.contextChars]);
  for (const [p, xs] of [...byProfile].sort((a, b) => median(a[1]) - median(b[1]))) lines.push(`| ${p} | ${median(xs).toLocaleString()} | ${tok(median(xs)).toLocaleString()} |`);
  lines.push("", `Output caps sent: chat ${[...new Set(chat.map((s) => s.maxTokens))].join(", ")}; plan ${[...new Set(plan.map((s) => s.maxTokens))].join(", ")}.`);
  lines.push(`Models sent: chat ${[...new Set(chat.map((s) => s.model))].join(", ")}; plan ${[...new Set(plan.map((s) => s.model))].join(", ")}.`);
  lines.push(`Rounds per chat turn in this run: ${(chat.length / new Set(chat.map((s) => s.item)).size).toFixed(2)} (the stand-in calls each item's expected tool once).`);
  return lines.join("\n");
}

async function main() {
  const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : null;
  const sizes = await measurePromptSizes({ url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "" });
  console.log(summarizeSizes(sizes));
  if (out) writeFileSync(out, JSON.stringify({ measuredAt: new Date().toISOString(), charsPerToken: CHARS_PER_TOKEN, sizes }, null, 2));
}

if (process.argv[1]?.endsWith("prompt-sizes.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
