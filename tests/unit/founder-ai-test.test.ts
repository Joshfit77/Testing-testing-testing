// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  founderCapNotice,
  founderCeilingMicros,
  founderDecision,
  founderHoldMicros,
  founderModelsGate,
  founderModelsPriced,
  founderStatusNeeded,
  founderSupports,
  previewSimulatedOnly,
  type FounderDecisionInputs,
  type FounderStatus,
} from "@/lib/ai/founder-test";

/** Founder-only live AI testing rules (src/lib/ai/founder-test.ts). No provider is involved. */
const FOUNDER = "0b8f2c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER = "11111111-2222-4333-8444-555555555555";
const READY: FounderStatus = { eligible: true, reason: "ready", totalCapMicros: 10_000_000, dailyCapMicros: 3_000_000, totalMicros: 0, dayMicros: 0 };

const outside: FounderDecisionInputs = { demo: false, gateApplies: true, publicOn: false, supported: true, ceilingMicros: 10_000_000, previewAccount: null, previewSimulatedOnly: false, userId: FOUNDER, status: READY };
const preview: FounderDecisionInputs = { ...outside, demo: true, gateApplies: false, previewAccount: FOUNDER };

describe("the deployment's ceiling (FOUNDER_AI_TEST_MAX_USD)", () => {
  it("is $0 unless set to a plain amount from 0 to 25, with at most two decimal places", () => {
    expect(founderCeilingMicros({})).toBe(0);
    expect(founderCeilingMicros({ FOUNDER_AI_TEST_MAX_USD: "" })).toBe(0);
    expect(founderCeilingMicros({ FOUNDER_AI_TEST_MAX_USD: "10" })).toBe(10_000_000);
    expect(founderCeilingMicros({ FOUNDER_AI_TEST_MAX_USD: " 2.5 " })).toBe(2_500_000);
    expect(founderCeilingMicros({ FOUNDER_AI_TEST_MAX_USD: "0.65" })).toBe(650_000);
    expect(founderCeilingMicros({ FOUNDER_AI_TEST_MAX_USD: "25" })).toBe(25_000_000);
    expect(founderCeilingMicros({ FOUNDER_AI_TEST_MAX_USD: "25.00" })).toBe(25_000_000);
    for (const bad of ["25.01", "26", "100", "-1", "+5", "1e1", "5.", ".5", "5.123", "five", "0x10", "Infinity", "NaN", "5 USD", "$5", "5,00"]) {
      expect(founderCeilingMicros({ FOUNDER_AI_TEST_MAX_USD: bad }), bad).toBe(0);
    }
  });

  it("the preview can be held to simulated answers with exactly \"1\"", () => {
    expect(previewSimulatedOnly({ PREVIEW_AI_SIMULATED_ONLY: "1" })).toBe(true);
    for (const v of [undefined, "", "0", "true", "yes"]) expect(previewSimulatedOnly({ PREVIEW_AI_SIMULATED_ONLY: v })).toBe(false);
  });
});

describe("what founder testing covers", () => {
  it("the coach's chat and program drafts, and Biblical AI questions; nothing else", () => {
    expect(founderSupports("coach", "chat")).toBe(true);
    expect(founderSupports("coach", "plan")).toBe(true);
    expect(founderSupports("biblical", "bible_study")).toBe(true);
    for (const kind of ["weekly_report", "food_photo", "meal_plan", "food_explain", "bible_study"]) expect(founderSupports("coach", kind), kind).toBe(false);
    for (const kind of ["chat", "plan", "food_photo"]) expect(founderSupports("biblical", kind), kind).toBe(false);
    // An assistant name the app no longer has (the retired older Bible study helper's) and any feature that names none.
    expect(founderSupports("bible_helper" as never, "bible_study")).toBe(false);
    expect(founderSupports(null, "bible_study")).toBe(false);
    expect(founderSupports(undefined, "chat")).toBe(false);
  });
});

