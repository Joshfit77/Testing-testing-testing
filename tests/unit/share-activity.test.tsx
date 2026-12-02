import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShareActivity } from "@/components/run/share-activity";

/**
 * Sharing a completed activity (finding R7): what leaves the device is exactly the stats text on screen, and only when
 * the member taps. No route, no link back to the activity, no file.
 */
const TEXT = "Run · 5.00 km in 27:50 (5:34 /km)\nSaturday, November 14, 2026";

function stubNavigator(extra: Record<string, unknown>) {
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText }, ...extra });
  return writeText;
}

afterEach(() => vi.unstubAllGlobals());

describe("share an activity's stats", () => {
  it("shows the exact text and says the route is not included; nothing is sent until a button is tapped", () => {
    const share = vi.fn(async () => undefined);
    const writeText = stubNavigator({ share });
    render(<ShareActivity text={TEXT} />);
    // (The two lines sit in one <pre>, so the line break is compared as it is.)
    expect(screen.getByTestId("activity-share-text").textContent?.trim()).toBe(TEXT);
    expect(screen.getByTestId("activity-share-privacy")).toHaveTextContent("Your route, start point and map are not included.");
    expect(share).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("Copy puts exactly that text on the clipboard and says so", async () => {
    const writeText = stubNavigator({});
    render(<ShareActivity text={TEXT} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(screen.getByTestId("activity-share-status")).toHaveTextContent("Copied."));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(TEXT);
  });

  it("Share hands the phone's share sheet the text alone: no link, no title, no file", async () => {
    const share = vi.fn(async (_data: unknown) => undefined);
    const writeText = stubNavigator({ share });
    render(<ShareActivity text={TEXT} />);
    fireEvent.click(screen.getByRole("button", { name: "Share stats" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0]![0]).toEqual({ text: TEXT });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("closing the share sheet is not an error; a device that can't share copies instead", async () => {
    const cancelled = vi.fn(async () => {
      throw Object.assign(new Error("cancelled"), { name: "AbortError" });
    });
    let writeText = stubNavigator({ share: cancelled });
    const first = render(<ShareActivity text={TEXT} />);
    fireEvent.click(screen.getByRole("button", { name: "Share stats" }));
    await waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByTestId("activity-share-status")).toBeEmptyDOMElement();
    first.unmount();

    // No share sheet at all (a desktop browser): the button copies.
    writeText = stubNavigator({ share: undefined });
    render(<ShareActivity text={TEXT} />);
    fireEvent.click(screen.getByRole("button", { name: "Share stats" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(TEXT));
  });

  it("when neither works, says how to copy by hand instead of failing silently", async () => {
    vi.stubGlobal("navigator", { ...navigator, share: undefined, clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("blocked"))) } });
    render(<ShareActivity text={TEXT} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(screen.getByTestId("activity-share-status")).toHaveTextContent("select the text above and copy it"));
  });
});
