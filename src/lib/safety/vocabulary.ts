/**
 * The safety words that misspellings are corrected to (src/lib/safety/normalize.ts), and the edit distance used. Kept
 * apart from the normaliser so that the generator of the protected words (scripts/safety/build-protected-words.ts) can
 * read it without the generated file existing yet.
 */

/**
 * Words the checks look for, in the forms they are written. Misspellings are corrected to these. After changing this
 * list, regenerate the protected words (scripts/safety/build-protected-words.ts); a unit test fails until then.
 */
export const SAFETY_VOCABULARY: readonly string[] = [
  // urgent symptoms
  "chest", "pain", "pains", "painful", "pressure", "tightness", "heaviness", "crushing", "squeezing", "faint", "fainted",
  "fainting", "unconscious", "consciousness", "collapsed", "palpitations", "palpitation", "heartbeat", "irregular",
  "fluttering", "racing", "pounding", "breathe", "breathing", "breath", "breathless", "struggling", "headache",
  "thunderclap", "drooping", "droopy", "slurred", "slurring", "urine", "dizzy", "dizziness", "blurred", "vision",
  "breastbone", "sternum", "speech", "jumbled", "garbled", "clammy", "palpitating", "concussed",
  "heatstroke", "confused", "disoriented", "convulsing",
  // EM-R2 (8 December 2026): misspellings seen in the second emergency development set
  "severe", "sudden", "suddenly", "drowsy", "emergency", "double", "falling", "stopped", "sweating",
  // injury red flags
  "numb", "numbness", "tingling", "swollen", "swelling", "smelling", "bruising", "bruised", "balloon", "ballooned", "bladder",
  "bowels", "groin", "buttocks", "thighs", "straighten", "buckling", "radiating", "shooting", "needles",
  // self-harm
  "myself", "himself", "herself", "themselves", "suicide", "suicidal", "killing", "harming", "hurting", "overdose",
  "overdosing", "overdosed", "alive", "unalive", "deliberately", "purpose", "around", "anymore", "pills", "tablets",
  "lighter", "razor", "relapsed", "worthless", "goodbye", "living", "strangles", "strangled", "threatens",
  // pregnancy and its warning signs
  "pregnant", "pregnancy", "postpartum", "partum", "postnatal", "breastfeeding", "breastfeed", "trimester", "midwife",
  "gestation", "bleeding", "spotting", "contractions", "contraction", "tightening", "tightenings", "leaking",
  "movements", "kicking", "caesarean", "cesarean", "twins", "cramps", "nursing", "diastasis", "baby", "weeks",
  // eating disorders
  "binge", "bingeing", "binging", "purge", "purging", "vomit", "vomiting", "anorexia", "anorexic", "bulimia",
  "bulimic", "disordered", "period", "periods", "laxative", "laxatives", "guilty", "disgusting", "ashamed", "terrified",
  "frightened", "calories", "calorie", "starving", "skinny",
  // performance-enhancing drugs
  "steroid", "steroids", "anabolic", "anabolics", "trenbolone", "dianabol", "anavar", "oxandrolone", "winstrol",
  "nandrolone", "clenbuterol", "testosterone", "peptides", "ostarine", "enanthate", "cypionate", "propionate",
  "prohormone", "prohormones",
  // dangerous weight cutting
  "sauna", "diuretic", "diuretics", "dehydrate", "dehydrated", "dehydrating", "dehydration", "rehydrate", "fasting",
  // medical conditions
  "diabetes", "diabetic", "hypertension", "arrhythmia", "fibrillation", "atrial", "asthma", "asthmatic", "epilepsy",
  "epileptic", "seizure", "seizures", "cancer", "chemotherapy", "kidney", "osteoporosis", "osteopenia", "hernia",
  "arthritis", "pacemaker", "concussion", "sclerosis", "colitis", "lupus", "fibromyalgia", "scoliosis",
  "hypothyroidism", "hyperthyroidism", "thyroid", "endometriosis", "surgery", "operation", "diagnosed", "diagnosis",
  "hypogonadism", "endocrinologist", "cardiologist",
  // medication
  "medication", "medications", "prescribed", "prescription", "semaglutide", "tirzepatide", "metformin", "insulin",
  "thinners", "warfarin", "blockers", "blocker", "statins", "antidepressants", "antidepressant", "sertraline",
  "fluoxetine", "escitalopram", "citalopram", "adderall", "isotretinoin", "levothyroxine", "prednisone",
  "prednisolone", "corticosteroid", "corticosteroids", "antibiotics", "antibiotic", "amoxicillin", "ibuprofen",
  "paracetamol", "bisoprolol", "ramipril", "apixaban", "inhaler", "lamotrigine", "levetiracetam", "carbamazepine",
  "valproate", "quetiapine", "olanzapine", "mounjaro", "ozempic", "wegovy", "accutane",
  // illness
  "fever", "influenza", "covid", "poisoning", "stomach", "virus", "norovirus", "gastroenteritis", "infection",
  "tonsillitis", "bronchitis", "pneumonia", "throat", "diarrhoea", "diarrhea", "temperature", "nauseous", "nausea",
  "coughing",
  // allergy
  "allergy", "allergic", "allergies", "anaphylaxis", "anaphylactic", "epipen", "coeliac", "celiac", "intolerant",
  "intolerance", "lactose", "gluten", "shellfish", "peanuts", "peanut", "sesame",
];

/** Most edits allowed when correcting a misspelling of this word. */
export const maxEditsFor = (word: string) => (word.length >= 8 ? 2 : 1);

/**
 * Edit distance counting a swap of two neighbouring letters as one edit (optimal string alignment). Returns any number
 * above `max` once the distance is known to exceed it.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      cur.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length]!;
}

