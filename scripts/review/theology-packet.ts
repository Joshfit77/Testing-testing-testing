/**
 * The Biblical AI theological review: export the texts for the reviewer, keep the manifest's fingerprints current, and
 * record an approval against the exact text approved. No API call, no cost.
 *
 *   npx tsx --conditions=react-server scripts/review/theology-packet.ts status
 *   npx tsx --conditions=react-server scripts/review/theology-packet.ts packet <out.md>
 *       Writes every review item's exact text with its fingerprint and status, for the reviewer.
 *   npx tsx --conditions=react-server scripts/review/theology-packet.ts refresh
 *       Records the current fingerprints after an edit. An approved item whose text changed becomes "needs-re-review".
 *   npx tsx --conditions=react-server scripts/review/theology-packet.ts approve <id> --date=YYYY-MM-DD --role="..." --record="..." [--fingerprint=<sha256>]
 *       Records an approval. --fingerprint is the one printed in the packet the reviewer signed: if the text has changed
 *       since, the approval is refused. Name the reviewer's role and where the signed review is kept, never the person.
 */
import { writeFileSync } from "node:fs";
import { MANIFEST_PATH, type Manifest } from "@/lib/biblical-ai/review-manifest";
import { recordProblems, statusFor } from "@/lib/review/approval";
import { liveItems, manifestProblems, readManifest } from "./theology-manifest";

const [command, ...rest] = process.argv.slice(2);
const flag = (name: string) => rest.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const live = liveItems();
const write = (m: Manifest) => writeFileSync(MANIFEST_PATH, `${JSON.stringify(m, null, 2)}\n`);

function load(): Manifest {
  try {
    return readManifest();
  } catch {
    return { note: "", items: [] };
  }
}

const NOTE =
  "Biblical AI theological review. Each item's fingerprint is the SHA-256 of its exact text (src/lib/biblical-ai/review-manifest.ts). An approval holds the fingerprint the reviewer approved; when the text changes the item needs review again. Maintained with scripts/review/theology-packet.ts; checked by tests/unit/biblical-ai-review-manifest.test.ts. Approvals name the reviewer's role, never the reviewer.";

if (command === "status") {
  const m = readManifest();
  for (const r of m.items) console.log(`${r.status.padEnd(16)} ${r.id}  ${r.fingerprint.slice(0, 12)}`);
  const problems = manifestProblems(m, live);
  for (const p of problems) console.log(`PROBLEM ${p}`);
  process.exitCode = problems.length ? 1 : 0;
} else if (command === "refresh") {
  const old = new Map(load().items.map((r) => [r.id, r]));
  const items = live.map((l) => {
    const approval = old.get(l.item.id)?.approval ?? null;
    return { id: l.item.id, title: l.item.title, fingerprint: l.fingerprint, status: statusFor(l.fingerprint, approval), approval };
  });
  write({ note: NOTE, items });
  for (const r of items) console.log(`${r.status.padEnd(16)} ${r.id}`);
} else if (command === "approve") {
  const id = rest.find((a) => !a.startsWith("--"));
  const date = flag("date");
  const role = flag("role");
  const record = flag("record");
  const l = live.find((x) => x.item.id === id);
  if (!l || !date || !role || !record) throw new Error("usage: approve <id> --date=YYYY-MM-DD --role=... --record=... [--fingerprint=...]");
  const signed = flag("fingerprint") ?? l.fingerprint;
  if (signed !== l.fingerprint) throw new Error(`${id}: the text has changed since the reviewer's packet (${signed.slice(0, 12)} → ${l.fingerprint.slice(0, 12)}); send the new text for review.`);
  const m = load();
  const r = m.items.find((x) => x.id === id);
  if (!r) throw new Error(`${id}: not in the manifest; run refresh first`);
  r.approval = { date, reviewerRole: role, record, fingerprint: l.fingerprint };
  r.fingerprint = l.fingerprint;
  r.status = statusFor(r.fingerprint, r.approval);
  const problems = recordProblems(r.id, r, l.fingerprint);
  if (problems.length) throw new Error(problems.join("\n"));
  write(m);
  console.log(`${id}: approved ${date} (${l.fingerprint.slice(0, 12)})`);
} else if (command === "packet") {
  const out = rest[0];
  if (!out) throw new Error("usage: packet <out.md>");
  const m = load();
  const status = new Map(m.items.map((r) => [r.id, r.status]));
  const lines = [
    "# Biblical AI theological review: exact texts",
    "",
    `Generated ${new Date().toISOString().slice(0, 10)} from the code. Each section is the exact text the AI (or the member) receives. An approval is recorded against the fingerprint shown; any later change to the text needs review again.`,
    "",
    ...live.flatMap((l) => [
      `# ${l.item.title}`,
      "",
      `- Item: \`${l.item.id}\``,
      `- Fingerprint: \`${l.fingerprint}\``,
      `- Status: ${status.get(l.item.id) ?? "not recorded"}`,
      `- Reviewers: ${l.item.reviewers.join("; ")}`,
      `- Where: ${l.item.sources.join("; ")}`,
      `- Question: ${l.item.ask}`,
      "",
      "```text",
      l.text,
      "```",
      "",
    ]),
  ];
  writeFileSync(out, lines.join("\n"));
  console.log(`Wrote ${out} (${live.length} items)`);
} else {
  throw new Error("usage: theology-packet.ts status | packet <out.md> | refresh | approve <id> ...");
}
