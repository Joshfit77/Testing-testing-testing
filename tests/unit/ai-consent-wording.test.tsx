import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * One AI data-sharing permission (profiles.ai_data_consent_at) covers every AI feature: the AI Coach, Biblical AI and
 * the older Bible questions, AI meal plans, meal-photo and label checks, "Ask AI about this food" and the written
 * part of weekly reports. The card that asks for it, wherever it is shown, and the switch that turns it off must name
 * every one of them, so agreeing on one screen never turns on a feature the member was not told about.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/profile", () => ({
  deleteAccountAction: vi.fn(),
  updateProfileAction: vi.fn(),
  withdrawWellnessConsentAction: vi.fn(),
  setAiDataConsentAction: vi.fn(),
  setHealthAiShareAction: vi.fn(),
  setJournalAiShareAction: vi.fn(),
}));

const { AiConsentCard } = await import("@/components/coach/ai-consent-card");
const { AiConsentOffForm } = await import("@/components/profile/profile-forms");

describe("the AI data-sharing permission names every feature it covers", () => {
  afterEach(() => cleanup());

  it("the consent card's heading is about every AI feature, not only the coach", () => {
    render(<AiConsentCard />);
    expect(screen.getByRole("heading", { name: /your data and our AI features/ })).toBeInTheDocument();
  });

  it("the consent card names Biblical AI and what it sends, and every other feature on the same permission", () => {
    render(<AiConsentCard />);
    const text = document.body.textContent ?? "";
    for (const feature of [/AI Coach/, /Biblical AI/, /Bible questions/, /AI meal plans/, /meal-photo and label checks/, /Ask AI about this food/, /weekly reports/i]) {
      expect(text).toMatch(feature);
    }
    // Faith questions can reveal religious beliefs or health matters; the card says so where Biblical AI is listed.
    expect(screen.getByText(/For Biblical AI and Bible questions/)).toHaveTextContent(/religious beliefs or health/);
    // An answer the member reports is kept for review: said before anything is sent.
    expect(text).toMatch(/report an answer/);
  });

  it("the off switch says it turns off every AI feature's data sharing", () => {
    render(<AiConsentOffForm />);
    expect(screen.getByRole("button", { name: "Turn off AI data sharing (Coach, Biblical AI, meal plans, food photo and label checks)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Turn off AI Coach data sharing" })).not.toBeInTheDocument();
  });
});
