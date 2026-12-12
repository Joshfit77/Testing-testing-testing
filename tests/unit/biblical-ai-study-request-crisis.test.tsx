import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Owner instruction, 12 December 2026: a study request made during an ACUTE crisis gets the immediate safety guidance
 * first and no study. In the chat the screen's crisis result is now shown as the fixed guidance with a gentle line that
 * the study can be asked for later (recorded by the server as a guidance-only turn); it used to be sent as a question
 * (an AI answer). The study card does the same when the server sets a study aside, and so does the new-study page's
 * form. Review finding A-1: a crisis SUBJECT that is not acute ("care") is not set aside: a member who can make studies
 * is offered the study (it carries the guidance at its top); anyone else's message is sent as a question, as before.
 *
 * Review finding AI-1 (the screen): a message the chat reads as a study request ("Create a 7-day study on peace") was
 * turned into the study offer card without any crisis screening, so a Free member, or one with no questions left, saw
 * only "See Pro All Access" and "Ask as a question", with no crisis guidance. Now the request is screened first (the
 * server's rules, on the message and the member's earlier questions; nothing sent to the AI): when it calls for crisis
 * guidance it is sent as a question, whose answer or refusal carries the fixed guidance for every member. Otherwise the
 * card is offered as before. The server's study action screens again (tests/unit/biblical-ai-study-crisis.test.ts).
 */
type Screened = { crisis: false; care?: true } | { crisis: true; guidance: string; conversationId: string | null };
const screenStudyRequestAction = vi.fn(async (_input: { message: string; conversationId?: string | null }): Promise<Screened> => ({ crisis: false }));
const generateStudyAction = vi.fn(async (_input: Record<string, unknown>): Promise<Record<string, unknown>> => ({ ok: false, code: "error", error: "Not expected." }));
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/biblical-ai", () => ({
  screenStudyRequestAction: (input: { message: string; conversationId?: string | null }) => screenStudyRequestAction(input),
  generateStudyAction: (input: Record<string, unknown>) => generateStudyAction(input),
  listConversationsAction: vi.fn(async () => ({ ok: true, conversations: [] })),
  reportAnswerAction: vi.fn(),
  saveAnswerAction: vi.fn(),
  deleteAllConversationsAction: vi.fn(),
  deleteConversationAction: vi.fn(),
  renameConversationAction: vi.fn(),
}));

const { BiblicalAiChat } = await import("@/components/biblical-ai/biblical-ai-chat");
const { ReadOnlyConversation } = await import("@/components/biblical-ai/read-only-conversation");
const { StudyPlanForm } = await import("@/components/biblical-ai/study-plan-form");
const { STUDY_DEFERRED_LINE } = await import("@/lib/biblical-ai/study-request");

const GUIDANCE = "This may be a medical emergency. Call emergency services now.";
const SAVED = "8f1d0f5e-4a59-4d38-9a43-7f7a3e8c2b11";
const asked: { question: string; conversationId: string | null }[] = [];

