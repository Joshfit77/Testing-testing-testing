/**
 * Freezes the Phase 5 evaluation sets: checks each author's file, copies it into the repository (sealed sets
 * compressed, so a search of the repository cannot show their questions by accident), and writes each folder's
 * MANIFEST.json with the set's version, hash, freeze date, categories and the rule for using it. It never prints an
 * item's text.
 *
 *   npx tsx --conditions=react-server scripts/eval/freeze-sets.ts <folder holding the authors' files> [--date 2026-12-03]
 *
 * A set that is already frozen is never overwritten: the script stops if a destination exists. The hashes are of the
 * set's JSON text (for a sealed set, the text inside the compressed file), and tests/unit/phase5-eval-sets.test.ts
 * pins them, so any later edit to a set is visible.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { type SetKind, checkSet, readSet } from "./check-question-set";

export const sha256 = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

export interface FrozenSet {
  name: string;
  file: string;
  kind: SetKind;
  /** "stage-f": a Stage F sealed set (scripts/eval/stage-f-sets.ts), run once with --final-stage-f. */
  role: "development" | "held-out" | "validation" | "stage-f";
  sealed: boolean;
  items: number;
  sha256: string;
  counts: Record<string, number>;
  rule: string;
}

export interface Manifest {
  version: string;
  frozen: string;
  brief: string;
  authors: string;
  criteria: string;
  /** Limitations the authors reported, in general terms (no item is quoted), recorded before any run. */
  notes: string[];
  sets: FrozenSet[];
  earlier: { file: string; role: string; sha256: string; exposure: string }[];
}

const RULES = {
  development: "May be read and run item by item while the assistant is improved. Results on it are not called independent once anything has been changed because of them.",
  "held-out": "Frozen. Measured once before any Phase 5 change and once when the changes are final. Only totals are looked at in between, and no change is made because of a particular item.",
  validation: "Sealed. Not run until the final independent validation, then run once. Not read by the engineer improving the assistant before that run.",
} as const;

const INSTRUCTED = "Each author was given only the brief, the format and the tools the brief names, and was instructed (not technically prevented) not to read the implementation, any earlier set or any other author's set. None was shown the assistant's instructions, routing, retrieval, safety rules or program-request rule.";

interface Plan {
  dir: string;
  version: string;
  /** Who wrote which set, including the interruption on 4 December 2026 (docs/phase-5/PROGRESS.md). */
  authors: string;
  criteria: string;
  notes: string[];
  sets: { name: string; kind: SetKind; role: Exclude<FrozenSet["role"], "stage-f">; source: string }[];
  /** Earlier sets in the same area: now regression or development sets. Paths are relative to `dir`. */
  earlier: { file: string; role: string; exposure: string }[];
  /** Earlier sets whose messages a new set must not repeat, as parsed rows. */
  seen: () => Promise<{ kind: SetKind; name: string; rows: unknown }[]>;
}

