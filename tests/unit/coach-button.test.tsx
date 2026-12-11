import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CoachButton } from "@/components/shell/main-header";
import { ShellUserProvider, type ShellUser } from "@/components/shell/shell-context";

/*
 * Report 16, E-13a (AIOFF-R2-2): the "AI Coach" pill in every main header (and Home's compact one) is shown only while
 * the AI Coach is released to the member. The shell passes the release down (AppShell's `aiCoach`); without it, the pill
 * stays hidden. Released, it is the original link.
 */

const user = (aiCoach: boolean): ShellUser => ({ userId: "u1", displayName: "M", plan: "Free", today: "2026-12-11", aiCoach });

describe("CoachButton", () => {
  it("renders nothing while the AI Coach is not released", () => {
    const { container } = render(
      <ShellUserProvider value={user(false)}>
        <CoachButton />
        <CoachButton compact />
      </ShellUserProvider>,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("link", { name: "AI Coach" })).not.toBeInTheDocument();
  });

  it("renders nothing outside the shell (the default context says not released)", () => {
    const { container } = render(<CoachButton />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the original AI Coach link once released", () => {
    render(
      <ShellUserProvider value={user(true)}>
        <CoachButton />
      </ShellUserProvider>,
    );
    const link = screen.getByRole("link", { name: "AI Coach" });
    expect(link).toHaveAttribute("href", "/coach");
    expect(link).toHaveTextContent("AI Coach");
  });

  it("the compact pill keeps its short label and full accessible name", () => {
    render(
      <ShellUserProvider value={user(true)}>
        <CoachButton compact />
      </ShellUserProvider>,
    );
    const link = screen.getByRole("link", { name: "AI Coach" });
    expect(link).toHaveAttribute("href", "/coach");
    expect(link).toHaveTextContent("Coach");
  });
});
