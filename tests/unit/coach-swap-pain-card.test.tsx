import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CoachProposal } from "@/lib/coach/tools";
import { coachProposalSchema } from "@/lib/coach/tools";

/**
 * Phase 5, QC-3: a swap to an exercise the member recently skipped because of pain is pointed out, not refused, and the
 * warning is on the card itself. Only one change can be proposed per reply, so the coach can't follow it with a second
 * card, and the member decides from the card.
 */
vi.mock("@/server/actions/coach", () => ({ applyCoachProposalAction: vi.fn(), dismissProposalAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const { SuggestionCard } = await import("@/components/coach/suggestion-card");

const swap = (o: Partial<Extract<CoachProposal, { kind: "exercise_swap" }>> = {}): CoachProposal => ({
  kind: "exercise_swap",
  from: { slug: "bench-press", name: "Bench Press" },
  to: { slug: "dumbbell-bench-press", name: "Dumbbell Bench Press" },
  scope: "rest_of_program",
  reason: "Easier on the shoulder.",
  programName: "Strength Builder",
  editable: true,
  ...o,
});
const card = (proposal: CoachProposal, status: "proposed" | "applied" | "dismissed" = "proposed") =>
  render(<SuggestionCard messageId="11111111-1111-1111-1111-111111111111" proposal={proposal} status={status} onChange={() => {}} />);

describe("the swap card warns about a replacement skipped for pain", () => {
  it("shows the warning, with the Confirm button still there", () => {
    card(swap({ painSkipRecently: true }));
    expect(screen.getByTestId("swap-pain-warning")).toHaveTextContent("You recently skipped Dumbbell Bench Press because of pain. Switch only if it no longer hurts.");
    expect(screen.getByRole("button", { name: /confirm/i })).toBeInTheDocument();
  });

  it("shows it on a library program's card too, which tells the member to use Swap in the logger", () => {
    card(swap({ painSkipRecently: true, editable: false }));
    expect(screen.getByTestId("swap-pain-warning")).toBeInTheDocument();
  });

  it("shows nothing otherwise, including on swaps saved before the warning existed", () => {
    card(swap());
    expect(screen.queryByTestId("swap-pain-warning")).not.toBeInTheDocument();
  });

  it("drops the warning once the swap is applied or dismissed, when there is nothing left to decide", () => {
    // Found by the independent re-review: the warning stayed on cards the member had already answered.
    for (const status of ["applied", "dismissed"] as const) {
      const { unmount } = card(swap({ painSkipRecently: true }), status);
      expect(screen.queryByTestId("swap-pain-warning"), status).not.toBeInTheDocument();
      unmount();
    }
  });

  it("keeps it on a library program's card after Got it, which still tells the member to swap in the logger", () => {
    // Found by the fifth independent review: "Got it" is the only button on such a card, and it hid the warning while the
    // card went on telling the member to make the swap themselves in the logger, which has no warning.
    for (const status of ["proposed", "dismissed"] as const) {
      const { unmount } = card(swap({ painSkipRecently: true, editable: false }), status);
      expect(screen.getByTestId("swap-pain-warning"), status).toHaveTextContent("You recently skipped Dumbbell Bench Press because of pain.");
      expect(screen.getByText(/in the workout logger, tap/), status).toBeInTheDocument();
      unmount();
    }
  });

  it("keeps the mark when a saved swap is read back for Confirm, and still reads swaps saved without it", () => {
    expect(coachProposalSchema.parse(swap({ painSkipRecently: true }))).toMatchObject({ painSkipRecently: true });
    expect(coachProposalSchema.safeParse(swap()).success).toBe(true);
    expect(coachProposalSchema.safeParse({ ...swap(), painSkipRecently: "yes" }).success).toBe(false);
  });
});
