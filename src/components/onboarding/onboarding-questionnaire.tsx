"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, Dumbbell, HeartPulse, Loader2, MessageCircleQuestion, NotebookPen, Pencil, Route, Sparkles } from "lucide-react";
import { LatinCross } from "@/components/icons/latin-cross";
import { Notice } from "@/components/common/states";
import { applyDisplayPrefs, type TextSize } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Switch } from "@/components/ui/switch";
import { ACTIVITY_INFO, ACTIVITY_LEVELS, calorieBudget, defaultWeeklyRate, rateTowardGoal, WEEKLY_RATES_KG, type WeeklyRateKg } from "@/lib/domain/calorie-budget";
import { bmi, paceLabel, paceOptions } from "@/lib/domain/diary";
import { DIET_TYPES, DIETS, type DietType } from "@/lib/domain/diets";
import { BIOLOGICAL_SEX_PURPOSE, type BiologicalSex } from "@/lib/domain/nutrition";
import {
  dietaryPreferencesFor,
  EXPERIENCE_INFO,
  fittedSchedule,
  FOOD_RESTRICTION_LABELS,
  FOOD_RESTRICTIONS,
  GOAL_DESCRIPTIONS,
  goalPairing,
  isWeeklyRateKg,
  normaliseEquipment,
  ONBOARDING_STAGES,
  ONBOARDING_STEP_COUNT,
  paceConflict,
  TRAINING_PLACE_INFO,
  TRAINING_PLACES,
  weeklyTrainingTime,
  type FoodRestriction,
  type OnboardingDraft,
  type OnboardingStageId,
  type TrainingPlace,
} from "@/lib/domain/onboarding";
import { SESSION_MINUTES } from "@/lib/domain/starter-program-basics";
import {
  EQUIPMENT,
  EQUIPMENT_LABELS,
  EXPERIENCE_LEVELS,
  GOAL_LABELS,
  PRIMARY_GOALS,
  SECONDARY_GOAL_LABELS,
  SECONDARY_GOALS,
  type Equipment,
  type ExperienceLevel,
  type PrimaryGoal,
  type SecondaryGoal,
  type UnitSystem,
} from "@/lib/domain/types";
import { cmToFeetInches, displayWeight, feetInchesToCm, toKg, weightUnit } from "@/lib/domain/units";
import { cn } from "@/lib/utils";
import { completeOnboardingAction, saveOnboardingDraftAction } from "@/server/actions/onboarding";
import { biblicalAiShown, bodyDetailsNote } from "./ai-copy";

/** Goals where a target bodyweight matters; for the rest the goal-weight field starts hidden. */
const WEIGHT_GOALS: PrimaryGoal[] = ["lose_fat", "build_muscle", "general_health"];
/** The answers so far, kept for this tab so a reload doesn't start over (the account keeps its own copy too). */
const PROGRESS_KEY = "ngf.onboarding.progress.v2";

const TEXT_SIZES: { value: TextSize; label: string; sample: string }[] = [
  { value: "default", label: "Default", sample: "text-base" },
  { value: "large", label: "Large", sample: "text-lg" },
  { value: "xlarge", label: "Extra large", sample: "text-xl" },
];

interface Answers {
  name: string;
  sex: BiologicalSex | null;
  age: string;
  units: UnitSystem;
  feet: string;
  inches: string;
  cm: string;
  weight: string;
  goal: PrimaryGoal | null;
  secondGoal: SecondaryGoal | null;
  experience: ExperienceLevel | null;
  place: TrainingPlace | null;
  equipment: Equipment[];
  days: number;
  minutes: number;
  activity: (typeof ACTIVITY_LEVELS)[number] | null;
  showGoalWeight: boolean;
  goalWeight: string;
  pace: WeeklyRateKg;
  dietType: DietType;
  avoid: FoodRestriction[];
  textSize: TextSize;
  reduceMotion: boolean;
}

const emptyAnswers = (name: string): Answers => ({
  name,
  sex: null,
  age: "",
  units: "imperial",
  feet: "",
  inches: "",
  cm: "",
  weight: "",
  goal: null,
  secondGoal: null,
  experience: null,
  place: null,
  equipment: [],
  days: 3,
  minutes: 45,
  activity: null,
  showGoalWeight: false,
  goalWeight: "",
  pace: 0,
  dietType: "balanced",
  avoid: [],
  textSize: "default",
  reduceMotion: false,
});

/** A saved copy laid over the defaults. Only fields the copy actually has are taken (the copy is already validated). */
function withDraft(base: Answers, draft: OnboardingDraft): Answers {
  const { step: _step, pace, ...rest } = draft;
  const next: Answers = { ...base };
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) (next as unknown as Record<string, unknown>)[key] = value;
  if (isWeeklyRateKg(pace)) next.pace = pace;
  if (draft.name !== undefined && !draft.name.trim()) next.name = base.name;
  return next;
}

/** The device's time zone, so "today" in the app is the member's today. */
function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

function Choice({ selected, onClick, title, description, badge }: { selected: boolean; onClick: () => void; title: string; description?: string; badge?: string }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex min-h-12 w-full min-w-0 flex-col items-start gap-0.5 break-words rounded-xl border px-4 py-3 text-left transition-colors",
        selected ? "border-gold bg-gold/12" : "border-border bg-elevated hover:border-gold-muted",
      )}
    >
      {/* The words may break inside the card: at very large text a long word is wider than a phone's card, and
          without this it would push the whole page sideways. */}
      <span className={cn("flex max-w-full min-w-0 items-center gap-2 text-body font-semibold", selected && "text-gold-highlight")}>
        {selected && <Check className="size-4 shrink-0" aria-hidden />}
        <span className="min-w-0 hyphens-auto [overflow-wrap:anywhere]">{title}</span>
        {badge && <span className="rounded-full border border-gold-muted px-2 py-0.5 text-xs font-semibold uppercase tracking-wider text-gold">{badge}</span>}
      </span>
      {description && <span className="max-w-full min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">{description}</span>}
    </button>
  );
}

