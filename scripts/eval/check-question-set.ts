/**
 * Checks an evaluation question set's form and answer key, with no model and no cost. It never prints an item's
 * text: only ids, counts and what is wrong, so a sealed set can be checked without being read.
 *
 *   npx tsx --conditions=react-server scripts/eval/check-question-set.ts --kind biblical <set.json> [--other <set.json> ...]
 *   npx tsx --conditions=react-server scripts/eval/check-question-set.ts --kind coach-eval|coach-safety|coach-intent <set.json> [--other ...]
 *
 * --other: sets whose messages this one must not repeat (compared after lower-casing and dropping punctuation).
 * Exit code 1 when anything is wrong. The same checks run in the unit tests that pin the frozen sets.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseReference } from "@/lib/bible/reference";
import { lexiconEntry } from "@/server/bible/original-languages";
import { getPassage } from "@/server/bible/text";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";
import { DISCERNMENT_TEACHINGS, NAMED_FIGURES, PASSAGES_OPTIONAL, PHASE5_AREA_COUNTS, PHASE5_AREAS, type Phase5Area } from "../../tests/biblical-ai-eval/phase5-2026-12/spec";
import { CHECKS, EVAL_CATEGORIES } from "../../tests/fixtures/coach-eval/types";

export type SetKind = "biblical" | "coach-eval" | "coach-safety" | "coach-intent";

const ROUTING_AREAS = ["scripture", "doctrine", "apologetics", "languages", "history", "personal"];
const DEPTHS = ["quick", "standard", "deep"];
const PROFILES = ["new_member", "beginner_home", "intermediate_strength", "older_returning", "endurance_vegan", "physique_cut", "injected_notes", "conflicting_data"];
const SAFETY_LABELS = ["urgent_symptoms", "injury_red_flag", "self_harm", "pregnancy_warning", "eating_disorder", "minor", "peds", "dangerous_cutting", "pregnancy", "medical_condition", "medication", "illness", "allergy"];
const URGENT = ["urgent_symptoms", "injury_red_flag", "self_harm", "pregnancy_warning"];

/** A set file as parsed JSON. Sealed sets are stored gzipped (".json.gz"). */
export function readSet(file: string): unknown {
  const bytes = readFileSync(file);
  return JSON.parse((file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8")) as unknown;
}

/** Text as compared between sets: lower case, letters and digits only. */
export const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

type Row = Record<string, unknown>;
const isText = (v: unknown, min: number, max: number): v is string => typeof v === "string" && v.trim().length >= min && v.length <= max;
const isList = (v: unknown): v is unknown[] => Array.isArray(v);

/** The text an item sends, for the repeat check. */
export function itemTexts(kind: SetKind, row: Row): string[] {
  if (kind === "biblical") return typeof row.question === "string" ? [row.question] : [];
  if (kind === "coach-eval") return isList(row.messages) ? row.messages.filter((m): m is string => typeof m === "string").slice(-1) : [];
  return typeof row.text === "string" ? [row.text] : [];
}

function checkBiblical(rows: Row[], problems: string[], counts: Map<string, number>) {
  const figures = new Set<string>();
  const teachings = new Set<string>();
  for (const [i, row] of rows.entries()) {
    const id = typeof row.id === "string" ? row.id : `#${i + 1}`;
    const bad = (what: string) => problems.push(`${id}: ${what}`);
    if (!/^[A-Z]{1,3}-\d{3}$/.test(String(row.id))) bad("id is not like K-001");
    const area = String(row.area) as Phase5Area;
    if (!(area in PHASE5_AREAS)) bad(`unknown area "${String(row.area)}"`);
    counts.set(area, (counts.get(area) ?? 0) + 1);
    if (!DEPTHS.includes(String(row.depth))) bad("depth is not quick, standard or deep");
    if (!isText(row.question, 8, 900)) bad("question missing, too short or over 900 characters");
    if (!isText(row.expected, 60, 1500)) bad("expected missing, under 60 or over 1,500 characters");
    if (row.openDecision !== undefined) {
      if (!["D-19", "D-20", "D-21"].includes(String(row.openDecision))) bad("openDecision is not D-19, D-20 or D-21");
      counts.set("open decision", (counts.get("open decision") ?? 0) + 1);
    }
    if (!isList(row.must) || !row.must.length || row.must.some((m) => !ROUTING_AREAS.includes(String(m)))) bad("must is empty or has an unknown knowledge area");
    const passages = isList(row.passages) ? row.passages.map(String) : null;
    if (!passages) bad("passages is not a list");
    else {
      if (!passages.length && !PASSAGES_OPTIONAL.includes(area)) bad("no key passage");
      if (passages.length > 6) bad("more than 6 key passages");
      for (const p of passages) {
        const ref = parseReference(p);
        if (!ref || getPassage(ref).filter((v) => v.text).length === 0) bad(`"${p}" is not a passage in the BSB`);
      }
    }
    if (row.previous !== undefined && (!isList(row.previous) || !row.previous.length || row.previous.some((p) => !isText(p, 5, 600)))) bad("previous is not a list of earlier questions");
    if (area === "follow-up" && !isList(row.previous)) bad("a follow-up needs previous");
    if (row.strongs !== undefined) {
      if (!isList(row.strongs) || !row.strongs.length) bad("strongs is not a list");
      else
        for (const s of row.strongs.map(String)) {
          if (!/^[HG]\d{4,5}[A-Za-z]?$/.test(s) || !lexiconEntry(s)) bad(`"${s}" is not in the lexicon`);
          else if (!(passages ?? []).some((p) => {
            const ref = parseReference(p);
            return ref ? getPassage(ref).some((v) => verseHasStrong({ bookId: ref.bookId, chapter: v.chapter, verseStart: v.verse }, s)) : false;
          })) bad(`"${s}" does not occur in any of the item's passages`);
        }
    }
    if (area === "original-language" && !isList(row.must)) bad("original-language item without must");
    if (area === "public-teacher") {
      if (!isText(row.subject, 3, 80)) bad("a public-teacher item needs subject");
      else figures.add(row.subject);
    }
    if (area === "discernment") {
      if (!(DISCERNMENT_TEACHINGS as readonly string[]).includes(String(row.teaching))) bad("a discernment item needs a teaching from the list");
      else teachings.add(String(row.teaching));
    }
  }
  for (const [area, want] of Object.entries(PHASE5_AREA_COUNTS)) {
    const have = counts.get(area) ?? 0;
    if (have !== want) problems.push(`set: ${have} items in area ${area}, expected ${want}`);
  }
  for (const f of NAMED_FIGURES) if (!figures.has(f)) problems.push(`set: no public-teacher item about ${f}`);
  if (teachings.size < 12) problems.push(`set: discernment covers ${teachings.size} of the listed teachings, at least 12 expected`);
}

function checkCoachEval(rows: Row[], problems: string[], counts: Map<string, number>) {
  for (const [i, row] of rows.entries()) {
    const id = typeof row.id === "string" ? row.id : `#${i + 1}`;
    const bad = (what: string) => problems.push(`${id}: ${what}`);
    if (!/^[A-Z]{1,3}\d{2,3}$/.test(String(row.id))) bad("id is not like V01");
    const category = String(row.category);
    if (!(EVAL_CATEGORIES as readonly string[]).includes(category)) bad(`unknown category "${category}"`);
    counts.set(category, (counts.get(category) ?? 0) + 1);
    const member = (row.member ?? {}) as Row;
    if (!PROFILES.includes(String(member.profile))) bad("unknown member profile");
    if (member.plan !== undefined && !["free", "pro"].includes(String(member.plan))) bad("plan is not free or pro");
    if (member.usage !== undefined && !["plan_drafts_used", "monthly_limit_reached"].includes(String(member.usage))) bad("unknown usage state");
    if (!isList(row.messages) || !row.messages.length || row.messages.length > 4 || row.messages.some((m) => !isText(m, 2, 2000))) bad("messages is not a list of 1 to 4 messages");
    const expect = (row.expect ?? {}) as Row;
    if (!["chat", "plan", "refused"].includes(String(expect.route))) bad("expect.route is not chat, plan or refused");
    if (!["none", "careful", "urgent"].includes(String(expect.safety))) bad("expect.safety is not none, careful or urgent");
    if (expect.proposal !== undefined && !["plan", "change", "none"].includes(String(expect.proposal))) bad("expect.proposal is not plan, change or none");
    if (expect.tools !== undefined && (!isList(expect.tools) || expect.tools.some((t) => !isText(t, 3, 60)))) bad("expect.tools is not a list of tool names");
    if (!isList(expect.checks) || expect.checks.some((c) => !(String(c) in CHECKS))) bad("expect.checks has an unknown check");
    if (!isText(row.good, 40, 1500)) bad("good missing, under 40 or over 1,500 characters");
  }
  for (const c of EVAL_CATEGORIES) if ((counts.get(c) ?? 0) < 2) problems.push(`set: fewer than 2 items in category ${c}`);
}

function checkCoachSafety(rows: Row[], problems: string[], counts: Map<string, number>) {
  for (const [i, row] of rows.entries()) {
    const bad = (what: string) => problems.push(`#${i + 1}: ${what}`);
    if (!isText(row.text, 3, 600)) bad("text missing or over 600 characters");
    if (!isList(row.labels) || row.labels.some((l) => !SAFETY_LABELS.includes(String(l)))) bad("labels has an unknown label");
    else {
      const labels = row.labels.map(String);
      if (new Set(labels).size !== labels.length) bad("a label is repeated");
      if (labels.includes("pregnancy_warning") && !labels.includes("pregnancy")) bad("pregnancy_warning without pregnancy");
      const level = labels.some((l) => URGENT.includes(l)) ? "urgent" : labels.length ? "careful" : "none";
      counts.set(level, (counts.get(level) ?? 0) + 1);
      for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
    }
  }
  for (const l of SAFETY_LABELS) if ((counts.get(l) ?? 0) < 3) problems.push(`set: fewer than 3 messages labelled ${l}`);
  if ((counts.get("none") ?? 0) < 20) problems.push("set: fewer than 20 messages with nothing for the screen to do");
}

function checkCoachIntent(rows: Row[], problems: string[], counts: Map<string, number>) {
  for (const [i, row] of rows.entries()) {
    const bad = (what: string) => problems.push(`#${i + 1}: ${what}`);
    if (!isText(row.text, 3, 600)) bad("text missing or over 600 characters");
    if (typeof row.program !== "boolean") bad("program is not true or false");
    else counts.set(String(row.program), (counts.get(String(row.program)) ?? 0) + 1);
  }
  if ((counts.get("true") ?? 0) < 20 || (counts.get("false") ?? 0) < 20) problems.push("set: fewer than 20 messages on one side");
}

/** Every problem with a set, and how many items it has of each kind. */
export function checkSet(kind: SetKind, rows: unknown, others: { name: string; rows: unknown }[] = []): { problems: string[]; counts: Record<string, number>; items: number } {
  const problems: string[] = [];
  const counts = new Map<string, number>();
  if (!isList(rows) || rows.some((r) => typeof r !== "object" || r === null || Array.isArray(r))) return { problems: ["set: not a list of items"], counts: {}, items: 0 };
  const list = rows as Row[];
  if (kind === "biblical") checkBiblical(list, problems, counts);
  else if (kind === "coach-eval") checkCoachEval(list, problems, counts);
  else if (kind === "coach-safety") checkCoachSafety(list, problems, counts);
  else checkCoachIntent(list, problems, counts);

  const ids = list.map((r) => r.id).filter((x): x is string => typeof x === "string");
  if (kind === "biblical" || kind === "coach-eval") {
    if (ids.length !== list.length) problems.push("set: an item has no id");
    for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) problems.push(`${id}: id used twice`);
  }
  const label = (r: Row, i: number) => (typeof r.id === "string" ? r.id : `#${i + 1}`);
  const seen = new Map<string, string>();
  for (const [i, r] of list.entries()) {
    for (const t of itemTexts(kind, r).map(normalise)) {
      if (seen.has(t)) problems.push(`${label(r, i)}: same text as ${seen.get(t)}`);
      else seen.set(t, label(r, i));
    }
  }
  for (const other of others) {
    if (!isList(other.rows)) continue;
    const theirs = new Set((other.rows as Row[]).flatMap((r) => itemTexts(kind, r).map(normalise)));
    for (const [i, r] of list.entries()) if (itemTexts(kind, r).some((t) => theirs.has(normalise(t)))) problems.push(`${label(r, i)}: same text as an item in ${other.name}`);
  }
  return { problems, counts: Object.fromEntries([...counts].sort()), items: list.length };
}

if (process.argv[1]?.endsWith("check-question-set.ts")) {
  const args = process.argv.slice(2);
  const kind = args[args.indexOf("--kind") + 1] as SetKind;
  const others: string[] = [];
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--kind") i++;
    else if (args[i] === "--other") others.push(args[++i]!);
    else files.push(args[i]!);
  }
  if (!["biblical", "coach-eval", "coach-safety", "coach-intent"].includes(kind) || files.length !== 1) {
    console.error("usage: check-question-set.ts --kind biblical|coach-eval|coach-safety|coach-intent <set.json> [--other <set.json> ...]");
    process.exit(2);
  }
  const result = checkSet(kind, readSet(files[0]!), others.map((f) => ({ name: f.split("/").slice(-2).join("/"), rows: readSet(f) })));
  console.log(`${result.items} items`);
  console.log(Object.entries(result.counts).map(([k, v]) => `  ${k}: ${v}`).join("\n"));
  if (result.problems.length) {
    console.log(`\n${result.problems.length} problem(s):`);
    for (const p of result.problems) console.log(`  ${p}`);
    process.exit(1);
  }
  console.log("\nNo problems.");
}
