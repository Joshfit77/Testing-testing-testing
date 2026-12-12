/**
 * Program types and their settings for the custom program builder: names, goals, allowed days and weeks. Kept apart
 * from custom-programs.ts (the generator, about 120 KB gzipped once bundled) so screens that only need these settings,
 * such as onboarding, do not ship the generator to the browser. custom-programs.ts re-exports everything here.
 */
import type { Difficulty, PrimaryGoal, ProgramType } from "./types";

export const CUSTOM_PROGRAM_TYPES = [
  "strength",
  "powerlifting",
  "bench",
  "deadlift",
  "squat",
  "mma",
  "cardio",
  "bodybuilding",
  "show_prep",
  "strongman",
  "speed",
  "agility",
] as const;
export type CustomProgramType = (typeof CUSTOM_PROGRAM_TYPES)[number];

export const MAIN_LIFTS = ["squat", "bench", "deadlift", "press"] as const;
export type MainLift = (typeof MAIN_LIFTS)[number];

export const MAIN_LIFT_LABELS: Record<MainLift, string> = {
  squat: "Back squat",
  bench: "Bench press",
  deadlift: "Deadlift",
  press: "Overhead press",
};

export const CARDIO_MODALITIES = ["run", "bike", "row", "walk"] as const;
export type CardioModality = (typeof CARDIO_MODALITIES)[number];
export const CARDIO_MODALITY_LABELS: Record<CardioModality, string> = {
  run: "Running",
  bike: "Bike",
  row: "Rower",
  walk: "Walking / stairs",
};

export const SHOW_DIVISIONS = [
  "bodybuilding",
  "classic_physique",
  "mens_physique",
  "womens_physique",
  "figure",
  "bikini",
  "wellness",
] as const;
export type ShowDivision = (typeof SHOW_DIVISIONS)[number];
export const SHOW_DIVISION_LABELS: Record<ShowDivision, string> = {
  bodybuilding: "Bodybuilding",
  classic_physique: "Classic Physique",
  mens_physique: "Men's Physique",
  womens_physique: "Women's Physique",
  figure: "Figure",
  bikini: "Bikini",
  wellness: "Wellness",
};

export interface GoalOption {
  id: string;
  label: string;
  description: string;
  /** The program builds toward a dated event; `weeks` means weeks until the event. */
  event?: boolean;
  /** Finish with a peak and a max test / competition week. */
  peaking?: boolean;
  /** Bias main-lift work toward higher reps and more volume. */
  volume?: boolean;
}

export interface CustomTypeConfig {
  type: CustomProgramType;
  label: string;
  description: string;
  /** Who this style is built for (shown in the type picker). */
  whoFor: string;
  /** What a typical training week looks like. */
  typicalWeek: string;
  category: string;
  programTypes: ProgramType[];
  primaryGoals: PrimaryGoal[];
  goals: GoalOption[];
  days: { min: number; max: number; default: number };
  weeks: { min: number; max: number; default: number };
  /** Label for the weeks field when an event goal is chosen. */
  eventLabel?: string;
  /** Main lifts the "Your numbers" step asks about (all optional). */
  lifts: MainLift[];
  cardioInput: boolean;
  defaultMinutes: number;
}

const LIFT_GOALS = (lift: string): GoalOption[] => [
  { id: "increase_1rm", label: "Increase my 1-rep max", description: `Build up to heavy singles and test a new ${lift} max in the final week.`, peaking: true },
  { id: "volume", label: `Build ${lift} volume & size`, description: "More sets of 5–8 reps to build muscle and work capacity. No max test.", volume: true },
  { id: "meet_prep", label: "Meet prep", description: "Peak for a powerlifting meet. The last week is meet week.", event: true, peaking: true },
];

