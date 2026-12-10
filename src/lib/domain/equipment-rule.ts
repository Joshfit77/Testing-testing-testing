/**
 * The app's one equipment rule (Phase 5, QC-3): whether a member's equipment allows an exercise and, when it doesn't,
 * what is missing, in words. The program builder (which also builds the sign-up program), the program ranking, the
 * coach's exercise search, swap, alternatives and plan check, and the evaluation harness all use it, as does the older
 * starter-program generator, which only its tests still call.
 *
 * How the catalog lists equipment: the implements an exercise can be done with, any one of which will do (a goblet
 * squat with dumbbells or a kettlebell), and what it is done on or from (a bench, a squat rack, a plyo box or step, a
 * mat).
 * - A listed bench, rack or box is needed too when the exercise is done with a free weight (a barbell, dumbbells, a
 *   kettlebell), but not for a bodyweight, machine or cable form: a bodyweight form has household stand-ins (a chair, a
 *   step, a sturdy table), and a machine or cable station is its own support.
 * - An exercise listed with only a bench, rack or box needs it (a back extension, a box jump).
 * - A mat is never needed (a towel or the floor will do).
 * - EQUIPMENT_NOTES records the exceptions the app's own text gives, each with its source: listed items an exercise can
 *   be done without, implements needed together, an item that stands in for a listed one, and a bench a free-weight
 *   form needs though the catalog names it only in the exercise's text. All but one come from the exercise's own text;
 *   the seated dumbbell shoulder press's comes from a program's note, while its own text names a bench.
 *
 * Before Phase 5, QC-3 the rule never required a listed bench, rack or box alongside an implement (a member who ticked
 * a barbell but not a rack could be given back squats; dumbbells but no bench, dumbbell bench presses), counted a band
 * alone for a band-assisted pull-up, and never required the bench or box of an exercise listed with nothing else; the
 * coach's exercise search used a different rule that needed every listed item. Every exercise-specific call here
 * follows the app's catalog and exercise text and has not been reviewed by a qualified exercise professional.
 */
import type { Equipment } from "./types";

/** Items an exercise is done on or from, rather than with. */
export const ACCESSORIES: readonly Equipment[] = ["bench", "rack", "box", "mat"];

/** Forms that are their own support: a listed bench, rack or box isn't needed for them. */
export const SELF_SUPPORTED: readonly Equipment[] = ["bodyweight", "machine", "cable"];

/** What every member has, whatever they ticked. */
const ALWAYS: readonly Equipment[] = ["bodyweight", "mat"];

export interface EquipmentNote {
  /** Listed items the exercise can be done without. */
  optional?: readonly Equipment[];
  /** The implements are all needed together, not alternatives. */
  together?: true;
  /** Items that stand in for a listed bench, rack or box. */
  standIns?: Partial<Record<Equipment, readonly Equipment[]>>;
  /** A bench, rack or box the free-weight forms need though the catalog names it only in the exercise's text. */
  freeWeightNeeds?: readonly Equipment[];
  /** Where the app says so: a file and its exact words. tests/unit/equipment-rule.test.ts checks the words are there. */
  source: string;
}

