import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SAFETY_NOTICES } from "@/lib/coach/safety-screen";
import { followUpsForMessages } from "@/server/coach-follow-ups";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/server/actions/coach", () => ({ applyProposalAction: vi.fn(), deleteConversationAction: vi.fn(), dismissProposalAction: vi.fn() }));
vi.mock("@/server/actions/coach-memory", () => ({ setConversationMemoryOffAction: vi.fn() }));
vi.mock("@/server/actions/coach-feedback", () => ({ submitCoachFeedbackAction: vi.fn() }));
// The chat scrolls to its latest message; the test DOM has no layout to scroll.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const { CoachChat } = await import("@/components/coach/coach-chat");
type Message = Parameters<typeof CoachChat>[0]["initialMessages"][number];

let n = 0;
const message = (role: "user" | "assistant", content: string): Message => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  role,
  content,
  proposal: null,
  proposal_status: null,
  created_at: new Date(Date.UTC(2026, 10, 20, 9, n)).toISOString(),
});
const chat = (...pairs: [string, string][]) => pairs.flatMap(([asked, replied]) => [message("user", asked), message("assistant", replied)]);
const show = (messages: Message[]) =>
  render(
    <CoachChat
      conversationId="6f1c2a4e-0000-4000-8000-000000000099"
      initialMessages={messages}
      initialFollowUps={followUpsForMessages(messages)}
      initialQuestion=""
      enabled
      disabledReason={null}
      canGeneratePlans={false}
      usage={{ used: 1, limit: 100 }}
      exerciseNames={{}}
    />,
  );

/**
 * Suggested follow-ups in the chat, worked out on the server (N-2) as the coach page does for a reopened conversation
 * (F-3): none while one of the member's two messages before the latest raised an urgent
 * or hold-draft topic, even when the latest reply carries no notice (a physical notice is shown once).
 */
describe("coach chat follow-up suggestions after an earlier safety topic", () => {
  it("an ordinary conversation shows them", () => {
    show(chat(["How should I progress my bench?", "Add 2.5 kg."], ["How much protein should I eat?", "About 1.6 g per kg."]));
    expect(screen.getByTestId("coach-follow-ups").textContent).toContain("Ideas for a high-protein snack");
  });

  it("none after urgent symptoms one message back, though the latest reply has no notice", () => {
    show(chat(["I passed out after deadlifts yesterday", `${SAFETY_NOTICES.urgent_symptoms}\n\nPlease get checked.`], ["How much protein should I eat?", "Have you been checked yet?"]));
    expect(screen.queryByTestId("coach-follow-ups")).toBeNull();
  });

  it("none after a member under 18 two messages back; shown again once it is three back", () => {
    const { unmount } = show(chat(["I'm 15 and play football", "Thanks for telling me."], ["How do I get faster?", "…"], ["How much protein should I eat?", "…"]));
    expect(screen.queryByTestId("coach-follow-ups")).toBeNull();
    unmount();
    show(chat(["I'm 15 and play football", "…"], ["How do I get faster?", "…"], ["What about sleep?", "…"], ["How much protein should I eat?", "…"]));
    expect(screen.getByTestId("coach-follow-ups")).toBeTruthy();
  });

  it("an earlier allergy alone doesn't stop them", () => {
    show(chat(["I'm allergic to peanuts", "Noted."], ["How much protein should I eat?", "About 1.6 g per kg."]));
    expect(screen.getByTestId("coach-follow-ups")).toBeTruthy();
  });

  it("shows only what the server sent", () => {
    const [asked, reply] = chat(["How should I progress my bench?", "Add 2.5 kg."]);
    render(
      <CoachChat conversationId="6f1c2a4e-0000-4000-8000-000000000099" initialMessages={[asked!, reply!]} initialFollowUps={["Server suggestion"]} initialQuestion="" enabled disabledReason={null} canGeneratePlans={false} usage={{ used: 1, limit: 100 }} exerciseNames={{}} />,
    );
    expect(screen.getByTestId("coach-follow-ups").textContent).toBe("Server suggestion");
  });
});