describe("each request's route", () => {
  it("outside the demo: nothing changes where no real provider is involved or live AI is open to members", () => {
    expect(founderDecision({ ...outside, gateApplies: false })).toEqual({ kind: "none" });
    expect(founderDecision({ ...outside, publicOn: true })).toEqual({ kind: "none" });
  });

  it("outside the demo, with live AI closed: only an eligible, approved caller with a ceiling gets the founder pathway", () => {
    expect(founderDecision(outside)).toEqual({ kind: "founder" });
    expect(founderDecision({ ...outside, ceilingMicros: 0 })).toEqual({ kind: "refused", notice: null });
    expect(founderDecision({ ...outside, supported: false })).toEqual({ kind: "refused", notice: null });
    expect(founderDecision({ ...outside, status: null })).toEqual({ kind: "refused", notice: null });
    for (const reason of ["signed_out", "not_admin", "not_tester", "demo_account"]) {
      expect(founderDecision({ ...outside, status: { ...READY, eligible: false, reason } }), reason).toEqual({ kind: "refused", notice: null });
    }
    const notApproved = founderDecision({ ...outside, status: { ...READY, reason: "not_approved" } });
    expect(notApproved.kind).toBe("refused");
    expect(notApproved.kind === "refused" && notApproved.notice).toContain("isn't approved");
  });

  it("in the demo: the script answers everyone but the founder's own account with every condition met", () => {
    expect(founderDecision(preview)).toEqual({ kind: "founder" });
    expect(founderDecision({ ...preview, userId: OTHER })).toEqual({ kind: "simulated", notice: null });
    expect(founderDecision({ ...preview, previewAccount: null })).toEqual({ kind: "simulated", notice: null });
    expect(founderDecision({ ...preview, previewSimulatedOnly: true })).toEqual({ kind: "simulated", notice: null });
    expect(founderDecision({ ...preview, supported: false })).toEqual({ kind: "simulated", notice: null });
    expect(founderDecision({ ...preview, status: null })).toEqual({ kind: "simulated", notice: null });
    for (const reason of ["signed_out", "not_tester", "demo_account"]) {
      expect(founderDecision({ ...preview, status: { ...READY, eligible: false, reason } }), reason).toEqual({ kind: "simulated", notice: null });
    }
    // The founder's own account is told why it isn't live.
    const mfa = founderDecision({ ...preview, status: { ...READY, eligible: false, reason: "not_admin" } });
    expect(mfa.kind === "simulated" && mfa.notice).toContain("two-step");
    const zero = founderDecision({ ...preview, ceilingMicros: 0 });
    expect(zero.kind === "simulated" && zero.notice).toContain("simulated");
    const notApproved = founderDecision({ ...preview, status: { ...READY, reason: "not_approved" } });
    expect(notApproved.kind === "simulated" && notApproved.notice).toContain("isn't approved");
  });

  it("the public switch is never needed, and never read, for the founder pathway in the demo", () => {
    expect(founderDecision({ ...preview, publicOn: false })).toEqual({ kind: "founder" });
  });

  it("asks the database only when the answer could change the route", () => {
    const { status: _s, ...o } = outside;
    expect(founderStatusNeeded(o)).toBe(true);
    expect(founderStatusNeeded({ ...o, publicOn: true })).toBe(false);
    expect(founderStatusNeeded({ ...o, gateApplies: false })).toBe(false);
    expect(founderStatusNeeded({ ...o, ceilingMicros: 0 })).toBe(false);
    expect(founderStatusNeeded({ ...o, supported: false })).toBe(false);
    const { status: _p, ...p } = preview;
    expect(founderStatusNeeded(p)).toBe(true);
    expect(founderStatusNeeded({ ...p, userId: OTHER })).toBe(false);
    expect(founderStatusNeeded({ ...p, previewSimulatedOnly: true })).toBe(false);
  });
});

