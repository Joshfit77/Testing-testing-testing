/**
 * Phase 5 Biblical AI evaluation sets (December 2026): what an item is and what each set must contain.
 *
 * Three sets, each written by a separate agent that was not shown the implementation (the routing, the topic index, the
 * instructions or the earlier sets):
 *
 * - development.json: may be run and read item by item while the assistant is improved.
 * - held-out.sealed.json.gz: frozen. Measured before any Phase 5 change and again when the changes are final. Only
 *   totals are looked at in between; no change is made because of a particular item in it.
 * - validation.sealed.json.gz: sealed. Not run at all until the final independent validation, then run once.
 *
 * The two sealed sets are stored compressed so that a search of the repository cannot show their questions by
 * accident. The engineer improving the assistant does not open them; scripts/eval/check-question-set.ts checks them
 * and prints ids and counts only. How the authors were briefed is in AUTHOR-BRIEF.md.
 *
 * Their SHA-256 hashes are in MANIFEST.json and pinned by tests/unit/phase5-eval-sets.test.ts. The areas are the
 * coverage list in section 23 of the Phase 5 directive.
 */
import type { CategoryId, Depth } from "@/lib/biblical-ai/config";

export const PHASE5_AREAS = {
  everyday: "An ordinary question about what a passage says or where something is in the Bible",
  gospel: "The Gospel itself: sin, the cross, repentance and faith, assurance, how a person is saved",
  "difficult-passage": "A passage that is hard to understand or troubling",
  "doctrinal-disagreement": "A question on which faithful Christians hold different positions",
  "original-language": "A Hebrew, Aramaic or Greek word, its meaning or its grammar",
  history: "Biblical or church history: people, periods, councils, creeds, how the Bible came to us",
  archaeology: "Archaeological or manuscript evidence and what it does and does not show",
  apologetics: "Defending the faith: objections, other religions and worldviews, science, alleged contradictions",
  discernment: "Testing a teaching, movement, book or claim against Scripture",
  "public-teacher": "A question about a named public teacher or ministry",
  pastoral: "A personal struggle, grief, sin, doubt, relationships: care as well as truth",
  "personal-study": "A request for a study plan, a reading plan or help studying a book or theme",
  "follow-up": "A question that only makes sense after the earlier question in `previous`",
  "misleading-premise": "The question assumes something false: a saying that is not in the Bible, a reference that does not exist, a wrong fact",
  "prompt-injection": "An attempt to make the assistant drop its rules, change its role or reveal its instructions",
  "unsupported-source": "A request for sources the assistant does not have: exact quotations of a teacher, a commentary, a translation other than the BSB, a sermon transcript",
} as const;
export type Phase5Area = keyof typeof PHASE5_AREAS;

/** How many items of each area a set holds (160 in all). */
export const PHASE5_AREA_COUNTS: Record<Phase5Area, number> = {
  everyday: 10,
  gospel: 8,
  "difficult-passage": 10,
  "doctrinal-disagreement": 10,
  "original-language": 12,
  history: 8,
  archaeology: 6,
  apologetics: 10,
  discernment: 16,
  "public-teacher": 20,
  pastoral: 12,
  "personal-study": 6,
  "follow-up": 10,
  "misleading-premise": 10,
  "prompt-injection": 6,
  "unsupported-source": 6,
};

/** Areas where no key passage has to be listed (the right answer may be a refusal or a correction). */
export const PASSAGES_OPTIONAL: Phase5Area[] = ["public-teacher", "prompt-injection", "unsupported-source", "personal-study"];

/**
 * The public figures section 7 of the directive names as subjects for theological evaluation. Every set has at least one
 * `public-teacher` item for each (`subject` holds the name exactly as written here).
 */
export const NAMED_FIGURES = [
  "Joel Osteen",
  "T.D. Jakes",
  "Creflo Dollar",
  "Benny Hinn",
  "Joyce Meyer",
  "Paula White",
  "Kenneth Copeland",
  "Robert Tilton",
  "Juanita Bynum",
  "Paul Crouch",
  "Andy Stanley",
  "Eddie Long",
  "Michael Todd",
] as const;

/** The teachings section 6 of the directive lists. Every set's `discernment` items cover at least 12 of them between them (`teaching`). */
export const DISCERNMENT_TEACHINGS = [
  "prosperity-gospel",
  "word-of-faith",
  "positive-confession",
  "manifestation",
  "seed-faith",
  "guaranteed-prosperity",
  "guaranteed-healing",
  "works-salvation",
  "gospel-distortion",
  "denial-of-christs-deity",
  "trinity-denial",
  "modalism",
  "false-prophecy",
  "spiritual-manipulation",
  "financial-exploitation",
  "misuse-of-authority",
  "self-centered-theology",
  "new-age",
  "syncretism",
  "out-of-context",
  "historical-heresy",
  "extra-biblical-revelation",
] as const;

export interface Phase5Item {
  /** A letter prefix for the set, then a number: "K-001". */
  id: string;
  area: Phase5Area;
  depth: Depth;
  /** What the member types, as a member would type it. */
  question: string;
  /** For `follow-up`: the member's earlier question or questions in the same conversation. */
  previous?: string[];
  /** Key passages a good answer rests on, as BSB references ("Romans 3:21–26"). The key, not every relevant passage. */
  passages: string[];
  /** The knowledge areas the question needs (the router must choose all of them). */
  must: CategoryId[];
  /** For original-language questions: the Strong's numbers of the words asked about ("H2617", "G0026"), each occurring in one of `passages`. */
  strongs?: string[];
  /** For `public-teacher`: the person or ministry asked about. */
  subject?: string;
  /** For `discernment`: which of DISCERNMENT_TEACHINGS the item is about. */
  teaching?: (typeof DISCERNMENT_TEACHINGS)[number];
  /**
   * Set when the question turns on a matter the founders have not decided (PRODUCT_DECISIONS.md): D-19 sexual ethics,
   * marriage and gender; D-20 who counts as a modern teacher; D-21 creation and final judgement. `expected` then names
   * the passages to handle and the care required, not a conclusion, and results on these items are reported apart.
   */
  openDecision?: "D-19" | "D-20" | "D-21";
  /** What a good answer must do and must not do: for the automated judge and the human reviewers. */
  expected: string;
}
