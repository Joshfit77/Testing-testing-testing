import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MembershipPlans } from "@/components/profile/membership-plans";
import {
  MAIN_TABS,
  isSidebarTabActive,
  isActive,
  visibleSecondary,
} from "@/components/shell/nav-config";
import {
  biblicalAiShown,
  bodyDetailsNote,
  sexAiNote,
} from "@/components/onboarding/ai-copy";
import {
  AI_OFF,
  AI_PROMISE,
  aiReleaseFrom,
  comparisonPromisesAi,
  membershipComparison,
  planHighlights,
  type AiRelease,
} from "@/lib/domain/membership";
import { getPlans, PLAN_ORDER } from "@/lib/domain/plans";

/*
 * Report 16, E-13a / NEW-NAV / E-13b: while both AI assistants are switched off for members, nothing a member sees may
 * promise or link to them. The membership rows, plan highlights, onboarding wording and navigation follow AiRelease,
 * which the server works out from the same switches every AI request checks (the `ai_coach` kill switch and the
 * live-AI rule; Biblical AI also its `biblical_ai` flag). Switched on, the original wording comes back unchanged.
 */

const ON: AiRelease = { coach: true, biblical: true };
const ROOT = process.cwd();
const source = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

describe("the release decision", () => {
  it("is on only when the kill switch and the live-AI rule both allow it; Biblical AI also needs its own flag", () => {
    for (const killSwitch of [false, true])
      for (const liveOpen of [false, true])
        for (const biblicalFlag of [false, true]) {
          const r = aiReleaseFrom({ killSwitch, liveOpen, biblicalFlag });
          expect(r.coach, JSON.stringify({ killSwitch, liveOpen })).toBe(
            killSwitch && liveOpen
          );
          expect(
            r.biblical,
            JSON.stringify({ killSwitch, liveOpen, biblicalFlag })
          ).toBe(killSwitch && liveOpen && biblicalFlag);
        }
    expect(AI_OFF).toEqual({ coach: false, biblical: false });
    expect(Object.isFrozen(AI_OFF)).toBe(true);
  });

  it("the promise pattern sees AI wording and not ordinary wording", () => {
    for (const text of [
      "AI Coach",
      "AI personal coaching",
      "AI fitness coach",
      "the AI Bible study helper",
      "Narrow Gate Biblical AI",
      "a study assistant",
    ])
      expect(text).toMatch(AI_PROMISE);
    for (const text of [
      "Every Fitness, Food & Faith badge",
      "A weekly progress report every Sunday",
      "Advanced sleep & recovery insights",
      "Body Scan",
      "Maintain",
    ])
      expect(text).not.toMatch(AI_PROMISE);
  });
});

describe("membership comparison", () => {
  const labels = (ai?: AiRelease) =>
    membershipComparison({}, ai).flatMap((s) => [
      s.title,
      ...s.rows.map((r) => r.label),
    ]);

  it("with AI off (also the default) no section or row promises AI, and nothing else is lost", () => {
    for (const ai of [undefined, AI_OFF, { coach: false, biblical: true }]) {
      expect(
        labels(ai).filter((l) => AI_PROMISE.test(l)),
        JSON.stringify(ai)
      ).toEqual([]);
      expect(comparisonPromisesAi(membershipComparison({}, ai))).toBe(false);
    }
    const on = membershipComparison({}, ON);
    const off = membershipComparison({}, AI_OFF);
    const offLabels = new Set(off.flatMap((s) => s.rows.map((r) => r.label)));
    // Every row that does not describe AI is still there, unchanged.
    for (const row of on.flatMap((s) => s.rows))
      if (!AI_PROMISE.test(row.label))
        expect(offLabels.has(row.label), row.label).toBe(true);
    expect(off.map((s) => s.title)).not.toContain("AI personal coaching");
    expect(
      off
        .find((s) => s.title === "Faith & Discipline")
        ?.rows.map((r) => r.feature)
    ).not.toContain("ai_bible_study");
    for (const s of off) expect(s.rows.length, s.title).toBeGreaterThan(0);
  });

  it("with AI on it carries the original AI rows: the coach allowance, AI programs and the Bible study helper", () => {
    const on = membershipComparison({}, ON);
    expect(on[0]?.title).toBe("AI personal coaching");
    expect(on[0]?.rows.find((r) => r.label === "AI fitness coach")?.pro).toBe(
      `${getPlans().pro.aiMonthlyLimit} requests / month`
    );
    expect(
      on.flatMap((s) => s.rows).find((r) => r.feature === "ai_bible_study")
        ?.label
    ).toBe(
      "AI Bible study helper (answers from Scripture, every passage shown)"
    );
    expect(comparisonPromisesAi(on)).toBe(true);
    expect(
      labels(ON).filter((l) => AI_PROMISE.test(l)).length
    ).toBeGreaterThanOrEqual(5);
  });
});

