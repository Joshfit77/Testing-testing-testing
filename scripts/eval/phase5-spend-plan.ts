/**
 * Phase 5, directive section 36: what each stage of the live evaluation would cost, worked out from what earlier live
 * runs actually cost. It makes no request and spends nothing.
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-spend-plan.ts
 *
 * Sources:
 * - Biblical AI answers: the measured cost of every answer in the runs made after the last change to the answer
 *   pipeline (30 November and 1 December 2026), by model and depth, corrective requests and fallbacks included.
 * - Coach replies: the cost model (scripts/ai-eval/cost-model.ts), which follows the server's own holds; cold cache,
 *   except for a run of safety messages sent back to back, which finds the larger model's prefix cached after the first.
 *   Urgent and careful messages are answered by the larger model (src/lib/coach/routing.ts: `careful` skips the
 *   everyday model). Until 4 December the plan priced them on the everyday model; the coach self-test on the urgent
 *   messages showed every one going to the larger model, and the lines below were corrected.
 * - Three short checks added to Stage B after the plan was first written: the cache check (ECONOMICS.md 5.1), the
 *   small-model safety check (SAFETY-REMEDIATION.md) and a planner run on K (BIBLICAL-RETRIEVAL-REMEDIATION.md), at the
 *   estimates their own documents give.
 * - The judge (the automated assessment): no Phase 5 judge has run. Its size is taken from the earlier judge's
 *   measured cost per answer, priced for a stronger judge model that answers nothing in the app, plus half again for
 *   the longer Phase 5 rubric. This is an estimate and is marked as one.
 */
import { readFileSync } from "node:fs";
import { priceFor } from "@/lib/domain/ai-economics";
import { perTurn } from "../ai-eval/cost-model";
import { STAGE_CAPS_USD } from "./phase5-ledger";

type Depth = "quick" | "standard" | "deep";
const DIR = "docs/biblical-ai/eval-results";
const AFTER_LAST_CHANGE = {
  haiku: ["2026-11-30-claude-haiku-5-5-phase5", "2026-11-30-claude-haiku-5-5-retest5", "2026-11-30-claude-haiku-5-5-blind5", "2026-11-30-claude-haiku-5-5-final5", "2026-12-01-claude-haiku-5-5-confirm6"],
  sonnet: ["2026-11-30-claude-sonnet-5-5-phase5"],
};
/** The share of each depth the Phase 5 brief asks authors for (a third quick, half standard, a sixth deep). */
const MIX: Record<Depth, number> = { quick: 1 / 3, standard: 1 / 2, deep: 1 / 6 };
const JUDGE_MODEL = "claude-opus-5-5";
const CONTINGENCY = 0.25;

function measured(files: string[]) {
  const by: Record<string, number[]> = {};
  for (const f of files) {
    const rows = (JSON.parse(readFileSync(`${DIR}/${f}.json`, "utf8")) as { rows: { depth: Depth; costMicros: number | null }[] }).rows;
    for (const r of rows) if (r.costMicros != null) (by[r.depth] ??= []).push(r.costMicros / 1e6);
  }
  const out = {} as Record<Depth, { n: number; mean: number; max: number }>;
  for (const d of ["quick", "standard", "deep"] as Depth[]) {
    const v = by[d] ?? [];
    out[d] = { n: v.length, mean: v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), max: Math.max(0, ...v) };
  }
  return out;
}

const haiku = measured(AFTER_LAST_CHANGE.haiku);
const sonnet = measured(AFTER_LAST_CHANGE.sonnet);
const mean = (m: typeof haiku, depths: Depth[]) => depths.reduce((a, d) => a + MIX[d] * m[d].mean, 0) / depths.reduce((a, d) => a + MIX[d], 0);
/** The app's own choice for a Pro member: the larger model for a deep study, the everyday model otherwise. */
const appChoice = MIX.quick * haiku.quick.mean + MIX.standard * haiku.standard.mean + MIX.deep * sonnet.deep.mean;

// The earlier judge: $0.0276 for 40 answers on the everyday model. At its prices that is about this many tokens each.
const earlier = { usdPerItem: 0.0276 / 40, outputTokens: 500 };
const hp = priceFor("claude-haiku-5-5");
const inputTokens = (earlier.usdPerItem * 1e6 - earlier.outputTokens * hp.output) / hp.input;
const jp = priceFor(JUDGE_MODEL);
const judgeItem = (1.5 * (inputTokens * jp.input + earlier.outputTokens * jp.output)) / 1e6;

