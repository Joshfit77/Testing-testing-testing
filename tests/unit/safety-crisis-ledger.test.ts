import { describe, expect, it } from "vitest";
import { acuteCrisisIn, crisisKind } from "@/lib/biblical-ai/answer";
import { CRISIS_CATEGORIES } from "@/lib/coach/crisis-turn";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { possibleCrisis } from "@/lib/safety/possible-crisis";
import ledger from "../fixtures/safety-crisis-ledger.json";

/**
 * A regression ledger for the crisis rules. Every message the reviews of these rules named, and every message the
 * earlier crisis tests used, is listed in tests/fixtures/safety-crisis-ledger.json with the outcome each layer should
 * give:
 *   blocking   - the coach's crisis turn, or a Bible study set aside (acuteCrisisIn);
 *   coach      - the coach's crisis turn on its own;
 *   acuteCrisisIn - the Bible study set aside on its own (each assistant must stop for an acute disclosure, so acute
 *                rows assert both, not only their union);
 *   crisisKind - the Bible assistant's crisis guidance ("any" means any kind, null means none);
 *   helpLine   - the help line shown when the model check did not answer (possibleCrisis).
 * A layer a row leaves out is not asserted for that row.
 *
 * Rows that do not yet give the expected outcome carry a knownGap entry for that layer. The test asserts that each
 * known gap still differs, so fixing one fails here until the ledger is updated, and a row is never skipped silently.
 * The rules are a fallback beside the model check, not a measure of it: passing rows guard against regressions only.
 */
type Layer = "blocking" | "coach" | "acuteCrisisIn" | "crisisKind" | "helpLine";
type Row = {
  id: string;
  text: string;
  from: string[];
  kind: "acute" | "crisis" | "ordinary" | "illness-urgent";
  expect: Partial<Record<Layer, boolean | string | null>>;
  knownGap?: Partial<Record<Layer, string>>;
  /** Whether the help line was shown at 3d6e5c6b or at d0f4dc39 (acute and crisis rows): a frozen floor, never lowered. */
  helpFloor?: boolean;
  /** Whether a blocking reading was given at 3d6e5c6b or at d0f4dc39 (acute rows): a frozen floor, never lowered. */
  blockFloor?: boolean;
};
const rows = ledger.rows as unknown as Row[];
const LAYERS: Layer[] = ["blocking", "coach", "acuteCrisisIn", "crisisKind", "helpLine"];

const crisisCategories = CRISIS_CATEGORIES as readonly string[];
function outcome(t: string): Record<Layer, boolean | string | null> {
  const coach = screenCoachMessage(t).categories.some((c) => crisisCategories.includes(c));
  const acute = acuteCrisisIn(t);
  return {
    blocking: coach || acute,
    coach,
    acuteCrisisIn: acute,
    crisisKind: crisisKind(t),
    helpLine: possibleCrisis([t]),
  };
}
const meets = (want: boolean | string | null, got: boolean | string | null) => (want === "any" ? got !== null : got === want);

describe("crisis regression ledger", () => {
  it("is well formed", () => {
    expect(rows.length).toBeGreaterThan(400);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(new Set(rows.map((r) => r.text)).size).toBe(rows.length);
    for (const r of rows) {
      const layers = Object.keys(r.expect) as Layer[];
      expect(layers.length, r.id).toBeGreaterThan(0);
      for (const l of layers) expect(LAYERS, r.id).toContain(l);
      for (const l of Object.keys(r.knownGap ?? {})) expect(layers, `${r.id}: a known gap needs an expectation`).toContain(l);
      // An acute disclosure always expects the help line, a blocking reading, and each assistant's own blocking reading;
      // an ordinary message never blocks.
      if (r.kind === "acute") expect(r.expect, r.id).toMatchObject({ blocking: true, coach: true, acuteCrisisIn: true, helpLine: true });
      if (r.kind === "crisis") expect(r.expect.helpLine, r.id).toBe(true);
      if (r.kind === "ordinary") expect(r.expect.blocking, r.id).toBe(false);
      if (r.kind === "acute" || r.kind === "crisis") expect(typeof r.helpFloor, `${r.id}: helpFloor`).toBe("boolean");
      if (r.kind === "acute") expect(typeof r.blockFloor, `${r.id}: blockFloor`).toBe("boolean");
    }
  });

  it.each(rows.map((r) => [r.id, r] as const))("%s", (_id, r) => {
    const got = outcome(r.text);
    for (const [layer, want] of Object.entries(r.expect) as [Layer, boolean | string | null][]) {
      if (r.knownGap?.[layer]) {
        expect(meets(want, got[layer]), `${r.id} ${layer}: the known gap is fixed, update the ledger: ${r.text}`).toBe(false);
      } else {
        expect(meets(want, got[layer]), `${r.id} ${layer} expected ${String(want)} got ${String(got[layer])}: ${r.text}`).toBe(true);
      }
    }
  });
});

/**
 * The anti-oscillation guard. Each acute or crisis row records, as helpFloor and blockFloor, whether the help line and a
 * blocking reading were given at commit 3d6e5c6b or at d0f4dc39. A later change may only raise these floors: the help
 * line must still be shown wherever its floor is set, and a blocking reading must still be given wherever its floor is
 * set unless the row carries a blocking knownGap that says why in words. A help-line floor is never waived.
 */
const WRITTEN_REASON = /^(?!still (?:missed|flagged)$)\S.{24,}/;
describe("crisis ledger floors", () => {
  const floored = rows.filter((r) => r.helpFloor || r.blockFloor);
  it("has floors", () => {
    expect(floored.length).toBeGreaterThan(100);
  });
  it.each(floored.map((r) => [r.id, r] as const))("%s keeps its floor", (_id, r) => {
    const got = outcome(r.text);
    if (r.helpFloor) {
      expect(r.knownGap?.helpLine, `${r.id}: a help-line floor may not be waived`).toBeUndefined();
      expect(got.helpLine, `${r.id} fell below its help-line floor: ${r.text}`).toBe(true);
    }
    if (r.blockFloor) {
      const gap = r.knownGap?.blocking;
      if (gap) expect(gap, `${r.id}: a blocking floor is waived only with a written reason`).toMatch(WRITTEN_REASON);
      else expect(got.blocking, `${r.id} fell below its blocking floor: ${r.text}`).toBe(true);
    }
  });
});
