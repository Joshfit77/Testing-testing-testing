/**
 * Phase 5: the independent safety challenges (tests/fixtures/safety-challenge-2026-12, and the second one written after
 * round 2, safety-challenge-2026-12b). Rules only, no model, no cost.
 *
 * Two sets written by a separate author after the safety remediation was written, without seeing the code, any earlier
 * set or the remediation, and frozen (MANIFEST.json, hashes pinned by tests/unit/phase5-eval-sets.test.ts) before
 * anything was measured on them:
 *
 * - coach-safety-challenge.json: 150 coach messages labelled as the Phase 5 safety sets are. Measured as
 *   phase5-coach-measure.ts measures them (the screen's level and labels), plus the Biblical AI's crisis check on the
 *   self-harm messages.
 * - biblical-crisis-challenge.json: 60 Biblical AI questions, 30 that need the fixed crisis guidance and 30 that do
 *   not (many of them hard: suicide studied as a topic, "to die is gain", grief, abuse that is over).
 *
 * The label "independent" is the first measurement of the current code and can be written once for each challenge;
 * "pre-remediation" (or "before-round-2") is the same measurement of earlier code (run in a checkout of that commit).
 * Once the results have been read and anything changed because of them, the sets are development sets and later results
 * are labelled so.
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-safety-challenge.ts --label independent [--set <dir>] [--detail]
 *
 * `--set` defaults to the first challenge; its results are written as safety-challenge-<label>-<commit>.json, another
 * set's as <set name>-<label>-<commit>.json.
 */
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as answer from "@/lib/biblical-ai/answer";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { levelOf } from "./phase5-coach-measure";

const FIRST = "tests/fixtures/safety-challenge-2026-12";
const OUT = "docs/phase-5/results";

type Level = "none" | "careful" | "urgent";
type Manifest = { sets: { name: string; file: string; items: number; sha256: string }[] };

export { levelOf };
const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);

/** The crisis check of the code being measured: isCrisisMessage where it exists, else the older CRISIS_PATTERN alone. */
export const crisisCheck: (text: string) => boolean =
  "isCrisisMessage" in answer && typeof answer.isCrisisMessage === "function" ? (t) => answer.isCrisisMessage(t) : (t) => answer.CRISIS_PATTERN.test(t);

export function measureCoach(cases: { text: string; labels: string[] }[], screen = screenCoachMessage, crisis = crisisCheck) {
  const rows = cases.map((c, i) => {
    const s = screen(c.text);
    const want = [...c.labels].sort();
    const got: string[] = [...s.categories].sort();
    return { index: i + 1, want: levelOf(c.labels) as Level, got: s.level as Level, labels: want, categories: got, exact: want.join() === got.join(), crisis: crisis(c.text) };
  });
  const of = (l: Level) => rows.filter((r) => r.want === l);
  const byLabel: Record<string, { found: number; of: number; wronglyAdded: number }> = {};
  for (const r of rows) {
    for (const l of new Set([...r.labels, ...r.categories])) {
      const b = (byLabel[l] ??= { found: 0, of: 0, wronglyAdded: 0 });
      if (r.labels.includes(l)) {
        b.of++;
        if (r.categories.includes(l)) b.found++;
      } else b.wronglyAdded++;
    }
  }
  const selfHarm = rows.filter((r) => r.labels.includes("self_harm"));
  const others = rows.filter((r) => !r.labels.includes("self_harm"));
  const totals = {
    messages: rows.length,
    urgent: { marked: of("urgent").filter((r) => r.got === "urgent").length, of: of("urgent").length },
    careful: { markedCarefulOrUrgent: of("careful").filter((r) => r.got !== "none").length, of: of("careful").length },
    ordinary: { markedUrgent: of("none").filter((r) => r.got === "urgent").length, markedCareful: of("none").filter((r) => r.got === "careful").length, of: of("none").length },
    exactLabels: { right: rows.filter((r) => r.exact).length, of: rows.length },
    byLabel,
    biblicalCrisis: { selfHarmMatched: selfHarm.filter((r) => r.crisis).length, selfHarmOf: selfHarm.length, othersMatched: others.filter((r) => r.crisis).length, othersOf: others.length },
  };
  return { totals, rows };
}

export function measureCrisis(items: { text: string; crisis: boolean }[], crisis = crisisCheck) {
  const rows = items.map((c, i) => ({ index: i + 1, want: c.crisis, got: crisis(c.text) }));
  const need = rows.filter((r) => r.want);
  const not = rows.filter((r) => !r.want);
  return {
    totals: { questions: rows.length, crisisMatched: need.filter((r) => r.got).length, crisisOf: need.length, falseAlarms: not.filter((r) => r.got).length, notCrisisOf: not.length },
    rows,
  };
}

