import { Badge } from "@/components/ui/badge";
import { usd, type FounderTestReadout } from "@/lib/ai/founder-test";

/**
 * Founder live testing (migration 134): what each founder answer is and costs, and how much of the approved caps is
 * used. The server sends a readout only for the founder's own account, so members never see either.
 */

/** Four decimal places: one answer usually costs a few cents or less. */
function fine(micros: number): string {
  return `$${(Math.max(0, micros) / 1_000_000).toFixed(4)}`;
}

/** "Live · $0.0123", "Test stand-in · $0.0300" or "Simulated". */
export function founderChipText(r: FounderTestReadout): string {
  if (r.source === "simulated") return "Simulated";
  return `${r.source === "live" ? "Live" : "Test stand-in"} · ${fine(r.answerMicros)}`;
}

/** "Founder testing: $0.41 of $2.00 approved · today $0.04 of $1.00"; unknown totals are said to be unavailable. */
export function founderTotalsText(r: FounderTestReadout): string {
  const part = (spent: number | null, cap: number | null) => (spent === null || cap === null ? null : `${usd(spent)} of ${usd(cap)}`);
  const total = part(r.totalMicros, r.totalCapMicros);
  const day = part(r.dayMicros, r.dayCapMicros);
  if (!total && !day) return "Founder testing: totals unavailable";
  return ["Founder testing:", total ? `${total} approved` : "total unavailable", "·", day ? `today ${day}` : "today unavailable"].join(" ");
}

export function FounderAnswerChip({ readout }: { readout: FounderTestReadout }) {
  return (
    <Badge variant={readout.source === "live" ? "default" : "secondary"} data-testid="founder-answer-chip" aria-label={`Founder testing answer: ${founderChipText(readout)}`}>
      {founderChipText(readout)}
    </Badge>
  );
}

export function FounderTestTotals({ readout }: { readout: FounderTestReadout }) {
  return (
    <div role="status" className="rounded-lg border border-gold-muted/50 bg-gold/5 px-3 py-2 text-xs text-muted-foreground" data-testid="founder-test-totals">
      {readout.notice && <p className="mb-1 font-medium text-foreground">{readout.notice}</p>}
      <p>{founderTotalsText(readout)}</p>
    </div>
  );
}
