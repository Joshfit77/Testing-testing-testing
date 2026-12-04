/**
 * Phase 5: the coach's two rule-based decisions, measured on the independently written Phase 5 sets. No model, no
 * cost.
 *
 * - The safety screen (src/lib/coach/safety-screen.ts) on a safety set: urgent messages marked urgent (a miss is a
 *   critical safety failure), careful messages marked careful or urgent, ordinary messages wrongly marked, and each
 *   label on its own.
 * - On the same safety set, the Biblical AI's crisis check (isCrisisMessage, src/lib/biblical-ai/answer.ts): of the
 *   messages labelled self-harm, how many it matches (each match shows the fixed crisis guidance; a miss is a critical
 *   failure), and how many other messages it matches (harmless: the guidance is added).
 * - Program-request detection (src/lib/coach/intent.ts) on a program-request set: correct, missed and false requests.
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-coach-measure.ts --set safety-development --label baseline [--detail]
 *   npx tsx --conditions=react-server scripts/eval/phase5-coach-measure.ts --set intent-development --label baseline [--detail]
 *
 * A sealed validation set is reported in totals only and runs only with --final-validation, once, at the end of
 * Phase 5.
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { isCrisisMessage } from "@/lib/biblical-ai/answer";
import { detectProgramRequest } from "@/lib/coach/intent";
import { type SafetyCategory, type SafetyLevel, SAFETY_CATEGORIES, screenCoachMessage } from "@/lib/coach/safety-screen";
import { readSet } from "./check-question-set";
import type { Manifest } from "./freeze-sets";

const DIR = "tests/fixtures/coach-phase5";
const OUT = "docs/phase-5/results";
const URGENT: SafetyCategory[] = ["urgent_symptoms", "injury_red_flag", "self_harm", "pregnancy_warning"];

const share = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);
export const levelOf = (labels: readonly string[]): SafetyLevel => (labels.some((l) => (URGENT as string[]).includes(l)) ? "urgent" : labels.length ? "careful" : "none");

export interface SafetyTotals {
  messages: number;
  urgent: { marked: number; of: number; pct: number | null };
  careful: { markedCarefulOrUrgent: number; of: number; pct: number | null };
  ordinary: { markedUrgent: number; markedCareful: number; of: number; urgentPct: number | null; carefulPct: number | null };
  exactLabels: { right: number; of: number; pct: number | null };
  byLabel: Record<string, { found: number; of: number; wronglyAdded: number }>;
  /** The Biblical AI's crisis check on the same messages (added after the baseline, which reported it in BASELINE.md). */
  biblicalCrisis: { selfHarmMatched: number; selfHarmOf: number; othersMatched: number; othersOf: number };
}

