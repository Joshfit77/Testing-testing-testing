// @vitest-environment node
/**
 * Every AI feature is for members who have finished setting up their profile (onboarding completed, with an age on
 * file). The rule itself, the shared Biblical AI gate (checked before consent, with the database stubbed), and the HTTP
 * status every AI route answers with. The entry points themselves are driven end to end in
 * tests/integration/ai-onboarding-required.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.SUPABASE_SERVICE_ROLE_KEY ||= "placeholder";

let row: Record<string, unknown> | null = null;
let readError: { message: string } | null = null;
const selected: string[] = [];
const db = {
  from: () => ({
    select: (cols: string) => {
      selected.push(cols);
      return { eq: () => ({ maybeSingle: async () => ({ data: row, error: readError }) }) };
    },
  }),
};
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => db, getServerSupabase: async () => db }));
const flags: Record<string, boolean> = { ai_coach: true };
vi.mock("@/server/flags", () => ({ isFlagEnabled: vi.fn(async (k: string) => flags[k] ?? true), isFlagOn: vi.fn(async (k: string) => flags[k] === true), getFlags: vi.fn(async () => flags) }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

const { aiOnboardingFinished, aiOnboardingMessage, AI_ONBOARDING_REQUIRED, AI_AGE_REQUIRED } = await import("@/lib/ai/onboarding-gate");
const { bibleAiBlocked } = await import("@/server/services/biblical-ai-gate");
const { AI_ERROR_STATUS } = await import("@/server/services/ai-coach");

const DONE = "2026-12-01T00:00:00Z";
const ADULT = new Date().getUTCFullYear() - 30;

beforeEach(() => {
  row = null;
  readError = null;
  selected.length = 0;
  flags.ai_coach = true;
});

describe("the rule: onboarding completed and a birth year", () => {
  it("is finished only with both", () => {
    expect(aiOnboardingFinished({ onboarding_completed_at: DONE, birth_year: ADULT })).toBe(true);
    expect(aiOnboardingFinished({ onboarding_completed_at: null, birth_year: ADULT })).toBe(false);
    expect(aiOnboardingFinished({ onboarding_completed_at: DONE, birth_year: null })).toBe(false);
    expect(aiOnboardingFinished({ onboarding_completed_at: DONE })).toBe(false);
    expect(aiOnboardingFinished({})).toBe(false);
    // A profile that can't be read is not finished.
    expect(aiOnboardingFinished(null)).toBe(false);
    expect(aiOnboardingFinished(undefined)).toBe(false);
  });

  it("tells a member who hasn't finished onboarding to finish it, and one who finished before an age was asked where to add it", () => {
    expect(aiOnboardingMessage({ onboarding_completed_at: null, birth_year: null })).toBe(AI_ONBOARDING_REQUIRED);
    expect(aiOnboardingMessage(null)).toBe(AI_ONBOARDING_REQUIRED);
    expect(aiOnboardingMessage({ onboarding_completed_at: DONE, birth_year: null })).toBe(AI_AGE_REQUIRED);
    expect(AI_ONBOARDING_REQUIRED).toMatch(/^Please finish setting up your profile first\./);
    expect(AI_AGE_REQUIRED).toMatch(/^Please add your age in Training preferences first/);
  });
});

describe("every AI route answers onboarding_required with 403", () => {
  it("is in the coach's status map, next to consent", () => {
    expect(AI_ERROR_STATUS.onboarding_required).toBe(403);
    expect(AI_ERROR_STATUS.consent_required).toBe(403);
  });
});

describe("the Biblical AI gate (bibleAiBlocked) checks a finished profile before consent", () => {
  const MEMBER = "11111111-1111-4111-8111-111111111111";

  it("a member who hasn't finished onboarding is refused, even with consent", async () => {
    row = { ai_data_consent_at: DONE, onboarding_completed_at: null, birth_year: null };
    const r = await bibleAiBlocked(MEMBER);
    expect(r).toEqual({ ok: false, code: "onboarding_required", error: `${AI_ONBOARDING_REQUIRED} Reading and searching the Bible never need it.` });
    expect(selected[0]).toMatch(/onboarding_completed_at/);
    expect(selected[0]).toMatch(/birth_year/);
  });

  it("onboarded with no age on file: refused, and told where to add it", async () => {
    row = { ai_data_consent_at: DONE, onboarding_completed_at: DONE, birth_year: null };
    expect(await bibleAiBlocked(MEMBER)).toEqual({ ok: false, code: "onboarding_required", error: `${AI_AGE_REQUIRED} Reading and searching the Bible never need it.` });
  });

  it("neither finished nor consented: the profile first (consent can't be given before it)", async () => {
    row = { ai_data_consent_at: null, onboarding_completed_at: null, birth_year: null };
    expect(await bibleAiBlocked(MEMBER)).toMatchObject({ ok: false, code: "onboarding_required" });
  });

  it("finished without consent: consent_required, as before; finished with consent: allowed", async () => {
    row = { ai_data_consent_at: null, onboarding_completed_at: DONE, birth_year: ADULT };
    expect(await bibleAiBlocked(MEMBER)).toMatchObject({ ok: false, code: "consent_required" });
    row = { ai_data_consent_at: DONE, onboarding_completed_at: DONE, birth_year: ADULT };
    expect(await bibleAiBlocked(MEMBER)).toBeNull();
  });

  it("a profile that can't be read is an error, and the kill switch still comes first", async () => {
    readError = { message: "down" };
    expect(await bibleAiBlocked(MEMBER)).toMatchObject({ ok: false, code: "error" });
    readError = null;
    flags.ai_coach = false;
    row = { ai_data_consent_at: null, onboarding_completed_at: null, birth_year: null };
    expect(await bibleAiBlocked(MEMBER)).toMatchObject({ ok: false, code: "unavailable" });
  });
});
