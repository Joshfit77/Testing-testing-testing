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
    // Focus was in the dialog, so it moves to the page's main region (focusable without joining the Tab order),
    // not back to the top of the document.
    expect(document.activeElement).toBe(page);
    expect(page.getAttribute("tabindex")).toBe("-1");

    // Nothing added after the gate has gone is made inert.
    const later = document.createElement("div");
    document.body.append(later);
    await flush();
    expect(later.inert).not.toBe(true);
  });

  it("after the door leads in from the keyboard, focus lands in the page's main region, keeping a tabindex it already had", async () => {
    const page = document.createElement("main");
    page.setAttribute("tabindex", "0");
    const other = document.createElement("button");
    document.body.append(other, page);
    document.documentElement.dataset.intro = "play";
    const host = document.createElement("div");
    document.body.append(host);
    render(<AppOpeningOverlay verse="v" translation="BSB" />, { container: host });
    const door = screen.getByRole("button", { name: "Open the narrow gate" });
    door.focus();
    expect(document.activeElement).toBe(door);
    setState("opening");
    await flush();
    setState("entering");
    await flush();
    setState("done");
    await flush();
    expect(screen.queryByTestId("opening-overlay")).toBeNull();
    expect(document.activeElement).toBe(page);
    expect(page.getAttribute("tabindex")).toBe("0");
  });

  it("leaves focus alone if it was not in the dialog when the gate went", async () => {
    const page = document.createElement("main");
    const field = document.createElement("input");
    document.body.append(page, field);
    document.documentElement.dataset.intro = "play";
    const host = document.createElement("div");
    document.body.append(host);
    render(<AppOpeningOverlay verse="v" translation="BSB" />, { container: host });
    // (In a browser the page beneath is inert, so focus can't get here while the gate shows; jsdom has no inert.)
    field.focus();
    setState("leaving");
    await flush();
    setState("done");
    await flush();
    expect(document.activeElement).toBe(field);
    expect(page.hasAttribute("tabindex")).toBe(false);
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
