import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import type { PrimaryGoal, ProgramType } from "@/lib/domain/types";

vi.mock("@/server/actions/onboarding", () => ({ saveOnboardingAction: vi.fn() }));
vi.mock("@/components/shell/app-shell", () => ({ applyDisplayPrefs: vi.fn() }));

const { OnboardingWizard } = await import("@/components/onboarding/onboarding-wizard");

/**
 * Training preferences says, beside the training styles, when low impact is chosen but the starter program for the main
 * goal keeps its sprints and jumps (lowImpactKeptNote; Phase 5, QC-3 review, MUT-4).
 */
const NOTE = /built around sprints and jumps, so it keeps them even with low impact chosen/;

function renderAt(goal: PrimaryGoal, preferredTypes: ProgramType[]) {
  render(
    <OnboardingWizard
      mode="edit"
      initial={{
        displayName: "Sam",
        age: 30,
        unitSystem: "metric",
        heightCm: 180,
        weightKg: 80,
        primaryGoal: goal,
        experience: "intermediate",
        preferredTypes,
      }}
    />,
  );
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: /^Continue/ }));
  expect(screen.getByText("Training styles you enjoy")).toBeInTheDocument();
}

describe("the low-impact note in Training preferences", () => {
  it("shows when low impact is chosen and the main goal's starter program keeps its sprints and jumps, and follows the choice", () => {
    renderAt("athletic_performance", ["low_impact"]);
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    const chip = screen.getByRole("button", { name: /^Low-impact$/ });
    expect(chip).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(chip);
    expect(screen.queryByText(NOTE)).toBeNull();
    fireEvent.click(chip);
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("stays out when low impact isn't chosen, or the goal's plan leaves the impact work out itself (the controls)", () => {
    renderAt("athletic_performance", ["strength"]);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("stays out for a goal whose starter program leaves sprints and jumps out", () => {
    renderAt("combat_sports", ["low_impact"]);
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
