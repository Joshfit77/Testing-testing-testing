import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * Report 16, E-13a (request 9): the journal form offers "Share with AI Coach" only while the AI Coach is released to the
 * member. While it is not, a new entry gets no share choice (and so is saved private, as before), but an entry that is
 * already shared keeps the choice, so sharing can be turned off and saving never changes it silently. Without the
 * separate journal permission the "sharing is off" status stays either way (the browser suite expects it).
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/faith", () => ({ saveJournalEntryAction: vi.fn(), markPrayerAnsweredAction: vi.fn(), createCustomPracticeAction: vi.fn() }));

const { JournalForm } = await import("@/components/faith/faith-forms");

const shared = { id: "e1", entry_date: "2026-12-01", kind: "daily" as const, theme: null, scripture_ref: null, title: null, body: "Thank you", share_with_coach: true };

describe("journal form share choice", () => {
  afterEach(() => cleanup());

  it("with AI off a new entry has no share choice, and no link to the profile's AI settings", () => {
    render(<JournalForm today="2026-12-11" canShare aiCoach={false} />);
    expect(screen.queryByRole("checkbox", { name: /Share with AI Coach/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("journal-share-off")).not.toBeInTheDocument();
    expect(screen.getByText(/Private to you\. Not sent to the AI coach/)).toBeInTheDocument();
  });

  it("with AI off an entry that is already shared keeps the choice, ticked, so it can be turned off", () => {
    render(<JournalForm today="2026-12-11" entry={shared} canShare aiCoach={false} />);
    expect(screen.getByRole("checkbox", { name: /Share with AI Coach/ })).toBeChecked();
  });

  it("with AI on the choice is offered as before", () => {
    render(<JournalForm today="2026-12-11" canShare aiCoach />);
    expect(screen.getByRole("checkbox", { name: /Share with AI Coach/ })).not.toBeChecked();
  });

  it("without the journal permission the 'sharing is off' status stays; the profile link only while AI is released", () => {
    const { unmount } = render(<JournalForm today="2026-12-11" canShare={false} aiCoach={false} />);
    expect(screen.getByTestId("journal-share-off")).toHaveTextContent("Sharing journal entries with the AI Coach is off");
    expect(screen.queryByRole("link", { name: "Change in Profile" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Share with AI Coach/ })).not.toBeInTheDocument();
    unmount();
    render(<JournalForm today="2026-12-11" canShare={false} aiCoach />);
    expect(screen.getByTestId("journal-share-off")).toHaveTextContent("Sharing journal entries with the AI Coach is off");
    expect(screen.getByRole("link", { name: "Change in Profile" })).toHaveAttribute("href", "/profile");
  });
});
