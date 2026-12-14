/**
 * Every AI feature (the AI Coach, Biblical AI, meal plans, food and label photos, product explanations, the AI part of
 * weekly reports) is for members who have finished setting up their profile: onboarding completed and an age on file.
 * The age is what the coach's rules for under-18s read, and onboarding is where the member gives it (migration 121).
 * The app's pages already send a member who hasn't finished onboarding to it; this is the same rule for requests that
 * reach the AI services another way (the API, a screen left open). It is checked next to the AI data consent, after the
 * safety screen, so a member in crisis still gets the crisis guidance first, exactly as with consent.
 */

/** The profile columns the rule reads. */
export const AI_ONBOARDING_COLUMNS = "onboarding_completed_at, birth_year";

type ProfileRow = { onboarding_completed_at?: string | null; birth_year?: number | null } | null | undefined;

/** Whether the member has finished setting up their profile. A row that can't be read is not finished. */
export function aiOnboardingFinished(profile: ProfileRow): boolean {
  return Boolean(profile?.onboarding_completed_at) && typeof profile?.birth_year === "number";
}

/** What a member reads when they haven't finished onboarding yet. */
export const AI_ONBOARDING_REQUIRED = "Please finish setting up your profile first. It only takes a few minutes, and then the AI features are ready for you.";

/** What a member who finished onboarding before an age was asked reads: where to add it. */
export const AI_AGE_REQUIRED = "Please add your age in Training preferences first (under You). It only takes a moment, and then the AI features are ready for you.";

/** The message for a member who hasn't finished setting up their profile (aiOnboardingFinished is false). */
export function aiOnboardingMessage(profile: ProfileRow): string {
  return profile?.onboarding_completed_at ? AI_AGE_REQUIRED : AI_ONBOARDING_REQUIRED;
}
