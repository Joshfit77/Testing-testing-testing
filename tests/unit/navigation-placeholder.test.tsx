import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/home";
let search = new URLSearchParams("");
vi.mock("next/navigation", () => ({ usePathname: () => pathname, useSearchParams: () => search }));

const { NavigationPlaceholder, NavigationProgress, PLACEHOLDER_DELAY_MS, PLACEHOLDER_MAX_MS, navigationTarget } = await import("@/components/shell/navigation-progress");

function Shell() {
  return (
    <>
      <NavigationProgress />
      <NavigationPlaceholder collapsed={false} />
      <a href="/train" data-testid="to-train">Train</a>
      <a href="/home?tab=week" data-testid="same-screen">This week</a>
      <a href="/home#verse" data-testid="hash">Verse</a>
      <a href="/faith" data-testid="asks-first" data-no-placeholder onClick={(e) => e.preventDefault()}>Asks first</a>
      <a href="https://example.org/" data-testid="outside">Elsewhere</a>
      <a href="/train" target="_blank" data-testid="new-tab">New tab</a>
    </>
  );
}

const click = (id: string) => act(() => void screen.getByTestId(id).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const placeholder = () => screen.queryByTestId("navigation-placeholder");

describe("navigation placeholder (drawn by the shell: no screen streams, see no-streamed-sections.test.ts)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pathname = "/home";
    search = new URLSearchParams("");
    window.history.replaceState(null, "", "/home");
  });
  afterEach(() => {
    act(() => void vi.runOnlyPendingTimers());
    vi.useRealTimers();
  });
  it("shows nothing for a fast screen, and a placeholder once a move to another screen has taken a moment", () => {
    const { rerender } = render(<Shell />);
    click("to-train");
    expect(screen.getByRole("progressbar", { name: "Loading page" })).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(PLACEHOLDER_DELAY_MS - 20));
    expect(placeholder()).toBeNull();
    act(() => void vi.advanceTimersByTime(40));
    expect(placeholder()).toBeInTheDocument();
    expect(placeholder()).toHaveAttribute("aria-hidden", "true");
    // It never blocks the tab bar or the sidebar.
    expect(placeholder()!.className).toContain("pointer-events-none");

    // The screen arrives: both the bar and the placeholder go.
    pathname = "/train";
    rerender(<Shell />);
    expect(placeholder()).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("never covers the screen for a filter or tab change on the same screen, a hash link, or a new tab", () => {
    render(<Shell />);
    for (const id of ["same-screen", "hash", "outside", "new-tab"]) {
      click(id);
      act(() => void vi.advanceTimersByTime(PLACEHOLDER_DELAY_MS + 50));
      expect(placeholder(), id).toBeNull();
    }
  });

  it("never covers the screen for a link marked as one that may go nowhere (it asks first, or acts in place)", () => {
    render(<Shell />);
    click("asks-first");
    act(() => void vi.advanceTimersByTime(PLACEHOLDER_DELAY_MS + 50));
    expect(placeholder()).toBeNull();
  });

  it("gives the old screen back if the new one never arrives, and on Back", () => {
    render(<Shell />);
    click("to-train");
    act(() => void vi.advanceTimersByTime(PLACEHOLDER_DELAY_MS + 20));
    expect(placeholder()).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(PLACEHOLDER_MAX_MS));
    expect(placeholder()).toBeNull();

    click("to-train");
    act(() => void vi.advanceTimersByTime(PLACEHOLDER_DELAY_MS + 20));
    expect(placeholder()).toBeInTheDocument();
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(placeholder()).toBeNull();
  });

  it("decides from the click alone what counts as a navigation", () => {
    const here = window.location;
    const a = document.createElement("a");
    a.href = "/train";
    const base = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: a };
    expect(navigationTarget(base, here)?.pathname).toBe("/train");
    expect(navigationTarget({ ...base, metaKey: true }, here)).toBeNull();
    expect(navigationTarget({ ...base, button: 1 }, here)).toBeNull();
    expect(navigationTarget({ ...base, defaultPrevented: true }, here)).toBeNull();
    expect(navigationTarget({ ...base, target: document.createElement("button") }, here)).toBeNull();
    a.setAttribute("download", "");
    expect(navigationTarget(base, here)).toBeNull();
  });
});
