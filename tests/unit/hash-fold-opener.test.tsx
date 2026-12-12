import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CROSSCUT-1: deep links into a folded section (Home's "Habits today" → /faith#practices, the practice history's
 * "Choose them on the Faith tab" → /faith#practices-title, the planner's → /nutrition#targets-title). After an in-app
 * navigation the browser doesn't open a closed <details> around the target, and the router's hash scroll skips a
 * folded (zero-size) element, so the member landed on a closed fold. HashFoldOpener opens the folds and scrolls.
 */
const nav = vi.hoisted(() => ({ pathname: "/home", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const { HashFoldOpener, openFoldsAround, revealHashTarget } = await import("@/components/common/hash-fold-opener");

const scrolls: { id: string; opts: ScrollIntoViewOptions | boolean | undefined }[] = [];
beforeEach(() => {
  scrolls.length = 0;
  // jsdom has no layout, so no scrollIntoView: record the calls instead.
  Element.prototype.scrollIntoView = function (this: Element, opts?: ScrollIntoViewOptions | boolean) {
    scrolls.push({ id: this.id, opts });
  };
  window.history.replaceState(null, "", "/home");
  nav.pathname = "/home";
  nav.search = "";
  delete document.documentElement.dataset.motion;
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

/** The Faith tab's practices fold, as the page renders it (closed). */
function faithPracticesFold(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <details data-testid="faith-practices">
      <summary>Daily practices</summary>
      <section id="practices"><h2 id="practices-title">Daily practices</h2></section>
    </details>`;
  return wrap;
}

describe("revealHashTarget", () => {
  it("opens every closed fold around the target, then scrolls it into view", () => {
    document.body.innerHTML = `
      <details id="outer"><summary>Outer</summary>
        <div><details id="inner"><summary>Inner</summary><h3 id="targets-title">Daily targets</h3></details></div>
      </details>`;
    expect(revealHashTarget("#targets-title")).toBe(true);
    expect((document.getElementById("outer") as HTMLDetailsElement).open).toBe(true);
    expect((document.getElementById("inner") as HTMLDetailsElement).open).toBe(true);
    expect(scrolls).toEqual([{ id: "targets-title", opts: { behavior: "smooth", block: "start" } }]);
  });

  it("opens a fold that is itself the target (/nutrition#targets)", () => {
    document.body.innerHTML = `<details id="targets"><summary>Targets</summary><p>Body</p></details>`;
    revealHashTarget("#targets");
    expect((document.getElementById("targets") as HTMLDetailsElement).open).toBe(true);
    expect(scrolls.map((s) => s.id)).toEqual(["targets"]);
  });

  it("jumps instead of animating with reduced motion", () => {
    document.documentElement.dataset.motion = "reduce";
    document.body.appendChild(faithPracticesFold());
    revealHashTarget("#practices");
    expect(scrolls).toEqual([{ id: "practices", opts: { behavior: "auto", block: "start" } }]);
  });

  it("leaves a target that is not folded away to the browser and router (no extra scroll)", () => {
    document.body.innerHTML = `<details open><summary>Open</summary><p id="here">Here</p></details><p id="plain">Plain</p>`;
    expect(revealHashTarget("#here")).toBe(true);
    expect(revealHashTarget("#plain")).toBe(true);
    expect(scrolls).toEqual([]);
  });

  it("reports a missing target and ignores an empty hash", () => {
    expect(revealHashTarget("#nope")).toBe(false);
    expect(revealHashTarget("")).toBe(false);
    expect(revealHashTarget("#")).toBe(false);
  });

  it("openFoldsAround says whether it opened anything", () => {
    document.body.appendChild(faithPracticesFold());
    const target = document.getElementById("practices-title")!;
    expect(openFoldsAround(target)).toBe(true);
    expect(openFoldsAround(target)).toBe(false);
  });
});

describe("HashFoldOpener", () => {
  it("after navigating to /faith#practices, opens the practices fold once the page has rendered", async () => {
    document.body.appendChild(faithPracticesFold());
    nav.pathname = "/faith";
    window.history.replaceState(null, "", "/faith#practices");
    render(<HashFoldOpener />);
    expect(document.querySelector<HTMLDetailsElement>('[data-testid="faith-practices"]')!.open).toBe(true);
    expect(scrolls.map((s) => s.id)).toEqual(["practices"]);
  });

  it("waits for a target that is still streaming in", async () => {
    nav.pathname = "/faith";
    window.history.replaceState(null, "", "/faith#practices-title");
    render(<HashFoldOpener />);
    expect(scrolls).toEqual([]);
    await act(async () => {
      document.body.appendChild(faithPracticesFold());
      await new Promise((r) => setTimeout(r, 0)); // MutationObserver callbacks run as microtasks
    });
    expect(document.querySelector<HTMLDetailsElement>('[data-testid="faith-practices"]')!.open).toBe(true);
    expect(scrolls.map((s) => s.id)).toEqual(["practices-title"]);
  });

  it("runs again on the next navigation", () => {
    const { rerender } = render(<HashFoldOpener />);
    expect(scrolls).toEqual([]);
    document.body.appendChild(faithPracticesFold());
    nav.pathname = "/faith";
    window.history.replaceState(null, "", "/faith#practices");
    rerender(<HashFoldOpener />);
    expect(document.querySelector<HTMLDetailsElement>('[data-testid="faith-practices"]')!.open).toBe(true);
  });

  it("opens the fold on hashchange and when a link to the same screen is tapped", () => {
    nav.pathname = "/faith";
    window.history.replaceState(null, "", "/faith");
    document.body.appendChild(faithPracticesFold());
    render(<HashFoldOpener />);
    const fold = document.querySelector<HTMLDetailsElement>('[data-testid="faith-practices"]')!;

    window.history.replaceState(null, "", "/faith#practices");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(fold.open).toBe(true);

    fold.open = false;
    window.history.replaceState(null, "", "/faith");
    const link = document.createElement("a");
    link.href = "/faith#practices-title";
    link.textContent = "Choose practices";
    link.addEventListener("click", (e) => e.preventDefault());
    document.body.appendChild(link);
    link.click();
    expect(fold.open).toBe(true);
  });

  it("ignores a tapped link to a different screen (that is handled after the navigation)", () => {
    nav.pathname = "/faith";
    window.history.replaceState(null, "", "/faith");
    const wrap = faithPracticesFold();
    document.body.appendChild(wrap);
    render(<HashFoldOpener />);
    const link = document.createElement("a");
    link.href = "/nutrition#practices";
    link.addEventListener("click", (e) => e.preventDefault());
    document.body.appendChild(link);
    link.click();
    expect(document.querySelector<HTMLDetailsElement>('[data-testid="faith-practices"]')!.open).toBe(false);
  });
});