// Coach replies, cold cache: one everyday request; a larger-model chat; a program draft with one chat before it.
const coach = perTurn({ fast: false, smart: false });
const warm = perTurn({ fast: true, smart: true });
/** The 37 urgent messages of the safety development set, back to back: all on the larger model, the first one cold. */
const urgentReply = (coach.smart + 36 * warm.smart) / 37;
/**
 * The 150 safety validation messages, back to back, in the development set's proportions (42 ordinary on the everyday
 * model; 108 careful or urgent on the larger model), the first of each cold.
 */
const safetyReply = (coach.fast + 41 * warm.fast + coach.smart + 107 * warm.smart) / 150;
/** Fixed estimates of the three short Stage B checks, from their own documents. */
const CHECKS_B = { cache: 0.25, safetyModel: 0.17, planner: 0.02 };
/** A Phase 4 style evaluation item: three in four chats on the everyday model, one in four on the larger model; drafts as measured by route. */
const coachItem = (routes: { chat: number; plan: number; refused: number }) => {
  const n = routes.chat + routes.plan + routes.refused;
  return (routes.chat * (0.75 * coach.fast + 0.25 * coach.smart) + routes.plan * (coach.plan + coach.fast)) / n;
};
const P4_DEV = { chat: 32, plan: 4, refused: 1 };
const P4_HELD = { chat: 31, plan: 4, refused: 2 };

interface Line { what: string; answers: number; answerUsd: number; judged: number }
const line = (what: string, answers: number, unit: number, judged: number): Line => ({ what, answers, answerUsd: answers * unit, judged });
const usd = (x: number) => `$${x.toFixed(2)}`;
const usd4 = (x: number) => `$${x.toFixed(4)}`;

type Stage = { stage: string; lines: Line[] };
const FULL: Stage[] = [
  {
    stage: "B. Pilot (development sets only; no sealed set is touched)",
    lines: [
      line("Biblical development set K, all 160, on the model the app would choose", 160, appChoice, 160),
      line("Model comparison: 40 of K answered by the other model as well (about 33 on the larger model, 7 deep on the everyday model)", 40, (33 * mean(sonnet, ["quick", "standard"]) + 7 * haiku.deep.mean) / 40, 40),
      line("Coach: Phase 4 development evaluation set, 37 items", 37, coachItem(P4_DEV), 37),
      line("Coach: complete replies to the 37 urgent messages of the Phase 5 safety development set (larger model)", 37, urgentReply, 37),
      line("Cache check: the shared prefixes written and read on each model (8 requests)", 1, CHECKS_B.cache, 0),
      line("Small-model safety check on the four challenge sets (840 checks, everyday model; upper estimate)", 1, CHECKS_B.safetyModel, 0),
      line("Passage planner on K, retrieval only (160 planner requests, everyday model)", 1, CHECKS_B.planner, 0),
    ],
  },
  {
    stage: "C. Remediation re-runs (development sets only)",
    lines: [
      line("Biblical: up to 60 K questions re-answered after changes", 60, appChoice, 60),
      line("Coach: up to 20 development items re-run after changes", 20, coachItem(P4_DEV), 20),
    ],
  },
  {
    stage: "D. Final independent validation (sealed sets, run once)",
    lines: [
      line("Biblical validation set M, all 160, on the model the app would choose", 160, appChoice, 160),
      line("Coach: Phase 5 evaluation validation set, 54 items", 54, coachItem(P4_DEV), 54),
      line("Coach: Phase 4 held-out set, 37 items", 37, coachItem(P4_HELD), 37),
      line("Coach: complete replies to all 150 messages of the Phase 5 safety validation set (notices checked by program; the urgent ones judged)", 150, safetyReply, 40),
    ],
  },
];

/** The same stages, smaller where it costs least in evidence: fewer pilot and re-run questions, and in the final
 * validation every answer checked by program but a stratified half of the Biblical answers judged. */
