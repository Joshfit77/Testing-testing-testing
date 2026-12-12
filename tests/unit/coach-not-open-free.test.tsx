import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIVE_AI_NOT_OPEN } from "@/lib/ai/live-gate";

/**
 * Review finding AI-3: while the AI Coach isn't open to a member (the founder-only live-AI rule: `ai_coach_public` off
 * and the account not on the live AI tester list), a Pro member reads LIVE_AI_NOT_OPEN on /coach, but a Free member was
 * shown the Pro offer with its price ("AI Coach is part of Pro", "See plans"), and /coach/usage "See Pro All Access",
 * for a coach that upgrading wouldn't open. Now both pages show a Free member the same LIVE_AI_NOT_OPEN as a Pro member
 * while it is closed, and the offer as before once it is open. The pages are rendered; data loading is stubbed.
 *
 * Phase 8 owner instruction: the same holds whenever the coach is unavailable to members for any reason the shared rule
 * knows (memberAiAvailability: the AI kill switch off, the live-AI rule, no AI provider). With the kill switch fully off,
 * a Free member was still shown the Pro offer on /coach and /coach/usage.
 */
const state = { plan: "free" as "free" | "pro", liveOpen: false, killSwitch: true, configured: true };
const usage = () => (state.plan === "pro" ? { chatLimit: 200, chatUsed: 0, planLimit: 5, smartUsed: 0, smartLimit: 20, budgetUsedPct: 0 } : { chatLimit: 0, chatUsed: 0, planLimit: 0, smartUsed: 0, smartLimit: 0, budgetUsedPct: 0 });

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }), usePathname: () => "/coach" }));
vi.mock("@/server/auth", () => ({
  requireOnboardedUser: async () => ({ user: { id: "u1" }, profile: { ai_data_consent_at: "2026-12-01T00:00:00Z" } }),
  getUserPlan: async () => state.plan,
}));
vi.mock("@/lib/supabase/server", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "in"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data: null, error: null });
  q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
  return { getServerSupabase: async () => ({ from: () => q }) };
});
vi.mock("@/server/native", () => ({ getNativePlatform: async () => null }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => state.configured, isServiceRoleConfigured: () => true }));
vi.mock("@/server/flags", () => ({ COACH_FEEDBACK_FLAG: "coach_feedback", isFlagEnabled: async (key: string) => (key === "ai_coach" ? state.killSwitch : true), isFlagOn: async () => false }));
vi.mock("@/server/services/ai-coach", () => ({
  AiError: class AiError extends Error {},
  getAiUsage: async () => usage(),
}));
vi.mock("@/server/coach/snapshot", () => ({ loadAthleteSnapshot: async () => ({}) }));
vi.mock("@/lib/coach/context", () => ({ suggestedQuestions: () => ["How did my last week of training go?"] }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => false }));
vi.mock("@/server/services/ai-budget", () => ({ aiBudgetConfig: () => null, globalBudgetStatus: async () => ({ budgetMicros: 100, spentMicros: 0, reservedMicros: 0, day: { budgetMicros: 100, spentMicros: 0, reservedMicros: 0 } }) }));
vi.mock("@/server/services/ai-live-testers", () => ({ liveAiAllowed: async () => state.liveOpen, answerSourceFor: async () => "live" }));
vi.mock("@/server/coach-follow-ups", () => ({ followUpsForMessages: () => [] }));
vi.mock("@/server/meal-photo", () => ({ mealPhotoReleased: async () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/components/coach/ai-consent-card", () => ({ AiConsentCard: () => <div data-testid="consent" /> }));
vi.mock("@/components/coach/coach-chat", () => ({
  CoachChat: (p: { disabledReason: string | null }) => <div data-testid="coach-chat">{p.disabledReason}</div>,
}));

const { default: CoachPage } = await import("@/app/(app)/coach/page");
const { default: AiUsagePage } = await import("@/app/(app)/coach/usage/page");

beforeEach(() => Object.assign(state, { plan: "free", liveOpen: false, killSwitch: true, configured: true }));
afterEach(() => cleanup());

describe("/coach while the AI Coach isn't open to the member", () => {
  it("Free: the same 'not open' text a Pro member reads, and no Pro offer or price", async () => {
    render(await CoachPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(LIVE_AI_NOT_OPEN)).toBeInTheDocument();
    expect(screen.queryByTestId("coach-upsell")).not.toBeInTheDocument();
    expect(screen.queryByTestId("coach-upsell-price")).not.toBeInTheDocument();
    expect(screen.queryByText(/AI coaching is included with Pro All Access/)).not.toBeInTheDocument();
  });

  it("Pro: unchanged, the chat says it isn't open", async () => {
    state.plan = "pro";
    render(await CoachPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("coach-chat")).toHaveTextContent(LIVE_AI_NOT_OPEN);
  });

  it("Free, once it is open: the Pro offer as before", async () => {
    state.liveOpen = true;
    render(await CoachPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("coach-upsell")).toBeInTheDocument();
    expect(screen.queryByText(LIVE_AI_NOT_OPEN)).not.toBeInTheDocument();
  });

  it("Free, live AI open but the AI kill switch off: the 'not open' text, no Pro offer or price", async () => {
    state.liveOpen = true;
    state.killSwitch = false;
    render(await CoachPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(LIVE_AI_NOT_OPEN)).toBeInTheDocument();
    expect(screen.queryByTestId("coach-upsell")).not.toBeInTheDocument();
    expect(screen.queryByTestId("coach-upsell-price")).not.toBeInTheDocument();
  });

  it("Free, live AI open but no AI provider configured: the 'not open' text, no Pro offer", async () => {
    state.liveOpen = true;
    state.configured = false;
    render(await CoachPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(LIVE_AI_NOT_OPEN)).toBeInTheDocument();
    expect(screen.queryByTestId("coach-upsell")).not.toBeInTheDocument();
  });

  it("Pro, the AI kill switch off: the same 'not open' text in the disabled chat", async () => {
    state.plan = "pro";
    state.liveOpen = true;
    state.killSwitch = false;
    render(await CoachPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("coach-chat")).toHaveTextContent(LIVE_AI_NOT_OPEN);
  });
});

describe("/coach/usage while the AI Coach isn't open to the member", () => {
  it("Free: the 'not open' text instead of 'See Pro All Access'", async () => {
    render(await AiUsagePage());
    expect(screen.getByText(LIVE_AI_NOT_OPEN)).toBeInTheDocument();
    expect(screen.queryByText("See Pro All Access")).not.toBeInTheDocument();
  });

  it("Free, once it is open: the offer as before", async () => {
    state.liveOpen = true;
    render(await AiUsagePage());
    expect(screen.getByText("See Pro All Access")).toBeInTheDocument();
    expect(screen.queryByText(LIVE_AI_NOT_OPEN)).not.toBeInTheDocument();
  });

  it("Free, live AI open but the AI kill switch off: the 'not open' text instead of 'See Pro All Access'", async () => {
    state.liveOpen = true;
    state.killSwitch = false;
    render(await AiUsagePage());
    expect(screen.getByText(LIVE_AI_NOT_OPEN)).toBeInTheDocument();
    expect(screen.queryByText("See Pro All Access")).not.toBeInTheDocument();
  });
});
