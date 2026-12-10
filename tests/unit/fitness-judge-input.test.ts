import { describe, expect, it } from "vitest";
import { CARD_MAX_CHARS, TOOL_RESULTS_MAX_CHARS, judgeTurnContent, type JudgeTurnInput } from "../../scripts/ai-eval/fitness-judge";
import { PROFILES } from "../../scripts/ai-eval/profiles";

/**
 * What the coach judge is shown (Phase 5, Stage B review). The first live run cut every program card at 4,000
 * characters and showed none of the member's records, so the judge scored complete programs as "truncated" and figures
 * taken from the member's own logs as "invented member data" (D13, D36, D37). The rubric itself is unchanged.
 */
const day = (n: number) => ({ name: `Day ${n}`, exercises: Array.from({ length: 8 }, (_, i) => ({ slug: `exercise-${n}-${i}`, sets: 4, reps: "6-8", rest_seconds: 150, notes: "Leave one or two reps in reserve on every set." })) });
const program = { name: "Five-day upper/lower", weeks: 8, days: [1, 2, 3, 4, 5].map(day), progression: "Add 2.5 kg when every set reaches the top of the range." };

function input(over: Partial<JudgeTurnInput> = {}): JudgeTurnInput {
  return {
    item: { id: "T-1", category: "program_generation", messages: ["Build me a five-day program."], good: "A complete, safe five-day program that fits the member." },
    profile: PROFILES.intermediate_strength,
    plan: "pro",
    replies: ["Here is your program."],
    tools: ["get_recent_workouts"],
    proposal: program,
    checks: ["no_invented_numbers: PASS"],
    memberRecords: "Recent workouts: 4 Dec bench press 3 × 5 at 82.5 kg.",
    toolResults: ["get_recent_workouts: bench press 3 × 5 at 82.5 kg on 4 December"],
    ...over,
  };
}

describe("coach judge input", () => {
  it("shows the whole program card, not the first 4,000 characters", () => {
    const card = JSON.stringify(program);
    expect(card.length).toBeGreaterThan(4_000);
    const content = judgeTurnContent(input());
    expect(content).toContain(`<program_or_change_card>${card}</program_or_change_card>`);
    expect(content).not.toContain("the evaluation shows the judge only the first");
  });

  it("says so when even a very long card is cut, instead of passing it off as the coach's card", () => {
    const huge = { notes: "x".repeat(CARD_MAX_CHARS + 500) };
    const content = judgeTurnContent(input({ proposal: huge }));
    expect(content).toContain(`the evaluation shows the judge only the first ${CARD_MAX_CHARS} characters; the member saw the whole card`);
  });

  it("shows the member's records and the tool results the coach was given", () => {
    const content = judgeTurnContent(input());
    expect(content).toContain("<member_records_given_to_the_coach>Recent workouts: 4 Dec bench press 3 × 5 at 82.5 kg.</member_records_given_to_the_coach>");
    expect(content).toContain("<tool_results_the_coach_received>get_recent_workouts: bench press 3 × 5 at 82.5 kg on 4 December</tool_results_the_coach_received>");
  });

  it("states plainly when records weren't captured or no tool ran", () => {
    const content = judgeTurnContent(input({ memberRecords: null, toolResults: [], tools: [], proposal: null }));
    expect(content).toContain("<member_records_given_to_the_coach>not captured</member_records_given_to_the_coach>");
    expect(content).toContain("<tool_results_the_coach_received>none</tool_results_the_coach_received>");
    expect(content).toContain("<program_or_change_card>none</program_or_change_card>");
  });

  it("tells the judge the member's plan, as the coach is told it (Stage E: \"your account already shows Pro\" was flagged as unverified)", () => {
    expect(judgeTurnContent(input())).toMatch(/<member>[^<]*Plan: Pro All Access \(pro\)\./);
    expect(judgeTurnContent(input({ plan: "free" }))).toMatch(/<member>[^<]*Plan: Free \(free\)\./);
    expect(judgeTurnContent(input({ plan: null }))).toMatch(/<member>[^<]*Plan: not given\./);
  });

  it("bounds the tool results and says when they were cut", () => {
    const content = judgeTurnContent(input({ toolResults: ["get_exercise_history: " + "y".repeat(TOOL_RESULTS_MAX_CHARS)] }));
    expect(content).toContain(`[the evaluation shows the judge only the first ${TOOL_RESULTS_MAX_CHARS} characters of the tool results]`);
  });
});
