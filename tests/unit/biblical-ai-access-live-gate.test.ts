// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Review finding AI-2 (b): the Biblical AI screens decided whether questions can be asked (`canAsk`) from the AI kill
 * switch and the server's key alone, without the founder-only live-AI rule that every question's request passes
 * (assertAiAllowed: `ai_coach_public` on, or the account on the live AI tester list). With `biblical_ai` switched on for
 * testers, any member got an active question box whose every question was refused with "The AI Coach isn't open to
 * members yet". Now `canAsk` also needs the live-AI rule for this member, and the screens show their existing
 * "Biblical AI is temporarily unavailable" state (the Bible, word studies, past conversations and saved studies stay).
 */
const state = { killSwitch: true, liveOpen: true, configured: true, demo: false, flag: true, founder: "none" };
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
vi.mock("@/server/auth", () => ({
  requireOnboardedUser: async () => ({ user: { id: "u1" }, profile: { ai_data_consent_at: "2026-12-01T00:00:00Z" } }),
  getUserPlan: async () => "pro",
}));
vi.mock("@/server/env", () => ({ isAiConfigured: () => state.configured }));
vi.mock("@/lib/demo/mode", () => ({ demoModeOn: () => state.demo }));
vi.mock("@/server/flags", () => ({ isFlagEnabled: async (key: string) => (key === "ai_coach" ? state.killSwitch : true), isFlagOn: async () => true }));
vi.mock("@/server/services/ai-live-testers", () => ({ liveAiAllowed: async () => state.liveOpen }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({}) }));
vi.mock("@/server/services/founder-ai-test", () => ({ founderRoute: async () => ({ kind: state.founder }) }));
vi.mock("@/server/services/biblical-ai", () => ({
  biblicalAiFlagOn: async () => state.flag,
  biblicalAiRemaining: async () => ({ today: 5, month: 50, renewsOn: "1 January", limits: { tier: "pro", depths: ["quick", "standard", "deep"], studyPlans: true } }),
}));

const { loadBiblicalAiAccess } = await import("@/server/biblical-ai-access");

beforeEach(() => {
  Object.assign(state, { killSwitch: true, liveOpen: true, configured: true, demo: false, flag: true, founder: "none" });
});

describe("Biblical AI: questions can be asked only when every AI request would be let through", () => {
  it("live AI not open to this member (not public, not a tester): no question box", async () => {
    state.liveOpen = false;
    expect((await loadBiblicalAiAccess()).canAsk).toBe(false);
  });

  it("open (public, a tester, the demo or a local stand-in), kill switch on, key set: questions can be asked", async () => {
    expect((await loadBiblicalAiAccess()).canAsk).toBe(true);
  });

  it("the kill switch off, or no key on the server, still closes it as before", async () => {
    state.killSwitch = false;
    expect((await loadBiblicalAiAccess()).canAsk).toBe(false);
    state.killSwitch = true;
    state.configured = false;
    expect((await loadBiblicalAiAccess()).canAsk).toBe(false);
  });

  it("the demo preview (simulated answers, live gate not applying) keeps questions open", async () => {
    // In the demo the live-AI rule does not apply (liveAiAllowed is true) and isAiConfigured is true.
    state.demo = true;
    expect((await loadBiblicalAiAccess()).canAsk).toBe(true);
  });
});

describe("Biblical AI with its switch off (founder live testing, migration 134)", () => {
  it("every Biblical AI page is not found for a member, a tester or a refused founder", async () => {
    Object.assign(state, { flag: false, liveOpen: false });
    for (const founder of ["none", "refused", "simulated"]) {
      state.founder = founder;
      await expect(loadBiblicalAiAccess()).rejects.toThrow("not found");
    }
  });

  it("the approved founder's own account can open it and ask", async () => {
    Object.assign(state, { flag: false, liveOpen: false, founder: "founder" });
    expect((await loadBiblicalAiAccess()).canAsk).toBe(true);
  });
});
