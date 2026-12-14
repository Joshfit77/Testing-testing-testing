import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Founder live testing (migration 134): a Biblical study plan made on the founder pathway is labelled as a coach reply
 * and a Biblical question are: Live, Test stand-in or Simulated with its cost, and the running totals against the
 * approved caps. On the new-study page the founder sees both before opening the study; in the chat the created study
 * carries the label and the totals above the conversation move. A member's study (no readout) shows neither, and the
 * new-study page still goes straight to it.
 */
const generateStudyAction = vi.fn(async (_input: Record<string, unknown>): Promise<Record<string, unknown>> => ({ ok: false, code: "error", error: "Not expected." }));
const screenStudyRequestAction = vi.fn(async () => ({ crisis: false }));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push }) }));
vi.mock("@/server/actions/biblical-ai", () => ({
  screenStudyRequestAction: () => screenStudyRequestAction(),
  generateStudyAction: (input: Record<string, unknown>) => generateStudyAction(input),
  listConversationsAction: vi.fn(async () => ({ ok: true, conversations: [] })),
  reportAnswerAction: vi.fn(),
  saveAnswerAction: vi.fn(),
  deleteAllConversationsAction: vi.fn(),
  deleteConversationAction: vi.fn(),
  renameConversationAction: vi.fn(),
}));

const { BiblicalAiChat } = await import("@/components/biblical-ai/biblical-ai-chat");
const { StudyPlanForm } = await import("@/components/biblical-ai/study-plan-form");

const STUDY_ID = "8f1d0f5e-4a59-4d38-9a43-7f7a3e8c2b11";
const study = { title: "Trusting God with worry", durationDays: 7, objective: "o", days: [] };
const LIVE = { source: "live", answerMicros: 21_000, totalMicros: 121_000, totalCapMicros: 2_000_000, dayMicros: 21_000, dayCapMicros: 1_000_000 };
const SIMULATED = { source: "simulated", answerMicros: 0, totalMicros: 650_000, totalCapMicros: 650_000, dayMicros: 0, dayCapMicros: 650_000, notice: "Founder live testing has reached its approved $0.65; live answers are off until a new approval." };
const made = (founderTest?: unknown) => ({ ok: true, studyId: STUDY_ID, study, replayed: false, conversationId: null, ...(founderTest ? { founderTest } : {}) });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  generateStudyAction.mockReset();
  push.mockReset();
});
afterEach(() => cleanup());

async function createFromForm() {
  const view = render(<StudyPlanForm topics={["Prayer"]} durations={[7, 14]} passage={null} initialTopic="" />);
  await act(async () => {
    fireEvent.submit(view.container.querySelector("form")!);
  });
  await waitFor(() => expect(generateStudyAction).toHaveBeenCalledTimes(1));
}

describe("the new-study page's form", () => {
  it("a founder study is labelled Live with its cost and the totals, then opened from its link", async () => {
    generateStudyAction.mockResolvedValueOnce(made(LIVE));
    await createFromForm();
    await waitFor(() => expect(screen.getByTestId("founder-answer-chip")).toHaveTextContent("Live · $0.0210"));
    expect(screen.getByTestId("founder-test-totals")).toHaveTextContent("Founder testing: $0.12 of $2.00 approved · today $0.02 of $1.00");
    expect(screen.getByRole("link", { name: "Open the study" })).toHaveAttribute("href", `/faith/biblical-ai/studies/${STUDY_ID}`);
    expect(push).not.toHaveBeenCalled();
  });

  it("a simulated founder study is labelled Simulated, with the notice", async () => {
    generateStudyAction.mockResolvedValueOnce(made(SIMULATED));
    await createFromForm();
    await waitFor(() => expect(screen.getByTestId("founder-answer-chip")).toHaveTextContent("Simulated"));
    expect(screen.getByTestId("founder-test-totals")).toHaveTextContent(SIMULATED.notice);
  });

  it("a member's study shows no label or totals and opens straight away, as before", async () => {
    generateStudyAction.mockResolvedValueOnce(made());
    await createFromForm();
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/faith/biblical-ai/studies/${STUDY_ID}`));
    expect(screen.queryByTestId("founder-answer-chip")).not.toBeInTheDocument();
    expect(screen.queryByTestId("founder-test-totals")).not.toBeInTheDocument();
    expect(screen.queryByTestId("founder-study-ready")).not.toBeInTheDocument();
  });
});

async function createInChat() {
  render(<BiblicalAiChat conversationId={null} initialMessages={[]} depth="standard" allowedDepths={["quick", "standard"]} remainingToday={5} canPlan suggestions={[]} freePlan={false} />);
  fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Create a 7-day study on peace" } });
  await act(async () => {
    fireEvent.submit(screen.getByTestId("biblical-ai-form"));
  });
  await waitFor(() => expect(screen.getByTestId("biblical-ai-study-offer")).toBeInTheDocument());
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Create study/ }));
  });
  await waitFor(() => expect(screen.getByTestId("biblical-ai-study-created")).toBeInTheDocument());
}

describe("a study created in the chat", () => {
  it("a founder study carries the label with its cost, and the totals show", async () => {
    generateStudyAction.mockResolvedValueOnce(made(LIVE));
    await createInChat();
    expect(screen.getByTestId("founder-answer-chip")).toHaveTextContent("Live · $0.0210");
    expect(screen.getByTestId("founder-test-totals")).toHaveTextContent("Founder testing: $0.12 of $2.00 approved · today $0.02 of $1.00");
  });

  it("a member's study has no label and no totals", async () => {
    generateStudyAction.mockResolvedValueOnce(made());
    await createInChat();
    expect(screen.queryByTestId("founder-answer-chip")).not.toBeInTheDocument();
    expect(screen.queryByTestId("founder-test-totals")).not.toBeInTheDocument();
  });
});
