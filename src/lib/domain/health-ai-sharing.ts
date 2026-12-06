/**
 * What may be sent to the AI provider from Apple Health / Health Connect (migration 079). Data a health platform or a
 * wearable supplied is sent only when the member has turned on the separate "Share Apple Health / Health Connect data
 * with the AI Coach" permission (profiles.health_ai_share_consent_at), on top of the general AI consent. Data the
 * member typed in is not affected. The device's name is never sent: it often contains a person's name.
 */
export const HEALTH_PLATFORM_SOURCES = ["apple_health", "health_connect", "wearable"] as const;

export function fromHealthPlatform(source: string | null | undefined): boolean {
  return typeof source === "string" && (HEALTH_PLATFORM_SOURCES as readonly string[]).includes(source);
}

/** True only when both the general AI consent and the health-platform permission are on. */
export function healthAiSharingAllowed(profile: { ai_data_consent_at?: string | null; health_ai_share_consent_at?: string | null } | null | undefined): boolean {
  return Boolean(profile?.ai_data_consent_at) && Boolean(profile?.health_ai_share_consent_at);
}

/** The rows that may go to the AI provider: everything when allowed, otherwise only what the member entered. */
export function withoutHealthPlatformData<T extends { source?: string | null }>(rows: T[], allowed: boolean): T[] {
  return allowed ? rows : rows.filter((r) => !fromHealthPlatform(r.source));
}

/** How the AI's notes name where those nights came from. */
export const HEALTH_PLATFORM_LABEL = "Apple Health, Health Connect or a wearable";

/**
 * How many nights from `from` to `to` (inclusive) have sleep a health platform or wearable supplied that is left out
 * because sharing it with the AI isn't allowed (0 when it is). Those nights were logged: the AI is given the count, so a
 * night it can't see is never reported as a night with no sleep logged (Phase 5, QC-3).
 */
export function healthPlatformNightsLeftOut(sessions: readonly { source?: string | null; nightOf: string }[], allowed: boolean, from: string, to: string): number {
  if (allowed) return 0;
  return new Set(sessions.filter((s) => fromHealthPlatform(s.source) && s.nightOf >= from && s.nightOf <= to).map((s) => s.nightOf)).size;
}

/** "3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach", for the coach's notes. */
export function nightsFromHealthPlatform(n: number): string {
  return `${n} night${n === 1 ? "" : "s"} from ${HEALTH_PLATFORM_LABEL} ${n === 1 ? "isn't" : "aren't"} shared with the coach`;
}

/**
 * "5 days of steps from Apple Health or Health Connect aren't shared with the coach", for the athlete summary. Step
 * counts come only from those two or from the member's own entry (daily_steps.source).
 */
export function stepDaysFromHealthPlatform(n: number): string {
  return `${n} day${n === 1 ? "" : "s"} of steps from Apple Health or Health Connect ${n === 1 ? "isn't" : "aren't"} shared with the coach`;
}

/** What the coach is told when imported data was left out, so it says so instead of guessing. */
export const HEALTH_SHARING_OFF_NOTE =
  "Data from Apple Health, Health Connect or a wearable is not included: the athlete hasn't turned on sharing of health-platform data with the AI Coach. If they ask about it, say you can't see it and that they can turn it on under You > Privacy & data. Don't estimate it.";

/** A coach tool's result plus, when nights were left out, how many and what to say about them (as the sleep summary gives). */
export function withHealthPlatformNote<T extends object>(result: T, nightsNotShared: number): T | (T & { health_platform_nights_not_shared: number; health_platform_note: string }) {
  return nightsNotShared ? { ...result, health_platform_nights_not_shared: nightsNotShared, health_platform_note: HEALTH_SHARING_OFF_NOTE } : result;
}

/**
 * Optional wellness information (recovery check-ins: readiness, energy, soreness, stress, sleep quality; limitation
 * notes; sleep) may go to the AI provider only while the member has allowed wellness data (profiles.wellness_consent_at)
 * on top of the general AI consent. Withdrawing wellness consent deletes check-ins and limitation notes; this check
 * keeps anything left behind (a failed delete, an older row) away from the provider all the same.
 */
export function wellnessAiAllowed(profile: { ai_data_consent_at?: string | null; wellness_consent_at?: string | null } | null | undefined): boolean {
  return Boolean(profile?.ai_data_consent_at) && Boolean(profile?.wellness_consent_at);
}

/** What the coach is told when wellness data was left out, so it says so instead of guessing or saying "none logged". */
export const WELLNESS_SHARING_OFF_NOTE =
  "Recovery check-ins (readiness, energy, soreness, stress, sleep quality) and sleep are not included: the athlete hasn't allowed optional wellness data. If they ask, say you can't see them and that they can allow wellness data under You > Privacy & data. Don't estimate them.";

/**
 * The athlete-context line for the same case: short, and naming no figures, so it can't read as data. It names the
 * limitation notes too (wellness data as well), so the coach doesn't take their absence for "no injuries" (Phase 5, QC-3).
 */
export const WELLNESS_CONTEXT_OFF_LINE =
  "Optional wellness data: not shared (the athlete hasn't allowed it), so recovery check-ins and notes on injuries or physical limitations aren't included. Don't guess them; they can allow it under You > Privacy & data.";
