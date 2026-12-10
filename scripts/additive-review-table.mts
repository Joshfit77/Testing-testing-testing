// Prints the table of additive claims that need a qualified reviewer (docs/phase-2/ADDITIVE-REVIEW.md), from the data
// itself, so the document cannot drift from what the app shows:
//   npx tsx --tsconfig tsconfig.json scripts/additive-review-table.mts
const ev = await import("../src/lib/additive-evidence.ts");
const fq = await import("../src/lib/food-quality.ts");
type E = { classes: string[]; strength?: string; regulatory?: string; concern?: string; affected?: string; dose?: string; sources: { label: string }[] };
const all = ev.ADDITIVE_EVIDENCE as Record<string, E>;
const names = fq.ADDITIVES as Record<string, { name: string }>;
// Group entries that share one evidence record (the six warning colours, the polyols, the sulphites, the phosphates…).
const groups = new Map<E, string[]>();
for (const [code, e] of Object.entries(all)) groups.set(e, [...(groups.get(e) ?? []), code]);
const esc = (s?: string) => (s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const rows: string[] = [];
let n = 0;
for (const [e, codes] of groups) {
  if (e.classes.length === 1 && e.classes[0] === "no_concern") continue;
  n++;
  const who = codes.map((c) => `${c.toUpperCase().replace(/^E/, "E ")} ${names[c]?.name ?? ""}`.trim()).join("; ");
  const claim = [e.regulatory && `**Regulators:** ${esc(e.regulatory)}`, e.concern && `**Concern:** ${esc(e.concern)}`, e.affected && `**Who:** ${esc(e.affected)}`, e.dose && `**Amount:** ${esc(e.dose)}`].filter(Boolean).join(" ");
  rows.push(`| ${n} | ${who} | ${e.classes.map((c) => ev.EVIDENCE_LABEL[c as keyof typeof ev.EVIDENCE_LABEL]).join("; ")} / ${ev.STRENGTH_LABEL[ev.evidenceStrength(e.classes as never, e.strength as never)]} | ${claim} | ${e.sources.map((s) => esc(s.label)).join("; ")} |`);
}
console.log(rows.join("\n"));
console.error(n, "claim groups;", [...groups].filter(([e]) => e.classes.length === 1 && e.classes[0] === "no_concern").reduce((a, [, c]) => a + c.length, 0), "no-concern codes");
