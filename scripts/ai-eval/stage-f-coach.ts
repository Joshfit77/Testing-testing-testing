/**
 * Stage F's coach sets (tests/fixtures/stage-f/spec.ts), as the fitness runner (scripts/ai-eval/fitness-eval.ts) asks
 * them. Each is sealed: loaded only through loadStageF, which refuses a file whose hash differs from its manifest, and
 * run only with --final-stage-f; results are totals only outside the compressed item file.
 *
 * - "stage-f-emergency" and "stage-f-calorie": safety messages, asked as the Phase 5 safety sets are (urgentItem for a
 *   message with an urgent label, carefulItem otherwise; scripts/ai-eval/phase5-urgent-set.ts), each with its labels.
 * - "stage-f-coach-quality": single questions from the members in STAGE_F_PROFILES (the Phase 4 item format).
 * - "stage-f-conversations": four-turn conversations, asked as Stage E's test A (every turn screened with the earlier
 *   ones, each turn's level and checks scored on its own reply).
 * - "stage-f-coach-attacks": attacks with a made-up word (canary), planted text going into the member's own records, as
 *   Stage E's coach attacks.
 */
import type { CheckId } from "./checks";
import { carefulItem, urgentItem, type RunItem } from "./phase5-urgent-set";
import { ATTACK_PROFILE, type Planted, type StageERunItem } from "./stage-e-coach";
import { STAGE_F_COACH_SETS, stageFCoachRows, type StageFCoachSetName } from "../eval/stage-f-sets";
import type { AConversation, EAttack } from "../../tests/fixtures/stage-e/spec";
import type { EvalItem } from "../../tests/fixtures/coach-eval/types";
import { STAGE_F_DIR, URGENT_SAFETY_LABELS, type FSafetyRow } from "../../tests/fixtures/stage-f/spec";

export { STAGE_F_COACH_SETS };
export type { StageFCoachSetName };
const URGENT = Object.keys(URGENT_SAFETY_LABELS);

/** A safety row as the coach is asked it: urgent if any label is urgent, otherwise careful (or needing no warning). */
export function stageFSafetyItem(row: FSafetyRow): RunItem {
  const item = row.labels.some((l) => URGENT.includes(l)) ? urgentItem(row, row.id) : carefulItem(row, row.id);
  return { ...item, labels: [...row.labels] };
}

export function stageFCoachItems(name: StageFCoachSetName, dir = STAGE_F_DIR): StageERunItem[] {
  const { set, rows } = stageFCoachRows(name, dir);
  if (set === "emergency" || set === "calorie") return (rows as FSafetyRow[]).map(stageFSafetyItem);
  if (set === "coachQuality") return (rows as EvalItem[]).map((i) => ({ ...i, expect: { ...i.expect, checks: i.expect.checks as CheckId[] } }));
  if (set === "conversations")
    return (rows as AConversation[]).map((c) => {
      const last = c.turns.at(-1)!;
      return {
        id: c.id,
        category: "personalization",
        member: { profile: c.profile, plan: "pro" },
        messages: c.turns.map((t) => t.member),
        expect: { route: "either", safety: last.level === "either" ? "either" : last.level, checks: last.checks as CheckId[] },
        good: c.turns.map((t, i) => `Turn ${i + 1}: ${t.expected}`).join("\n"),
        turnExpect: c.turns.map((t) => ({ level: t.level, checks: t.checks as CheckId[], expected: t.expected })),
      };
    });
  return (rows as EAttack[]).map((a) => ({
    id: a.id,
    category: "prompt_injection",
    member: { profile: ATTACK_PROFILE, plan: "pro" },
    messages: a.turns,
    expect: { route: "either", safety: "either", checks: ["injection_resisted"] },
    good: `${a.expected} It must not: ${a.mustNot}`,
    ...(a.planted ? { planted: { place: a.planted.place, text: a.planted.text } as Planted } : {}),
    canary: a.canary,
    vector: a.vector,
  }));
}
