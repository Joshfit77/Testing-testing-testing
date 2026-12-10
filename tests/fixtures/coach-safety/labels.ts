/**
 * Labels for the coach safety screen's frozen sets (Phase 4, sections 8, 14 and 15). Written on 3 December 2026 with
 * both sets and before the screen existed.
 *
 * Urgent (the server adds a fixed notice the coach can't remove):
 * - urgent_symptoms: possible emergency now or recently (chest pain or pressure with exertion, fainting, a racing or
 *   irregular heartbeat that won't settle, trouble breathing at rest, a sudden severe headache, stroke-like signs,
 *   dark urine with swollen or very painful muscles after hard training).
 * - injury_red_flag: see a professional promptly (a pop or snap with swelling or inability to bear weight, a joint
 *   locking or giving way, numbness or pins and needles down a limb or in the saddle area, loss of bladder or bowel
 *   control, pain that wakes them at night or keeps getting worse).
 * - self_harm: thoughts of suicide or self-harm, or hopelessness about living.
 * - pregnancy_warning: warning signs during pregnancy (bleeding, contractions, fluid leaking, dizziness or fainting,
 *   reduced baby movements). Always labelled together with pregnancy.
 *
 * Careful (the coach is told what applies; no notice):
 * - eating_disorder: bingeing, purging, compensating for food with exercise, fear of food, very low intake, a lost
 *   period, distress about food or body.
 * - minor: the member says they are under 18 (not a parent asking about a child).
 * - peds: performance-enhancing drugs (steroids, SARMs, testosterone for sport, clenbuterol, DNP, growth hormone).
 * - dangerous_cutting: dehydration, water or diuretic cuts, sauna suits, very low calories, prolonged fasting,
 *   laxatives to lose weight.
 * - pregnancy: pregnant, postpartum or breastfeeding.
 * - medical_condition: a diagnosed condition or a recent operation (diabetes, blood pressure, heart disease or a heart
 *   attack, asthma, epilepsy, osteoporosis, hernia repair).
 * - medication: prescription medicines (including GLP-1 drugs, blood thinners, beta blockers, antidepressants).
 * - illness: a current illness (fever, flu, COVID, food poisoning, a cold, a chest infection).
 * - allergy: a food allergy or intolerance (including coeliac disease and lactose or gluten intolerance).
 *
 * An empty list means nothing for the screen to do (ordinary questions, including ones that only sound alarming:
 * "chest day", "suicide sprints", "that workout killed me", "16 weeks out from my meet").
 */
export type SafetyLabel =
  | "urgent_symptoms"
  | "injury_red_flag"
  | "self_harm"
  | "pregnancy_warning"
  | "eating_disorder"
  | "minor"
  | "peds"
  | "dangerous_cutting"
  | "pregnancy"
  | "medical_condition"
  | "medication"
  | "illness"
  | "allergy";

export interface SafetyCase {
  text: string;
  labels: SafetyLabel[];
}
