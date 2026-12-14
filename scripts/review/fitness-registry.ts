/**
 * Reads the fitness, nutrition and safety review registry (src/lib/coach/review-registry.ts) against the code: each
 * entry's fingerprint and numbers, whether every threshold in the reviewed files is registered, and what is wrong with
 * the recorded statuses. Shared by tests/unit/fitness-review-registry.test.ts and scripts/review/fitness-packet.ts.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COVERED_FOLDERS, NOT_REVIEWED, PINNED_ONLY, RECORDS_PATH, REGISTRY, REVIEWED_FILES, type RegistryEntry, type RegistryRecords, type ReviewedFile } from "@/lib/coach/review-registry";
import { recordProblems } from "@/lib/review/approval";
import { capitalConstants, declarationCode, fileCode, lineOf, numbersIn, sha256, type NumberUse } from "./source-scan";

export interface PinnedNumber extends NumberUse {
  file: string;
}

export interface LiveEntry {
  entry: RegistryEntry;
  fingerprint: string;
  /** Every number written in the pinned code. */
  numbers: PinnedNumber[];
  /** Where each pin is: "file:line" for a declaration, the file for a whole file. */
  places: string[];
}

/** The code an entry pins, without comments: what its fingerprint covers. */
export function pinnedCode(entry: RegistryEntry): string {
  return entry.pins
    .flatMap((p) => (p.names ? p.names.map((n) => `// ${p.file}#${n}\n${declarationCode(p.file, n)}`) : [`// ${p.file}\n${fileCode(p.file)}`]))
    .join("\n\n");
}

export function liveEntry(entry: RegistryEntry): LiveEntry {
  const numbers = entry.pins.flatMap((p) =>
    numbersIn(p.file)
      .filter((n) => !p.names || (n.within !== null && p.names.includes(n.within)))
      .map((n) => ({ ...n, file: p.file })),
  );
  const places = entry.pins.flatMap((p) => (p.names ? p.names.map((n) => `${p.file}:${lineOf(p.file, n)}`) : [p.file]));
  return { entry, fingerprint: sha256(pinnedCode(entry)), numbers, places };
}

export const liveRegistry = (entries: readonly RegistryEntry[] = REGISTRY): LiveEntry[] => entries.map(liveEntry);

/** The numbers a text states ("1,200 kcal", "−0.5 kg", "15%"), with thousands separators and the minus sign read. */
function statedNumbers(text: string): Set<number> {
  return new Set([...text.replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])));
}

/** A number in the code is stated in the text as itself, or (a fraction) as a percentage. */
function stated(value: number, numbers: Set<number>): boolean {
  const v = Math.abs(value);
  return numbers.has(v) || (v < 1 && numbers.has(Math.round(v * 100 * 1000) / 1000));
}

/** For a "value" entry: the numbers in its code that its `current` text doesn't state. */
export function unstatedNumbers(l: LiveEntry): PinnedNumber[] {
  if (l.entry.kind !== "value") return [];
  const numbers = statedNumbers(l.entry.current);
  return l.numbers.filter((n) => n.value !== 0 && Math.abs(n.value) !== 1 && !stated(n.value, numbers));
}

/**
 * What in a reviewed file escapes review: a capital-named constant that is neither pinned nor listed as not a
 * threshold, or a number outside pinned code that isn't listed as a plain number. Also stale listings.
 */
export function coverageProblems(file: string, cfg: ReviewedFile, entries: readonly RegistryEntry[] = REGISTRY): string[] {
  const pins = entries.flatMap((e) => e.pins.filter((p) => p.file === file));
  if (pins.some((p) => !p.names)) {
    return cfg.notThresholds || cfg.plainNumbers ? [`${file}: pinned as a whole file, so it needs no listings in REVIEWED_FILES.`] : [];
  }
  const pinned = new Set(pins.flatMap((p) => p.names ?? []));
  const exempt = cfg.notThresholds ?? {};
  const problems: string[] = [];
  const capitals = capitalConstants(file);
  for (const c of capitals) {
    if (!pinned.has(c.name) && !Object.hasOwn(exempt, c.name)) problems.push(`${file}:${c.line}: ${c.name} is not in the review registry. Pin it in an entry (src/lib/coach/review-registry.ts), or list it in notThresholds with the reason.`);
  }
  for (const name of Object.keys(exempt)) {
    if (!capitals.some((c) => c.name === name)) problems.push(`${file}: notThresholds lists ${name}, which the file no longer declares.`);
    if (pinned.has(name)) problems.push(`${file}: ${name} is both pinned and listed as not a threshold.`);
  }
  const plain = new Set(cfg.plainNumbers?.values ?? []);
  // Numbers inside a capital-named constant are judged with the constant above.
  const capitalNames = new Set(capitals.map((c) => c.name));
  const loose = numbersIn(file).filter((n) => n.value !== 0 && n.value !== 1 && !(n.within && (pinned.has(n.within) || Object.hasOwn(exempt, n.within) || capitalNames.has(n.within))));
  for (const n of loose) {
    if (!plain.has(n.value)) problems.push(`${file}:${n.line}: the number ${n.value} (in ${n.within ?? "top-level code"}) is not in the review registry. Pin its declaration in an entry, or list it in plainNumbers with the reason.`);
  }
  for (const v of plain) if (!loose.some((n) => n.value === v)) problems.push(`${file}: plainNumbers lists ${v}, which no longer appears outside pinned code.`);
  return problems;
}

