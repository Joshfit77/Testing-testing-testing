/**
 * Onboarding and preferences wording that mentions the AI Coach (report 16, NEW-NAV). The two sentences below tell a
 * member what the coach would receive if they turned it on. While the coach is not released to them there is nothing
 * to turn on, so the sentences are left out and the screens promise no AI. Released, the original wording comes back
 * unchanged. `aiCoach` is AiRelease.coach (src/lib/domain/membership.ts), decided on the server.
 */

/** Under the age, height and weight questions of the first-time questionnaire. */
export function bodyDetailsNote(aiCoach: boolean): string {
  const adult = "Your age confirms you're an adult.";
  if (!aiCoach) return adult;
  return `${adult} If you later turn on the AI Coach, your age, sex, height and weight are sent to its AI provider to personalise answers; nothing is sent before you agree.`;
}

/** After the biological-sex explanation in the profile editor: empty while the AI Coach is not released. */
export function sexAiNote(aiCoach: boolean): string {
  return aiCoach ? " If you turn on the AI Coach, your age, sex, height and weight are sent to its AI provider to personalise answers." : "";
}

/**
 * Whether the first-time questionnaire's Faith step lists "Narrow Gate Biblical AI": only when its flag is on and the AI
 * Coach is released to this member. Biblical AI requests pass the same kill switch and live-AI rule as the coach, so
 * this is AiRelease.biblical (src/lib/domain/membership.ts); with either off the step promises no AI.
 */
export function biblicalAiShown(biblicalAiFlag: boolean, aiCoach: boolean): boolean {
  return biblicalAiFlag && aiCoach;
}
