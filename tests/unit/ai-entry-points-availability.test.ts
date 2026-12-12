// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Owner instruction, 12 December 2026: no Pro upgrade offer or AI entry point while the assistant is unavailable to
 * members. Phase 8 review finding N5: after the AI screens, the planner, Home, Faith and the app layout moved to
 * memberAiAvailability (the release AND an AI provider on the server), these screens still decided their AI links and
 * Pro wording by memberAiRelease alone, so on a server with no AI provider they offered AI that then said unavailable.
 * Profile and preferences keep memberAiRelease on purpose: they show the member's AI consent settings, which stay
 * visible while AI is released (tests/unit/ai-off-wording.test.ts).
 */
const PAGES = [
  "src/app/(app)/faith/journal/new/page.tsx",
  "src/app/(app)/faith/journal/[id]/page.tsx",
  "src/app/(app)/faith/journal/page.tsx",
  "src/app/(app)/faith/bible/[book]/[chapter]/page.tsx",
  "src/app/(app)/profile/billing/page.tsx",
  "src/app/(app)/plan/page.tsx",
  "src/app/(app)/search/page.tsx",
  "src/app/(app)/nutrition/label/page.tsx",
  "src/app/(app)/nutrition/scanner/page.tsx",
  "src/app/(app)/nutrition/product/[code]/page.tsx",
  "src/app/onboarding/page.tsx",
];

describe("N5: AI entry points and Pro wording follow the members' AI availability", () => {
  it.each(PAGES)("%s reads memberAiAvailability, not the release alone", (path) => {
    const src = readFileSync(path, "utf8");
    expect(src).toContain("memberAiAvailability(user.id)");
    expect(src).not.toContain("memberAiRelease(");
  });
});
