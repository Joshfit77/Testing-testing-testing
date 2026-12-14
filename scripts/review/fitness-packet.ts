/**
 * The fitness, nutrition and safety review: a review sheet for the professionals, the registry's fingerprints kept
 * current, and approvals recorded against the exact code approved. No API call, no cost.
 *
 *   npx tsx --conditions=react-server scripts/review/fitness-packet.ts status
 *   npx tsx --conditions=react-server scripts/review/fitness-packet.ts packet <out.md>
 *       The review sheet: every entry with file:line, current value, source, reviewers, status and the numbers in its code.
 *   npx tsx --conditions=react-server scripts/review/fitness-packet.ts refresh
 *       Records the current fingerprints after an edit. An approved entry whose code changed becomes "needs-re-review".
 *   npx tsx --conditions=react-server scripts/review/fitness-packet.ts approve <id> --date=YYYY-MM-DD --role="..." --record="..." [--fingerprint=<sha256>]
 *       Records an approval. --fingerprint is the one on the sheet the reviewer signed: if the code changed since, the
 *       approval is refused. Name the reviewer's role and where the signed review is kept, never the person.
 */
import { writeFileSync } from "node:fs";
import { RECORDS_PATH, REVIEWED_FILES, type RegistryRecords } from "@/lib/coach/review-registry";
import { recordProblems, statusFor } from "@/lib/review/approval";
import { coverageProblems, folderProblems, liveRegistry, readRecords, registryProblems } from "./fitness-registry";

const [command, ...rest] = process.argv.slice(2);
const flag = (name: string) => rest.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const live = liveRegistry();
const write = (r: RegistryRecords) => writeFileSync(RECORDS_PATH, `${JSON.stringify(r, null, 2)}\n`);
const NOTE =
  "Fitness, nutrition and safety review registry. Each entry's fingerprint is the SHA-256 of the code it pins (src/lib/coach/review-registry.ts). An approval holds the fingerprint the reviewer approved; when the code changes the entry needs review again. Maintained with scripts/review/fitness-packet.ts; checked by tests/unit/fitness-review-registry.test.ts. Approvals name the reviewer's role, never the reviewer.";

function load(): RegistryRecords {
  try {
    return readRecords();
  } catch {
    return { note: NOTE, items: [] };
  }
}

const allProblems = () => [
  ...registryProblems(load(), live),
  ...folderProblems(),
  ...Object.entries(REVIEWED_FILES).flatMap(([f, cfg]) => coverageProblems(f, cfg)),
];

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

if (command === "status") {
  for (const r of load().items) console.log(`${r.status.padEnd(16)} ${r.id}  ${r.fingerprint.slice(0, 12)}`);
  const problems = allProblems();
  for (const p of problems) console.log(`PROBLEM ${p}`);
  process.exitCode = problems.length ? 1 : 0;
} else if (command === "refresh") {
  const old = new Map(load().items.map((r) => [r.id, r]));
  const items = live.map((l) => {
    const approval = old.get(l.entry.id)?.approval ?? null;
    return { id: l.entry.id, title: l.entry.title, fingerprint: l.fingerprint, status: statusFor(l.fingerprint, approval), approval };
  });
  write({ note: NOTE, items });
  for (const r of items) console.log(`${r.status.padEnd(16)} ${r.id}`);
} else if (command === "approve") {
  const id = rest.find((a) => !a.startsWith("--"));
  const date = flag("date");
  const role = flag("role");
  const record = flag("record");
  const l = live.find((x) => x.entry.id === id);
  if (!l || !date || !role || !record) throw new Error("usage: approve <id> --date=YYYY-MM-DD --role=... --record=... [--fingerprint=...]");
  const signed = flag("fingerprint") ?? l.fingerprint;
  if (signed !== l.fingerprint) throw new Error(`${id}: the code has changed since the reviewer's sheet (${signed.slice(0, 12)} → ${l.fingerprint.slice(0, 12)}); send the new version for review.`);
  const records = load();
  const r = records.items.find((x) => x.id === id);
  if (!r) throw new Error(`${id}: not recorded; run refresh first`);
  r.approval = { date, reviewerRole: role, record, fingerprint: l.fingerprint };
  r.fingerprint = l.fingerprint;
  r.status = statusFor(r.fingerprint, r.approval);
  const problems = recordProblems(r.id, r, l.fingerprint);
  if (problems.length) throw new Error(problems.join("\n"));
  write(records);
  console.log(`${id}: approved ${date} (${l.fingerprint.slice(0, 12)})`);
} else if (command === "packet") {
  const out = rest[0];
  if (!out) throw new Error("usage: packet <out.md>");
  const status = new Map(load().items.map((r) => [r.id, r.status]));
  const lines = [
    "# Fitness, nutrition and safety review sheet",
    "",
    `Generated ${new Date().toISOString().slice(0, 10)} from the code. One row per registry entry. "Status" is the recorded review status; an approval is recorded against the fingerprint shown, and any later change to that code needs review again.`,
    "",
    "| Entry | Area | What | Where | Current value | Source | Reviewers | Status | Fingerprint |",
    "|---|---|---|---|---|---|---|---|---|",
    ...live.map((l) =>
      [
        "",
        `\`${l.entry.id}\``,
        l.entry.area,
        cell(l.entry.title),
        l.places.map((p) => `\`${p}\``).join("<br>"),
        cell(l.entry.current),
        cell(l.entry.source),
        l.entry.reviewers.join("; "),
        status.get(l.entry.id) ?? "not recorded",
        `\`${l.fingerprint.slice(0, 12)}\``,
        "",
      ].join(" | ").trim(),
    ),
    "",
    "## Questions engineering already has",
    "",
    ...live.filter((l) => l.entry.question).map((l) => `- \`${l.entry.id}\`: ${l.entry.question}`),
    "",
    "## Numbers in each rule set, by line",
    "",
    "For entries summarised in words, every number written in the pinned code, so nothing is hidden behind the summary.",
    "",
    ...live
      .filter((l) => l.entry.kind === "rules" && l.entry.pins.every((p) => p.names) && l.numbers.length)
      .flatMap((l) => [`- \`${l.entry.id}\`: ${l.numbers.map((n) => `${n.value} (${n.file.split("/").pop()}:${n.line})`).join(", ")}`]),
    "",
    "Whole files (safety recognition rules, the calorie guard, crisis replies, help lines, the model check, the equipment rule) are reviewed as files: their word lists are the rules.",
    "",
  ];
  writeFileSync(out, lines.join("\n"));
  console.log(`Wrote ${out} (${live.length} entries)`);
} else {
  throw new Error("usage: fitness-packet.ts status | packet <out.md> | refresh | approve <id> ...");
}
