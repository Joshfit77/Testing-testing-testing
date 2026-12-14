import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppOpeningOverlay } from "@/components/common/app-opening-overlay";

/**
 * The opening overlay while the gate waits for a tap. The wait has no end of its own, so the page beneath must stay
 * inert for all of it, including anything added to the page after the overlay appeared (Next's route announcer is
 * added a moment later, and a portal could be), and everything must get back exactly what it had once the gate opens.
 */
describe("opening overlay: the page beneath is inert for as long as the gate waits", () => {
  afterEach(() => {
    delete document.documentElement.dataset.intro;
    document.body.innerHTML = "";
  });

  const setState = (s: string) =>
    act(() => {
      document.documentElement.dataset.intro = s;
    });
  const flush = () => act(async () => {});

  it("makes the page beneath inert, then anything added while it waits, and restores each element afterwards", async () => {
    const page = document.createElement("main");
    const alreadyInert = document.createElement("aside");
    alreadyInert.inert = true;
    document.body.append(page, alreadyInert);
    document.documentElement.dataset.intro = "play";
    const host = document.createElement("div");
    document.body.append(host);
    render(<AppOpeningOverlay verse="Enter through the narrow gate." translation="BSB" />, { container: host });

    const overlay = screen.getByTestId("opening-overlay");
    expect(overlay.getAttribute("role")).toBe("dialog");
    expect(page.inert).toBe(true);
    expect(alreadyInert.inert).toBe(true);
    expect(host.inert).not.toBe(true);
    expect(document.activeElement).toBe(overlay);

    // Added after the overlay appeared, as Next's route announcer is.
    const announcer = document.createElement("next-route-announcer");
    document.body.append(announcer);
    await flush();
    expect(announcer.inert).toBe(true);

    // The door is tapped: still showing (and the page still inert) while it swings and moves into the light.
    setState("opening");
    await flush();
    expect(screen.getByTestId("opening-overlay")).toBeTruthy();
    expect(page.inert).toBe(true);
    setState("entering");
    await flush();
    expect(page.inert).toBe(true);

    // Done: the overlay removes itself and every element gets back what it had.
    setState("done");
    await flush();
    expect(screen.queryByTestId("opening-overlay")).toBeNull();
    // (jsdom has no inert of its own, so "what it had" is unset here; in a browser it is false.)
    expect(page.inert).not.toBe(true);
    expect(announcer.inert).not.toBe(true);
    expect(alreadyInert.inert).toBe(true);

    // Nothing added after the gate has gone is made inert.
    const later = document.createElement("div");
    document.body.append(later);
    await flush();
    expect(later.inert).not.toBe(true);
  });

  it("does not show at all, or touch the page, when the opening is off", async () => {
    const page = document.createElement("main");
    document.body.append(page);
    document.documentElement.dataset.intro = "off";
    const host = document.createElement("div");
    document.body.append(host);
    render(<AppOpeningOverlay verse="v" translation="BSB" />, { container: host });
    await flush();
    expect(screen.queryByTestId("opening-overlay")).toBeNull();
    expect(page.inert).not.toBe(true);
  });
});