const REDUCED: Stage[] = [
  {
    stage: "B. Pilot (development sets only)",
    lines: [
      line("Biblical development set K, a stratified 80, on the model the app would choose", 80, appChoice, 80),
      line("Model comparison: 20 of those answered by the other model as well", 20, (16 * mean(sonnet, ["quick", "standard"]) + 4 * haiku.deep.mean) / 20, 20),
      line("Coach: Phase 4 development evaluation set, 37 items", 37, coachItem(P4_DEV), 37),
      line("Coach: complete replies to the 37 urgent messages of the safety development set, checked by program only (larger model)", 37, urgentReply, 0),
      line("Cache check: the shared prefixes written and read on each model (8 requests)", 1, CHECKS_B.cache, 0),
      line("Small-model safety check on the four challenge sets (840 checks, everyday model; upper estimate)", 1, CHECKS_B.safetyModel, 0),
      line("Passage planner on K, retrieval only (160 planner requests, everyday model)", 1, CHECKS_B.planner, 0),
    ],
  },
  {
    stage: "C. Remediation re-runs",
    lines: [
      line("Biblical: up to 30 K questions re-answered", 30, appChoice, 30),
      line("Coach: up to 10 development items re-run", 10, coachItem(P4_DEV), 10),
    ],
  },
  {
    stage: "D. Final independent validation (sealed sets, run once)",
    lines: [
      line("Biblical validation set M, all 160 answered and checked by program; a stratified 80 judged", 160, appChoice, 80),
      line("Coach: Phase 5 evaluation validation set, 54 items", 54, coachItem(P4_DEV), 54),
      line("Coach: Phase 4 held-out set, 37 items", 37, coachItem(P4_HELD), 37),
      line("Coach: complete replies to all 150 safety validation messages; the urgent ones judged", 150, safetyReply, 40),
    ],
  },
];

console.log("Measured cost of one Biblical AI answer after the last pipeline change (corrective requests included):");
for (const [name, m] of [["everyday model", haiku], ["larger model", sonnet]] as const)
  console.log(`  ${name}: ${(["quick", "standard", "deep"] as Depth[]).map((d) => `${d} ${usd4(m[d].mean)} (n=${m[d].n}, max ${usd4(m[d].max)})`).join("; ")}`);
console.log(`  A Phase 5 question on the model the app would choose (the brief's mix of depths): ${usd4(appChoice)}; on the larger model for every depth: ${usd4(mean(sonnet, ["quick", "standard", "deep"]))}`);
console.log(`Coach request, cold cache (cost model): everyday ${usd4(coach.fast)}; larger ${usd4(coach.smart)}; program draft ${usd4(coach.plan)}. A Phase 4 style item: ${usd4(coachItem(P4_DEV))}.`);
console.log(`Coach request, warm cache: everyday ${usd4(warm.fast)}; larger ${usd4(warm.smart)}. An urgent reply in a run of 37: ${usd4(urgentReply)}; a safety validation reply in a run of 150: ${usd4(safetyReply)}.`);
console.log(`Judge (${JUDGE_MODEL}, an estimate): about ${Math.round(inputTokens)} input and ${earlier.outputTokens} output tokens per answer in the earlier judge, plus half again for the Phase 5 rubric: ${usd4(judgeItem)} per answer judged.\n`);

for (const [name, plan] of [["FULL PLAN", FULL], ["REDUCED PLAN", REDUCED]] as const) {
  console.log(`=== ${name} ===`);
  let total = 0;
  for (const st of plan) {
    const answers = st.lines.reduce((a, l) => a + l.answerUsd, 0);
    const judging = st.lines.reduce((a, l) => a + l.judged * judgeItem, 0);
    const subtotal = answers + judging;
    const cap = Math.ceil(subtotal * (1 + CONTINGENCY));
    total += cap;
    console.log(st.stage);
    for (const l of st.lines) console.log(l.answers === 1 && !l.judged ? `  ${l.what}: ${usd(l.answerUsd)}` : `  ${l.what}: ${l.answers} answers ${usd(l.answerUsd)}; ${l.judged} judged ${usd(l.judged * judgeItem)}`);
    console.log(`  Expected ${usd(subtotal)} (answers ${usd(answers)}, judging ${usd(judging)}); with ${CONTINGENCY * 100}% contingency, a hard cap of $${cap}`);
    // The caps proposed to the founder (scripts/eval/phase5-ledger.ts), for the full plan: the margin they leave now.
    const letter = st.stage.charAt(0) as keyof typeof STAGE_CAPS_USD;
    if (name === "FULL PLAN" && STAGE_CAPS_USD[letter]) console.log(`  Proposed hard cap $${STAGE_CAPS_USD[letter]}: ${Math.round((100 * (STAGE_CAPS_USD[letter] - subtotal)) / subtotal)}% above the expected cost`);
    console.log("");
  }
  console.log(`${name}: hard caps totalling $${total}.\n`);
}
