/**
 * Plan and membership wording that depends on whether Meal photo has been released to members.
 *
 * Founder decision, Phase 2 (approval A): Meal photo stays built and switched off for the public until intellectual
 * property counsel has cleared it (docs/premium-ux/MEAL-PHOTO-IP-REVIEW.md). While it is unreleased, nothing that
 * describes a membership may promise it. Every such sentence lives here, in two forms, so that no screen can carry
 * the promise by accident and so that releasing the feature brings the wording back without editing a screen.
 * tests/unit/meal-photo-copy.test.ts holds this.
 *
 * Reading a food LABEL from a photo is a separate, released feature (Pro) and is named in both forms.
 *
 * Not covered here, on purpose: the consent wording (what may be sent to the AI) and the privacy policy. Those are
 * disclosures, not promises, and consent has to name meal photos before the feature is ever switched on.
 */
export interface MealPhotoCopy {
  /** A row of the Free / Pro comparison on the membership screen. */
  comparisonRow: string;
  /** "What uses a request" on the AI usage screen. */
  allowanceLine: string;
  /** The AI features named where a Free member is told what Pro includes. */
  aiFeatures: string;
  /** Said to a member without AI who tries to agree to sending food photos. */
  proOnly: string;
  /** Said after agreeing to send food photos. */
  consentThanks: string;
}

const RELEASED: MealPhotoCopy = {
  comparisonRow: "AI meal plans, food-photo analysis and sleep coaching",
  allowanceLine: "Analysing a meal photo or a nutrition label",
  aiFeatures: "the coach, AI programs and meal plans, food-photo analysis, AI explanations and the Bible study helper",
  proOnly: "Food photo analysis is included with Pro.",
  consentThanks: "Thanks. You can analyse a meal photo.",
};

const UNRELEASED: MealPhotoCopy = {
  comparisonRow: "AI meal plans, nutrition-label reading and sleep coaching",
  allowanceLine: "Reading a nutrition label from a photo",
  aiFeatures: "the coach, AI programs and meal plans, nutrition-label reading, AI explanations and the Bible study helper",
  proOnly: "Reading a label from a photo is included with Pro.",
  consentThanks: "Thanks. You can have a food label read from a photo.",
};

/** `released`: Meal photo is available to members on this server (src/server/meal-photo.ts, mealPhotoReleased). */
export function mealPhotoCopy(released: boolean): MealPhotoCopy {
  return released ? RELEASED : UNRELEASED;
}

/** Wording that promises Meal photo. Used by the tests that keep it out of every plan description while unreleased. */
export const MEAL_PHOTO_PROMISE = /meal[\s-]?photo|food[\s-]?photo analysis|photo of (a|your) meal|photograph (a|your) meal|log a meal from a photo/i;
