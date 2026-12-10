import { describe, expect, it } from "vitest";
import { answerSource, liveAiDecision, liveGateApplies, REAL_PROVIDER_URL, usesRealProvider } from "@/lib/ai/live-gate";

/** Phase 4, founder-only live testing: who may reach the real, paid AI provider. */
describe("live AI gate rules", () => {
  const real = { demo: false, providerUrl: REAL_PROVIDER_URL };
  const standIn = { demo: false, providerUrl: "http://127.0.0.1:4010" };
  const demo = { demo: true, providerUrl: REAL_PROVIDER_URL };

  it("applies only when the real provider would answer, or when enforced for a test", () => {
    expect(usesRealProvider(real)).toBe(true);
    expect(usesRealProvider(standIn)).toBe(false);
    expect(usesRealProvider(demo)).toBe(false);
    expect(liveGateApplies(real)).toBe(true);
    expect(liveGateApplies(standIn)).toBe(false);
    expect(liveGateApplies(demo)).toBe(false);
    expect(liveGateApplies({ ...standIn, enforce: "enforce" })).toBe(true);
    // Only the exact word turns it on; nothing turns it off for the real provider.
    expect(liveGateApplies({ ...standIn, enforce: "true" })).toBe(false);
    expect(liveGateApplies({ ...real, enforce: "off" })).toBe(true);
  });

  it("closed unless the founder opened it or the account is a tester; not knowing means closed", () => {
    expect(liveAiDecision({ ...real, publicOn: false, tester: false })).toBe("closed");
    expect(liveAiDecision({ ...real, publicOn: false, tester: null })).toBe("closed");
    expect(liveAiDecision({ ...real, publicOn: false, tester: true })).toBe("tester");
    expect(liveAiDecision({ ...real, publicOn: true, tester: false })).toBe("open");
    expect(liveAiDecision({ ...real, publicOn: true, tester: null })).toBe("open");
  });

  it("simulated answers and local stand-ins aren't live AI", () => {
    expect(liveAiDecision({ ...demo, publicOn: false, tester: false })).toBe("not_live");
    expect(liveAiDecision({ ...standIn, publicOn: false, tester: false })).toBe("not_live");
    expect(liveAiDecision({ ...standIn, enforce: "enforce", publicOn: false, tester: false })).toBe("closed");
  });

  it("labels what answered each request", () => {
    expect(answerSource(real)).toBe("live");
    expect(answerSource(standIn)).toBe("stand_in");
    expect(answerSource(demo)).toBe("simulated");
  });
});
