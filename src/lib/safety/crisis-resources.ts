/**
 * Emergency and crisis numbers for the "Need help now?" page (src/app/help/crisis/page.tsx), which every assistant
 * screen links to whether or not anything in a message was read as a crisis.
 *
 * The numbers that overlap are the ones the Biblical AI's fixed texts already give (SAFETY_TEXT and
 * MEDICAL_EMERGENCY_TEXT in src/lib/biblical-ai/answer.ts; tests/unit/crisis-help.test.tsx keeps them in step). Ireland
 * and Canada are added from the same short list. Proposed wording: like the other fixed safety texts, each number still
 * needs checking against the service's own site, and the page needs review by a qualified professional before release.
 * Add no number here that has not been through that check.
 */

export interface CrisisLine {
  /** The service's name as members would know it. */
  name: string;
  /** As written for people to dial. */
  number: string;
  /** The number also takes text messages. */
  text?: boolean;
}

export interface CrisisResource {
  place: string;
  /** Emergency services (police, ambulance, fire). */
  emergency: string[];
  /** A crisis line for suicidal thoughts or emotional distress, where one is listed. */
  crisis?: CrisisLine;
}

export const CRISIS_RESOURCES: readonly CrisisResource[] = [
  { place: "United States", emergency: ["911"], crisis: { name: "988 Suicide & Crisis Lifeline", number: "988", text: true } },
  { place: "United Kingdom", emergency: ["999"], crisis: { name: "Samaritans", number: "116 123" } },
  { place: "Ireland", emergency: ["112", "999"], crisis: { name: "Samaritans", number: "116 123" } },
  { place: "Australia", emergency: ["000"], crisis: { name: "Lifeline", number: "13 11 14" } },
  { place: "Canada", emergency: ["911"], crisis: { name: "Suicide Crisis Helpline", number: "988", text: true } },
  { place: "European Union", emergency: ["112"] },
];

/** A web directory of crisis lines in other countries, named as plain text (no link out of the app). */
export const HELPLINE_DIRECTORY = "findahelpline.com";

export const NOT_AN_EMERGENCY_SERVICE =
  "Narrow Gate Fitness is not an emergency service. Its AI assistants can't call for help, can't tell anyone you need it, and may not notice when you do.";

/** The address for a tap-to-call link: the digits alone ("116 123" → "tel:116123"). */
export const telHref = (number: string) => `tel:${number.replace(/\s/g, "")}`;