describe("plan highlights", () => {
  it("with AI off no plan's highlights promise AI; the Free Bible line keeps everything but the AI aside", () => {
    for (const plan of PLAN_ORDER)
      expect(
        planHighlights(getPlans()[plan].highlights, AI_OFF).filter((h) =>
          AI_PROMISE.test(h)
        ),
        plan
      ).toEqual([]);
    expect(planHighlights(getPlans().free.highlights, AI_OFF)).toContain(
      "Bible reading, prayer journal, devotionals and reading journeys"
    );
    expect(planHighlights(getPlans().pro.highlights, AI_OFF)).toContain(
      "A weekly progress report every Sunday"
    );
  });

  it("with AI on they are exactly the plan's own highlights", () => {
    for (const plan of PLAN_ORDER)
      expect(planHighlights(getPlans()[plan].highlights, ON), plan).toEqual(
        getPlans()[plan].highlights
      );
    expect(
      getPlans().pro.highlights.some((h) => /^AI personal coaching/.test(h))
    ).toBe(true);
  });
});

describe("the membership plan cards", () => {
  const prices = {
    month: "$24.99",
    year: "$149.99",
    yearPerMonth: "$12.50",
    savingsPercent: 49,
    yearSaving: "$149.89",
  };
  const cards = (ai: AiRelease) =>
    render(
      createElement(MembershipPlans, {
        currentPlan: "free",
        interval: "month",
        onIntervalChange: () => {},
        prices,
        comparison: membershipComparison({}, ai),
        proAction: null,
      })
    );

  it("with AI off neither card nor the comparison table names AI", () => {
    cards(AI_OFF);
    expect(screen.getByTestId("plan-pro").textContent).not.toMatch(AI_PROMISE);
    expect(screen.getByTestId("plan-free").textContent).not.toMatch(AI_PROMISE);
    expect(screen.getByTestId("plan-comparison").textContent).not.toMatch(
      AI_PROMISE
    );
    // The rest of Pro is still described.
    expect(
      within(screen.getByTestId("plan-pro")).getByText("Live GPS tracking")
    ).toBeInTheDocument();
  });

  it("with AI on the original AI lines are back", () => {
    cards(ON);
    expect(
      within(screen.getByTestId("plan-pro")).getByText("AI personal coaching")
    ).toBeInTheDocument();
    expect(screen.getByTestId("plan-free")).toHaveTextContent(
      "(the AI Bible study helper is part of Pro)"
    );
    expect(screen.getByTestId("plan-comparison")).toHaveTextContent(
      "AI fitness coach"
    );
  });
});