beforeEach(() => {
  // jsdom has no layout: the chat scrolls the status and answers into view.
  Element.prototype.scrollIntoView = vi.fn();
  asked.length = 0;
  screenStudyRequestAction.mockClear();
  generateStudyAction.mockClear();
  replace.mockClear();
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

/** The guidance-only reply: the fixed guidance first, then the gentle line, and nothing else from the AI. */
function expectGuidanceShown() {
  const shown = screen.getByTestId("biblical-ai-study-deferred");
  const alert = screen.getByTestId("biblical-ai-study-crisis");
  expect(alert).toHaveTextContent(GUIDANCE);
  expect(alert).toHaveAttribute("role", "alert");
  expect(shown).toHaveTextContent(STUDY_DEFERRED_LINE);
  // The guidance comes before the line about the study.
  expect(shown.textContent!.indexOf(GUIDANCE)).toBeLessThan(shown.textContent!.indexOf(STUDY_DEFERRED_LINE));
}

describe("a study request in the chat is screened for crisis signs before it is offered", () => {
  it("Free, no questions left, crisis in the message: the guidance is shown first, nothing is asked, no Pro offer", async () => {
    screenStudyRequestAction.mockResolvedValueOnce({ crisis: true, guidance: GUIDANCE, conversationId: SAVED });
    renderChat({ canPlan: false, remainingToday: 0, conversationId: SAVED });
    await submit("I took 40 pills an hour ago. Create a 7-day study on peace");
    expect(screenStudyRequestAction).toHaveBeenCalledWith({ message: "I took 40 pills an hour ago. Create a 7-day study on peace", conversationId: SAVED });
    await waitFor(() => expectGuidanceShown());
    expect(screen.getByText("I took 40 pills an hour ago. Create a 7-day study on peace")).toBeInTheDocument();
    expect(asked).toEqual([]);
    expect(generateStudyAction).not.toHaveBeenCalled();
    expect(screen.queryByTestId("biblical-ai-study-offer")).not.toBeInTheDocument();
    expect(screen.queryByText("See Pro All Access")).not.toBeInTheDocument();
    expect(screen.queryByTestId("biblical-ai-error")).not.toBeInTheDocument();
  });

  it("Pro, crisis in the message: the guidance is shown, the study isn't offered or made, and nothing is asked", async () => {
    screenStudyRequestAction.mockResolvedValueOnce({ crisis: true, guidance: GUIDANCE, conversationId: SAVED });
    renderChat({ canPlan: true, remainingToday: 5, conversationId: SAVED });
    await submit("I want to kill myself. Make me a 14-day study on hope");
    await waitFor(() => expectGuidanceShown());
    expect(asked).toEqual([]);
    expect(generateStudyAction).not.toHaveBeenCalled();
    expect(screen.queryByTestId("biblical-ai-study-offer")).not.toBeInTheDocument();
  });

  it("in a new conversation, the screen moves to the conversation the server recorded the guidance in", async () => {
    screenStudyRequestAction.mockResolvedValueOnce({ crisis: true, guidance: GUIDANCE, conversationId: SAVED });
    renderChat({ canPlan: true, remainingToday: 5 });
    await submit("I want to kill myself. Make me a 14-day study on hope");
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/faith/biblical-ai?c=${SAVED}`, { scroll: false }));
    expect(asked).toEqual([]);
  });

  it("the server sets the study aside after the card's Create (e.g. the small-model check): the card gives way to the guidance", async () => {
    generateStudyAction.mockResolvedValueOnce({ ok: false, code: "deferred", deferred: true, crisis: true, guidance: GUIDANCE, error: `${GUIDANCE}\n\n${STUDY_DEFERRED_LINE}`, conversationId: SAVED });
    renderChat({ canPlan: true, remainingToday: 5, conversationId: SAVED });
    await submit("Create a 7-day study on peace");
    await waitFor(() => expect(screen.getByTestId("biblical-ai-study-offer")).toBeInTheDocument());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Create study/ }));
    });
    await waitFor(() => expectGuidanceShown());
    expect(generateStudyAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("biblical-ai-study-offer")).not.toBeInTheDocument();
    expect(screen.queryByTestId("biblical-ai-study-created")).not.toBeInTheDocument();
    expect(screen.getAllByText("Create a 7-day study on peace")).toHaveLength(1);
  });

  it("reopening the conversation shows the recorded guidance-only turn (the chat, and the read-only view)", () => {
    const initial = [
      { id: "q1", role: "user" as const, content: "I took 40 pills an hour ago. Create a 7-day study on peace" },
      { id: "a1", role: "assistant" as const, content: `${GUIDANCE}\n\n${STUDY_DEFERRED_LINE}`, deferred: { safety: GUIDANCE } },
    ];
    const view = render(<BiblicalAiChat conversationId={SAVED} initialMessages={initial} depth="standard" allowedDepths={["quick", "standard"]} remainingToday={5} canPlan suggestions={[]} freePlan={false} />);
    expectGuidanceShown();
    view.unmount();
    render(<ReadOnlyConversation conversationId={SAVED} messages={initial} />);
    expectGuidanceShown();
  });

  it("A-1: a crisis subject that is not acute (care), Pro: the study is offered (it carries the guidance at its top), nothing set aside", async () => {
    screenStudyRequestAction.mockResolvedValueOnce({ crisis: false, care: true });
    renderChat({ canPlan: true, remainingToday: 5 });
    await submit("Create a 7-day study on what the Bible says about suicide");
    await waitFor(() => expect(screen.getByTestId("biblical-ai-study-offer")).toBeInTheDocument());
    expect(asked).toHaveLength(0);
    expect(screen.queryByTestId("biblical-ai-study-deferred")).not.toBeInTheDocument();
  });

  it("A-1: a crisis subject that is not acute (care), Free: sent as a question (its answer or refusal carries the guidance), no Pro offer", async () => {
    screenStudyRequestAction.mockResolvedValueOnce({ crisis: false, care: true });
    renderChat({ canPlan: false, remainingToday: 0 });
    await submit("Create a 7-day study on what the Bible says about suicide");
    await waitFor(() => expect(asked).toEqual([expect.objectContaining({ question: "Create a 7-day study on what the Bible says about suicide" })]));
    expect(screen.queryByTestId("biblical-ai-study-offer")).not.toBeInTheDocument();
    expect(screen.queryByText("See Pro All Access")).not.toBeInTheDocument();
    expect(screen.queryByTestId("biblical-ai-study-deferred")).not.toBeInTheDocument();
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
    let resolve!: (v: Screened) => void;
    screenStudyRequestAction.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    return (v: Screened) => act(async () => resolve(v));
  }

  it("New conversation during screening: a crisis result is not shown in the new conversation", async () => {
    const finish = deferScreening();
    const view = renderChat({ canPlan: true, remainingToday: 5, conversationId: OLD });
    await submit("I want to kill myself. Make me a 14-day study on hope");
    expect(screenStudyRequestAction).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(screen.getByTestId("biblical-ai-new"));
      // New conversation replaces the address with the plain chat page (the mocked router doesn't re-render).
      view.rerender(chat({ canPlan: true, remainingToday: 5, conversationId: null }));
    });
    await finish({ crisis: true, guidance: GUIDANCE, conversationId: OLD });
    expect(asked).toHaveLength(0);
    expect(screen.queryByTestId("biblical-ai-study-deferred")).not.toBeInTheDocument();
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

describe("the new-study page's form", () => {
  it("a request set aside for crisis guidance shows the guidance first, at the top of the form, and goes nowhere", async () => {
    generateStudyAction.mockResolvedValueOnce({ ok: false, code: "deferred", deferred: true, crisis: true, guidance: GUIDANCE, error: `${GUIDANCE}\n\n${STUDY_DEFERRED_LINE}` });
    const view = render(<StudyPlanForm topics={["Prayer"]} durations={[7, 14]} passage={null} initialTopic="" />);
    await act(async () => {
      fireEvent.submit(view.container.querySelector("form")!);
    });
    await waitFor(() => expectGuidanceShown());
    const form = view.container.querySelector("form")!;
    // First in the form, before the topic and length.
    expect(form.firstElementChild).toBe(screen.getByTestId("biblical-ai-study-deferred"));
    expect(generateStudyAction).toHaveBeenCalledWith(expect.objectContaining({ topic: "Prayer", days: 7 }));
  });
});
