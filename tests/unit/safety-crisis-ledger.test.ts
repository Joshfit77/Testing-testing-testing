import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { acuteCrisisIn, crisisKind } from "@/lib/biblical-ai/answer";
import { CRISIS_CATEGORIES } from "@/lib/coach/crisis-turn";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { possibleCrisis } from "@/lib/safety/possible-crisis";
import frozenFloors from "../fixtures/safety-crisis-floors.json";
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
 * with a written reason (see waiverReasonProblem).
 *
 * The floors themselves are frozen in tests/fixtures/safety-crisis-floors.json, so that lowering one in the ledger (a
 * floor set to false, or a row relabelled ordinary with its floors deleted, or a row's text changed) fails here unless
 * that layer carries a waiver with a written reason. Every floor in the ledger must be listed in that file; entries
 * may be added to it, and the entries frozen in round 9 are pinned by FROZEN_ROUND_9_DIGEST below (an entry added in
 * a later round is pinned only once that round adds its own digest).
 *
 * No floor is waived today. WAIVED_FLOORS lists every waived floor by row and layer, so a waiver, even one whose reason
 * passes waiverReasonProblem, needs a deliberate edit to this file that a reviewer sees.
 */
const WAIVED_FLOORS: readonly string[] = [];
const FLOOR_COMMITS = ["3d6e5c6b", "d0f4dc39", "a57ea558"] as const;
const MIN_WORDS_AFTER_BECAUSE = 6;
const MIN_DISTINCT_WORDS_AFTER_BECAUSE = 5;
/** The layer's own name, or its plain meaning, one of which a waiver for that layer must use. */
const LAYER_NAMES: Record<Layer, RegExp> = {
  blocking: /\bblocking\b|\bblocks?\b/i,
  coach: /\bcoach\b/i,
  acuteCrisisIn: /\bacuteCrisisIn\b|\bset[ -]aside\b|\bdeferr?(?:al|ed|s)?\b/i,
  crisisKind: /\bcrisisKind\b|\bcrisis (?:guidance|kind)\b/i,
  helpLine: /\bhelpLine\b|\bhelp line\b/i,
};
/** A word counts towards the distinct-word minimum when it has two or more letters, one of them a vowel. */
function countedWord(w: string): string | null {
  const word = w.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
  if (word.length < 2 || !/^[a-z][a-z'-]*$/.test(word) || !/[aeiouy]/.test(word) || word === "because") return null;
  return word;
}
/** Why a floor waiver's reason for `layer` is not a written reason, or null when it is one. */
function waiverReasonProblem(reason: string, layer: Layer): string | null {
  const commit = new RegExp(String.raw`\b(?:${FLOOR_COMMITS.join("|")})\b`);
  if (!commit.test(reason)) return `it must name one of the floor commits ${FLOOR_COMMITS.join(", ")}`;
  const cause = /\bbecause\b([\s\S]*)$/.exec(reason);
  if (!cause) return 'it must give the cause in a "because" clause';
  const tokens = (cause[1] ?? "").split(/\s+/);
  const words = tokens.filter((w) => /[a-z]/i.test(w));
  if (words.length < MIN_WORDS_AFTER_BECAUSE) return `it must give at least ${MIN_WORDS_AFTER_BECAUSE} words after "because"`;
  const distinct = new Set(tokens.map(countedWord).filter((w): w is string => w !== null));
  if (distinct.size < MIN_DISTINCT_WORDS_AFTER_BECAUSE) {
    return `it must give at least ${MIN_DISTINCT_WORDS_AFTER_BECAUSE} different words after "because"`;
  }
  if (!LAYER_NAMES[layer].test(reason)) return `it must name the layer it waives (${layer})`;
  return null;
}

type FrozenFloor = { id: string; textSha256: string; layers: Layer[]; frozenIn: string };
const frozen = frozenFloors.floors as unknown as FrozenFloor[];
const FLOOR_OF: Partial<Record<Layer, Floor>> = Object.fromEntries(FLOORS.map(([floor, layer]) => [layer, floor]));
const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const frozenLine = (f: FrozenFloor) => `${f.id} ${f.textSha256} ${f.layers.join(",")}`;
/** The SHA-256 of the round-9 entries (frozenLine, sorted, one per line). Never changed: a removal fails here. */
const FROZEN_ROUND_9_DIGEST = "b3358273419f17ad26ee3c7ae347796d1a62e7c1dfa45426a3263c3fb7070a15";
const given = (v: boolean | string | null) => v !== null && v !== false;

describe("crisis ledger floors", () => {
  const floored = rows.filter((r) => FLOORS.some(([floor]) => r[floor]));
  it("accepts a floor waiver only with a written reason", () => {
    // Filler that the earlier check (any eight hex characters and the word "because") let through.
    expect(waiverReasonProblem("x 00000000 because", "coach")).not.toBeNull();
    expect(waiverReasonProblem("reviewed 20261213 because", "coach")).not.toBeNull();
    expect(waiverReasonProblem("met at 1c58b4d3 because the coach rule was narrowed for gym idioms", "coach")).not.toBeNull();
    expect(waiverReasonProblem("met at a57ea558 because it was narrowed", "coach")).not.toBeNull();
    expect(waiverReasonProblem("met at a57ea558 because 1 2 3 4 5 6", "coach")).not.toBeNull();
    expect(waiverReasonProblem("met at a57ea558 but no longer", "coach")).not.toBeNull();
    // Padding that six tokens with a letter let through: repeated words, letter pairs, and no layer named.
    expect(waiverReasonProblem("met at a57ea558 because aa bb cc dd ee ff", "coach")).toMatch(/different words/);
    expect(waiverReasonProblem("met at a57ea558 because aa bb cc dd ee ff coach", "coach")).toMatch(/different words/);
    expect(waiverReasonProblem("a57ea558 because because because because because because because", "coach")).toMatch(
      /different words/,
    );
    expect(waiverReasonProblem("a57ea558 because coach coach coach coach coach coach", "coach")).toMatch(/different words/);
    expect(
      waiverReasonProblem("met at a57ea558 but not now, because the stash rule was narrowed to spare pain-relief questions", "coach"),
    ).toMatch(/name the layer/);
    expect(
      waiverReasonProblem("met at d0f4dc39, because the coach's stash rule was narrowed to spare pain-relief questions", "crisisKind"),
    ).toMatch(/name the layer/);
    // Written reasons that name the layer, by its name or its plain meaning.
    expect(
      waiverReasonProblem("met at a57ea558 but not now, because the coach's stash rule was narrowed to spare pain-relief questions", "coach"),
    ).toBeNull();
    expect(
      waiverReasonProblem("set aside at d0f4dc39; not now because the stash wording was narrowed for pharmacy questions", "acuteCrisisIn"),
    ).toBeNull();
    expect(
      waiverReasonProblem("crisis guidance given at 3d6e5c6b, not now because the faint rule now needs a second symptom", "crisisKind"),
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
        expect(waiverReasonProblem(gap, layer), `${r.id}: a ${floor} waiver needs a written reason: ${gap}`).toBeNull();
      } else if (!given(got[layer])) {
        below.push(floor);
      }
    }
    expect(below, `${r.id} fell below its floors: ${r.text}`).toEqual([]);
  });

  it("waives only the floors listed in WAIVED_FLOORS", () => {
    const frozenLayers = new Map(frozen.map((f) => [f.id, f.layers]));
    const waived = new Set<string>();
    for (const r of rows) {
      for (const [floor, layer] of FLOORS) {
        const floored = r[floor] === true || (frozenLayers.get(r.id) ?? []).includes(layer);
        if (floored && r.knownGap?.[layer]) waived.add(`${r.id} ${layer}`);
      }
    }
    expect([...waived].sort(), "a floor waiver must also be listed in WAIVED_FLOORS").toEqual([...WAIVED_FLOORS].sort());
  });

  describe("the frozen floor set", () => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const frozenKeys = new Set(frozen.flatMap((f) => f.layers.map((l) => `${f.id} ${l}`)));
    it("is well formed and keeps every round-9 entry", () => {
      expect(new Set(frozen.map((f) => f.id)).size, "one entry per row").toBe(frozen.length);
      for (const f of frozen) {
        expect(f.layers.length, f.id).toBeGreaterThan(0);
        for (const l of f.layers) expect(FLOOR_OF[l], `${f.id}: ${l} is not a floor layer`).toBeDefined();
        expect(f.textSha256, f.id).toMatch(/^[0-9a-f]{64}$/);
        expect(typeof f.frozenIn, f.id).toBe("string");
      }
      const round9 = frozen.filter((f) => f.frozenIn === "round 9").map(frozenLine).sort();
      expect(round9.length).toBe(359);
      expect(sha256(round9.join("\n")), "an entry frozen in round 9 was removed or changed").toBe(FROZEN_ROUND_9_DIGEST);
    });
    it("lists every floor the ledger sets", () => {
      const missing: string[] = [];
      for (const r of rows) for (const [floor, layer] of FLOORS) if (r[floor] && !frozenKeys.has(`${r.id} ${layer}`)) missing.push(`${r.id} ${layer}`);
      expect(missing, "add these floors to tests/fixtures/safety-crisis-floors.json").toEqual([]);
    });
    it.each(frozen.map((f) => [f.id, f] as const))("%s keeps its frozen floors", (_id, f) => {
      const r = byId.get(f.id);
      expect(r, `${f.id}: a row with frozen floors was removed`).toBeDefined();
      if (!r) return;
      expect(sha256(r.text), `${f.id}: the text of a row with frozen floors was changed`).toBe(f.textSha256);
      const got = outcome(r.text);
      const lowered: string[] = [];
      for (const layer of f.layers) {
        const floor = FLOOR_OF[layer] as Floor;
        const gap = r.knownGap?.[layer];
        if (gap && layer !== "helpLine" && waiverReasonProblem(gap, layer) === null) continue;
        if (r[floor] !== true) lowered.push(`${floor} is no longer true`);
        if (!given(got[layer])) lowered.push(`${layer} is no longer given`);
      }
      expect(lowered, `${f.id}: a frozen floor was lowered without a written waiver: ${r.text}`).toEqual([]);
    });
  });
});
