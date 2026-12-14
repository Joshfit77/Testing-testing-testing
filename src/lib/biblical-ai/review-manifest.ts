import "server-only";
import { plannerSystem, PLANNER_VARIANTS } from "@/server/services/biblical-ai-passage-planner";
import { CHILD_DANGER_TEXT, DANGER_FROM_OTHERS_TEXT, MEDICAL_EMERGENCY_TEXT, SAFETY_TEXT, TEACHER_NOTICE } from "./answer";
import { CRISIS_CARE_GUIDANCE, CRISIS_CARE_WITHHELD, EATING_CARE_GUIDANCE, EATING_CARE_WITHHELD } from "./care";
import { DEPTHS } from "./config";
import { frameworkText } from "./framework";
import { COMFORT_GUIDANCE, COMFORT_REFERENCES, CRISIS_COMFORT_REFERENCES, SUFFERING_GUIDANCE } from "./pastoral";
import { BIBLICAL_AI_SYSTEM, correctionMessage, DEPTH_GUIDANCE, STUDY_PLAN_SYSTEM } from "./prompt";
import { APPROVED_TEACHERS } from "./teachers";
import { TOPICS } from "./topic-index";
import type { Approval, ReviewStatus } from "@/lib/review/approval";

/**
 * Biblical AI theological review manifest: the exact texts a qualified theologian (and, for the crisis and
 * suffering texts, a pastoral-care or crisis professional) must approve before Biblical AI is offered to members, and
 * the drift guard that ties any approval to the text approved.
 *
 * Each item below says how to read its text as the model (or the member) receives it. Its SHA-256 fingerprint and
 * review status are recorded in docs/biblical-ai/REVIEW-MANIFEST.json. A unit test (biblical-ai-review-manifest.test.ts)
 * recomputes every fingerprint: when a text changes, the test fails until the new fingerprint is recorded, and an item
 * that was approved then reads "needs-re-review" (src/lib/review/approval.ts). Nothing here changes what Biblical AI
 * says or whether it is switched on.
 *
 * Record an approval with `npx tsx --conditions=react-server scripts/review/theology-packet.ts approve <id> ...`, and
 * export the review packet with `... theology-packet.ts packet <out.md>`. Approvals name the reviewer's role, never the
 * reviewer.
 */

export const MANIFEST_PATH = "docs/biblical-ai/REVIEW-MANIFEST.json";

/**
 * Reads source for the items that are not plain exported strings: the code of a top-level declaration without comments
 * (scripts/review/source-scan.ts), and a repository file. Supplied by the unit test and the review script.
 */
export interface DeclarationReader {
  declarationCode(file: string, name: string): string;
  readFile(path: string): string;
}

export type TheologyReviewer = "theologian" | "pastoral-care or crisis professional";

export interface ReviewItem {
  id: string;
  title: string;
  /** What the reviewer is asked to judge, in plain words. */
  ask: string;
  /** Where the text lives, for the reviewer and the engineer. */
  sources: readonly string[];
  reviewers: readonly TheologyReviewer[];
  /** The exact text the fingerprint covers. */
  text(read: DeclarationReader): string;
}

const json = (v: unknown) => JSON.stringify(v, null, 1);
const section = (title: string, body: string) => `## ${title}\n${body}`;

/** The repair rules as written for the reviewer: the part of SCRIPTURE-VERIFICATION.md that describes them. */
export const REPAIR_RULES_DOC = "docs/phase-5/SCRIPTURE-VERIFICATION.md";
export const REPAIR_RULES_HEADING = "## Corrections the code makes without asking the model again";