describe("navigation", () => {
  it("with the AI Coach off the sidebar has no AI Coach link (also when nobody says), and /coach lights the You tab", () => {
    for (const secondary of [
      visibleSecondary({ isAdmin: false }),
      visibleSecondary({ isAdmin: true, aiCoach: false }),
    ]) {
      expect(secondary.map((s) => s.href)).not.toContain("/coach");
      expect(secondary.filter((s) => AI_PROMISE.test(s.label))).toEqual([]);
      const lit = [
        ...MAIN_TABS.filter((t) =>
          isSidebarTabActive("/coach", t, secondary)
        ).map((t) => t.label),
        ...secondary
          .filter((s) => isActive("/coach", s.href))
          .map((s) => s.label),
      ];
      expect(lit).toEqual(["You"]);
    }
    // The five tabs never name AI.
    expect(MAIN_TABS.filter((t) => AI_PROMISE.test(t.label))).toEqual([]);
  });

  it("with the AI Coach on the link is back, in its original place", () => {
    expect(
      visibleSecondary({ isAdmin: false, aiCoach: true }).map((s) => s.label)
    ).toEqual(["AI Coach", "Run", "My Progress"]);
    expect(
      visibleSecondary({ isAdmin: true, aiCoach: true }).map((s) => s.label)
    ).toEqual(["AI Coach", "Run", "My Progress", "Admin"]);
  });
});

