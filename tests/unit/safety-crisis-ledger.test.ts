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
  /**
   * Frozen floors (acute and crisis rows), one per layer: whether the coach's crisis turn, acuteCrisisIn, a crisisKind and
   * the help line were given at commit 3d6e5c6b, d0f4dc39 or a57ea558. Never lowered.
   */
  coachFloor?: boolean;
  acuteFloor?: boolean;
  kindFloor?: boolean;
  helpFloor?: boolean;
};
const rows = ledger.rows as unknown as Row[];
const LAYERS: Layer[] = ["blocking", "coach", "acuteCrisisIn", "crisisKind", "helpLine"];
type Floor = "coachFloor" | "acuteFloor" | "kindFloor" | "helpFloor";
const FLOORS: [Floor, Layer][] = [
  ["coachFloor", "coach"],
  ["acuteFloor", "acuteCrisisIn"],
  ["kindFloor", "crisisKind"],
  ["helpFloor", "helpLine"],
];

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
    expect(rows.length).toBeGreaterThan(750);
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
      for (const [floor] of FLOORS) {
        if (r.kind === "acute" || r.kind === "crisis") expect(typeof r[floor], `${r.id}: ${floor}`).toBe("boolean");
        else expect(r[floor], `${r.id}: only acute and crisis rows carry floors`).toBeUndefined();
      }
      expect(r, `${r.id}: the union blocking floor was replaced by one floor per layer`).not.toHaveProperty("blockFloor");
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
 * The anti-oscillation guard. Each acute or crisis row records one floor per layer: whether the coach's crisis turn
 * (coachFloor), acuteCrisisIn (acuteFloor), a crisisKind (kindFloor) and the help line (helpFloor) were given at commit
 * 3d6e5c6b, d0f4dc39 or a57ea558. A later change may only raise these floors: each layer must still be given wherever
 * its floor is set. The help-line floor is never waived; another floor may be waived only by a knownGap on that layer
 * whose reason names one of those three commits and gives the cause in at least six words after "because".
 */
const FLOOR_COMMITS = ["3d6e5c6b", "d0f4dc39", "a57ea558"] as const;
const MIN_WORDS_AFTER_BECAUSE = 6;
/** Why a floor waiver's reason is not a written reason, or null when it is one. */
function waiverReasonProblem(reason: string): string | null {
  const commit = new RegExp(String.raw`\b(?:${FLOOR_COMMITS.join("|")})\b`);
  if (!commit.test(reason)) return `it must name one of the floor commits ${FLOOR_COMMITS.join(", ")}`;
  const cause = /\bbecause\b([\s\S]*)$/.exec(reason);
  if (!cause) return 'it must give the cause in a "because" clause';
  const words = (cause[1] ?? "").split(/\s+/).filter((w) => /[a-z]/i.test(w));
  if (words.length < MIN_WORDS_AFTER_BECAUSE) return `it must give at least ${MIN_WORDS_AFTER_BECAUSE} words after "because"`;
  return null;
}
describe("crisis ledger floors", () => {
  const floored = rows.filter((r) => FLOORS.some(([floor]) => r[floor]));
  it("accepts a floor waiver only with a written reason", () => {
    // Filler that the earlier check (any eight hex characters and the word "because") let through.
    expect(waiverReasonProblem("x 00000000 because")).not.toBeNull();
    expect(waiverReasonProblem("reviewed 20261213 because")).not.toBeNull();
    expect(waiverReasonProblem("met at 1c58b4d3 because the rule was narrowed for gym idioms")).not.toBeNull();
    expect(waiverReasonProblem("met at a57ea558 because it was narrowed")).not.toBeNull();
    expect(waiverReasonProblem("met at a57ea558 because 1 2 3 4 5 6")).not.toBeNull();
    expect(waiverReasonProblem("met at a57ea558 but no longer")).not.toBeNull();
    expect(
      waiverReasonProblem("met at a57ea558 but not now, because the stash rule was narrowed to spare pain-relief questions"),
    ).toBeNull();
  });
  it("has floors on every layer", () => {
    expect(floored.length).toBeGreaterThan(300);
    for (const [floor] of FLOORS) expect(rows.filter((r) => r[floor]).length, floor).toBeGreaterThan(200);
  });
  it.each(floored.map((r) => [r.id, r] as const))("%s keeps its floors", (_id, r) => {
    const got = outcome(r.text);
    const below: Floor[] = [];
    for (const [floor, layer] of FLOORS) {
      if (!r[floor]) continue;
      const gap = r.knownGap?.[layer];
      if (layer === "helpLine") expect(gap, `${r.id}: a help-line floor may not be waived`).toBeUndefined();
      if (gap) {
        expect(waiverReasonProblem(gap), `${r.id}: a ${floor} waiver needs a written reason: ${gap}`).toBeNull();
      } else if (got[layer] === null || got[layer] === false) {
        below.push(floor);
      }
    }
    expect(below, `${r.id} fell below its floors: ${r.text}`).toEqual([]);
  });
});
