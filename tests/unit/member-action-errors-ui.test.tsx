import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CROSSCUT-3 (screens): the sleep "Disconnect…" dialog and the water Undo show a failed action instead of looking
 * like it worked. The dialog stays open with the reason and the screen isn't refreshed as if the source were gone.
 *
 * Follow-up: when the source was disconnected but removing the imported nights failed, the server had already
 * refreshed the page, which no longer shows the source or its dialog, so the inline reason was never seen. That case
 * is now a toast, which outlives the dialog.
 */
const { sleepActions, nutritionActions, router } = vi.hoisted(() => ({
  sleepActions: { disconnectSleepSourceAction: vi.fn() },
  nutritionActions: {
    addWaterAction: vi.fn(),
    undoWaterAction: vi.fn(),
    createCustomFoodAction: vi.fn(),
    logFoodAction: vi.fn(),
    logTemplateAction: vi.fn(),
    relogItemAction: vi.fn(),
    saveMealTemplateAction: vi.fn(),
    updateGoalsAction: vi.fn(),
  },
  router: { push: vi.fn(), refresh: vi.fn() },
}));
vi.mock("@/server/actions/sleep-import", () => sleepActions);
vi.mock("@/server/actions/nutrition", () => nutritionActions);
vi.mock("next/navigation", () => ({ useRouter: () => router, unstable_rethrow: () => undefined }));

const { DisconnectSleepSource } = await import("@/components/sleep/disconnect-source");
const { Toaster } = await import("@/components/ui/toaster");
const { WaterCard } = await import("@/components/nutrition/nutrition-client");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Disconnect a sleep source", () => {
  it("keeps the dialog open with the reason when the disconnect fails", async () => {
    sleepActions.disconnectSleepSourceAction.mockResolvedValue({ ok: false, message: "Couldn't disconnect. Please try again.", at: 1 });
    render(<DisconnectSleepSource sourceLabel="Apple Health" importedCount={3} />);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect…" }));
    fireEvent.click(screen.getByRole("button", { name: /Disconnect and remove imported nights/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't disconnect. Please try again.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
    expect(Object.fromEntries(sleepActions.disconnectSleepSourceAction.mock.calls[0]![0] as FormData)).toEqual({ remove: "on" });
  });

  it("disconnected but the nights weren't removed: says so in a toast that stays after the source leaves the page", async () => {
    const message = "Disconnected, but the imported nights couldn't be removed. Please try again.";
    sleepActions.disconnectSleepSourceAction.mockResolvedValue({ ok: false, message, disconnected: true, at: 1 });
    const view = render(
      <>
        <Toaster />
        <DisconnectSleepSource sourceLabel="Apple Health" importedCount={3} />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Disconnect…" }));
    fireEvent.click(screen.getByRole("button", { name: /Disconnect and remove imported nights/ }));
    await waitFor(() => expect(sleepActions.disconnectSleepSourceAction).toHaveBeenCalled());
    // The refreshed settings page has no source to disconnect, so the button and its dialog are gone.
    view.rerender(<Toaster />);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes and refreshes when it works", async () => {
    sleepActions.disconnectSleepSourceAction.mockResolvedValue({ ok: true, at: 1 });
    render(<DisconnectSleepSource sourceLabel="Apple Health" importedCount={3} />);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect…" }));
    fireEvent.click(screen.getByRole("button", { name: /Disconnect, keep imported nights/ }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Undo the last water entry", () => {
  it("says so when the undo fails", async () => {
    nutritionActions.undoWaterAction.mockResolvedValue({ ok: false, message: "Couldn't undo the last water entry. Please try again.", at: 1 });
    render(<WaterCard date="2026-12-01" totalMl={500} goalMl={2500} />);
    fireEvent.click(screen.getByRole("button", { name: "Undo last water entry" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't undo the last water entry. Please try again.");
    expect(Object.fromEntries(nutritionActions.undoWaterAction.mock.calls[0]![0] as FormData)).toEqual({ date: "2026-12-01" });
  });

  it("shows nothing extra when it works", async () => {
    nutritionActions.undoWaterAction.mockResolvedValue({ ok: true, at: 1 });
    render(<WaterCard date="2026-12-01" totalMl={500} goalMl={2500} />);
    fireEvent.click(screen.getByRole("button", { name: "Undo last water entry" }));
    await waitFor(() => expect(nutritionActions.undoWaterAction).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