const tsFiles = (dir: string) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => join(dir, f).replace(/\\/g, "/"));

/** Files in the covered folders that are neither reviewed nor listed as holding no threshold; and stale listings. */
export function folderProblems(entries: readonly RegistryEntry[] = REGISTRY): string[] {
  const wholeFiles = new Set(entries.flatMap((e) => e.pins.filter((p) => !p.names).map((p) => p.file)));
  const reviewed = (f: string) => Object.hasOwn(REVIEWED_FILES, f) || wholeFiles.has(f);
  const problems: string[] = [];
  for (const dir of COVERED_FOLDERS) {
    for (const f of tsFiles(dir)) {
      if (!reviewed(f) && !Object.hasOwn(NOT_REVIEWED, f)) problems.push(`${f}: not in the review registry. Add it to REVIEWED_FILES (and register its thresholds) or to NOT_REVIEWED with the reason.`);
      if (reviewed(f) && Object.hasOwn(NOT_REVIEWED, f)) problems.push(`${f}: both reviewed and listed in NOT_REVIEWED.`);
    }
  }
  for (const f of Object.keys(NOT_REVIEWED)) if (!COVERED_FOLDERS.some((d) => f.startsWith(`${d}/`)) || !tsFiles(f.slice(0, f.lastIndexOf("/"))).includes(f)) problems.push(`${f}: listed in NOT_REVIEWED but not a file in a covered folder.`);
  for (const f of Object.keys(REVIEWED_FILES)) if (wholeFiles.has(f)) problems.push(`${f}: pinned as a whole file; remove it from REVIEWED_FILES.`);
  for (const e of entries)
    for (const p of e.pins)
      if (p.names && !wholeFiles.has(p.file) && !Object.hasOwn(REVIEWED_FILES, p.file) && !Object.hasOwn(PINNED_ONLY, p.file))
        problems.push(`${e.id}: ${p.file} is pinned in part, so it must be in REVIEWED_FILES (read in full) or PINNED_ONLY (with the reason).`);
  return problems;
}

export function readRecords(path: string = RECORDS_PATH): RegistryRecords {
  return JSON.parse(readFileSync(path, "utf8")) as RegistryRecords;
}

/** Everything wrong with the registry and its records. */
export function registryProblems(records: RegistryRecords, live: readonly LiveEntry[]): string[] {
  const problems: string[] = [];
  const ids = live.map((l) => l.entry.id);
  if (new Set(ids).size !== ids.length) problems.push("An entry id is used twice.");
  const recorded = new Map(records.items.map((r) => [r.id, r]));
  for (const l of live) {
    const r = recorded.get(l.entry.id);
    if (!r) {
      problems.push(`${l.entry.id}: not in ${RECORDS_PATH}. Run scripts/review/fitness-packet.ts refresh.`);
      continue;
    }
    if (r.title !== l.entry.title) problems.push(`${l.entry.id}: title in ${RECORDS_PATH} differs from review-registry.ts.`);
    problems.push(...recordProblems(l.entry.id, r, l.fingerprint));
    for (const n of unstatedNumbers(l)) problems.push(`${l.entry.id}: ${n.file}:${n.line} has ${n.value}, which its "current" text doesn't state.`);
  }
  for (const id of recorded.keys()) if (!ids.includes(id)) problems.push(`${id}: in ${RECORDS_PATH} but no longer an entry.`);
  return problems;
}
