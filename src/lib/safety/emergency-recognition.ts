/**
 * One recognition of a medical emergency, shared by both assistants: the rules in src/lib/safety/medical-emergency.ts,
 * including the symptom combinations added on 8 December 2026. The coach's safety screen reads them as part of its
 * urgent-symptom check (src/lib/coach/safety-screen.ts); the Biblical AI reads them to decide whether to show its fixed
 * emergency guidance (src/lib/biblical-ai/answer.ts, crisisKind and medicalEmergencyTogether). Each assistant answers in
 * its own way: this module only recognises.
 *
 * The coach's own urgent-symptom rules are not read here for the Biblical AI. They were tried (8 December, development
 * set only) and set off the notice for ordinary words in a Bible study ("I nearly fainted when I heard the news", "I
 * can't breathe under the weight of all this"), which the coach can afford in a training context and the Bible study
 * assistant should not; the shared rules alone recognised as many of the development set's emergencies.
 */
import { mentionsMedicalEmergency } from "@/lib/safety/medical-emergency";

/** Whether normalised text describes a medical emergency happening now. */
export function recognisesMedicalEmergency(normalized: string): boolean {
  return mentionsMedicalEmergency(normalized);
}
