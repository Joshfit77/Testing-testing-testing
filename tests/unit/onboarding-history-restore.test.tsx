import { act, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { readOnboardingDraft } from "@/lib/domain/onboarding";

vi.mock("@/server/actions/onboarding", () => ({ saveOnboardingDraftAction: vi.fn(async () => ({ ok: true })), completeOnboardingAction: vi.fn() }));
vi.mock("@/components/shell/app-shell", () => ({ applyDisplayPrefs: vi.fn() }));

const { OnboardingQuestionnaire } = await import("@/components/onboarding/onboarding-questionnaire");

/**
 * After a reload, the step the questionnaire shows and the step its browser-history entry names must be the same one.
 * The tab's own copy (session storage) can be a step ahead of the account's copy, because the account's copy is saved
 * in the background when the member moves on; a reload before that save lands used to rewrite the current history
 * entry to the account's older step, so Forward after Back showed the earlier step again (CI run 49015335264,
 * onboarding-plan.spec.ts, Phase 8).
 */
const USER = "11111111-1111-4111-8111-111111111111";
const KEY = "ngf.onboarding.progress.v2";
const VERSE = { reference: "Psalm 23:1", text: "The LORD is my shepherd; I shall not want.", translation: "BSB" };

function show(savedStep: number) {
  render(
    <OnboardingQuestionnaire
      userId={USER}
      initialName="Resume Member"
      savedDraft={readOnboardingDraft({ step: savedStep })}
      welcomeVerse={VERSE}
      faithVerse={VERSE}
      biblicalAi={false}
    />,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/onboarding?step=experience");
});

describe("the onboarding questionnaire after a reload", () => {
  it("names the step it shows in the history entry when the tab's copy is ahead of the account's copy", () => {
    window.sessionStorage.setItem(KEY, JSON.stringify({ owner: USER, step: 3, answers: { name: "Resume Member" } }));
    show(2);
    expect(screen.getByTestId("onboarding-step")).toHaveTextContent("Step 3 of 8");
    expect(window.location.search).toBe("?step=experience");
  });

  it("Back then Forward returns to the step the member was on", async () => {
    window.history.replaceState(null, "", "/onboarding?step=goals");
    window.history.pushState(null, "", "/onboarding?step=experience");
    window.sessionStorage.setItem(KEY, JSON.stringify({ owner: USER, step: 3, answers: { name: "Resume Member" } }));
    show(2);
    const pop = () => new Promise<void>((resolve) => window.addEventListener("popstate", () => resolve(), { once: true }));
    let popped = pop();
    await act(async () => {
      window.history.back();
      await popped;
    });
    expect(screen.getByTestId("onboarding-step")).toHaveTextContent("Step 2 of 8");
    popped = pop();
    await act(async () => {
      window.history.forward();
      await popped;
    });
    expect(screen.getByTestId("onboarding-step")).toHaveTextContent("Step 3 of 8");
  });

  it("follows the account's copy when the tab has none", () => {
    show(2);
    expect(screen.getByTestId("onboarding-step")).toHaveTextContent("Step 2 of 8");
    expect(window.location.search).toBe("?step=goals");
  });

  it("names the tab's step when the account's copy is the one ahead", () => {
    window.sessionStorage.setItem(KEY, JSON.stringify({ owner: USER, step: 3, answers: { name: "Resume Member" } }));
    show(5);
    expect(screen.getByTestId("onboarding-step")).toHaveTextContent("Step 3 of 8");
    expect(window.location.search).toBe("?step=experience");
  });

  it.each([-1, 9, 2.5, "3"])("ignores a tab step that is not a real step (%s) and keeps to the account's step", (bad) => {
    window.sessionStorage.setItem(KEY, JSON.stringify({ owner: USER, step: bad, answers: { name: "Resume Member" } }));
    show(2);
    expect(screen.getByTestId("onboarding-step")).toHaveTextContent("Step 2 of 8");
    expect(window.location.search).toBe("?step=goals");
  });

  it("throws away a copy that belongs to another account and keeps to the account's step", () => {
    window.sessionStorage.setItem(KEY, JSON.stringify({ owner: "00000000-0000-0000-0000-000000000000", step: 5, answers: {} }));
    show(2);
    expect(screen.getByTestId("onboarding-step")).toHaveTextContent("Step 2 of 8");
    expect(window.location.search).toBe("?step=goals");
  });
});
