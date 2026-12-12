// @vitest-environment node
import { afterAll, describe, expect, it, vi } from "vitest";

/*
 * The DEMO_MODE preview keeps showing both assistants (simulated answers) after the AI screens moved to the shared
 * availability rule. Here the real rule runs end to end, with the real live-AI gate (liveAiAllowed), the real provider
 * check (isAiConfigured) and the real demo switch: only the flags and the Biblical AI flag reader are stubbed. No AI key
 * is set and nothing is sent anywhere.
 */
const saved = { DEMO_MODE: process.env.DEMO_MODE, NGF_DEPLOYMENT: process.env.NGF_DEPLOYMENT, VERCEL_ENV: process.env.VERCEL_ENV, STRIPE_LIVE_APPROVED: process.env.STRIPE_LIVE_APPROVED };
process.env.DEMO_MODE = "true";
delete process.env.NGF_DEPLOYMENT;
delete process.env.VERCEL_ENV;
delete process.env.STRIPE_LIVE_APPROVED;
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

// `ai_coach` (the kill switch) on as in the demo; `ai_coach_public` off, which the gate must not need in the demo.
vi.mock("@/server/flags", () => ({ isFlagEnabled: async () => true, isFlagOn: async () => false }));
vi.mock("@/server/services/biblical-ai", () => ({ biblicalAiFlagOn: async () => true }));

const { memberAiAvailability } = await import("@/server/ai-release");
const { liveAiAllowed } = await import("@/server/services/ai-live-testers");
const { isAiConfigured } = await import("@/server/env");

describe("demo preview", () => {
  it("no AI key, live AI not public: the live gate does not apply and the server counts as configured", async () => {
    expect(process.env.ANTHROPIC_API_KEY ?? "").toBe("");
    expect(await liveAiAllowed("demo-member")).toBe(true);
    expect(isAiConfigured()).toBe(true);
  });

  it("the coach and Biblical AI stay available (simulated answers); only the older /faith/ask helper is not", async () => {
    expect(await memberAiAvailability("demo-member")).toEqual({ coach: true, biblical: true, bibleHelper: false });
  });
});