/** The exceptions, by exercise slug. */
export const EQUIPMENT_NOTES: Readonly<Record<string, EquipmentNote>> = {
  "band-assisted-pull-up": {
    together: true,
    source: 'src/data/exercise-details/base-a.ts: "Loop a resistance band around the bar, place one foot or knee in the loop, and hang with straight arms and shoulders set."',
  },
  "band-assisted-chin-up": {
    together: true,
    source: 'src/data/exercise-details/back-biceps.ts: "Hang underhand from the bar, hands about shoulder width, with one knee or foot in a band looped over the bar."',
  },
  "landmine-press": {
    optional: ["landmine"],
    source: 'src/data/exercise-details/base-a.ts: "Secure the bar in a landmine attachment or wedge it firmly in a corner."',
  },
  "landmine-rotation": {
    optional: ["landmine"],
    source: 'src/data/exercise-details/base-b.ts: "Secure the bar in a landmine unit or a corner where it can\'t slide."',
  },
  "one-arm-dumbbell-row": {
    optional: ["bench"],
    source: 'src/data/exercise-details/base-a.ts: "Use a stable flat bench, or brace your hand on a sturdy chair or box at home."',
  },
  // From a program's note: the exercise's own text says "Sit on an upright bench". Kept because the app already offers it
  // without a bench (the rule before Phase 5, QC-3 ignored benches); listed for the qualified reviewer.
  "seated-dumbbell-shoulder-press": {
    optional: ["bench"],
    source: 'src/data/program-catalog/endurance-mobility.ts: "Light dumbbells, seated on a bench or sturdy chair; ribs down, press to straight arms."',
  },
  "dumbbell-lying-triceps-extension": {
    optional: ["bench"],
    source: 'src/data/exercise-details/chest-triceps.ts: "It works on the floor too (a floor version) when no bench is available."',
  },
  // Blocks or bumper plates stand in for the rack's pins; the app doesn't list them, so a member with a barbell is assumed
  // to have plates.
  "block-pull": {
    optional: ["rack"],
    source: 'src/data/exercises.ts: "Set the bar on blocks or rack pins so it starts just below or at your knees."',
  },
  "box-squat": {
    standIns: { box: ["bench"] },
    source: 'src/data/exercise-details/base-b.ts: "Use a stable box or bench that won\'t slide, set at or slightly below parallel."',
  },
  // A towel, a strap, a broomstick or no weight at all stands in for these exercises' only listed implement.
  "supine-hamstring-stretch": {
    optional: ["band"],
    source: 'src/data/exercise-details/base-b.ts: "Use a band, strap or towel long enough to hold with relaxed shoulders."',
  },
  "band-pass-through": {
    optional: ["band"],
    source: 'src/data/exercise-details/base-b.ts: "Use a light, long resistance band or a broomstick."',
  },
  "incline-y-raise": {
    optional: ["dumbbell"],
    source: 'src/data/exercise-details/shoulders-core.ts: "Use very light dumbbells or no weight at first; plates or a band also work."',
  },
  "cable-chest-fly": {
    freeWeightNeeds: ["bench"],
    source: 'src/data/exercise-details/base-b.ts: "With no cables, use dumbbells lying on a flat or incline bench."',
  },
};

/** What a member is missing for an exercise. */
export interface EquipmentGap {
  /**
   * Implements the member lacks: any one will do, or all are needed when `together`. Empty when the member has an
   * implement and only what it is done on or from is missing.
   */
  implements: Equipment[];
  together: boolean;
  /** Each missing bench, rack or box, as its options: the listed item first, then what stands in for it. */
  accessories: Equipment[][];
  /** When `implements` is empty: the machine, cable or bodyweight forms that need no accessory. */
  orInstead: Equipment[];
}

const isSelfSupported = (e: Equipment) => SELF_SUPPORTED.includes(e);

/** null when the member's equipment allows the exercise; otherwise what is missing. */
export function equipmentGap(ex: { slug: string; equipment: readonly Equipment[] }, owned: readonly Equipment[]): EquipmentGap | null {
  const note = EQUIPMENT_NOTES[ex.slug];
  const have = new Set<Equipment>([...owned, ...ALWAYS]);
  const listed = ex.equipment.filter((e) => !note?.optional?.includes(e));
  const main = listed.filter((e) => !ACCESSORIES.includes(e));
  const needed = [...new Set([...listed.filter((e) => e !== "mat" && ACCESSORIES.includes(e)), ...(note?.freeWeightNeeds ?? [])])];
  const missing = needed.map((a) => [a, ...(note?.standIns?.[a] ?? [])]).filter((options) => !options.some((o) => have.has(o)));
  if (!main.length) return missing.length ? { implements: [], together: false, accessories: missing, orInstead: [] } : null;
  const together = note?.together === true;
  const lacking = main.filter((e) => !have.has(e));
  const usable = together ? (lacking.length ? [] : main) : main.filter((e) => have.has(e));
  if (!usable.length) {
    // No form is within reach: name the implements, with what the free-weight ones are done on or from.
    const freeWeight = together ? !main.some(isSelfSupported) : lacking.some((e) => !isSelfSupported(e));
    return { implements: lacking, together, accessories: freeWeight ? missing : [], orInstead: [] };
  }
  if (!missing.length || usable.some(isSelfSupported)) return null;
  return { implements: [], together, accessories: missing, orInstead: together ? [] : main.filter((e) => isSelfSupported(e) && !have.has(e)) };
}

