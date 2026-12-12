import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIVE_AI_NOT_OPEN } from "@/lib/ai/live-gate";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/server/actions/coach", () => ({ applyProposalAction: vi.fn(), deleteConversationAction: vi.fn(), dismissProposalAction: vi.fn() }));
vi.mock("@/server/actions/coach-memory", () => ({ setConversationMemoryOffAction: vi.fn() }));
vi.mock("@/server/actions/coach-feedback", () => ({ submitCoachFeedbackAction: vi.fn() }));
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const { CoachChat } = await import("@/components/coach/coach-chat");

/**
 * A member whose plan doesn't include the coach can reopen an earlier chat read-only. While the coach is available
 * that footer links to the plans; while it is unavailable to members (memberAiAvailability) the page passes
 * offerPlans={false} and the footer is the unavailable text alone: no "See plans" for a coach upgrading wouldn't open.
 */
const show = (reason: string, offerPlans?: boolean) =>
  render(
    <CoachChat
      conversationId="6f1c2a4e-0000-4000-8000-000000000099"
      initialMessages={[{ id: "00000000-0000-4000-8000-000000000001", role: "user", content: "How should I progress my bench?", proposal: null, proposal_status: null, created_at: "2026-11-20T09:00:00Z" }]}
      initialQuestion=""
      enabled={false}
      disabledReason={reason}
      canGeneratePlans={false}
      usage={{ used: 0, limit: 0 }}
      exerciseNames={{}}
      readOnly
      {...(offerPlans === undefined ? {} : { offerPlans })}
    />,
  );

afterEach(() => cleanup());

describe("coach chat, read-only footer", () => {
  it("coach unavailable: the unavailable text and no link to the plans", () => {
    const { container } = show(LIVE_AI_NOT_OPEN, false);
    expect(screen.getByText(LIVE_AI_NOT_OPEN)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See plans" })).not.toBeInTheDocument();
    expect(container.querySelector('a[href="/profile/billing"]')).toBeNull();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("coach available (the default): the Pro line and the plans link, as before", () => {
    show("AI coaching is included with Pro All Access.");
    expect(screen.getByRole("link", { name: "See plans" })).toHaveAttribute("href", "/profile/billing");
  });
});