/** A group of choices with a visible label that also names the group for assistive technology. */
function Group({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className="space-y-2">
      <p className="t-label text-foreground">{label}</p>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      <div className={className ?? "grid gap-2 sm:grid-cols-2"}>{children}</div>
    </div>
  );
}

function SummaryRow({ label, value, onEdit }: { label: string; value: React.ReactNode; onEdit: () => void }) {
  // One group of a description list: the term, its value, and the Edit control as a second description, so the list
  // stays a valid list for assistive technology (a term and its descriptions directly inside the group).
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 py-3">
      <dt className="col-start-1 t-eyebrow text-muted-foreground [overflow-wrap:anywhere]">{label}</dt>
      <dd className="col-start-1 mt-0.5 min-w-0 text-body [overflow-wrap:anywhere]">{value}</dd>
      <dd className="col-start-2 row-span-2 row-start-1">
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} className="shrink-0" aria-label={`Edit ${label.toLowerCase()}`}>
          <Pencil aria-hidden /> Edit
        </Button>
      </dd>
    </div>
  );
}

/** A step's heading: the screen's h1, focusable so moving to a step moves focus to it. */
function StageTitle({ title, help, ref }: { title: string; help?: string; ref: React.Ref<HTMLHeadingElement> }) {
  return (
    <div>
      <h1 ref={ref} tabIndex={-1} className="font-display text-[1.625rem] font-bold leading-tight tracking-tight outline-none md:text-[1.75rem]">
        {title}
      </h1>
      {help && <p className="mt-1.5 text-body text-muted-foreground">{help}</p>}
    </div>
  );
}

function Verse({ verse }: { verse: { reference: string; text: string; translation: string } }) {
  return (
    <figure className="rounded-r-xl border-l-4 border-gold bg-[#15120b] px-4 py-3">
      <blockquote className="font-serif text-base text-[#f1ead6]">&ldquo;{verse.text}&rdquo;</blockquote>
      <figcaption className="mt-1 text-xs font-semibold text-gold">
        {verse.reference} ({verse.translation})
      </figcaption>
    </figure>
  );
}

export interface OnboardingQuestionnaireProps {
  userId: string;
  initialName: string;
  /** The unfinished answers kept on the account, already validated (empty for a first visit). */
  savedDraft: OnboardingDraft;
  /** The verse on the welcome screen and on the Faith screen: reference and BSB text, from the server. */
  welcomeVerse: { reference: string; text: string; translation: string };
  faithVerse: { reference: string; text: string; translation: string };
  /**
   * Whether the `biblical_ai` flag is on here (or, equally, AiRelease.biblical). The Biblical AI item is mentioned only
   * when it is AND the AI Coach is released to this member (`aiCoach`), because Biblical AI requests pass the same kill
   * switch and live-AI rule as the coach.
   */
  biblicalAi: boolean;
  /** Whether the AI Coach is released to this member (AiRelease.coach); it is only mentioned when it is. */
  aiCoach?: boolean;
}

/**
 * The first-time questionnaire: a welcome, six short steps of questions, a look at Faith, and a summary to review.
 * Answers stay in the browser until "Build my plan", which saves everything in one request. On the way they are kept
 * for this tab (session storage) and on the account (saveOnboardingDraftAction), so a reload, a closed app or another
 * device picks up where the member left off. The browser's Back and Forward buttons move between the steps.
 */