/** Whether the member's equipment allows the exercise (equipmentGap finds nothing missing). */
export function isExerciseAvailable(ex: { slug: string; equipment: readonly Equipment[] }, owned: readonly Equipment[]): boolean {
  return equipmentGap(ex, owned) === null;
}

/** How each item is named in sentences ("Back Squat needs a barbell and a squat rack"). */
export const EQUIPMENT_PHRASES: Readonly<Record<Equipment, string>> = {
  bodyweight: "no equipment",
  barbell: "a barbell",
  dumbbell: "dumbbells",
  kettlebell: "a kettlebell",
  bench: "a bench",
  rack: "a squat rack",
  pull_up_bar: "a pull-up bar",
  cable: "a cable machine",
  machine: "a weight machine",
  band: "a resistance band",
  box: "a plyo box or step",
  medicine_ball: "a medicine ball",
  sled: "a sled",
  sandbag: "a sandbag",
  rower: "a rowing machine",
  bike: "an air or stationary bike",
  jump_rope: "a jump rope",
  heavy_bag: "a heavy bag",
  mat: "a mat",
  landmine: "a landmine",
  trap_bar: "a trap bar",
  battle_rope: "a battle rope",
  dip_station: "a dip station",
  ab_wheel: "an ab wheel",
  strongman_implements: "strongman implements",
};

/** "a", "a and b", "a, b and c" (or with "or"). */
const list = (items: string[], word: "and" | "or") => (items.length > 1 ? `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}` : (items[0] ?? ""));

/**
 * A gap in words: "a squat rack", "a barbell, a bench and a squat rack", "dumbbells or a kettlebell", "dumbbells and a
 * bench, or a weight machine", "a bench (or a cable machine)", "a squat rack and a plyo box or step (or a bench)".
 */
export function equipmentGapText(gap: EquipmentGap): string {
  const say = (e: Equipment) => EQUIPMENT_PHRASES[e];
  const option = (options: Equipment[]) => {
    const [first, ...rest] = options.map(say);
    return rest.length ? `${first} (or ${list(rest, "or")})` : (first ?? "");
  };
  const accessories = gap.accessories.map(option);
  if (!gap.implements.length) {
    const text = list(accessories, "and");
    return gap.orInstead.length ? `${text} (or ${list(gap.orInstead.map(say), "or")})` : text;
  }
  // Each way of doing it, with what a free-weight form is done on or from; "or" between the ways.
  const form = (implementsSaid: string[], selfSupported: boolean) => list([...implementsSaid, ...(selfSupported ? [] : accessories)], "and");
  const forms = gap.together ? [form(gap.implements.map(say), false)] : gap.implements.map((e) => form([say(e)], isSelfSupported(e)));
  return forms.some((f) => f.includes(" and ")) ? forms.join(", or ") : list(forms, "or");
}

/** What a bodyweight form is done on or under, when the rule doesn't count it as equipment. */
const SUPPORT_PHRASES: Partial<Record<Equipment, string>> = { bench: "a bench", box: "a box", rack: "a bar set in a rack" };

/**
 * What an exercise needs from a member with nothing, in words. A bodyweight form needs no equipment; one done on a
 * listed bench or box, or under a bar set in a rack, says so ("no equipment beyond a bench (or anything as sturdy)"),
 * because the rule counts a sturdy stand-in for those and the coach should still say what the form is done on.
 */
export function equipmentNeedsText(ex: { slug: string; equipment: readonly Equipment[] }): string {
  const gap = equipmentGap(ex, []);
  if (gap) return equipmentGapText(gap);
  const optional = EQUIPMENT_NOTES[ex.slug]?.optional ?? [];
  const supports = ex.equipment.filter((e) => !optional.includes(e)).flatMap((e) => SUPPORT_PHRASES[e] ?? []);
  return supports.length ? `no equipment beyond ${list(supports, "or")} (or anything as sturdy)` : "no equipment";
}
