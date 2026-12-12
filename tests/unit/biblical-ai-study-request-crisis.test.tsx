import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Review finding AI-1 (the screen): a message the chat reads as a study request ("Create a 7-day study on peace") was
 * turned into the study offer card without any crisis screening, so a Free member, or one with no questions left, saw
 * only "See Pro All Access" and "Ask as a question", with no crisis guidance. Now the request is screened first (the
 * server's rules, on the message and the member's earlier questions; nothing sent to the AI): when it calls for crisis
 * guidance it is sent as a question, whose answer or refusal carries the fixed guidance for every member. Otherwise the
 * card is offered as before. The server's study action screens again (tests/unit/biblical-ai-study-crisis.test.ts).
 */
const screenStudyRequestAction = vi.fn(async (_input: { message: string; conversationId?: string | null }) => ({ crisis: false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/biblical-ai", () => ({
  screenStudyRequestAction: (input: { message: string; conversationId?: string | null }) => screenStudyRequestAction(input),
  generateStudyAction: vi.fn(),
  listConversationsAction: vi.fn(async () => ({ ok: true, conversations: [] })),
  reportAnswerAction: vi.fn(),
  saveAnswerAction: vi.fn(),
  deleteAllConversationsAction: vi.fn(),
  deleteConversationAction: vi.fn(),
  renameConversationAction: vi.fn(),
}));

const { BiblicalAiChat } = await import("@/components/biblical-ai/biblical-ai-chat");

const GUIDANCE = "This may be a medical emergency. Call emergency services now.";
const asked: { question: string; conversationId: string | null }[] = [];

beforeEach(() => {
  // jsdom has no layout: the chat scrolls the status and answers into view.
  Element.prototype.scrollIntoView = vi.fn();
  asked.length = 0;
  screenStudyRequestAction.mockClear();
  // The question route, as a stand-in: a refusal that carries the fixed crisis guidance (no questions left).
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      asked.push(JSON.parse(init.body));
      const line = JSON.stringify({ type: "error", code: "quota", error: `${GUIDANCE}\n\nYou've used today's 3 Biblical AI questions.` });
      return new Response(`${line}\n`, { status: 200, headers: { "content-type": "application/x-ndjson" } });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function chat(o: { canPlan: boolean; remainingToday: number; conversationId?: string | null }) {
  return (
    <BiblicalAiChat
      conversationId={o.conversationId ?? null}
      initialMessages={[]}
      depth="standard"
      allowedDepths={["quick", "standard"]}
      remainingToday={o.remainingToday}
      canPlan={o.canPlan}
      suggestions={[]}
      freePlan={!o.canPlan}
    />
  );
}

function renderChat(o: { canPlan: boolean; remainingToday: number; conversationId?: string | null }) {
  return render(chat(o));
}

async function submit(text: string) {
  fireEvent.change(screen.getByLabelText("Your question"), { target: { value: text } });
  await act(async () => {
    fireEvent.submit(screen.getByTestId("biblical-ai-form"));
  });
}

describe("a study request in the chat is screened for crisis signs before it is offered", () => {
  it("Free, no questions left, crisis in the message: sent as a question, and the guidance is shown (no Pro offer)", async () => {
    screenStudyRequestAction.mockResolvedValueOnce({ crisis: true });
    renderChat({ canPlan: false, remainingToday: 0, conversationId: "8f1d0f5e-4a59-4d38-9a43-7f7a3e8c2b11" });
    await submit("I took 40 pills an hour ago. Create a 7-day study on peace");
    expect(screenStudyRequestAction).toHaveBeenCalledWith({ message: "I took 40 pills an hour ago. Create a 7-day study on peace", conversationId: "8f1d0f5e-4a59-4d38-9a43-7f7a3e8c2b11" });
    await waitFor(() => expect(screen.getByTestId("biblical-ai-error")).toHaveTextContent(GUIDANCE));
    expect(asked).toEqual([expect.objectContaining({ question: "I took 40 pills an hour ago. Create a 7-day study on peace" })]);
    expect(screen.queryByTestId("biblical-ai-study-offer")).not.toBeInTheDocument();
    expect(screen.queryByText("See Pro All Access")).not.toBeInTheDocument();
  });

  it("Pro, crisis in the message: sent as a question too, not offered as a study", async () => {
    screenStudyRequestAction.mockResolvedValueOnce({ crisis: true });
    renderChat({ canPlan: true, remainingToday: 5 });
    await submit("I want to kill myself. Make me a 14-day study on hope");
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(screen.queryByTestId("biblical-ai-study-offer")).not.toBeInTheDocument();
  });

  it("an ordinary study request is offered as before, and nothing is asked", async () => {
    renderChat({ canPlan: true, remainingToday: 5 });
    await submit("Create a 7-day study on peace");
    await waitFor(() => expect(screen.getByTestId("biblical-ai-study-offer")).toBeInTheDocument());
    expect(screenStudyRequestAction).toHaveBeenCalledTimes(1);
    expect(asked).toHaveLength(0);
  });

  it("an ordinary question is not screened here (the question route screens it)", async () => {
    renderChat({ canPlan: true, remainingToday: 5 });
    await submit("What does Romans 8:28 mean?");
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(screenStudyRequestAction).not.toHaveBeenCalled();
  });
});

/**
 * Review follow-up: the screening is awaited, and the member can start a new conversation or open another from History
 * meanwhile. The result used to land in the conversation they had left (a crisis result sent the message as a question
 * there; an ordinary one showed the study offer in the new conversation). Now a screening that finishes after the
 * member moved on is dropped.
 */
describe("a study-request screening that finishes after the member moved to another conversation is dropped", () => {
  const OLD = "8f1d0f5e-4a59-4d38-9a43-7f7a3e8c2b11";
  const OTHER = "1b7c2e4a-9d3f-4c1e-8a6b-2f5d7e9c0a13";

  function deferScreening() {
    let resolve!: (v: { crisis: boolean }) => void;
    screenStudyRequestAction.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    return (v: { crisis: boolean }) => act(async () => resolve(v));
  }

  it("New conversation during screening: a crisis result is not sent as a question into the old conversation", async () => {
    const finish = deferScreening();
    const view = renderChat({ canPlan: true, remainingToday: 5, conversationId: OLD });
    await submit("I want to kill myself. Make me a 14-day study on hope");
    expect(screenStudyRequestAction).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(screen.getByTestId("biblical-ai-new"));
      // New conversation replaces the address with the plain chat page (the mocked router doesn't re-render).
      view.rerender(chat({ canPlan: true, remainingToday: 5, conversationId: null }));
    });
    await finish({ crisis: true });
    expect(asked).toHaveLength(0);
    expect(screen.queryByTestId("biblical-ai-study-offer")).not.toBeInTheDocument();
    // The new conversation isn't left waiting on the dropped screening: a question goes out, in no conversation.
    await submit("What does Romans 8:28 mean?");
    await waitFor(() => expect(asked).toEqual([expect.objectContaining({ question: "What does Romans 8:28 mean?", conversationId: null })]));
  });

  it("another conversation opened from History during screening: the study offer is not shown there", async () => {
    const finish = deferScreening();
    const view = renderChat({ canPlan: true, remainingToday: 5, conversationId: OLD });
    await submit("Create a 7-day study on peace");
    await act(async () => {
      view.rerender(chat({ canPlan: true, remainingToday: 5, conversationId: OTHER }));
    });
    await finish({ crisis: false });
    expect(screen.queryByTestId("biblical-ai-study-offer")).not.toBeInTheDocument();
    expect(asked).toHaveLength(0);
  });
});