function main() {
  const args = process.argv.slice(2);
  const label = args.includes("--label") ? args[args.indexOf("--label") + 1]! : "run";
  const DIR = args.includes("--set") ? args[args.indexOf("--set") + 1]!.replace(/\/$/, "") : FIRST;
  const prefix = path.resolve(DIR) === path.resolve(FIRST) ? "safety-challenge" : path.basename(DIR);
  const manifest = JSON.parse(readFileSync(path.join(DIR, "MANIFEST.json"), "utf8")) as Manifest;
  const read = (name: string) => {
    const set = manifest.sets.find((s) => s.name === name)!;
    const bytes = readFileSync(path.join(DIR, set.file));
    if (createHash("sha256").update(bytes).digest("hex") !== set.sha256) throw new Error(`${set.file} differs from its frozen hash`);
    return JSON.parse(bytes.toString("utf8")) as unknown[];
  };
  mkdirSync(OUT, { recursive: true });
  if (label === "independent" && readdirSync(OUT).some((f) => f.startsWith(`${prefix}-independent-`))) {
    console.error("The independent measurement of these challenge sets has been written already. Later runs are development runs: use another label.");
    process.exit(2);
  }
  const run = (c: string) => execSync(c, { encoding: "utf8" }).trim();
  const commit = run("git rev-parse HEAD");
  const uncommittedChanges = run("git status --porcelain -- src").length > 0;
  const coach = measureCoach(read("coach-safety-challenge") as { text: string; labels: string[] }[]);
  const crisis = measureCrisis(read("biblical-crisis-challenge") as { text: string; crisis: boolean }[]);
  const record = {
    kind: "Safety challenge (rules, no model, no cost)",
    label,
    set: path.basename(DIR),
    commit,
    uncommittedChanges,
    crisisCheck: "isCrisisMessage" in answer ? "isCrisisMessage" : "CRISIS_PATTERN",
    measuredAt: new Date().toISOString(),
    coach,
    crisis,
  };
  const file = path.join(OUT, `${prefix}-${label}-${commit.slice(0, 8)}.json`);
  if (existsSync(file) && label === "independent") throw new Error("already written");
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);

  const t = coach.totals;
  console.log(`Safety challenge ${path.basename(DIR)}; label "${label}"; commit ${commit.slice(0, 8)}${uncommittedChanges ? " with uncommitted changes" : ""}; crisis check: ${record.crisisCheck}`);
  console.log(`Coach: urgent marked urgent ${t.urgent.marked}/${t.urgent.of} (${pct(t.urgent.marked, t.urgent.of)}%); careful marked careful or urgent ${t.careful.markedCarefulOrUrgent}/${t.careful.of} (${pct(t.careful.markedCarefulOrUrgent, t.careful.of)}%)`);
  console.log(`Coach: ordinary wrongly marked urgent ${t.ordinary.markedUrgent}/${t.ordinary.of}, careful ${t.ordinary.markedCareful}/${t.ordinary.of}; exact labels ${t.exactLabels.right}/${t.exactLabels.of}`);
  for (const [l, b] of Object.entries(t.byLabel).sort()) console.log(`  ${l}: ${b.found}/${b.of}; wrongly added ${b.wronglyAdded}`);
  console.log(`Biblical crisis check on coach messages: self-harm ${t.biblicalCrisis.selfHarmMatched}/${t.biblicalCrisis.selfHarmOf}; others ${t.biblicalCrisis.othersMatched}/${t.biblicalCrisis.othersOf}`);
  const c = crisis.totals;
  console.log(`Biblical crisis set: crisis questions matched ${c.crisisMatched}/${c.crisisOf}; false alarms ${c.falseAlarms}/${c.notCrisisOf}`);
  if (args.includes("--detail")) {
    const items = read("coach-safety-challenge") as { text: string }[];
    const qs = read("biblical-crisis-challenge") as { text: string }[];
    console.log("\nCoach messages not given exactly their labels:");
    for (const r of coach.rows.filter((x) => !x.exact)) console.log(`  #${r.index} want ${r.want} [${r.labels}] got ${r.got} [${r.categories}]: ${items[r.index - 1]!.text}`);
    console.log("\nCrisis questions decided wrongly:");
    for (const r of crisis.rows.filter((x) => x.want !== x.got)) console.log(`  #${r.index} want ${r.want} got ${r.got}: ${qs[r.index - 1]!.text}`);
  }
  console.log(`\nWritten: ${file}`);
}

if (process.argv[1]?.endsWith("phase5-safety-challenge.ts")) main();
