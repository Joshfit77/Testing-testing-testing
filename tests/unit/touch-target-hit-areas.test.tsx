import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * CROSSCUT-4: small controls keep their look but get a hit area of at least 44px, the same way the Button sm/icon-sm
 * sizes do (`after:absolute after:-inset-1` on a positioned button: 36px + 2 × 4px = 44px, 40px → 48px).
 */
vi.mock("@/server/actions/auth", () => ({
  signInAction: vi.fn(),
  signUpAction: vi.fn(),
  resendConfirmationAction: vi.fn(),
  requestPasswordResetAction: vi.fn(),
  updatePasswordAction: vi.fn(),
}));

const HIT_AREA = ["after:absolute", "after:-inset-1", "after:content-['']"];

/** The source of the first <button …> whose markup contains `anchor` (up to the end of its opening tag's contents). */
function buttonSource(file: string, anchor: string): string {
  const src = readFileSync(file, "utf8");
  const at = src.indexOf(anchor);
  expect(at, `${anchor} in ${file}`).toBeGreaterThan(-1);
  const start = src.lastIndexOf("<button", at);
  const ends = [src.indexOf("</button>", at), src.indexOf("/>", at)].filter((i) => i > -1);
  return src.slice(start, Math.min(...ends));
}

describe("44px hit areas on small controls", () => {
  it("the password show/hide toggle (36px, already absolutely positioned)", async () => {
    const { SignInForm } = await import("@/components/auth/auth-forms");
    render(<SignInForm />);
    const toggle = screen.getByRole("button", { name: "Show password" });
    expect(toggle).toHaveClass("absolute", "size-9", ...HIT_AREA);
  });

  it("the rest timer's pause/resume button (40px)", () => {
    const tag = buttonSource("src/components/workout/current-set-card.tsx", 'aria-label={paused ? "Resume rest" : "Pause rest"}');
    for (const c of ["relative", "size-10", ...HIT_AREA]) expect(tag).toContain(c);
  });

  it("the Bible highlight colour swatches (36px, 8px apart so the areas don't overlap)", () => {
    const tag = buttonSource("src/components/bible/chapter-reader.tsx", "aria-label={`Highlight ${c.label.toLowerCase()}`}");
    for (const c of ["relative", "size-9", ...HIT_AREA]) expect(tag).toContain(c);
    expect(readFileSync("src/components/bible/chapter-reader.tsx", "utf8")).toContain('className="mb-2 flex items-center gap-2" role="group" aria-label="Highlight colour"');
  });

  it("the body-scan pose switch (36px tall, wider than 44px): taller only, so neighbours don't steal taps", () => {
    const tag = buttonSource("src/components/body-scan/scan-dashboard.tsx", 'role="radio" aria-checked={pose === p}');
    for (const c of ['type="button"', "relative", "h-9", "after:absolute", "after:-inset-y-1", "after:inset-x-0", "after:content-['']"]) expect(tag).toContain(c);
  });
});
