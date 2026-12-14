import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiNotOpenText, LIVE_AI_NOT_OPEN } from "@/lib/ai/live-gate";

/**
 * Owner instruction (Phase 8, report 22): no AI screen offers Pro while its assistant is unavailable to members, for
 * any plan, and every one of them shows the same unavailable state (AiUnavailable, aiNotOpenText) with no question box.
 * "Unavailable" is the one shared rule memberAiAvailability (src/server/ai-release.ts): the AI kill switch off, live AI
 * not open to this member (the founder-only gate), or no AI provider configured. The older Bible study helper's
 * /faith/ask was retired (E-13b): it never has a question box, in any state. Available, each screen is unchanged:
 * Free members still get the Pro offer where they did. The pages are rendered with their data loading stubbed; the
 * switches are the real helper's inputs (flags, live-AI rule, provider key, demo).
 */
type Plan = "free" | "plus" | "pro";
const state = {
  plan: "free" as Plan,
  killSwitch: true,
  liveOpen: true,
  configured: true,
  demo: false,
  consented: true,
  memories: [] as unknown[],
  /** An earlier coach conversation the member owns (listed in their history). */
  conversation: null as null | { id: string; title: string; updated_at: string; memory_off: boolean },
  /** The `biblical_ai` flag (off, the Biblical AI pages are "not found"). */
  biblicalFlag: true,
  /** The member has conversations with the retired older Bible helper. */
  helperHistory: false,
};
const entitled = () => state.plan !== "free";
const usage = () =>
  entitled()
    ? { chatLimit: 200, chatUsed: 0, planLimit: 5, smartUsed: 0, smartLimit: 20, budgetUsedPct: 0 }
    : { chatLimit: 0, chatUsed: 0, planLimit: 0, smartUsed: 0, smartLimit: 0, budgetUsedPct: 0 };

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/coach",
  notFound: () => {
    throw new Error("not found");
  },
  redirect: vi.fn(),
}));
vi.mock("@/server/auth", () => ({
  requireOnboardedUser: async () => ({ user: { id: "u1" }, profile: { ai_data_consent_at: state.consented ? "2026-12-01T00:00:00Z" : null } }),
  getUserPlan: async () => state.plan,
  getProfile: async () => ({}),
}));
vi.mock("@/lib/supabase/server", () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: null, error: null });
    const rows = () =>
      table === "ai_conversations" && state.conversation
        ? [state.conversation]
        : table === "bible_ai_messages" && state.helperHistory
          ? [
              { thread_id: "t1", role: "assistant", content: "John 3:16 speaks of God's love.", citations: ["John 3:16"], created_at: "2026-11-20T10:00:01Z" },
              { thread_id: "t1", role: "user", content: "What does John 3:16 mean?", citations: [], created_at: "2026-11-20T10:00:00Z" },
            ]
          : [];
    q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve);
    return q;
  };
  return { getServerSupabase: async () => ({ from: chain }) };
});
vi.mock("@/server/native", () => ({ getNativePlatform: async () => null }));
// The switches memberAiAvailability reads: the provider key (isAiConfigured), the kill switch, the live-AI rule, the
// demo. The Biblical AI flag is on throughout (off, its pages are "not found").
vi.mock("@/server/env", () => ({ isAiConfigured: () => state.configured, isServiceRoleConfigured: () => true }));
vi.mock("@/lib/demo/mode", () => ({ demoModeOn: () => state.demo }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => state.demo }));
vi.mock("@/server/flags", () => ({
  COACH_FEEDBACK_FLAG: "coach_feedback",
  isFlagEnabled: async (key: string) => (key === "ai_coach" ? state.killSwitch : true),
  isFlagOn: async () => false,
}));
vi.mock("@/server/services/ai-live-testers", () => ({ liveAiAllowed: async () => state.liveOpen, answerSourceFor: async () => "live" }));
vi.mock("@/server/services/biblical-ai", () => ({
  biblicalAiFlagOn: async () => state.biblicalFlag,
  biblicalAiRemaining: async () => ({
    today: 5,
    month: 50,
    renewsOn: "1 January",
    limits: state.plan === "pro" ? { tier: "pro", depths: ["quick", "standard", "deep"], studyPlans: true } : { tier: "free", depths: ["quick", "standard"], studyPlans: false },
  }),
  citedPassage: () => null,
}));
vi.mock("@/server/services/ai-coach", () => ({
  AiError: class AiError extends Error {},
  getAiUsage: async () => usage(),
  getAiAllowance: async () => ({ chatLimit: usage().chatLimit, planLimit: usage().planLimit }),
}));
vi.mock("@/server/bible/text", () => ({ passageText: () => null, passageParts: () => null }));
vi.mock("@/server/coach/snapshot", () => ({ loadAthleteSnapshot: async () => ({}) }));
vi.mock("@/lib/coach/context", () => ({ suggestedQuestions: () => ["How did my last week of training go?"] }));
vi.mock("@/server/services/ai-budget", () => ({
  aiBudgetConfig: () => null,
  globalBudgetStatus: async () => ({ budgetMicros: 100, spentMicros: 0, reservedMicros: 0, day: { budgetMicros: 100, spentMicros: 0, reservedMicros: 0 } }),
}));
vi.mock("@/server/coach-follow-ups", () => ({ followUpsForMessages: () => [] }));
vi.mock("@/server/meal-photo", () => ({ mealPhotoReleased: async () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/crypto/memory-crypto", () => ({ openMemories: () => state.memories }));
vi.mock("@/server/actions/coach-memory", () => ({
  addCoachMemoryAction: vi.fn(),
  deleteCoachMemoryAction: vi.fn(),
  setCoachMemoryEnabledAction: vi.fn(),
  updateCoachMemoryAction: vi.fn(),
  deleteAllCoachMemoriesAction: vi.fn(),
}));
vi.mock("@/components/coach/coach-style-form", () => ({ CoachStyleForm: () => <div data-testid="coach-style" /> }));
vi.mock("@/components/coach/ai-consent-card", () => ({ AiConsentCard: () => <div data-testid="consent" /> }));
// The chat parts are stubbed: what matters here is which one the page chooses and what it hands them.
vi.mock("@/components/coach/coach-chat", () => ({
  CoachChat: (p: { disabledReason: string | null; enabled: boolean; readOnly?: boolean; offerPlans?: boolean }) => (
    <div data-testid="coach-chat" data-enabled={String(p.enabled)} data-read-only={String(Boolean(p.readOnly))} data-offer-plans={String(p.offerPlans ?? true)}>
      {p.disabledReason}
    </div>
  ),
}));
vi.mock("@/components/biblical-ai/biblical-ai-chat", () => ({ BiblicalAiChat: () => <textarea aria-label="Ask Biblical AI" data-testid="biblical-ai-chat" /> }));
vi.mock("@/components/biblical-ai/read-only-conversation", () => ({ ReadOnlyConversation: () => <div data-testid="read-only-conversation" /> }));
vi.mock("@/components/biblical-ai/study-plan-form", () => ({ StudyPlanForm: () => <form data-testid="study-plan-form" /> }));

const { default: CoachPage } = await import("@/app/(app)/coach/page");
const { default: AiUsagePage } = await import("@/app/(app)/coach/usage/page");
const { default: CoachMemoryPage } = await import("@/app/(app)/coach/memory/page");
const { default: AskPage } = await import("@/app/(app)/faith/ask/page");
const { default: BiblicalAiPage } = await import("@/app/(app)/faith/biblical-ai/page");
const { default: NewStudyPage } = await import("@/app/(app)/faith/biblical-ai/studies/new/page");

beforeEach(() => Object.assign(state, { plan: "free", killSwitch: true, liveOpen: true, configured: true, demo: false, consented: true, memories: [], conversation: null, biblicalFlag: true, helperHistory: false }));
afterEach(() => cleanup());

/** Each way an assistant is unavailable to members, from the shared rule's own inputs. */
const CLOSED: [string, () => void][] = [
  ["the AI kill switch off", () => (state.killSwitch = false)],
  ["live AI not open to the member", () => (state.liveOpen = false)],
  ["no AI provider configured", () => (state.configured = false)],
];
const PLANS: Plan[] = ["free", "plus", "pro"];

/** Nothing on the page offers Pro, a price or the plans. */
function expectNoProOffer(container: HTMLElement) {
  expect(container.querySelector('a[href="/profile/billing"]')).toBeNull();
  expect(container.textContent).not.toMatch(/Pro All Access|part of Pro|See plans|See Pro|\$\d|\/month|\/year/);
}

describe("/coach", () => {
  for (const [why, close] of CLOSED) {
    for (const plan of PLANS) {
      it(`${why}, ${plan}: the shared unavailable state and no Pro offer`, async () => {
        close();
        state.plan = plan;
        const { container } = render(await CoachPage({ searchParams: Promise.resolve({}) }));
        if (plan === "free") {
          expect(screen.getByTestId("coach-not-open")).toHaveTextContent(LIVE_AI_NOT_OPEN);
          expect(screen.queryByTestId("coach-chat")).not.toBeInTheDocument();
        } else {
          // A member whose plan includes the coach keeps their history; the box is disabled with the same message.
          const chat = screen.getByTestId("coach-chat");
          expect(chat).toHaveTextContent(LIVE_AI_NOT_OPEN);
          expect(chat).toHaveAttribute("data-enabled", "false");
        }
        expect(screen.queryByTestId("coach-upsell")).not.toBeInTheDocument();
        expectNoProOffer(container);
      });
    }
  }

  const earlier = { id: "0b0e7d2c-7c4a-4a35-9a8a-6c7e1b1d2a3f", title: "Squat form", updated_at: "2026-12-01T00:00:00Z", memory_off: false };
  for (const [why, close] of CLOSED) {
    it(`${why}, Free, an earlier chat open: read-only with the unavailable text and no link to the plans`, async () => {
      close();
      state.conversation = earlier;
      const { container } = render(await CoachPage({ searchParams: Promise.resolve({ c: earlier.id }) }));
      const chat = screen.getByTestId("coach-chat");
      expect(chat).toHaveTextContent(LIVE_AI_NOT_OPEN);
      expect(chat).toHaveAttribute("data-read-only", "true");
      expect(chat).toHaveAttribute("data-offer-plans", "false");
      expectNoProOffer(container);
    });
  }

  it("available, Free, an earlier chat open: read-only with the Pro line and the plans link, as before", async () => {
    state.conversation = earlier;
    render(await CoachPage({ searchParams: Promise.resolve({ c: earlier.id }) }));
    const chat = screen.getByTestId("coach-chat");
    expect(chat).toHaveTextContent("AI coaching is included with Pro All Access.");
    expect(chat).toHaveAttribute("data-offer-plans", "true");
  });

  it("available, Free: the Pro offer and its price as before", async () => {
    render(await CoachPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("coach-upsell")).toBeInTheDocument();
    expect(screen.getByTestId("coach-upsell-price")).toHaveTextContent(/\$24\.99\/month/);
    expect(screen.queryByText(LIVE_AI_NOT_OPEN)).not.toBeInTheDocument();
  });

  it("available, Pro: the working chat as before", async () => {
    state.plan = "pro";
    render(await CoachPage({ searchParams: Promise.resolve({}) }));
    const chat = screen.getByTestId("coach-chat");
    expect(chat).toHaveAttribute("data-enabled", "true");
    expect(chat).toBeEmptyDOMElement();
  });
});

describe("/coach/usage", () => {
  for (const [why, close] of CLOSED) {
    for (const plan of PLANS) {
      it(`${why}, ${plan}: the shared unavailable state and no Pro offer`, async () => {
        close();
        state.plan = plan;
        const { container } = render(await AiUsagePage());
        expect(screen.getByTestId("ai-not-open")).toHaveTextContent(LIVE_AI_NOT_OPEN);
        expect(screen.queryByText("See Pro All Access")).not.toBeInTheDocument();
        expect(container.querySelector('a[href="/profile/billing"]')).toBeNull();
      });
    }
  }

  it("available: Free gets the offer, Pro its allowance, as before", async () => {
    render(await AiUsagePage());
    expect(screen.getByText("See Pro All Access")).toBeInTheDocument();
    expect(screen.queryByTestId("ai-not-open")).not.toBeInTheDocument();
    cleanup();
    state.plan = "pro";
    render(await AiUsagePage());
    expect(screen.getByTestId("ai-requests-left")).toHaveTextContent("200");
    expect(screen.queryByTestId("ai-not-open")).not.toBeInTheDocument();
  });
});

describe("/coach/memory", () => {
  for (const [why, close] of CLOSED) {
    it(`${why}, Free: the shared unavailable state, saved memories still readable, no Pro offer`, async () => {
      close();
      const { container } = render(await CoachMemoryPage());
      expect(screen.getByTestId("coach-memory-not-open")).toHaveTextContent(LIVE_AI_NOT_OPEN);
      expect(screen.getByText("You can still read and delete anything saved earlier.")).toBeInTheDocument();
      expectNoProOffer(container);
    });
  }

  it("available, Free: the Pro offer as before", async () => {
    render(await CoachMemoryPage());
    expect(screen.getByRole("link", { name: "See plans" })).toHaveAttribute("href", "/profile/billing");
    expect(screen.queryByTestId("coach-memory-not-open")).not.toBeInTheDocument();
  });
});

describe("/faith/ask (the retired older Bible study helper: its history, read-only)", () => {
  const ways: [string, () => void][] = [["available", () => undefined], ...CLOSED, ["the demo", () => (state.demo = true)], ["Biblical AI's pages closed (its flag off)", () => (state.biblicalFlag = false)]];
  for (const [why, close] of ways) {
    for (const plan of PLANS) {
      it(`${why}, ${plan}: the history read-only, no question box and no Pro offer`, async () => {
        close();
        state.plan = plan;
        state.helperHistory = true;
        const { container } = render(await AskPage({ searchParams: Promise.resolve({}) }));
        expect(screen.getByTestId("bible-helper-history")).toHaveTextContent("John 3:16 speaks of God's love.");
        expect(container.querySelector("textarea, input[type=text], form")).toBeNull();
        expect(screen.queryByLabelText("Your question")).not.toBeInTheDocument();
        expectNoProOffer(container);
      });
    }
  }

  it("while Biblical AI's pages are closed: the shared unavailable state and no link to Biblical AI", async () => {
    state.biblicalFlag = false;
    state.liveOpen = false;
    state.helperHistory = true;
    const { container } = render(await AskPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("bible-helper-unavailable")).toHaveTextContent(aiNotOpenText("biblical"));
    expect(container.querySelector('a[href^="/faith/biblical-ai"]')).toBeNull();
  });
});

describe("/faith/biblical-ai", () => {
  for (const [why, close] of CLOSED) {
    for (const plan of ["free", "pro"] as Plan[]) {
      it(`${why}, ${plan}: the shared unavailable state, no question box, history still readable`, async () => {
        close();
        state.plan = plan;
        const { container } = render(await BiblicalAiPage({ searchParams: Promise.resolve({}) }));
        expect(screen.getByTestId("biblical-ai-unavailable")).toHaveTextContent(aiNotOpenText("biblical"));
        expect(screen.getByTestId("read-only-conversation")).toBeInTheDocument();
        expect(screen.queryByTestId("biblical-ai-chat")).not.toBeInTheDocument();
        expectNoProOffer(container);
      });
    }
  }

  it("available: the chat as before", async () => {
    render(await BiblicalAiPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("biblical-ai-chat")).toBeInTheDocument();
    expect(screen.queryByTestId("biblical-ai-unavailable")).not.toBeInTheDocument();
  });
});

describe("/faith/biblical-ai/studies/new", () => {
  for (const [why, close] of CLOSED) {
    for (const plan of ["free", "pro"] as Plan[]) {
      it(`${why}, ${plan}: the shared unavailable state, no form and no Pro offer`, async () => {
        close();
        state.plan = plan;
        const { container } = render(await NewStudyPage({ searchParams: Promise.resolve({}) }));
        expect(screen.getByTestId("biblical-ai-unavailable")).toHaveTextContent(aiNotOpenText("biblical"));
        expect(screen.queryByTestId("study-plan-pro")).not.toBeInTheDocument();
        expect(screen.queryByTestId("study-plan-form")).not.toBeInTheDocument();
        expectNoProOffer(container);
      });
    }
  }

  it("available: Free gets the Pro offer and Pro the form, as before", async () => {
    render(await NewStudyPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("study-plan-pro")).toBeInTheDocument();
    cleanup();
    state.plan = "pro";
    render(await NewStudyPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("study-plan-form")).toBeInTheDocument();
  });
});

describe("one message for every assistant", () => {
  it("is the coach's existing LIVE_AI_NOT_OPEN sentence, with each assistant's name", () => {
    expect(LIVE_AI_NOT_OPEN).toBe("The AI Coach isn't open to members yet. Everything else in the app works normally.");
    expect(aiNotOpenText("biblical")).toBe("Biblical AI isn't open to members yet. Everything else in the app works normally.");
  });
});

describe("a way to emergency and crisis numbers on every assistant screen, in every state", () => {
  /** Exactly one "Need help now?" link, to the static crisis page (src/app/help/crisis/page.tsx). */
  function expectOneHelpLink(container: HTMLElement) {
    const links = [...container.querySelectorAll('a[href="/help/crisis"]')];
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName("Need help now? Emergency and crisis numbers");
  }
  const earlier = { id: "0b0e7d2c-7c4a-4a35-9a8a-6c7e1b1d2a3f", title: "Squat form", updated_at: "2026-12-01T00:00:00Z", memory_off: false };
  const states: [string, () => void][] = [
    ["available, Free", () => undefined],
    ["available, Pro", () => (state.plan = "pro")],
    ["available, Pro, no AI data consent yet", () => Object.assign(state, { plan: "pro", consented: false })],
    ["available, Free, an earlier chat open", () => (state.conversation = earlier)],
    ...CLOSED.map(([why, close]): [string, () => void] => [`${why}, Free`, close]),
    ...CLOSED.map(([why, close]): [string, () => void] => [`${why}, Pro`, () => (close(), (state.plan = "pro"))]),
    ["the demo, Pro", () => Object.assign(state, { demo: true, plan: "pro" })],
  ];
  for (const [why, set] of states) {
    it(`/coach, ${why}`, async () => {
      set();
      const { container } = render(await CoachPage({ searchParams: Promise.resolve(state.conversation ? { c: state.conversation.id } : {}) }));
      expectOneHelpLink(container);
    });
    it(`/faith/biblical-ai, ${why}`, async () => {
      set();
      const { container } = render(await BiblicalAiPage({ searchParams: Promise.resolve({}) }));
      expectOneHelpLink(container);
    });
    it(`/faith/ask, ${why}`, async () => {
      set();
      state.helperHistory = true;
      const { container } = render(await AskPage({ searchParams: Promise.resolve({}) }));
      expectOneHelpLink(container);
    });
  }

  // The other screens that show the shared unavailable state carry the link inside it.
  for (const [why, close] of CLOSED) {
    it(`the unavailable state on /coach/usage, /coach/memory and a new study, ${why}`, async () => {
      close();
      for (const [page, id] of [
        [async () => AiUsagePage(), "ai-not-open"],
        [async () => CoachMemoryPage(), "coach-memory-not-open"],
        [async () => NewStudyPage({ searchParams: Promise.resolve({}) }), "biblical-ai-unavailable"],
      ] as const) {
        const { container } = render(await page());
        expect(screen.getByTestId(id).querySelector('a[href="/help/crisis"]')).not.toBeNull();
        expectOneHelpLink(container);
        cleanup();
      }
    });
  }
});
