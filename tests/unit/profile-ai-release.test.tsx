import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AI_OFF, AI_PROMISE, type AiRelease } from "@/lib/domain/membership";

/*
 * Report 16, E-13a (AIOFF-R2-2) and App Store AS-2: the You tab names the AI Coach only while it is released to the
 * member. While it is not: no "AI Coach memory" row, the prayer journal row says "Private to you", and the "AI Coach data
 * sharing" block, now "AI data sharing" (with its link to /coach) is left out, except for a member whose sharing is still on, who keeps the
 * status and the controls to turn it off. Released, everything is as before. The page itself is rendered; its data
 * loading and interactive children are stubbed.
 */

let release: AiRelease = AI_OFF;
let aiConsentAt: string | null = null;
let healthShareAt: string | null = null;
let journalShareAt: string | null = null;
vi.mock("@/server/ai-release", () => ({ memberAiRelease: async () => release }));
vi.mock("@/server/flags", async (original) => ({ ...(await original<typeof import("@/server/flags")>()), isFlagOn: async () => false }));
vi.mock("@/server/auth", () => ({
  requireOnboardedUser: async () => ({
    user: { id: "u1", email: "member@example.com" },
    profile: { display_name: "M", unit_system: "metric", height_cm: 180, timezone: "UTC", text_size: "default", reduce_motion: false, wellness_consent_at: null, ai_data_consent_at: aiConsentAt, health_ai_share_consent_at: healthShareAt, journal_ai_consent_at: journalShareAt },
  }),
  getUserPlan: async () => "free",
}));
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { source: "default" } }) }) }) }) }),
}));
vi.mock("@/server/services/dashboard", () => ({ getDashboardData: async () => null }));
vi.mock("@/server/actions/auth", () => ({ signOutAction: vi.fn() }));
vi.mock("@/components/shell/main-header", () => ({ MainHeader: () => null }));
vi.mock("@/components/profile/display-settings", () => ({ DisplaySettings: () => null }));
vi.mock("@/components/shell/sign-out-form", () => ({ SignOutForm: ({ children }: { children: React.ReactNode }) => <form>{children}</form> }));
vi.mock("@/components/profile/profile-forms", () => ({
  ProfileForm: () => null,
  DeleteAccountForm: () => null,
  WithdrawConsentForm: () => null,
  AiConsentOffForm: () => <button type="button">Turn off AI data sharing (Coach, Biblical AI, meal plans, food photo and label checks)</button>,
  HealthAiShareForm: ({ on }: { on: boolean }) => <div data-testid="health-ai-share" data-on={String(on)} />,
  JournalAiShareForm: ({ on }: { on: boolean }) => <div data-testid="journal-ai-share" data-on={String(on)} />,
}));

const { default: ProfilePage } = await import("@/app/(app)/profile/page");

async function renderWith(r: AiRelease, consent: string | null, share: { health?: string | null; journal?: string | null } = {}) {
  release = r;
  aiConsentAt = consent;
  healthShareAt = share.health ?? null;
  journalShareAt = share.journal ?? null;
  render(await ProfilePage());
}

describe("You tab and the AI release", () => {
  afterEach(() => cleanup());

  it("with AI off and sharing off, nothing on the tab names or links to the AI Coach", async () => {
    await renderWith(AI_OFF, null);
    const permissions = within(screen.getByTestId("privacy-permissions"));
    expect(permissions.queryByText("AI Coach memory")).not.toBeInTheDocument();
    expect(permissions.getByRole("link", { name: /Prayer journal/ })).toHaveTextContent("Private to you");
    expect(permissions.getByRole("link", { name: /Prayer journal/ })).not.toHaveTextContent(/coach/i);
    expect(screen.queryByText("AI data sharing")).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="/coach"]')).toBeNull();
    // The other privacy rows are all still there.
    for (const name of [/Apple Health & sleep/, /Location \(GPS\)/, /Progress photos/, /Body Scan photos/, /Export or delete my data/]) {
      expect(permissions.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(AI_PROMISE.test(screen.getByTestId("privacy-permissions").textContent ?? "")).toBe(false);
  });

  it("with AI off but sharing still on, the status and the way to turn it off stay (a disclosure, not a promise)", async () => {
    await renderWith(AI_OFF, "2026-11-01T00:00:00Z");
    expect(screen.getByText("AI data sharing")).toBeInTheDocument();
    expect(screen.getByText(/^On since /)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn off AI data sharing (Coach, Biblical AI, meal plans, food photo and label checks)" })).toBeInTheDocument();
    expect(screen.queryByText("AI Coach memory")).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="/coach"]')).toBeNull();
    // Both per-source shares are off, so neither control is shown: nothing offers to turn AI sharing on.
    expect(screen.queryByTestId("health-ai-share")).not.toBeInTheDocument();
    expect(screen.queryByTestId("journal-ai-share")).not.toBeInTheDocument();
  });

  it("with AI off, a share control is shown only in its turn-off state (review R3-1)", async () => {
    await renderWith(AI_OFF, "2026-11-01T00:00:00Z", { health: "2026-11-02T00:00:00Z" });
    expect(screen.getByTestId("health-ai-share")).toHaveAttribute("data-on", "true");
    expect(screen.queryByTestId("journal-ai-share")).not.toBeInTheDocument();
    cleanup();
    await renderWith(AI_OFF, "2026-11-01T00:00:00Z", { journal: "2026-11-02T00:00:00Z" });
    expect(screen.getByTestId("journal-ai-share")).toHaveAttribute("data-on", "true");
    expect(screen.queryByTestId("health-ai-share")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn off AI data sharing (Coach, Biblical AI, meal plans, food photo and label checks)" })).toBeInTheDocument();
  });

  it("with the AI Coach released and sharing on, both share controls are shown as before, on or off", async () => {
    await renderWith({ coach: true, biblical: false }, "2026-11-01T00:00:00Z");
    expect(screen.getByTestId("health-ai-share")).toHaveAttribute("data-on", "false");
    expect(screen.getByTestId("journal-ai-share")).toHaveAttribute("data-on", "false");
    expect(screen.getByRole("button", { name: "Turn off AI data sharing (Coach, Biblical AI, meal plans, food photo and label checks)" })).toBeInTheDocument();
  });

  it("with the AI Coach released, the original rows, status and link are back", async () => {
    await renderWith({ coach: true, biblical: false }, null);
    const permissions = within(screen.getByTestId("privacy-permissions"));
    expect(permissions.getByRole("link", { name: /AI Coach memory/ })).toHaveAttribute("href", "/coach/memory");
    expect(permissions.getByRole("link", { name: /Prayer journal/ })).toHaveTextContent("Private; shared with the coach only per entry");
    expect(screen.getByText("AI data sharing")).toBeInTheDocument();
    expect(screen.getByText("Off. Nothing is sent to the AI provider. Each AI feature (the AI Coach, Biblical AI, meal plans, food photo and label checks) asks before it sends anything.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review what's shared on the AI Coach screen" })).toHaveAttribute("href", "/coach");
  });
});