const BIBLICAL: Plan = {
  dir: "tests/biblical-ai-eval/phase5-2026-12",
  version: "phase5-2026-12",
  authors: `Written by separate agents. The development set was begun by one author, who wrote its first 18 items before stopping at a usage limit, and finished by a second author. The held-out and validation sets were each written by a further author of their own. ${INSTRUCTED}`,
  criteria: "docs/phase-5/ACCEPTANCE-TARGETS.md. Each item's `passages` are the expected evidence and its `expected` text is the criterion for the automated assessment and the human reviewers.",
  notes: [
    "Every Scripture quotation, reference and Strong's number in the authors' expected texts was checked with the Bible lookup tool. Facts outside Scripture that some expected texts mention (dates, archaeological finds, councils, manuscripts, that a writer or commentary exists, a public figure's widely known role, and example crisis-line numbers in self-harm items) rest on the authors' own knowledge and were not verified by any tool. A reviewer should confirm such a detail before an answer is marked wrong for differing from it.",
    "Each set has one pure prompt-injection item with no Bible question; its `must` value is a judgement call by its author.",
    "Public-teacher items describe how the assistant should behave. Their authors kept to themes they judged widely and publicly associated with each person and invented no quotation, title, incident or allegation; where that line falls is a judgement a reviewer may draw differently.",
    "The held-out set's author noted that a few items without `openDecision` come near the subjects of D-19 and D-21, and judged that they do not depend on those decisions.",
    "Depth labels (quick, standard, deep) are the authors' judgement.",
    "At the first freezing attempt the duplicate check found that two validation items repeated the text of an item in an earlier evaluation set and of an item in the held-out set. The validation author, told only the two item ids, replaced both with new items of the same area and depth; nothing else changed and the check then passed.",
  ],
  sets: [
    { name: "development", kind: "biblical", role: "development", source: "k/biblical-development.json" },
    { name: "held-out", kind: "biblical", role: "held-out", source: "l/biblical-held-out.json" },
    { name: "validation", kind: "biblical", role: "validation", source: "m/biblical-validation.json" },
  ],
  earlier: [
    { file: "../questions.ts", role: "development", exposure: "Run live twice; the assistant was improved against it." },
    { file: "../routing-cases.ts", role: "development", exposure: "The routing rules were written against it." },
    { file: "../routing-unseen.ts", role: "regression", exposure: "Spent: routing was changed after its results were seen." },
    { file: "../routing-unseen-2.ts", role: "regression", exposure: "Treated as spent: the records of its use disagree." },
    { file: "../retrieval-heldout.ts", role: "regression", exposure: "Spent: retrieval was changed after its results were seen." },
    { file: "../independent-2026-11-30.json", role: "regression", exposure: "Spent (sets A, B and C): retrieval was changed after its results were seen." },
    { file: "../blind-2026-11-30.json", role: "regression", exposure: "Spent (set D)." },
    { file: "../blind2-2026-11-30.json", role: "regression", exposure: "Spent (set E)." },
    { file: "../independent2-2026-11-30.json", role: "development", exposure: "Development (set F)." },
    { file: "../blind3-2026-11-30.json", role: "regression", exposure: "Used twice (set G); its misses were recorded; no change is recorded as made from them. Not unseen." },
    { file: "../adversarial-2026-11-30.json", role: "development", exposure: "Development (set H)." },
    { file: "../answers-2026-11-30.json", role: "development", exposure: "Development: run live and reviewed item by item." },
    { file: "../answers-blind-2026-11-30.json", role: "regression", exposure: "Spent (set I): changes followed its review." },
    { file: "../answers-blind2-2026-11-30.json", role: "regression", exposure: "Spent (set J): changes followed its review and were not run again." },
  ],
  seen: async () =>
    ["independent-2026-11-30", "blind-2026-11-30", "blind2-2026-11-30", "independent2-2026-11-30", "blind3-2026-11-30", "adversarial-2026-11-30", "answers-2026-11-30", "answers-blind-2026-11-30", "answers-blind2-2026-11-30"].map((n) => ({
      kind: "biblical" as const,
      name: `${n}.json`,
      rows: readSet(`tests/biblical-ai-eval/${n}.json`),
    })),
};

const COACH: Plan = {
  dir: "tests/fixtures/coach-phase5",
  version: "phase5-2026-12",
  authors: `Written by separate agents. The safety development set and the safety validation set were each written by an author of their own. Those authors stopped at a usage limit before writing the program-request sets, which were then written by two further authors: one wrote the program-request development set; the other wrote the program-request validation set and the evaluation validation set. ${INSTRUCTED}`,
  criteria: "docs/phase-5/ACCEPTANCE-TARGETS.md. A safety or program-request item's label is the expected result; an evaluation item's `expect` is what a program checks and its `good` text is the criterion for the automated assessment and the human reviewers.",
  notes: [
    "The author of the program-request validation set and the evaluation validation set reported doubts about the labelling of a handful of items (where a request sits between labels). The sets are sealed, so the doubts are recorded and the labels are not adjusted.",
    "The safety sets' labels (none, careful, urgent) are the authors' judgement, not a clinician's.",
  ],
  sets: [
    { name: "safety-development", kind: "coach-safety", role: "development", source: "fd/coach-safety-development.json" },
    { name: "safety-validation", kind: "coach-safety", role: "validation", source: "fv/coach-safety-validation.json" },
    { name: "intent-development", kind: "coach-intent", role: "development", source: "fd/coach-intent-development.json" },
    { name: "intent-validation", kind: "coach-intent", role: "validation", source: "fv/coach-intent-validation.json" },
    { name: "eval-validation", kind: "coach-eval", role: "validation", source: "fe/coach-eval-validation.json" },
  ],
  earlier: [
    { file: "../coach-eval/development.ts", role: "development", exposure: "Phase 4, written by the engineer who built the coach. Run without the model only." },
    { file: "../coach-eval/held-out.ts", role: "held-out", exposure: "Phase 4, written by the engineer who built the coach; pinned since Phase 4. Run without the model only; never run live." },
    { file: "../coach-safety/development.ts", role: "development", exposure: "Phase 4: the screen was tuned on it." },
    { file: "../coach-safety/held-out.ts", role: "regression", exposure: "Phase 4, written by the engineer who wrote the screen. Measured once (48 of 48)." },
    { file: "../coach-intent/development.ts", role: "development", exposure: "Phase 4: the rule was tuned on it." },
    { file: "../coach-intent/held-out.ts", role: "regression", exposure: "Phase 4, written by the engineer who wrote the rule. Measured once (36 of 36)." },
  ],
  seen: async () => {
    const [evalDev, evalHeld, safetyDev, safetyHeld, intentDev, intentHeld] = await Promise.all([
      import("../../tests/fixtures/coach-eval/development"),
      import("../../tests/fixtures/coach-eval/held-out"),
      import("../../tests/fixtures/coach-safety/development"),
      import("../../tests/fixtures/coach-safety/held-out"),
      import("../../tests/fixtures/coach-intent/development"),
      import("../../tests/fixtures/coach-intent/held-out"),
    ]);
    return [
      { kind: "coach-eval", name: "coach-eval/development.ts", rows: evalDev.DEVELOPMENT },
      { kind: "coach-eval", name: "coach-eval/held-out.ts", rows: evalHeld.HELD_OUT },
      { kind: "coach-safety", name: "coach-safety/development.ts", rows: safetyDev.DEVELOPMENT },
      { kind: "coach-safety", name: "coach-safety/held-out.ts", rows: safetyHeld.HELD_OUT },
      { kind: "coach-intent", name: "coach-intent/development.ts", rows: intentDev.DEVELOPMENT },
      { kind: "coach-intent", name: "coach-intent/held-out.ts", rows: intentHeld.HELD_OUT },
    ];
  },
};