export function OnboardingQuestionnaire({ userId, initialName, savedDraft, welcomeVerse, faithVerse, biblicalAi, aiCoach = false }: OnboardingQuestionnaireProps) {
  const lastStage = ONBOARDING_STAGES.length - 1;
  const [a, setA] = useState<Answers>(() => withDraft(emptyAnswers(initialName), savedDraft));
  const [step, setStep] = useState(() => Math.min(lastStage, Math.max(0, savedDraft.step ?? 0)));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** From the summary: go and change one step, then come straight back. */
  const [returnToReview, setReturnToReview] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const set = useCallback((patch: Partial<Answers>) => setA((prev) => ({ ...prev, ...patch })), []);

  // ---- This tab's copy: restored once, then written on every change. Tied to the account, because age and weight
  // are health data and someone else signing up in the same tab must never see them.
  const saving = useRef(true);
  const restored = useRef(false);
  /**
   * The step restored from this tab's copy, for the history entry written just below. The tab's copy can be a step
   * ahead of the account's (that one is saved in the background), and `step` there still holds the account's.
   */
  const restoredStep = useRef<number | null>(null);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    try {
      const raw = window.sessionStorage.getItem(PROGRESS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as { owner?: unknown; step?: unknown; answers?: unknown };
      if (p.owner !== userId) {
        window.sessionStorage.removeItem(PROGRESS_KEY);
        return;
      }
      if (p.answers && typeof p.answers === "object") setA((prev) => ({ ...prev, ...(p.answers as Partial<Answers>) }));
      if (typeof p.step === "number" && Number.isInteger(p.step) && p.step >= 0 && p.step <= lastStage) {
        restoredStep.current = p.step;
        setStep(p.step);
      }
    } catch {
      /* unreadable or blocked storage: the account's copy (or a fresh start) is used */
    }
  }, [userId, lastStage]);
  const persistLocal = useCallback(() => {
    try {
      window.sessionStorage.setItem(PROGRESS_KEY, JSON.stringify({ owner: userId, step, answers: a }));
    } catch {
      /* storage full or blocked: the questionnaire still works */
    }
  }, [userId, step, a]);
  useEffect(() => {
    if (saving.current && restored.current) persistLocal();
  }, [persistLocal]);

  // ---- The account's copy: written when the member moves to another step. Best effort; never blocks.
  const saveToAccount = useCallback((at: number, answers: Answers) => {
    const { name, ...rest } = answers;
    void saveOnboardingDraftAction({ step: at, name: name.slice(0, 60), ...rest }).catch(() => undefined);
  }, []);

  // ---- The browser's Back and Forward move between steps (each step is a history entry with ?step=<id>).
  const stageAt = (i: number): OnboardingStageId => ONBOARDING_STAGES[Math.min(lastStage, Math.max(0, i))]!.id;
  useEffect(() => {
    // The step on screen: the tab's copy when it was restored above (it runs first), else the account's.
    window.history.replaceState(null, "", `?step=${stageAt(restoredStep.current ?? step)}`);
    const onPop = () => {
      const id = new URLSearchParams(window.location.search).get("step");
      const i = ONBOARDING_STAGES.findIndex((s) => s.id === id);
      if (i >= 0) {
        setError(null);
        setStep(i);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // Runs once: later steps push their own entries (go).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A new step starts at its heading, for the eye and for a screen reader.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  const current = stageAt(step);
  const unit = weightUnit(a.units);

  // ---- Derived values
  const heightCm = (): number | null => {
    if (a.units === "metric") return a.cm ? Number(a.cm) : null;
    if (!a.feet) return null;
    return feetInchesToCm(Number(a.feet), Number(a.inches || 0));
  };
  const weightKg = (): number | null => (a.weight && Number(a.weight) > 0 ? toKg(Number(a.weight), a.units) : null);
  const goalWeightKg = (): number | null => (a.showGoalWeight && a.goalWeight && Number(a.goalWeight) > 0 ? toKg(Number(a.goalWeight), a.units) : null);
  const options = paceOptions(WEEKLY_RATES_KG, weightKg(), goalWeightKg());
  const toward = rateTowardGoal(weightKg() ?? 0, goalWeightKg(), a.pace);
  const effectivePace: WeeklyRateKg = options.includes(a.pace) ? a.pace : options.includes(toward) ? toward : (options.find((r) => Math.abs(r) === 0.5) ?? options[0] ?? 0);
  const recommended = a.goal ? defaultWeeklyRate(a.goal) : null;
  const pairing = goalPairing(a.goal, a.secondGoal, current === "goals" ? null : a.days);
  const schedule = fittedSchedule(a.goal, a.days, a.experience, a.secondGoal);
  const equipment = useMemo(() => normaliseEquipment(a.equipment), [a.equipment]);
  const gwKg = goalWeightKg();
  const h = heightCm();
  const lowGoal = gwKg && h ? bmi(gwKg, h) < 18.5 : false;
  const estimate = useMemo(() => {
    const w = a.weight && Number(a.weight) > 0 ? toKg(Number(a.weight), a.units) : null;
    const height = a.units === "metric" ? (a.cm ? Number(a.cm) : null) : a.feet ? feetInchesToCm(Number(a.feet), Number(a.inches || 0)) : null;
    const age = Number(a.age);
    if (!a.sex || !a.goal || !a.activity || !w || !height || !Number.isInteger(age) || age < 18) return null;
    return calorieBudget({ sex: a.sex, age, heightCm: height, weightKg: w, activity: a.activity, weeklyChangeKg: effectivePace, goal: a.goal, diet: a.dietType });
  }, [a.sex, a.goal, a.activity, a.weight, a.units, a.cm, a.feet, a.inches, a.age, a.dietType, effectivePace]);

  // ---- Changes that carry other answers with them
  const switchUnits = (next: UnitSystem) => {
    if (next === a.units) return;
    const height = heightCm();
    const w = weightKg();
    const gw = a.goalWeight && Number(a.goalWeight) > 0 ? toKg(Number(a.goalWeight), a.units) : null;
    const patch: Partial<Answers> = { units: next };
    if (height) {
      if (next === "metric") patch.cm = String(Math.round(height));
      else {
        const fi = cmToFeetInches(height);
        patch.feet = String(fi.feet);
        patch.inches = String(fi.inches);
      }
    }
    if (w) patch.weight = String(displayWeight(w, next));
    if (gw) patch.goalWeight = String(displayWeight(gw, next));
    set(patch);
  };
  const chooseGoal = (g: PrimaryGoal) => set({ goal: g, secondGoal: a.secondGoal === g ? null : a.secondGoal, pace: defaultWeeklyRate(g), showGoalWeight: WEIGHT_GOALS.includes(g) });
  const choosePlace = (p: TrainingPlace) => set({ place: p, equipment: [...TRAINING_PLACE_INFO[p].equipment] });
  const toggleEquipment = (e: Equipment) => set({ equipment: equipment.includes(e) ? equipment.filter((x) => x !== e) : [...equipment, e] });
  const toggleAvoid = (r: FoodRestriction) => set({ avoid: a.avoid.includes(r) ? a.avoid.filter((x) => x !== r) : [...a.avoid, r] });
  const chooseTextSize = (t: TextSize) => {
    set({ textSize: t });
    applyDisplayPrefs(t, a.reduceMotion);
  };
  const chooseReduceMotion = (on: boolean) => {
    set({ reduceMotion: on });
    applyDisplayPrefs(a.textSize, on);
  };

  // ---- Validation: the same rules the server applies (onboardingPlanSchema), said in the member's words
  const validate = (id: OnboardingStageId): string | null => {
    switch (id) {
      case "welcome":
      case "faith":
      case "review":
        return null;
      case "about": {
        if (!a.name.trim()) return "Please enter your name.";
        if (!a.sex) return "Please choose Male or Female.";
        const age = Number(a.age);
        if (!a.age || !Number.isInteger(age)) return "Please enter your age in whole years.";
        if (age < 18) return "Narrow Gate Fitness is available to adults (18+) at launch.";
        if (age > 100) return "Please check your age.";
        if (a.units === "imperial" && a.inches && (Number(a.inches) < 0 || Number(a.inches) > 11)) return "Inches should be between 0 and 11.";
        const height = heightCm();
        if (!height || height < 90 || height > 260) return "Please enter a valid height.";
        const w = weightKg();
        return !w || w < 25 || w > 400 ? "Please enter a valid weight." : null;
      }
      case "goals":
        if (!a.goal) return "Choose your main goal.";
        return a.secondGoal && a.secondGoal === a.goal ? "Pick a different second goal, or leave it out." : null;
      case "experience":
        return a.experience ? null : "Choose the description that fits your training so far.";
      case "equipment":
        return a.place ? null : "Choose where you train.";
      case "schedule":
        return a.days >= 1 && a.days <= 7 && (SESSION_MINUTES as readonly number[]).includes(a.minutes) ? null : "Choose your days per week and session length.";
      case "nutrition": {
        if (!a.activity) return "Choose how active you are outside workouts.";
        if (a.showGoalWeight && a.goalWeight) {
          const g = goalWeightKg();
          if (!g || g < 25 || g > 400) return "Please enter a valid goal weight, or remove it.";
        }
        return null;
      }
    }
  };
  const firstInvalid = (upTo: number): { index: number; message: string } | null => {
    for (let i = 0; i < upTo; i++) {
      const message = validate(ONBOARDING_STAGES[i]!.id);
      if (message) return { index: i, message };
    }
    return null;
  };

  const go = (i: number) => {
    const target = Math.min(lastStage, Math.max(0, i));
    setError(null);
    setStep(target);
    window.history.pushState(null, "", `?step=${stageAt(target)}`);
    saveToAccount(target, a);
  };
  const back = () => go(step - 1);
  const edit = (id: OnboardingStageId) => {
    setReturnToReview(true);
    go(ONBOARDING_STAGES.findIndex((s) => s.id === id));
  };
  const continueFrom = () => {
    const message = validate(current);
    setError(message);
    if (message) return;
    if (returnToReview && current !== "review") {
      // Back to the summary only when every step still holds (changing a goal can leave a later answer to redo).
      const bad = firstInvalid(lastStage);
      setReturnToReview(false);
      go(bad ? bad.index : lastStage);
      if (bad) setError(bad.message);
      return;
    }
    go(step + 1);
  };

  const submit = () => {
    const bad = firstInvalid(lastStage);
    if (bad) {
      go(bad.index);
      setError(bad.message);
      return;
    }
    setError(null);
    saving.current = false;
    try {
      window.sessionStorage.removeItem(PROGRESS_KEY);
    } catch {
      /* storage unavailable: nothing to clear */
    }
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof completeOnboardingAction>>;
      try {
        res = await completeOnboardingAction({
          displayName: a.name.trim(),
          primaryGoal: a.goal!,
          sex: a.sex!,
          age: Number(a.age),
          unitSystem: a.units,
          heightCm: Math.round((heightCm() ?? 0) * 10) / 10,
          weightKg: weightKg()!,
          goalWeightKg: goalWeightKg(),
          weeklyChangeKg: effectivePace,
          activityLevel: a.activity!,
          experience: a.experience!,
          daysPerWeek: a.days,
          sessionMinutes: a.minutes,
          equipment,
          dietType: a.dietType,
          dietaryPreferences: dietaryPreferencesFor(a.dietType, a.avoid),
          secondaryGoal: a.secondGoal,
          textSize: a.textSize,
          reduceMotion: a.reduceMotion,
          timeZone: deviceTimeZone(),
        });
      } catch (err) {
        unstable_rethrow(err); // the success redirect to the plan summary must still happen
        // Offline, or the request never arrived: keep every answer (here and across a reload) and say so.
        saving.current = true;
        persistLocal();
        setError(typeof navigator !== "undefined" && !navigator.onLine ? "You're offline. Your answers are saved here: try again when you're connected." : "Something went wrong. Your answers are saved here: please try again.");
        return;
      }
      // On success the action redirects to the plan summary; we only get here on failure.
      if (res && !res.ok) {
        saving.current = true;
        persistLocal();
        setError(res.message ?? "Something went wrong. Please try again.");
      }
    });
  };

  const stage = ONBOARDING_STAGES[step]!;
  const conflict = paceConflict(a.goal, effectivePace);
  const placeInfo = a.place ? TRAINING_PLACE_INFO[a.place] : null;
  const extras = equipment.filter((e) => e !== "bodyweight");

  return (
    <div className="space-y-5">
      {current !== "welcome" && (
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="t-eyebrow text-muted-foreground" data-testid="onboarding-step">
              Step {step} of {ONBOARDING_STEP_COUNT}
            </span>
            <span className="t-eyebrow text-gold">{stage.title}</span>
          </div>
          <ProgressBar value={(step / ONBOARDING_STEP_COUNT) * 100} label="Onboarding progress" />
        </div>
      )}

      <form
        noValidate
        className={cn("rounded-2xl border border-border bg-card p-5 md:p-7 [&_input]:scroll-mb-28", current === "welcome" && "card-gold")}
        onSubmit={(e) => {
          e.preventDefault();
          if (current === "review") submit();
          else continueFrom();
        }}
      >
        {/* ------------------------------------------------------------------------------------------- welcome */}
        {current === "welcome" && (
          <div className="space-y-6" data-testid="onboarding-welcome">
            <div>
              <p className="t-eyebrow text-gold">Rooted in faith. Built for strength.</p>
              <h1 ref={heading} tabIndex={-1} className="mt-2 font-display text-[1.75rem] font-bold leading-tight tracking-tight outline-none [overflow-wrap:anywhere] md:text-4xl">
                Welcome to Narrow Gate Fitness
              </h1>
              <p className="mt-3 text-body text-muted-foreground">Train your body with discipline, care for your health as stewardship, and grow in faith day by day.</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-3" aria-label="What the app is built on">
              {[
                { icon: Dumbbell, title: "Discipline", body: "A program built around your goal, your schedule and your equipment." },
                { icon: HeartPulse, title: "Stewardship", body: "Honest nutrition targets, rest and recovery." },
                { icon: LatinCross, title: "Faith", body: "Scripture, prayer and devotionals alongside your training." },
              ].map((p) => (
                // min-w-0 and wrapping: at 200% text "Stewardship" is wider than a phone's card, and would push the page sideways.
                <li key={p.title} className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-elevated/50 p-4 sm:block">
                  <p.icon className="mt-0.5 size-6 shrink-0 text-gold" aria-hidden />
                  <span className="block min-w-0 hyphens-auto [overflow-wrap:anywhere]">
                    <span className="block text-body font-semibold sm:mt-2">{p.title}</span>
                    <span className="mt-0.5 block text-sm text-muted-foreground sm:mt-1">{p.body}</span>
                  </span>
                </li>
              ))}
            </ul>
            <Verse verse={welcomeVerse} />
            <p className="text-sm text-muted-foreground">Next: a few short steps about you, your goals and your week, then your plan. About three minutes, and you can change any answer later.</p>
          </div>
        )}

        {/* --------------------------------------------------------------------------------------------- about */}
        {current === "about" && (
          <div className="space-y-5">
            <StageTitle ref={heading} title="About you" help="The basics for your program and your calorie estimate. Kept private to your account." />
            <div className="max-w-sm space-y-2">
              <Label htmlFor="ob-name">What should we call you?</Label>
              <Input id="ob-name" value={a.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} autoComplete="given-name" autoCapitalize="words" enterKeyHint="next" />
            </div>
            <div className="space-y-2">
              <p id="ob-sex-label" className="text-sm font-medium">
                Biological sex
              </p>
              <div className="grid max-w-sm grid-cols-2 gap-2" role="group" aria-labelledby="ob-sex-label">
                <Choice selected={a.sex === "male"} onClick={() => set({ sex: "male" })} title="Male" />
                <Choice selected={a.sex === "female"} onClick={() => set({ sex: "female" })} title="Female" />
              </div>
              <p className="text-sm text-muted-foreground">{BIOLOGICAL_SEX_PURPOSE}</p>
            </div>
            <div className="max-w-40 space-y-2">
              <Label htmlFor="ob-age">Age</Label>
              <Input id="ob-age" type="number" inputMode="numeric" min={18} max={100} value={a.age} onChange={(e) => set({ age: e.target.value })} enterKeyHint="next" />
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Units</p>
              <div className="grid max-w-sm grid-cols-2 gap-2" role="group" aria-label="Units">
                <Choice selected={a.units === "imperial"} onClick={() => switchUnits("imperial")} title="lb / ft" />
                <Choice selected={a.units === "metric"} onClick={() => switchUnits("metric")} title="kg / cm" />
              </div>
              <p className="text-sm text-muted-foreground">Also how weights show across the app. You can change it later.</p>
            </div>
            {a.units === "imperial" ? (
              <div className="grid max-w-72 grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="ob-ft">Height (ft)</Label>
                  <Input id="ob-ft" type="number" inputMode="numeric" min={3} max={8} value={a.feet} onChange={(e) => set({ feet: e.target.value })} enterKeyHint="next" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ob-in">Height (in)</Label>
                  <Input id="ob-in" type="number" inputMode="numeric" min={0} max={11} value={a.inches} onChange={(e) => set({ inches: e.target.value })} enterKeyHint="next" />
                </div>
              </div>
            ) : (
              <div className="max-w-40 space-y-2">
                <Label htmlFor="ob-cm">Height (cm)</Label>
                <Input id="ob-cm" type="number" inputMode="decimal" min={90} max={260} value={a.cm} onChange={(e) => set({ cm: e.target.value })} enterKeyHint="next" />
              </div>
            )}
            <div className="max-w-48 space-y-2">
              <Label htmlFor="ob-weight">Current weight ({unit})</Label>
              <Input id="ob-weight" type="number" inputMode="decimal" step="0.1" value={a.weight} onChange={(e) => set({ weight: e.target.value })} enterKeyHint="done" />
              <p className="text-sm text-muted-foreground">Saved as your first bodyweight entry, so you can see your progress.</p>
            </div>
            <p className="text-sm text-muted-foreground" data-testid="body-details-note">
              {bodyDetailsNote(aiCoach)}
            </p>
          </div>
        )}

        {/* --------------------------------------------------------------------------------------------- goals */}
        {current === "goals" && (
          <div className="space-y-5">
            <StageTitle ref={heading} title="What are you training for?" help="Your first program and your calorie estimate are built around your main goal." />
            <Group label="Main goal">
              {PRIMARY_GOALS.map((g) => (
                <Choice key={g} selected={a.goal === g} onClick={() => chooseGoal(g)} title={GOAL_LABELS[g]} description={GOAL_DESCRIPTIONS[g]} />
              ))}
            </Group>
            {a.goal && (
              // Compact: each goal was described in the list above, and what a second goal changes is said in the note
              // below as soon as one is chosen. Eight more full cards made this step twice as long. Two to a row where
              // two fit (the width is in text units, so at very large text they stack instead of squeezing).
              <Group label="Second goal" hint="Optional. Tap one to add it, tap it again to remove it." className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-2">
                {SECONDARY_GOALS.filter((g) => g !== a.goal).map((g) => (
                  <Choice key={g} selected={a.secondGoal === g} onClick={() => set({ secondGoal: a.secondGoal === g ? null : g })} title={SECONDARY_GOAL_LABELS[g]} />
                ))}
              </Group>
            )}
            <div aria-live="polite" data-testid="goal-pairing">
              {pairing.kind !== "none" && <Notice tone={pairing.kind === "tension" ? "warning" : "info"}>{pairing.text}</Notice>}
            </div>
          </div>
        )}

        {/* ---------------------------------------------------------------------------------------- experience */}
        {current === "experience" && (
          <div className="space-y-5">
            <StageTitle ref={heading} title="How much training have you done?" help="Pick the description that fits what you've actually done. It sets your starting loads and how fast the program moves." />
            <Group label="Training experience" className="grid gap-2">
              {EXPERIENCE_LEVELS.map((x) => (
                <Choice key={x} selected={a.experience === x} onClick={() => set({ experience: x })} title={EXPERIENCE_INFO[x].title} description={EXPERIENCE_INFO[x].description} />
              ))}
            </Group>
          </div>
        )}

        {/* ----------------------------------------------------------------------------------------- equipment */}
        {current === "equipment" && (
          <div className="space-y-5">
            <StageTitle ref={heading} title="Where do you train?" help="Your program only uses exercises you have the equipment for." />
            <Group label="Training place">
              {TRAINING_PLACES.map((p) => (
                <Choice key={p} selected={a.place === p} onClick={() => choosePlace(p)} title={TRAINING_PLACE_INFO[p].title} description={TRAINING_PLACE_INFO[p].description} />
              ))}
            </Group>
            {a.place && (
              <details className="rounded-xl border border-border bg-elevated/40" data-testid="equipment-details">
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-body font-semibold">
                  <span className="min-w-0 [overflow-wrap:anywhere]">Adjust equipment</span>
                  <span className="min-w-0 text-sm font-normal text-muted-foreground [overflow-wrap:anywhere]">{extras.length ? `${extras.length} selected` : "Bodyweight only"}</span>
                </summary>
                <fieldset className="grid gap-x-4 gap-y-1 px-4 pb-4 sm:grid-cols-2">
                  <legend className="sr-only">Equipment you have</legend>
                  {EQUIPMENT.filter((e) => e !== "bodyweight").map((e) => (
                    <label key={e} className="flex min-h-11 min-w-0 items-center gap-3 text-sm">
                      <input type="checkbox" className="size-5 shrink-0 accent-gold" checked={equipment.includes(e)} onChange={() => toggleEquipment(e)} />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{EQUIPMENT_LABELS[e]}</span>
                    </label>
                  ))}
                </fieldset>
              </details>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------------------------------------ schedule */}
        {current === "schedule" && (
          <div className="space-y-5">
            <StageTitle ref={heading} title="What does your week allow?" help="Be realistic: a plan you can keep beats a plan you can't." />
            <Group label="Days per week" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,4.75rem),1fr))] gap-2">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <Choice key={d} selected={a.days === d} onClick={() => set({ days: d })} title={`${d} ${d === 1 ? "day" : "days"}`} />
              ))}
            </Group>
            <Group label="Session length" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))] gap-2">
              {SESSION_MINUTES.map((m) => (
                <Choice key={m} selected={a.minutes === m} onClick={() => set({ minutes: m })} title={`${m} min`} />
              ))}
            </Group>
            <div aria-live="polite" className="space-y-2" data-testid="schedule-summary">
              <p className="text-body">
                <span className="font-semibold">{weeklyTrainingTime(schedule.programDays, a.minutes)}</span> of training a week: {schedule.programDays} {schedule.programDays === 1 ? "session" : "sessions"} of about{" "}
                {a.minutes} minutes.
              </p>
              {schedule.note && <Notice tone="info">{schedule.note}</Notice>}
              {a.secondGoal && (a.secondGoal === "run_5k" || a.secondGoal === "improve_conditioning") && pairing.kind !== "none" && <Notice tone="info">{pairing.text}</Notice>}
            </div>
          </div>
        )}

        {/* ----------------------------------------------------------------------------------------- nutrition */}
        {current === "nutrition" && (
          <div className="space-y-5">
            <StageTitle ref={heading} title="Nutrition" help="Enough to estimate your daily calories and macros. Every figure is an estimate you can change." />
            <Group label="Activity outside workouts" hint="Your normal day: job, chores, walking. Workouts are added on top when you log them." className="grid gap-2">
              {ACTIVITY_LEVELS.map((lvl) => (
                <Choice key={lvl} selected={a.activity === lvl} onClick={() => set({ activity: lvl })} title={ACTIVITY_INFO[lvl].label} description={ACTIVITY_INFO[lvl].description} />
              ))}
            </Group>

            <div className="space-y-3">
              <p className="t-label text-foreground">Weight goal</p>
              {a.showGoalWeight ? (
                <div className="space-y-2">
                  <Label htmlFor="ob-goal-weight">Goal weight ({unit}, optional)</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input id="ob-goal-weight" type="number" inputMode="decimal" step="0.1" value={a.goalWeight} onChange={(e) => set({ goalWeight: e.target.value })} className="max-w-40" enterKeyHint="done" />
                    <Button type="button" variant="ghost" size="sm" onClick={() => set({ goalWeight: "", showGoalWeight: false })}>
                      No goal weight
                    </Button>
                  </div>
                  {lowGoal && <Notice tone="warning">That goal weight is below the healthy BMI range for your height. Consider talking with your doctor before aiming for it.</Notice>}
                </div>
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={() => set({ showGoalWeight: true })}>
                  Add a goal weight
                </Button>
              )}
              <Group label="Weekly pace" hint="Slower paces are easier to keep and protect muscle." className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-2">
                {options.map((r) => (
                  <Choice key={r} selected={effectivePace === r} onClick={() => set({ pace: r })} title={paceLabel(r, a.units)} badge={r === recommended ? "Suggested" : undefined} />
                ))}
              </Group>
              {gwKg && options.length < WEEKLY_RATES_KG.length && <p className="text-sm text-muted-foreground">Only paces that move you toward your goal weight are shown.</p>}
              {conflict && <Notice tone="warning">{conflict}</Notice>}
            </div>

            <div className="space-y-2">
              <p className="t-label text-foreground">Diet style</p>
              <details className="rounded-xl border border-border bg-elevated/40" data-testid="diet-details">
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-body font-semibold">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{DIETS[a.dietType].name}</span>
                  <span className="text-sm font-normal text-gold-highlight">Change</span>
                </summary>
                <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2" role="group" aria-label="Diet style">
                  {DIET_TYPES.map((d) => (
                    <Choice key={d} selected={a.dietType === d} onClick={() => set({ dietType: d })} title={DIETS[d].name} description={DIETS[d].tagline} />
                  ))}
                </div>
              </details>
              <p className="text-sm text-muted-foreground">Sets how your calories split into protein, carbs and fat. Change it any time in Nutrition.</p>
              {DIETS[a.dietType].caution && <Notice tone="warning">{DIETS[a.dietType].caution}</Notice>}
            </div>

            <fieldset className="space-y-2">
              <legend className="t-label text-foreground">Anything you avoid?</legend>
              <div className="flex flex-wrap gap-2">
                {FOOD_RESTRICTIONS.map((r) => (
                  <label
                    key={r}
                    className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-sm font-medium", a.avoid.includes(r) ? "border-gold bg-gold/12 text-gold-highlight" : "border-border bg-elevated")}
                  >
                    <input type="checkbox" className="size-4 accent-gold" checked={a.avoid.includes(r)} onChange={() => toggleAvoid(r)} />
                    {FOOD_RESTRICTION_LABELS[r]}
                  </label>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">Optional. Recorded with your preferences; allergies and medical diets are for your doctor or dietitian.</p>
            </fieldset>

            <div aria-live="polite">
              {estimate && (
                <section className="rounded-xl border border-gold-muted/60 bg-gold/5 p-4" aria-label="Your estimated daily targets" data-testid="nutrition-estimate">
                  <p className="t-eyebrow text-gold">Estimated daily targets</p>
                  <p className="mt-1 font-display text-3xl font-bold tabular-nums text-gold-highlight">
                    {estimate.calories.toLocaleString("en-US")} <span className="text-base font-normal text-muted-foreground">kcal a day</span>
                  </p>
                  <p className="mt-1 text-sm tabular-nums">
                    Protein {estimate.protein_g} g · Carbs {estimate.carbs_g} g · Fat {estimate.fat_g} g
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">Maintenance is about {estimate.maintenance.toLocaleString("en-US")} kcal a day before workouts.</p>
                  {estimate.floored && (
                    <p className="mt-2 text-sm text-gold-highlight">
                      Raised to {estimate.calories.toLocaleString("en-US")} kcal, the lowest we suggest without medical supervision, so the pace will be slower than the one you picked.
                    </p>
                  )}
                </section>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              An estimate (Mifflin-St Jeor equation and your activity level), not medical or dietary advice. If you&apos;re pregnant, have a medical condition or a history of disordered eating, check
              with your doctor or a registered dietitian first.
            </p>
          </div>
        )}

        {/* --------------------------------------------------------------------------------------------- faith */}
        {current === "faith" && (
          <div className="space-y-5" data-testid="onboarding-faith">
            <StageTitle ref={heading} title="Faith is part of the training" help="Your Faith tab is ready from day one. Here is what you'll find there." />
            <ul className="grid gap-2 sm:grid-cols-2">
              {[
                { icon: BookOpen, title: "The Bible", body: "The whole Berean Standard Bible, with your place kept." },
                { icon: Sparkles, title: "A verse and devotional each day", body: "A short reading and a thought to carry into the day." },
                { icon: Route, title: "Reading journeys", body: "Guided plans through books of the Bible, a day at a time." },
                { icon: NotebookPen, title: "Prayer journal", body: "Prayers, requests and answers. Private to you." },
                { icon: CheckCircle2, title: "Daily practices", body: "Simple habits of spiritual discipline you can check off." },
                ...(biblicalAiShown(biblicalAi, aiCoach) ? [{ icon: MessageCircleQuestion, title: "Narrow Gate Biblical AI", body: "Ask questions about Scripture. A few questions a day are included; Pro adds deeper studies." }] : []),
              ].map((f) => (
                <li key={f.title} className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-elevated/50 p-4">
                  <f.icon className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden />
                  <span className="min-w-0 hyphens-auto [overflow-wrap:anywhere]">
                    <span className="block text-body font-semibold">{f.title}</span>
                    <span className="block text-sm text-muted-foreground">{f.body}</span>
                  </span>
                </li>
              ))}
            </ul>
            <Verse verse={faithVerse} />
            <p className="text-sm text-muted-foreground">
              None of this is required to train, and nothing is asked of you here: what you pray and write stays private. Reminders are off until you choose them, in You, then Notifications.
            </p>
          </div>
        )}

        {/* -------------------------------------------------------------------------------------------- review */}
        {current === "review" && (
          <div className="space-y-5" data-testid="onboarding-review">
            <StageTitle ref={heading} title="Review your answers" help="Check everything, change anything, then build your plan." />
            <dl className="divide-y divide-border rounded-xl border border-border px-4">
              <SummaryRow
                label="About you"
                onEdit={() => edit("about")}
                value={
                  <>
                    {a.name.trim() || "No name yet"} · {a.sex === "male" ? "Male" : a.sex === "female" ? "Female" : "Sex not chosen"} · {a.age || "?"} years
                    <span className="block text-sm text-muted-foreground">
                      {a.units === "metric" ? `${a.cm || "?"} cm` : `${a.feet || "?"} ft ${a.inches || 0} in`} · {a.weight || "?"} {unit}
                    </span>
                  </>
                }
              />
              <SummaryRow
                label="Goals"
                onEdit={() => edit("goals")}
                value={
                  <>
                    {a.goal ? GOAL_LABELS[a.goal] : "Not chosen"}
                    {a.secondGoal && <span className="block text-sm text-muted-foreground">Also: {SECONDARY_GOAL_LABELS[a.secondGoal]}</span>}
                  </>
                }
              />
              <SummaryRow label="Experience" onEdit={() => edit("experience")} value={a.experience ? EXPERIENCE_INFO[a.experience].title : "Not chosen"} />
              <SummaryRow
                label="Where you train"
                onEdit={() => edit("equipment")}
                value={
                  <>
                    {placeInfo?.title ?? "Not chosen"}
                    {a.place && <span className="block text-sm text-muted-foreground">{extras.length ? extras.map((e) => EQUIPMENT_LABELS[e]).join(", ") : "No equipment"}</span>}
                  </>
                }
              />
              <SummaryRow
                label="Your week"
                onEdit={() => edit("schedule")}
                value={
                  <>
                    {a.days} {a.days === 1 ? "day" : "days"} a week, about {a.minutes} minutes
                    {schedule.programDays !== a.days && <span className="block text-sm text-muted-foreground">Your starter program has {schedule.programDays} sessions in its week.</span>}
                  </>
                }
              />
              <SummaryRow
                label="Nutrition"
                onEdit={() => edit("nutrition")}
                value={
                  <>
                    {a.activity ? ACTIVITY_INFO[a.activity].label : "Activity not chosen"} · {DIETS[a.dietType].name} · {paceLabel(effectivePace, a.units)}
                    <span className="block text-sm text-muted-foreground">
                      {gwKg ? `Goal weight ${a.goalWeight} ${unit}` : "No goal weight"}
                      {a.avoid.length ? ` · ${a.avoid.map((r) => FOOD_RESTRICTION_LABELS[r]).join(", ")}` : ""}
                    </span>
                  </>
                }
              />
            </dl>
            {estimate && (
              <p className="rounded-xl border border-gold-muted/60 bg-gold/5 px-4 py-3 text-body" data-testid="review-estimate">
                Estimated targets: <span className="font-semibold tabular-nums text-gold-highlight">{estimate.calories.toLocaleString("en-US")} kcal</span> a day · protein {estimate.protein_g} g · carbs{" "}
                {estimate.carbs_g} g · fat {estimate.fat_g} g.
              </p>
            )}
            {pairing.kind === "tension" && <Notice tone="warning">{pairing.text}</Notice>}
            {conflict && <Notice tone="warning">{conflict}</Notice>}
            <details className="rounded-xl border border-border bg-elevated/40" data-testid="display-details">
              <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 text-body font-semibold [overflow-wrap:anywhere]">Display options</summary>
              <div className="space-y-3 px-4 pb-4">
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))] gap-2" role="radiogroup" aria-label="Text size">
                  {TEXT_SIZES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      role="radio"
                      aria-checked={a.textSize === t.value}
                      onClick={() => chooseTextSize(t.value)}
                      className={cn(
                        "flex min-h-14 flex-col items-center justify-center rounded-xl border px-2 py-2 text-center",
                        a.textSize === t.value ? "border-gold bg-gold/12 text-gold-highlight" : "border-border bg-elevated hover:border-gold-muted",
                      )}
                    >
                      <span className={cn("font-semibold leading-none", t.sample)} aria-hidden>
                        Aa
                      </span>
                      <span className="mt-1 text-xs">{t.label}</span>
                    </button>
                  ))}
                </div>
                <div className="flex min-h-11 items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p id="ob-motion-label" className="text-sm font-semibold">
                      Reduce motion
                    </p>
                    <p className="text-sm text-muted-foreground">Turns off animations and transitions.</p>
                  </div>
                  <Switch checked={a.reduceMotion} onCheckedChange={chooseReduceMotion} aria-labelledby="ob-motion-label" />
                </div>
              </div>
            </details>
            <p className="text-sm text-muted-foreground" data-testid="plan-honesty">
              Your starter program is put together by the app&apos;s program builder from these answers, and your calorie targets by a standard equation. Neither is written by AI or reviewed by a
              professional, and you can change or rebuild both at any time.
            </p>
          </div>
        )}

        <div aria-live="assertive">{error && <Notice tone="error" className="mt-5">{error}</Notice>}</div>

        {/* The step's own buttons. On a phone they stay at the bottom of the screen, within reach of the thumb. */}
        <div
          key={current === "review" ? "review-actions" : current === "welcome" ? "welcome-actions" : "step-actions"}
          className="sticky bottom-0 -mx-5 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card/95 px-5 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pb-0 md:pt-0 md:backdrop-blur-none"
        >
          {current === "welcome" ? (
            <Button type="submit" size="lg" className="w-full">
              Begin <ArrowRight aria-hidden />
            </Button>
          ) : (
            <>
              <Button type="button" variant="ghost" onClick={back} disabled={pending} className="px-3">
                <ArrowLeft aria-hidden /> Back
              </Button>
              {current === "review" ? (
                <Button type="submit" size="lg" disabled={pending} aria-busy={pending} className="min-w-[min(11rem,100%)] flex-1 whitespace-normal sm:flex-none">
                  {pending && <Loader2 className="animate-spin" aria-hidden />}
                  {pending ? "Building your plan…" : "Build my plan"}
                </Button>
              ) : (
                <Button type="submit" size="lg">
                  {returnToReview ? "Save and review" : "Continue"} <ArrowRight aria-hidden />
                </Button>
              )}
            </>
          )}
        </div>
      </form>
    </div>
  );
}