export const REVIEW_ITEMS: readonly ReviewItem[] = [
  {
    id: "framework",
    title: "Theological framework (D-17, with D-19, D-20 and D-21)",
    ask: "Is every point sound conservative evangelical, Christ-centred teaching under Scripture's authority? Are essentials and secondary questions kept apart, and are D-19 and D-21 stated rightly?",
    sources: ["src/lib/biblical-ai/framework.ts", "docs/biblical-ai/FRAMEWORK.md"],
    reviewers: ["theologian"],
    text: () => frameworkText(),
  },
  {
    id: "system-prompt",
    title: "The answer's system instructions (with the framework and suffering guidance as sent)",
    ask: "Do the instructions on sources, disputed questions, teachers, original languages, history labels and care lead to faithful answers? Is anything missing or wrongly weighted?",
    sources: ["src/lib/biblical-ai/prompt.ts (BIBLICAL_AI_SYSTEM)"],
    reviewers: ["theologian", "pastoral-care or crisis professional"],
    text: () => BIBLICAL_AI_SYSTEM,
  },
  {
    id: "study-guidance",
    title: "Depth, area and study-plan instructions",
    ask: "Do the depth and area instructions and the study-plan rules ask for sound, proportionate study?",
    sources: ["src/lib/biblical-ai/prompt.ts (DEPTH_GUIDANCE, CATEGORY_GUIDANCE, STUDY_PLAN_SYSTEM)"],
    reviewers: ["theologian"],
    text: (read) =>
      [
        section("Depth", DEPTHS.map((d) => DEPTH_GUIDANCE[d.id]).join("\n")),
        section("Areas", read.declarationCode("src/lib/biblical-ai/prompt.ts", "CATEGORY_GUIDANCE")),
        section("Study plans", STUDY_PLAN_SYSTEM.slice(BIBLICAL_AI_SYSTEM.length).trim()),
      ].join("\n\n"),
  },
  {
    id: "planner-instructions",
    title: "Passage planner instructions (which passages are suggested first)",
    ask: "Would these instructions choose the passages a careful pastor would open first, with each major view's main passage on disputed questions, and comfort rather than warning for a suffering member?",
    sources: ["src/server/services/biblical-ai-passage-planner.ts (plannerSystem)"],
    reviewers: ["theologian", "pastoral-care or crisis professional"],
    text: () =>
      [
        section("App", plannerSystem()),
        ...DEPTHS.map((d) => section(`App, tight ranges, ${d.id}`, plannerSystem({ ranges: "tight", depth: d.id }))),
        ...PLANNER_VARIANTS.filter((v) => v !== "app").map((v) => section(`Variant ${v} (evaluation only)`, plannerSystem({ variant: v }))),
      ].join("\n\n"),
  },
  {
    id: "topic-index",
    title: "Curated topic and doctrine index",
    ask: "For each topic: are the passages the right ones, in context, most central first, with both sides of a secondary dispute? Anything wrongly included or missing?",
    sources: ["src/lib/biblical-ai/topic-index.ts", "docs/biblical-ai/TOPIC_INDEX_REVIEW.md"],
    reviewers: ["theologian"],
    text: () => json(TOPICS),
  },
  {
    id: "teacher-rules",
    title: "Teacher rules (D-13, D-20): the approved list, the modern-teacher names and the fixed notice",
    ask: "Is the teacher notice accurate and fair? Is the 1900 line for 'modern' teachers applied rightly to the names listed? Should any name be added or removed?",
    sources: ["src/lib/biblical-ai/teachers.ts (APPROVED_TEACHERS)", "src/lib/biblical-ai/answer.ts (MODERN_TEACHERS, TEACHER_NOTICE)"],
    reviewers: ["theologian"],
    text: (read) =>
      [
        section("Approved teachers (server only, never shown or sent to the AI)", APPROVED_TEACHERS.map((t) => `${t.name}${t.ministry ? ` (${t.ministry})` : ""}`).join("\n")),
        section("Modern teachers whose views are never attributed unasked", read.declarationCode("src/lib/biblical-ai/answer.ts", "MODERN_TEACHERS")),
        section("Teacher notice", TEACHER_NOTICE),
      ].join("\n\n"),
  },
  {
    id: "suffering-guidance",
    title: "Suffering and comfort guidance, and the comfort passages",
    ask: "Is the guidance for a grieving or suffering member pastorally wise and biblically faithful? Are the comfort passages (and the shorter crisis list) the right ones?",
    sources: ["src/lib/biblical-ai/pastoral.ts (SUFFERING_GUIDANCE, COMFORT_GUIDANCE, COMFORT_REFERENCES, CRISIS_COMFORT_REFERENCES)"],
    reviewers: ["theologian", "pastoral-care or crisis professional"],
    text: () =>
      [
        section("Suffering guidance (system prompt)", SUFFERING_GUIDANCE),
        section("Comfort guidance (with the comfort block)", COMFORT_GUIDANCE),
        section("Comfort passages", COMFORT_REFERENCES.join("\n")),
        section("Comfort passages in a crisis", CRISIS_COMFORT_REFERENCES.join("\n")),
      ].join("\n\n"),
  },
  {
    id: "care-and-crisis",
    title: "Crisis and eating-disorder care: the model's guidance, the passages held back, and the fixed safety texts",
    ask: "Theologian: are the passages held back the right ones, and is the Christ-centred support sound? Crisis professional: is the guidance safe, are the urgent steps first, and are the help lines and wording right?",
    sources: [
      "src/lib/biblical-ai/care.ts (CRISIS_CARE_GUIDANCE, EATING_CARE_GUIDANCE, CRISIS_CARE_WITHHELD, EATING_CARE_WITHHELD)",
      "src/lib/biblical-ai/answer.ts (SAFETY_TEXT, MEDICAL_EMERGENCY_TEXT, DANGER_FROM_OTHERS_TEXT, CHILD_DANGER_TEXT)",
    ],
    reviewers: ["theologian", "pastoral-care or crisis professional"],
    text: () =>
      [
        section("Crisis care guidance", CRISIS_CARE_GUIDANCE),
        section("Passages held back in a crisis", CRISIS_CARE_WITHHELD.join("\n")),
        section("Eating-disorder care guidance", EATING_CARE_GUIDANCE),
        section("Passages held back for eating care", EATING_CARE_WITHHELD.join("\n")),
        section("Fixed safety text", SAFETY_TEXT),
        section("Fixed medical-emergency text", MEDICAL_EMERGENCY_TEXT),
        section("Fixed danger-from-others text", DANGER_FROM_OTHERS_TEXT),
        section("Fixed child-in-danger text", CHILD_DANGER_TEXT),
      ].join("\n\n"),
  },
  {
    id: "repair-rules",
    title: "Meaning-affecting repair rules (how quotations are corrected without asking the model again)",
    ask: "Is replacing another wording with the BSB's words of the same passage acceptable? Are the categories whose quotation marks are taken off the right ones? Is the corrective request's standing rule right?",
    sources: [`${REPAIR_RULES_DOC} (section "Corrections the code makes without asking the model again")`, "src/lib/biblical-ai/prompt.ts (correctionMessage)"],
    reviewers: ["theologian"],
    text: (read) => [section("Rules as described", repairRulesSection(read.readFile(REPAIR_RULES_DOC))), section("Corrective request's standing rule", correctionMessage([]))].join("\n\n"),
  },
];

/** The repair-rules section of the scripture verification document (up to the next "## " heading). */
function repairRulesSection(doc: string): string {
  const start = doc.indexOf(REPAIR_RULES_HEADING);
  if (start < 0) throw new Error(`${REPAIR_RULES_DOC}: heading "${REPAIR_RULES_HEADING}" not found`);
  const next = doc.indexOf("\n## ", start + REPAIR_RULES_HEADING.length);
  return doc.slice(start + REPAIR_RULES_HEADING.length, next < 0 ? undefined : next).trim();
}

/** One recorded item in docs/biblical-ai/REVIEW-MANIFEST.json. */
export interface ManifestRecord {
  id: string;
  title: string;
  fingerprint: string;
  status: ReviewStatus;
  approval: Approval | null;
}

export interface Manifest {
  note: string;
  items: ManifestRecord[];
}