describe("the models the holds are priced for", () => {
  it("only the standard coach models count as priced", () => {
    expect(founderModelsPriced({})).toBe(true);
    expect(founderModelsPriced({ COACH_MODEL_FAST: "claude-haiku-5-5", COACH_MODEL_SMART: "claude-sonnet-5-5" })).toBe(true);
    expect(founderModelsPriced({ COACH_MODEL_SMART: "claude-opus-5-5" })).toBe(false);
    expect(founderModelsPriced({ COACH_MODEL_FAST: "claude-sonnet-5-5" })).toBe(false);
    expect(founderModelsPriced({ COACH_MODEL_FAST: "some-other-model" })).toBe(false);
  });

  it("a founder route on other models is simulated in the demo and refused outside it; nothing else changes", () => {
    expect(founderModelsGate({ kind: "founder" }, { demo: false, modelsPriced: true })).toEqual({ kind: "founder" });
    const closed = founderModelsGate({ kind: "founder" }, { demo: false, modelsPriced: false });
    expect(closed.kind === "refused" && closed.notice).toContain("standard AI models");
    const sim = founderModelsGate({ kind: "founder" }, { demo: true, modelsPriced: false });
    expect(sim.kind === "simulated" && sim.notice).toContain("simulated");
    for (const d of [{ kind: "none" } as const, { kind: "refused", notice: null } as const, { kind: "simulated", notice: null } as const]) {
      expect(founderModelsGate(d, { demo: false, modelsPriced: false })).toEqual(d);
    }
  });
});

describe("holds and notices", () => {
  it("each hold is at or above the measured worst case of its route (docs/phase-5/results/economics.json)", () => {
    const econ = JSON.parse(readFileSync(path.resolve("docs/phase-5/results/economics.json"), "utf8")) as {
      worstSingleRequest: { feature: string; worstUsd: number }[];
      worstSingleRequestCacheSettings: { feature: string; worstUsd: number }[];
    };
    const worst = (pred: (f: string) => boolean) =>
      Math.max(...[...econ.worstSingleRequest, ...econ.worstSingleRequestCacheSettings].filter((r) => pred(r.feature)).map((r) => Math.round(r.worstUsd * 1_000_000)));
    const coachFast = worst((f) => f === "Coach chat, everyday model");
    const coachSmart = worst((f) => f === "Coach chat, larger model");
    const draft = worst((f) => f === "Coach program draft");
    const biblicalFast = worst((f) => f.startsWith("Biblical AI") && !f.includes("larger model"));
    const biblicalSmart = worst((f) => f.startsWith("Biblical AI") && f.includes("larger model"));
    for (const v of [coachFast, coachSmart, draft, biblicalFast, biblicalSmart]) expect(Number.isFinite(v) && v > 0).toBe(true);
    expect(founderHoldMicros("chat", "fast")).toBeGreaterThanOrEqual(coachFast);
    expect(founderHoldMicros("chat", "smart")).toBeGreaterThanOrEqual(coachSmart);
    expect(founderHoldMicros("plan", "smart")).toBeGreaterThanOrEqual(draft);
    expect(founderHoldMicros("plan", "fast")).toBeGreaterThanOrEqual(draft);
    expect(founderHoldMicros("bible_study", "fast")).toBeGreaterThanOrEqual(biblicalFast);
    expect(founderHoldMicros("bible_study", "smart")).toBeGreaterThanOrEqual(biblicalSmart);
  });

  it("the database uses the same holds (migration 134)", () => {
    const migration = readFileSync(path.resolve("supabase/migrations/20261214000134_founder_ai_testing.sql"), "utf8");
    expect(migration).toContain("select case when p_kind = 'plan' then 300000::bigint when p_tier = 'fast' then 30000::bigint else 650000::bigint end;");
    expect([founderHoldMicros("plan", "smart"), founderHoldMicros("chat", "fast"), founderHoldMicros("chat", "smart")]).toEqual([300_000, 30_000, 650_000]);
  });

  it("says the approved amount when a cap is reached", () => {
    expect(founderCapNotice({ cap: "total", capMicros: 10_000_000, demo: true })).toBe("Founder live testing has reached its approved $10.00; replies are simulated now.");
    expect(founderCapNotice({ cap: "daily", capMicros: 3_000_000, demo: true })).toBe("Founder live testing has reached today's approved $3.00; replies are simulated now.");
    expect(founderCapNotice({ cap: "total", capMicros: 650_000, demo: false })).toBe("Founder live testing has reached its approved $0.65; live answers are off until a new approval.");
    expect(founderCapNotice({ cap: "daily", capMicros: 3_000_000, demo: false })).toContain("until midnight UTC");
  });
});
