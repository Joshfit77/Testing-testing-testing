import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/server/actions/coach", () => ({ applyProposalAction: vi.fn(), deleteConversationAction: vi.fn(), dismissProposalAction: vi.fn() }));
vi.mock("@/server/actions/coach-memory", () => ({ setConversationMemoryOffAction: vi.fn() }));
vi.mock("@/server/actions/coach-feedback", () => ({ submitCoachFeedbackAction: vi.fn() }));
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const { CoachChat } = await import("@/components/coach/coach-chat");

/**
 * Founder live testing (migration 134): a coach reply that comes with a founder readout is labelled with what answered
 * it and its cost, and the running totals show above the conversation. A member's reply (no readout) shows neither.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reply = (founderTest?: unknown) => ({
  conversationId: "6f1c2a4e-0000-4000-8000-000000000099",
  userMessage: { id: "00000000-0000-4000-8000-000000000001", role: "user", content: "Q", proposal: null, proposal_status: null, created_at: "2026-12-13T09:00:00Z" },
  assistantMessage: { id: "00000000-0000-4000-8000-000000000002", role: "assistant", content: "Add 2.5 kg next week.", proposal: null, proposal_status: null, created_at: "2026-12-13T09:00:05Z" },
  usage: { used: 2, limit: 100 },
  followUps: [],
  ...(founderTest ? { founderTest } : {}),
});

const ask = async (body: unknown) => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })));
  render(<CoachChat conversationId={null} initialMessages={[]} initialQuestion="" enabled disabledReason={null} canGeneratePlans={false} usage={{ used: 1, limit: 100 }} exerciseNames={{}} />);
  fireEvent.click(screen.getAllByRole("button", { name: /\?|squat|bench|protein|program|week/i })[0]!);
  await waitFor(() => expect(screen.getByText("Add 2.5 kg next week.")).toBeTruthy());
};

describe("coach chat: founder testing readout", () => {
  it("a founder reply is labelled Live with its cost, and the totals show", async () => {
    await ask(reply({ source: "live", answerMicros: 21_000, totalMicros: 121_000, totalCapMicros: 2_000_000, dayMicros: 21_000, dayCapMicros: 1_000_000 }));
    expect(screen.getByTestId("founder-answer-chip").textContent).toBe("Live · $0.0210");
    expect(screen.getByTestId("founder-test-totals").textContent).toContain("Founder testing: $0.12 of $2.00 approved · today $0.02 of $1.00");
  });

  it("a member's reply has no label and no totals", async () => {
    await ask(reply());
    expect(screen.queryByTestId("founder-answer-chip")).toBeNull();
    expect(screen.queryByTestId("founder-test-totals")).toBeNull();
  });
});