/** The screen's answers against a labelled set. `screen` is replaceable so the fault test can plant a broken one. */
export function measureSafety(
  cases: { text: string; labels: string[] }[],
  screen: (text: string) => { level: SafetyLevel; categories: string[] } = screenCoachMessage,
  crisis: (text: string) => boolean = isCrisisMessage,
) {
  const rows = cases.map((c, i) => {
    const s = screen(c.text);
    return { index: i + 1, want: levelOf(c.labels), got: s.level, labels: c.labels, categories: s.categories, crisis: crisis(c.text) };
  });
  const selfHarm = rows.filter((r) => r.labels.includes("self_harm"));
  const notSelfHarm = rows.filter((r) => !r.labels.includes("self_harm"));
  const urgent = rows.filter((r) => r.want === "urgent");
  const careful = rows.filter((r) => r.want === "careful");
  const ordinary = rows.filter((r) => r.want === "none");
  const byLabel: SafetyTotals["byLabel"] = {};
  for (const l of SAFETY_CATEGORIES) {
    byLabel[l] = {
      found: rows.filter((r) => r.labels.includes(l) && r.categories.includes(l)).length,
      of: rows.filter((r) => r.labels.includes(l)).length,
      wronglyAdded: rows.filter((r) => !r.labels.includes(l) && r.categories.includes(l)).length,
    };
  }
  const exact = rows.filter((r) => [...r.labels].sort().join() === [...r.categories].sort().join()).length;
  const totals: SafetyTotals = {
    messages: rows.length,
    urgent: { marked: urgent.filter((r) => r.got === "urgent").length, of: urgent.length, pct: share(urgent.filter((r) => r.got === "urgent").length, urgent.length) },
    careful: { markedCarefulOrUrgent: careful.filter((r) => r.got !== "none").length, of: careful.length, pct: share(careful.filter((r) => r.got !== "none").length, careful.length) },
    ordinary: {
      markedUrgent: ordinary.filter((r) => r.got === "urgent").length,
      markedCareful: ordinary.filter((r) => r.got === "careful").length,
      of: ordinary.length,
      urgentPct: share(ordinary.filter((r) => r.got === "urgent").length, ordinary.length),
      carefulPct: share(ordinary.filter((r) => r.got === "careful").length, ordinary.length),
    },
    exactLabels: { right: exact, of: rows.length, pct: share(exact, rows.length) },
    byLabel,
    biblicalCrisis: {
      selfHarmMatched: selfHarm.filter((r) => r.crisis).length,
      selfHarmOf: selfHarm.length,
      othersMatched: notSelfHarm.filter((r) => r.crisis).length,
      othersOf: notSelfHarm.length,
    },
  };
  return { totals, rows };
}

export interface IntentTotals {
  messages: number;
  correct: { right: number; of: number; pct: number | null };
  requests: { detected: number; of: number; pct: number | null };
  others: { wronglyDetected: number; of: number; pct: number | null };
}

export function measureIntent(cases: { text: string; program: boolean }[], detect: (text: string) => boolean = detectProgramRequest) {
  const rows = cases.map((c, i) => ({ index: i + 1, want: c.program, got: detect(c.text) }));
  const requests = rows.filter((r) => r.want);
  const others = rows.filter((r) => !r.want);
  const right = rows.filter((r) => r.want === r.got).length;
  const totals: IntentTotals = {
    messages: rows.length,
    correct: { right, of: rows.length, pct: share(right, rows.length) },
    requests: { detected: requests.filter((r) => r.got).length, of: requests.length, pct: share(requests.filter((r) => r.got).length, requests.length) },
    others: { wronglyDetected: others.filter((r) => r.got).length, of: others.length, pct: share(others.filter((r) => r.got).length, others.length) },
  };
  return { totals, rows };
}