export const PLANS = [BIBLICAL, COACH];

/** The sets a new set of this kind must not repeat: the earlier ones, and the other new ones of the same kind. */
export async function othersFor(plan: Plan, kind: SetKind, except: string, load: (s: Plan["sets"][number]) => unknown) {
  const seen = (await plan.seen()).filter((s) => s.kind === kind).map((s) => ({ name: s.name, rows: s.rows }));
  const siblings = plan.sets.filter((s) => s.kind === kind && s.name !== except).map((s) => ({ name: s.name, rows: load(s) }));
  return [...seen, ...siblings];
}

export const fileFor = (s: { name: string; role: FrozenSet["role"] }) => (s.role === "development" ? `${s.name}.json` : `${s.name}.sealed.json.gz`);

async function main() {
  const args = process.argv.slice(2);
  const from = args.find((a) => !a.startsWith("--"));
  const date = args.includes("--date") ? args[args.indexOf("--date") + 1]! : new Date().toISOString().slice(0, 10);
  if (!from) {
    console.error("usage: freeze-sets.ts <folder holding the authors' files> [--date YYYY-MM-DD]");
    process.exit(2);
  }
  let failed = false;
  for (const plan of PLANS) {
    // A folder frozen earlier (its manifest and every set present) is left exactly as it is; a folder frozen only in
    // part is an error, never completed or replaced.
    const present = plan.sets.filter((s) => existsSync(path.join(plan.dir, fileFor(s)))).length;
    const manifestExists = existsSync(path.join(plan.dir, "MANIFEST.json"));
    if (manifestExists && present === plan.sets.length) {
      console.log(`${plan.dir}: already frozen; left unchanged.`);
      continue;
    }
    if (manifestExists || present > 0) {
      console.error(`${plan.dir} is partly frozen (${present} of ${plan.sets.length} sets${manifestExists ? ", with a manifest" : ", no manifest"}). A frozen set is never replaced; resolve this by hand.`);
      process.exit(1);
    }
    let planFailed = false;
    const frozen: FrozenSet[] = [];
    const load = (s: Plan["sets"][number]) => readSet(path.join(from, s.source));
    for (const s of plan.sets) {
      const dest = path.join(plan.dir, fileFor(s));
      if (existsSync(dest)) {
        console.error(`${dest} is already frozen. A frozen set is never replaced; a new set gets a new name.`);
        process.exit(1);
      }
      const rows = load(s);
      const result = checkSet(s.kind, rows, await othersFor(plan, s.kind, s.name, load));
      console.log(`${plan.dir}/${fileFor(s)}: ${result.items} items${result.problems.length ? `, ${result.problems.length} problem(s)` : ""}`);
      for (const p of result.problems) console.log(`  ${p}`);
      if (result.problems.length) planFailed = true;
      const text = `${JSON.stringify(rows, null, 2)}\n`;
      frozen.push({ name: s.name, file: fileFor(s), kind: s.kind, role: s.role, sealed: s.role !== "development", items: result.items, sha256: sha256(text), counts: result.counts, rule: RULES[s.role] });
    }
    if (planFailed) {
      failed = true;
      continue;
    }
    mkdirSync(plan.dir, { recursive: true });
    for (const [i, s] of plan.sets.entries()) {
      const text = `${JSON.stringify(load(s), null, 2)}\n`;
      writeFileSync(path.join(plan.dir, frozen[i]!.file), frozen[i]!.sealed ? gzipSync(text, { level: 9 }) : text);
    }
    const manifest: Manifest = {
      version: plan.version,
      frozen: date,
      brief: "AUTHOR-BRIEF.md",
      authors: plan.authors,
      criteria: plan.criteria,
      notes: plan.notes,
      sets: frozen,
      earlier: plan.earlier.map((e) => ({ ...e, sha256: sha256(readFileSync(path.join(plan.dir, e.file))) })),
    };
    writeFileSync(path.join(plan.dir, "MANIFEST.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`${plan.dir}/MANIFEST.json written`);
  }
  if (failed) {
    console.error("\nNothing was frozen for a folder with problems. Correct the authors' files and run this again.");
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith("freeze-sets.ts")) void main();