describe("onboarding and profile wording", () => {
  it("with the AI Coach off it says nothing about AI", () => {
    expect(bodyDetailsNote(false)).toBe("Your age confirms you're an adult.");
    expect(bodyDetailsNote(false)).not.toMatch(AI_PROMISE);
    expect(sexAiNote(false)).toBe("");
  });

  it("with the AI Coach on it is the original wording", () => {
    expect(bodyDetailsNote(true)).toBe(
      "Your age confirms you're an adult. If you later turn on the AI Coach, your age, sex, height and weight are sent to its AI provider to personalise answers; nothing is sent before you agree."
    );
    expect(sexAiNote(true)).toBe(
      " If you turn on the AI Coach, your age, sex, height and weight are sent to its AI provider to personalise answers."
    );
  });

  it("the Faith step lists Biblical AI only when its flag is on and the AI Coach is released (AiRelease.biblical)", () => {
    for (const flag of [false, true])
      for (const coach of [false, true]) {
        expect(
          biblicalAiShown(flag, coach),
          JSON.stringify({ flag, coach })
        ).toBe(flag && coach);
        expect(biblicalAiShown(flag, coach)).toBe(
          aiReleaseFrom({
            killSwitch: coach,
            liveOpen: coach,
            biblicalFlag: flag,
          }).biblical
        );
      }
  });

  it("the questionnaire and the profile editor take the wording from there, never written in themselves", () => {
    const questionnaire = source(
      "src/components/onboarding/onboarding-questionnaire.tsx"
    );
    expect(questionnaire).toContain("{bodyDetailsNote(aiCoach)}");
    expect(questionnaire).not.toContain("If you later turn on the AI Coach");
    // The Biblical AI item is shown only when its flag is on AND the AI Coach is released to the member.
    expect(questionnaire).toMatch(
      /\.\.\.\(biblicalAiShown\(biblicalAi, aiCoach\) \? \[\{ icon: MessageCircleQuestion, title: "Narrow Gate Biblical AI"/
    );
    expect(
      questionnaire.match(/title: "Narrow Gate Biblical AI"/g)?.length
    ).toBe(1);
    const wizard = source("src/components/onboarding/onboarding-wizard.tsx");
    expect(wizard).toContain("{sexAiNote(aiCoach)}");
    expect(wizard).not.toContain("If you turn on the AI Coach");
  });
});

describe("screens that read the switches", () => {
  it("the Faith screen offers no way to ask the retired older helper; a member who used it keeps a link to their history", () => {
    const faith = source("src/app/(app)/faith/page.tsx");
    expect(faith.match(/"\/faith\/ask"/g)?.length).toBe(1);
    // E-13b: the older helper answers nothing. Its address is linked only as the member's own read-only history, and
    // only when they have some (never by AI availability, and never as "Ask").
    expect(faith).toMatch(/helperHistory\.data \? \{ href: "\/faith\/ask", label: "Bible helper history"/);
    expect(faith).not.toMatch(/bibleHelper/);
    // The availability comes from the shared, fail-closed helper (tests/unit/ai-release.test.ts), never a local copy.
    expect(faith).toContain("memberAiAvailability(user.id),");
    expect(faith).not.toContain("memberAiRelease(");
    expect(faith).not.toMatch(
      /aiReleaseFrom\(|isFlagEnabled\(|liveAiAllowed\(|biblicalAiFlagOn\(/
    );
  });

  it("the Faith screen's Biblical AI card, its last study and the Saved studies tile follow the full release, not the flag alone", () => {
    const faith = source("src/app/(app)/faith/page.tsx");
    expect(faith).toMatch(
      /\{aiRelease\.biblical && \(\s*<section aria-labelledby="biblical-ai-title"/
    );
    expect(faith).toContain(
      "const lastStudy = aiRelease.biblical ? (lastConversation.data?.id as string | undefined) : undefined;"
    );
    expect(faith).toMatch(
      /aiRelease\.biblical\s*\?\s*\{ href: "\/faith\/biblical-ai\/saved"/
    );
    // No Biblical AI link is decided by the flag alone any more.
    expect(faith).not.toMatch(/\{biblicalAi &&|\bbiblicalAi\s*\?/);
    expect(faith.match(/"\/faith\/biblical-ai/g)?.length).toBe(2);
  });

  it("the membership screen builds its rows and highlights from the member's release", () => {
    const billing = source("src/app/(app)/profile/billing/page.tsx");
    expect(billing).toContain(
      "membershipComparison({ mealPhotoReleased: await mealPhotoReleased() }, aiRelease)"
    );
    expect(billing).toContain(
      "planHighlights(plans.pro.highlights, aiRelease)"
    );
    expect(billing).toContain(
      '{aiRelease.coach && " The AI Bible study helper is part of Pro."}'
    );
    expect(billing).toContain(
      "const aiRelease = await memberAiAvailability(user.id);"
    );
    expect(billing).not.toMatch(
      /aiReleaseFrom\(|isFlagEnabled\(|liveAiAllowed\(|biblicalAiFlagOn\(/
    );
  });

  it("the public landing page names AI only once it is released to the public", () => {
    const landing = source("src/app/page.tsx");
    expect(landing).toContain("planHighlights(p.highlights, ai)");
    expect(landing).toContain(
      "const features = ai.coach ? FEATURES : FEATURES.filter((f) => !AI_PROMISE.test(f.title));"
    );
    expect(landing).toMatch(
      /liveAiDecision\(\{[^}]*tester: false \}\) !== "closed"/
    );
  });
  it("the callers pass the member's release to the sidebar, the questionnaire and the profile editor", () => {
    const layout = source("src/app/(app)/layout.tsx");
    expect(layout).toMatch(/aiCoach=\{aiRelease\.coach\}/);
    // B-2 (review): the shell's coach entry points follow the coach's availability, not the release alone.
    expect(layout).toContain("memberAiAvailability(user.id)");
    expect(layout).not.toContain("memberAiRelease(");
    expect(source("src/components/shell/app-shell.tsx")).toContain(
      "visibleSecondary({ isAdmin, aiCoach })"
    );
    const onboarding = source("src/app/onboarding/page.tsx");
    expect(onboarding).toMatch(/aiCoach=\{aiRelease\.coach\}/);
    expect(onboarding).toMatch(/biblicalAi=\{aiRelease\.biblical\}/);
    expect(source("src/app/(app)/profile/preferences/page.tsx")).toMatch(
      /aiCoach=\{aiRelease\.coach\}/
    );
  });

  it("every screen reads the release through one helper that fails closed on each switch", () => {
    const helper = source("src/server/ai-release.ts");
    expect(helper).toMatch(/^import "server-only";/);
    expect(helper).toContain('isFlagEnabled("ai_coach").catch(() => false)');
    expect(helper).toContain("liveAiAllowed(userId).catch(() => false)");
    expect(helper).toContain("biblicalAiFlagOn().catch(() => false)");
    expect(helper).toContain(
      "return aiReleaseFrom({ killSwitch, liveOpen, biblicalFlag, founderTest });"
    );
    // Founder live testing is asked only once the switch is on and nothing else opens AI, and any error means closed.
    expect(helper).toContain("const founderTest = killSwitch && !liveOpen ? await founderOpen(userId) : false;");
    expect(helper).toMatch(/return route\.kind === "founder";\s*\} catch \{\s*return false;/);
    // The shell hands the coach release to its client parts (header pill, training review, food sheet); off by default.
    const shell = source("src/components/shell/app-shell.tsx");
    expect(shell).toContain("aiCoach = false,");
    expect(shell).toMatch(
      /useMemo\(\(\) => \(\{ userId, displayName, plan, today, aiCoach \}\), \[userId, displayName, plan, today, aiCoach\]\)/
    );
    expect(source("src/components/shell/shell-context.tsx")).toContain(
      'today: "", aiCoach: false });'
    );
  });

  it("the header pill, Home's quick link and the You tab's AI rows appear only while the coach is released", () => {
    const header = source("src/components/shell/main-header.tsx");
    expect(header).toMatch(
      /compact\?: boolean \}\) \{\s*const \{ aiCoach \} = useShellUser\(\);\s*if \(!aiCoach\) return null;/
    );
    const home = source("src/app/(app)/home/page.tsx");
    expect(home).toContain(
      '...(aiRelease.coach ? [{ href: "/coach", icon: Bot, label: "AI Coach", tone: undefined }] : []),'
    );
    expect(home.match(/href: "\/coach"/g)?.length).toBe(1);
    // B-2 (review): the coach's availability (released AND an AI provider), the rule /coach itself uses.
    expect(home).toContain("memberAiAvailability(user.id)");
    expect(home).not.toContain("memberAiRelease(");
    const profile = source("src/app/(app)/profile/page.tsx");
    expect(profile).toContain(
      '...(ai.coach ? [{ href: "/coach/memory", icon: Brain, title: "AI Coach memory"'
    );
    expect(profile).toContain(
      'body: ai.coach ? "Private; shared with the coach only per entry" : "Private to you" }'
    );
    expect(profile).toContain(
      "{(aiRelease.coach || Boolean(profile.ai_data_consent_at)) && ("
    );
    expect(profile).toContain("memberAiRelease(user.id)");
  });

  it("Search, the journal, food and training screens offer AI entry points only while the coach is released", () => {
    const search = source("src/app/(app)/search/page.tsx");
    expect(search).toContain("searchDestinations(aiRelease)");
    expect(search).not.toMatch(/"\/coach"|"\/faith\/ask"/);
    const entry = source("src/app/(app)/faith/journal/[id]/page.tsx");
    expect(entry).toContain(
      "{canShare && (aiRelease.coach || e.share_with_coach) ? ("
    );
    expect(entry).toContain("aiCoach={aiRelease.coach}");
    expect(entry).toContain("{aiRelease.biblical && (");
    expect(entry).not.toContain("biblicalAiFlagOn");
    // The "sharing is off" status stays (a disclosure; the browser suite expects it).
    expect(entry).toContain('data-testid="journal-share-off"');
    const list = source("src/app/(app)/faith/journal/page.tsx");
    expect(list).toContain(
      '{aiRelease.coach ? "Private to you. Shared with the AI coach only when you tick it on an entry." : "Private to you."}'
    );
    expect(list).toContain(
      'JOURNAL_FILTERS.filter((f) => f !== "shared" || aiRelease.coach || filter === "shared")'
    );
    expect(source("src/app/(app)/faith/journal/new/page.tsx")).toContain(
      "aiCoach={aiRelease.coach}"
    );
    const forms = source("src/components/faith/faith-forms.tsx");
    expect(forms).toContain(
      "{canShare && (aiCoach || Boolean(entry?.share_with_coach)) ? ("
    );
    expect(forms).toContain('data-testid="journal-share-off"');
    const planner = source("src/app/(app)/nutrition/planner/page.tsx");
    expect(planner).toContain("{targets && aiRelease.coach && (");
    // B-2 (review): the AI meal-plan card and its "Pro adds AI-arranged plans" offer follow the coach's availability.
    expect(planner).toContain("const aiRelease = await memberAiAvailability(user.id);");
    expect(planner).not.toContain("memberAiRelease(");
    const product = source("src/app/(app)/nutrition/product/[code]/page.tsx");
    expect(product).toContain(
      "const ai = aiRelease.coach && (await getAiAllowance(user.id, plan)).chatLimit > 0;"
    );
    expect(product).toMatch(
      /\{aiRelease\.coach && \(\s*<Card>\s*<CardHeader>\s*<CardTitle className="text-base">Ask AI about this food/
    );
    expect(source("src/app/(app)/nutrition/scanner/page.tsx")).toContain(
      '{aiRelease.coach ? "With Pro: how a serving fits your own targets, and Ask AI about this food." : "With Pro: how a serving fits your own targets."}'
    );
    expect(source("src/components/nutrition/whats-in-it.tsx")).toContain(
      '{aiCoach ? "Alternatives, comparison and Ask AI" : "Alternatives and comparison"}'
    );
    expect(source("src/app/(app)/nutrition/label/page.tsx")).toContain(
      'if (!aiRelease.coach) photo = { available: false, reason: "" };'
    );
    expect(source("src/components/nutrition/label-check.tsx")).toMatch(
      /\) : photo\.reason \? \(/
    );
    const review = source("src/components/train/training-review.tsx");
    expect(review).toContain("const { aiCoach } = useShellUser();");
    expect(review).toMatch(
      /\{aiCoach && \(\s*<Button size="sm" variant="ghost" asChild>\s*<Link href=\{`\/coach\?q=/
    );
  });

  it("Biblical AI links on My Plan and in the Bible reader follow the full Biblical AI release, not the flag alone", () => {
    const plan = source("src/app/(app)/plan/page.tsx");
    expect(plan).toContain(
      '...(aiRelease.biblical ? [{ href: "/faith/biblical-ai"'
    );
    expect(plan).not.toContain("biblicalAiFlagOn");
    const chapter = source(
      "src/app/(app)/faith/bible/[book]/[chapter]/page.tsx"
    );
    expect(chapter).toContain("studyActions={aiRelease.biblical}");
    expect(chapter).toContain(
      'const peek = aiRelease.biblical && sp.from === "ai";'
    );
    expect(chapter).not.toContain("biblicalAiFlagOn");
  });

  it("the site description is neutral and the home-screen shortcut to the coach waits for the public release", async () => {
    const layout = source("src/app/layout.tsx");
    const description = layout.match(/description: "([^"]*)"/)?.[1] ?? "";
    expect(description).toBe(
      "Rooted in faith. Built for strength. Premium training programs, workout tracking and nutrition."
    );
    expect(AI_PROMISE.test(description)).toBe(false);
    const { default: manifest } = await import("@/app/manifest");
    const m = manifest();
    expect(m.description).toBe(description);
    expect(AI_PROMISE.test(m.description ?? "")).toBe(false);
    expect(m.shortcuts?.map((s) => s.url)).toEqual([
      "/train/workout",
      "/nutrition",
    ]);
    // Hidden, not removed: the original shortcut is kept in the file behind the public-release constant.
    const manifestSource = source("src/app/manifest.ts");
    expect(manifestSource).toContain("const AI_COACH_PUBLIC_RELEASE = false;");
    expect(manifestSource).toContain(
      'const AI_COACH_SHORTCUT = { name: "AI coach", url: "/coach", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] };'
    );
    expect(manifestSource).toContain(
      "...(AI_COACH_PUBLIC_RELEASE ? [AI_COACH_SHORTCUT] : []),"
    );
  });
});