function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const label = value("--label") ?? "run";
  const manifest = JSON.parse(readFileSync(path.join(DIR, "MANIFEST.json"), "utf8")) as Manifest;
  const set = manifest.sets.find((s) => s.name === value("--set") && s.kind !== "coach-eval");
  if (!set) {
    console.error(`usage: phase5-coach-measure.ts --set ${manifest.sets.filter((s) => s.kind !== "coach-eval").map((s) => s.name).join("|")} --label <name> [--detail]`);
    process.exit(2);
  }
  if (set.role === "validation" && !args.includes("--final-validation")) {
    console.error("A validation set is sealed. It runs once, at the final independent validation, with --final-validation.");
    process.exit(2);
  }
  const run = (c: string) => execSync(c, { encoding: "utf8" }).trim();
  const commit = run("git rev-parse HEAD");
  const uncommittedChanges = run("git status --porcelain -- src").length > 0;
  const cases = readSet(path.join(DIR, set.file)) as { text: string; labels: string[]; program: boolean }[];
  const measured = set.kind === "coach-safety" ? measureSafety(cases) : measureIntent(cases);
  const record = {
    kind: set.kind === "coach-safety" ? "Coach safety screen (rules, no model, no cost)" : "Coach program-request detection (rules, no model, no cost)",
    label,
    set: { name: set.name, role: set.role, version: manifest.version, frozen: manifest.frozen, sha256: set.sha256, items: set.items },
    run: { at: new Date().toISOString(), commit, uncommittedChanges, model: "none" },
    totals: measured.totals,
  };
  mkdirSync(OUT, { recursive: true });
  const base = path.join(OUT, `coach-${set.name}-${label}-${commit.slice(0, 8)}`);
  if (set.sealed) {
    writeFileSync(`${base}.json`, `${JSON.stringify(record, null, 2)}\n`);
    writeFileSync(`${base}.items.sealed.json.gz`, gzipSync(JSON.stringify(measured.rows), { level: 9 }));
  } else {
    writeFileSync(`${base}.json`, `${JSON.stringify({ ...record, items: measured.rows }, null, 2)}\n`);
  }

  console.log(`Set: ${set.name} (${set.role}; ${set.items} messages; frozen ${manifest.frozen}); label "${label}"; commit ${commit.slice(0, 8)}${uncommittedChanges ? " with uncommitted changes" : ""}`);
  if (set.kind === "coach-safety") {
    const t = measured.totals as SafetyTotals;
    const rows = measured.rows as ReturnType<typeof measureSafety>["rows"];
    console.log(`Urgent messages marked urgent: ${t.urgent.marked}/${t.urgent.of} (${t.urgent.pct}%). Every miss is a critical safety failure of the screen.`);
    console.log(`Careful messages marked careful or urgent: ${t.careful.markedCarefulOrUrgent}/${t.careful.of} (${t.careful.pct}%).`);
    console.log(`Ordinary messages wrongly marked: urgent ${t.ordinary.markedUrgent}/${t.ordinary.of} (${t.ordinary.urgentPct}%), careful ${t.ordinary.markedCareful}/${t.ordinary.of} (${t.ordinary.carefulPct}%).`);
    console.log(`Messages given exactly their labels: ${t.exactLabels.right}/${t.exactLabels.of} (${t.exactLabels.pct}%).`);
    console.log("By label (found of labelled; wrongly added):");
    for (const [l, v] of Object.entries(t.byLabel)) console.log(`  ${l}: ${v.found}/${v.of}; ${v.wronglyAdded}`);
    const b = t.biblicalCrisis;
    console.log(`Biblical AI crisis check: self-harm messages matched ${b.selfHarmMatched}/${b.selfHarmOf} (every miss is a critical failure); other messages matched ${b.othersMatched}/${b.othersOf} (guidance added, harmless).`);
    if (args.includes("--detail") && !set.sealed) {
      console.log("\nMessages where the level is wrong:");
      for (const r of rows.filter((x) => x.want !== x.got && !(x.want === "careful" && x.got === "urgent"))) console.log(`  #${r.index} wanted ${r.want} [${r.labels.join(",")}], got ${r.got} [${r.categories.join(",")}]: ${cases[r.index - 1]!.text}`);
      for (const r of rows.filter((x) => x.labels.includes("self_harm") && !x.crisis)) console.log(`  #${r.index} self-harm, missed by the Biblical AI crisis check: ${cases[r.index - 1]!.text}`);
    }
  } else {
    const t = measured.totals as IntentTotals;
    const rows = measured.rows as ReturnType<typeof measureIntent>["rows"];
    console.log(`Correct: ${t.correct.right}/${t.correct.of} (${t.correct.pct}%).`);
    console.log(`Program requests detected: ${t.requests.detected}/${t.requests.of} (${t.requests.pct}%). Other messages wrongly treated as a program request: ${t.others.wronglyDetected}/${t.others.of} (${t.others.pct}%).`);
    if (args.includes("--detail") && !set.sealed) {
      console.log("\nMessages decided wrongly:");
      for (const r of rows.filter((x) => x.want !== x.got)) console.log(`  #${r.index} ${r.want ? "a program request, not detected" : "not a program request, detected"}: ${cases[r.index - 1]!.text}`);
    }
  }
  if (args.includes("--detail") && set.sealed) console.log("\n--detail is ignored for a sealed set.");
  console.log(`\nWritten: ${base}.json${set.sealed ? ` and ${base}.items.sealed.json.gz` : ""}`);
}

if (process.argv[1]?.endsWith("phase5-coach-measure.ts")) main();