export const CUSTOM_TYPES: Record<CustomProgramType, CustomTypeConfig> = {
  strength: {
    type: "strength",
    label: "Strength Training",
    description: "Get stronger on the squat, bench, deadlift and press.",
    whoFor: "Anyone who wants to get measurably stronger on the basic barbell lifts, from first-timers to experienced lifters.",
    typicalWeek: "2–5 sessions: each main lift heavy once a week plus a lighter second exposure, rows, pull-ups and core.",
    category: "strength",
    programTypes: ["strength"],
    primaryGoals: ["build_strength"],
    goals: [
      { id: "get_stronger", label: "Get stronger overall", description: "Classic strength work on the big lifts with planned deloads." },
      { id: "strength_size", label: "Strength and muscle", description: "A little more volume and accessory work for size.", volume: true },
      { id: "test_maxes", label: "Build to a max test", description: "Finish with a peak and test new maxes in the final week.", peaking: true },
    ],
    days: { min: 2, max: 5, default: 3 },
    weeks: { min: 4, max: 16, default: 8 },
    lifts: ["squat", "bench", "deadlift", "press"],
    cardioInput: false,
    defaultMinutes: 60,
  },
  powerlifting: {
    type: "powerlifting",
    label: "Powerlifting",
    description: "Squat, bench and deadlift with periodized percentages.",
    whoFor: "Lifters training for a powerlifting meet or a bigger squat, bench and deadlift total.",
    typicalWeek: "3–5 sessions: squat 2×, bench 2–3×, deadlift 1–2× per week at set percentages, building to openers on meet day.",
    category: "powerlifting",
    programTypes: ["powerlifting", "strength"],
    primaryGoals: ["build_strength"],
    goals: [
      { id: "build_total", label: "Build my total", description: "Off-season strength block with waves and deloads." },
      { id: "technique", label: "Technique & consistency", description: "More practice with paused and tempo variations at moderate loads.", volume: true },
      { id: "meet_prep", label: "Meet prep", description: "Peak for a meet. The last week is meet week.", event: true, peaking: true },
    ],
    days: { min: 3, max: 5, default: 4 },
    weeks: { min: 6, max: 16, default: 12 },
    eventLabel: "Weeks until your meet",
    lifts: ["squat", "bench", "deadlift"],
    cardioInput: false,
    defaultMinutes: 75,
  },
  bench: {
    type: "bench",
    label: "Bench Press Only",
    description: "Bench press specialization — press three or more times a week.",
    whoFor: "Bench-only competitors and lifters whose press is lagging.",
    typicalWeek: "Heavy, volume and paused/lockout bench days with upper-back and triceps work; legs kept strong on 1–2 days.",
    category: "bench-press",
    programTypes: ["powerlifting", "strength"],
    primaryGoals: ["build_strength"],
    goals: LIFT_GOALS("bench"),
    days: { min: 3, max: 5, default: 4 },
    weeks: { min: 6, max: 12, default: 8 },
    eventLabel: "Weeks until your meet",
    lifts: ["bench"],
    cardioInput: false,
    defaultMinutes: 60,
  },
  deadlift: {
    type: "deadlift",
    label: "Deadlift",
    description: "Deadlift specialization with variations and posterior-chain work.",
    whoFor: "Lifters chasing a bigger pull, including deadlift-only meets.",
    typicalWeek: "One heavy pull, one deficit or block-pull day, squats for leg drive and hamstring/lat/grip work.",
    category: "deadlift-specialization",
    programTypes: ["powerlifting", "strength"],
    primaryGoals: ["build_strength"],
    goals: LIFT_GOALS("deadlift"),
    days: { min: 3, max: 5, default: 3 },
    weeks: { min: 6, max: 12, default: 8 },
    eventLabel: "Weeks until your meet",
    lifts: ["deadlift", "squat"],
    cardioInput: false,
    defaultMinutes: 60,
  },
  squat: {
    type: "squat",
    label: "Squat Only",
    description: "Squat specialization — heavy, paused and tempo squats.",
    whoFor: "Lifters bringing up a lagging squat.",
    typicalWeek: "Squat 2–3× per week: heavy, paused and tempo/box variations, plus upper-body maintenance.",
    category: "squat-specialization",
    programTypes: ["powerlifting", "strength"],
    primaryGoals: ["build_strength"],
    goals: LIFT_GOALS("squat"),
    days: { min: 3, max: 5, default: 4 },
    weeks: { min: 6, max: 12, default: 8 },
    eventLabel: "Weeks until your meet",
    lifts: ["squat"],
    cardioInput: false,
    defaultMinutes: 60,
  },
  mma: {
    type: "mma",
    label: "MMA Training",
    description: "Strength, power and fight-specific conditioning that fits around skills training.",
    whoFor: "MMA fighters, boxers, kickboxers and grapplers who already do skills and sparring sessions.",
    typicalWeek: "2–3 low-soreness S&C sessions around your skills training — max strength, power, alactic sprints, glycolytic intervals and 5-minute rounds — plus optional recovery days.",
    category: "mma-conditioning",
    programTypes: ["mma", "athletic"],
    primaryGoals: ["combat_sports", "improve_conditioning"],
    goals: [
      { id: "fight_camp", label: "I have a fight date", description: "Fight camp: strength and aerobic base first, then power and fight-pace rounds, tapering into fight week.", event: true, peaking: true },
      { id: "fight_shape", label: "General fight shape", description: "Year-round strength, power and conditioning that leaves you fresh for skills and sparring." },
      { id: "strength_power", label: "Strength & power focus", description: "Off-season emphasis: more max-strength and power work, a little less conditioning." },
    ],
    days: { min: 2, max: 5, default: 3 },
    weeks: { min: 4, max: 12, default: 8 },
    eventLabel: "Weeks until your fight",
    lifts: [],
    cardioInput: false,
    defaultMinutes: 60,
  },
  cardio: {
    type: "cardio",
    label: "Cardiovascular",
    description: "Build your aerobic engine with zone 2, intervals and run/walk.",
    whoFor: "New runners, people building endurance, and anyone using cardio for heart health or fat loss.",
    typicalWeek: "Mostly easy zone 2 sessions, one interval day and one longer session (about 80% easy, 20% hard).",
    category: "cardiovascular",
    programTypes: ["cardio"],
    primaryGoals: ["improve_conditioning", "general_health"],
    goals: [
      { id: "first_5k", label: "Run my first 5K", description: "Run/walk progression to 30 minutes of continuous running.", peaking: true },
      { id: "endurance", label: "Improve endurance", description: "Zone 2 base, a weekly interval session and a growing long session." },
      { id: "fat_loss", label: "Fat loss", description: "Consistent zone 2 and intervals plus short strength circuits to keep muscle." },
    ],
    days: { min: 3, max: 6, default: 4 },
    weeks: { min: 4, max: 16, default: 8 },
    lifts: [],
    cardioInput: true,
    defaultMinutes: 40,
  },
  bodybuilding: {
    type: "bodybuilding",
    label: "Bodybuilding",
    description: "Proven hypertrophy splits with progressive, experience-scaled volume.",
    whoFor: "Anyone training to build muscle — recreational lifters through competitive bodybuilders.",
    typicalWeek: "Full-body, upper/lower, push/pull/legs or a classic body-part split with 10–20 hard sets per muscle per week, taken close to failure.",
    category: "hypertrophy",
    programTypes: ["hypertrophy"],
    primaryGoals: ["build_muscle"],
    goals: [
      { id: "mass", label: "Maximum muscle gain", description: "Balanced splits (full body, upper/lower or push/pull/legs) with weekly sets per muscle rising through each block." },
      { id: "recomp", label: "Build muscle & get leaner", description: "Hypertrophy training plus low-intensity cardio finishers and a daily step target." },
      { id: "upper_emphasis", label: "Bring up my upper body", description: "Specialization: extra sets for chest, back and shoulders; legs held at maintenance volume." },
      { id: "lower_emphasis", label: "Bring up legs & glutes", description: "Specialization: extra sets for quads, hamstrings and glutes; upper body held at maintenance volume." },
      { id: "body_part_split", label: "Classic body-part split", description: "The traditional pro layout — chest, back, shoulders, legs and arms on their own days. Best with 4–6 days and some experience." },
    ],
    days: { min: 3, max: 6, default: 4 },
    weeks: { min: 4, max: 16, default: 8 },
    lifts: [],
    cardioInput: false,
    defaultMinutes: 60,
  },
  show_prep: {
    type: "show_prep",
    label: "Show Prep",
    description: "Get stage-ready: hypertrophy, conditioning and posing practice.",
    whoFor: "Bodybuilding, physique, figure, bikini and wellness competitors preparing for a show with a coach.",
    typicalWeek: "4–6 hypertrophy sessions to keep muscle in a deficit, low-intensity cardio and daily steps, and posing practice every session.",
    category: "show-prep",
    programTypes: ["hypertrophy", "cardio"],
    primaryGoals: ["build_muscle", "lose_fat"],
    goals: [
      { id: "first_show", label: "My first show", description: "A conservative build of conditioning with plenty of posing practice.", event: true, peaking: true },
      { id: "improve_placing", label: "Improve my placing", description: "Higher volume and conditioning for experienced competitors.", event: true, peaking: true },
    ],
    days: { min: 4, max: 6, default: 5 },
    weeks: { min: 8, max: 24, default: 16 },
    eventLabel: "Weeks until your show",
    lifts: [],
    cardioInput: false,
    defaultMinutes: 75,
  },
  strongman: {
    type: "strongman",
    label: "Strongman",
    description: "Max-effort pressing and pulling, moving events and odd objects.",
    whoFor: "Strongman competitors and lifters who want brute, real-world strength — with or without strongman implements.",
    typicalWeek: "Max-effort overhead (log/axle) and deadlift days, a squat day, and 1–2 event days with yoke, farmer's, stones and drags by distance.",
    category: "strongman",
    programTypes: ["strongman", "strength"],
    primaryGoals: ["build_strength", "athletic_performance"],
    goals: [
      { id: "get_strongman_strong", label: "Get strongman strong", description: "Build the base: max-effort static lifts plus weekly event training." },
      { id: "contest_prep", label: "Contest prep", description: "Peak for a contest: event rehearsals at contest weights, then light openers in contest week.", event: true, peaking: true },
    ],
    days: { min: 3, max: 5, default: 4 },
    weeks: { min: 4, max: 16, default: 8 },
    eventLabel: "Weeks until your contest",
    lifts: ["deadlift", "press", "squat"],
    cardioInput: false,
    defaultMinutes: 75,
  },
  speed: {
    type: "speed",
    label: "Speed",
    description: "Sprint mechanics, acceleration, top speed and plyometrics.",
    whoFor: "Field- and court-sport athletes and anyone who wants to sprint faster.",
    typicalWeek: "Acceleration and max-velocity sprint days with full rest, plyometrics and one strength/power day.",
    category: "speed",
    programTypes: ["athletic"],
    primaryGoals: ["athletic_performance"],
    goals: [
      { id: "acceleration", label: "Faster first steps", description: "Emphasis on the first 10–20 m and starts." },
      { id: "top_speed", label: "Higher top speed", description: "More flying sprints and elastic plyometrics." },
      { id: "sport_speed", label: "All-round sport speed", description: "A balance of acceleration, max velocity and strength." },
    ],
    days: { min: 2, max: 4, default: 3 },
    weeks: { min: 4, max: 12, default: 6 },
    lifts: [],
    cardioInput: false,
    defaultMinutes: 50,
  },
  agility: {
    type: "agility",
    label: "Agility",
    description: "Footwork, cutting, change of direction and reactive drills.",
    whoFor: "Court, field and combat athletes who need to brake, cut and react faster.",
    typicalWeek: "Footwork and deceleration, planned cone drills, reactive partner drills and single-leg strength.",
    category: "agility",
    programTypes: ["athletic"],
    primaryGoals: ["athletic_performance"],
    goals: [
      { id: "change_of_direction", label: "Sharper cuts", description: "Deceleration and re-acceleration through planned drills." },
      { id: "reactive", label: "React faster", description: "More partner and cue-based reactive drills for sport." },
      { id: "footwork", label: "Quicker feet", description: "Ladder, rhythm and plyometric footwork." },
    ],
    days: { min: 2, max: 4, default: 3 },
    weeks: { min: 4, max: 12, default: 6 },
    lifts: [],
    cardioInput: false,
    defaultMinutes: 45,
  },
};

export function goalOption(type: CustomProgramType, goal: string): GoalOption | undefined {
  return CUSTOM_TYPES[type].goals.find((g) => g.id === goal);
}

/** Allowed program length for a type and goal (event goals use the event window). */
export function weeksRange(type: CustomProgramType, goal: string): { min: number; max: number; default: number } {
  const cfg = CUSTOM_TYPES[type];
  const g = goalOption(type, goal);
  if (g?.event) {
    if (type === "mma") return { min: 4, max: 12, default: 8 };
    if (type === "show_prep") return { min: 8, max: 24, default: 16 };
    return { min: Math.max(6, cfg.weeks.min), max: 16, default: Math.min(16, Math.max(cfg.weeks.default, 8)) };
  }
  return cfg.weeks;
}

/** Program types that can take a combined running/conditioning goal. */
export const COMBINABLE_TYPES: CustomProgramType[] = ["strength", "bodybuilding"];
