"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BellRing, BookmarkPlus, Check, ChevronDown, Cloud, Trophy, CloudOff, Flag, Loader2, Maximize2, Minimize2, Minus, Pause, Play, Plus, Timer, Trash2, Undo2, Vibrate, X } from "lucide-react";
import { Celebration } from "@/components/common/celebration";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/confirm";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/common/states";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Clock3, Dumbbell, Layers, Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSessionState } from "@/lib/nav-memory";
import type { UnitSystem } from "@/lib/domain/types";
import { formatRecordValue, RECORD_TYPE_LABEL } from "@/lib/domain/record-labels";
import type { ReachedMilestone } from "@/lib/domain/exercise-milestones";
import { MilestoneCelebration } from "@/components/train/milestone-celebration";
import { formatDuration, formatVolume } from "@/lib/domain/units";
import {
  afterCurrent,
  completionTotals,
  createDraft,
  currentSetInfo,
  draftFromOtherTab,
  draftSnapshot,
  draftAgeHours,
  draftSummary,
  elapsedSeconds,
  finishFailureMessage,
  finishPayload,
  migrateDraft,
  nextUp,
  SIGNED_OUT_WORKOUT_MESSAGE,
  STALE_DRAFT_HOURS,
  supersetMembers,
  restRemaining,
  workoutReducer,
  type DraftAction,
  type DraftTarget,
  type ExerciseRef,
  type WorkoutDraft,
} from "@/lib/domain/workout-draft";
import { needsWeightFirst } from "@/lib/domain/load";
import { canVibrate, cancelRestNotification, hapticSuccess, scheduleRestNotification, vibrate } from "@/lib/native";
import { cancelDoneToday, deviceToday } from "@/lib/native-notifications";
import { clearLocalDraft, discardedWorkoutIds, loadLocalDraft, localDraftKey, rememberDiscard, saveLocalDraft } from "@/lib/workout-storage";
import {
  discardWorkoutAction,
  finishWorkoutAction,
  previousPerformanceAction,
  syncWorkoutDraftAction,
  type NextSession,
  type PreviousSession,
  type Reflection,
  type UnlockedBadge,
} from "@/server/actions/workouts";
import { ScriptureText } from "@/components/bible/scripture-text";
import { updateRestAlertsAction } from "@/server/actions/rest-alerts";
import { createTemplateAction } from "@/server/actions/templates";
import { lastTimeText, targetText, type PreviousPerformance } from "@/lib/domain/previous-performance";
import { templateFromDraft } from "@/lib/domain/workout-templates";
import { BadgeMedallion } from "@/components/achievements/badge-icon";
import { ExerciseCard, exerciseTargetText } from "./exercise-card";
import { CurrentSetCard, type CurrentExerciseForm } from "./current-set-card";
import { ExercisePicker, type CatalogItem } from "./exercise-picker";

export interface WorkoutTemplate {
  name: string;
  userProgramId: string | null;
  programDayId: string | null;
  /** Set when started from a saved workout template. */
  templateId?: string | null;
  warmup: string[];
  cooldown: string[];
  exercises: { exercise: ExerciseRef; restSeconds: number; target: DraftTarget | null; supersetGroup?: number | null }[];
}

interface LoggerProps {
  userId: string;
  units: UnitSystem;
  catalog: CatalogItem[];
  alternatives: Record<string, string[]>;
  /** The account's unfinished workout (older callers): use serverDrafts. */
  serverDraft?: unknown;
  /** Every unfinished workout on the account with its revision (F-29/F-30), most recently changed first. */
  serverDrafts?: { draft: unknown; rev: number }[];
  template: WorkoutTemplate | null;
  /** Latest completed performance per exercise id ("Last time"). */
  previous?: Record<string, PreviousPerformance>;
  /** Target loads the member accepted from the training review or the AI coach, by exercise id. */
  targets?: Record<string, { weightKg: number | null; reps: number | null }>;
  /** Rest-timer alerts (Profile setting): a beep and/or a vibration when rest ends. */
  restAlerts?: { sound: boolean; vibrate: boolean };
  /** A message from the page about how the workout was set up (shown under the header). */
  notice?: string | null;
  /** Today is a program deload week: last time's reps are offered but not its weights (the week is lighter on purpose). */
  deload?: boolean;
}

type Phase = "loading" | "conflict" | "choose" | "active" | "finished";
type SyncState = "idle" | "saving" | "synced" | "local";

/** How long a backup may take before it counts as not saved (the request may still land; the next one supersedes it). */
export const BACKUP_TIMEOUT_MS = 20_000;
/** Finishing writes the whole workout; past this it counts as not saved (the device copy stays, Finish can be tapped again). */
export const FINISH_TIMEOUT_MS = 45_000;

/** The same workout contents, whatever the account revision each copy last had. */
function sameButRevision(a: WorkoutDraft, b: WorkoutDraft): boolean {
  return a === b || JSON.stringify({ ...a, baseRev: null }) === JSON.stringify({ ...b, baseRev: null });
}

import { withTimeout } from "@/lib/with-timeout";
import { differenceNotice, mergeDrafts, restoreCandidates } from "@/lib/domain/workout-merge";
import { formatWeight as formatKg } from "@/lib/domain/units";
export { withTimeout };

interface FinishResult {
  /** The saved session, for its full summary page. */
  sessionId: string;
  volumeKg: number;
  records: { exerciseId: string; recordType: string; value: number; first?: boolean }[];
  badges: UnlockedBadge[];
  /** Milestones this session reached (exercise cards' next targets now met). */
  milestones: ReachedMilestone[];
  durationSeconds: number;
  /** What the program has next, so the member leaves knowing what to do. */
  next: NextSession | null;
  /** Working sets completed in this session. */
  completedSets: number;
  /** The last time the member did this session (same program day, or same named workout). */
  previous: PreviousSession | null;
  /** How this device's copy was combined with another device's (F-30), if it was. */
  syncNote?: string | null;
  /** An optional verse to close with, only when the member lets workouts draw on Scripture. */
  reflection: Reflection | null;
}

/** "Up 6% on last time (Thu, Oct 30)": neutral when lower, never a guilt message. */
export function comparedWithLastTime(volumeKg: number, previous: PreviousSession | null, formatWeight: (kg: number) => string): string | null {
  if (!previous || previous.volumeKg <= 0 || volumeKg <= 0) return null;
  const when = new Date(previous.startedAt).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const change = Math.round(((volumeKg - previous.volumeKg) / previous.volumeKg) * 100);
  if (change > 0) return `Up ${change}% on last time (${when}, ${formatWeight(previous.volumeKg)}).`;
  if (change === 0) return `Matched last time (${when}, ${formatWeight(previous.volumeKg)}).`;
  return `Last time (${when}): ${formatWeight(previous.volumeKg)}.`;
}

/** Sessions done in the program so far (the next one is Week w, Day d), as a bar under "Up next". */
function ProgramProgress({ next }: { next: NextSession }) {
  if (next.programDone || !next.week || !next.day || !next.daysPerWeek || !next.durationWeeks) return null;
  const total = next.durationWeeks * next.daysPerWeek;
  const done = Math.min(total, (next.week - 1) * next.daysPerWeek + (next.day - 1));
  if (done <= 0) return null;
  return (
    <div className="mt-3 space-y-1" data-testid="program-progress">
      <p className="text-xs text-muted-foreground">
        Program progress: <strong className="text-foreground">{done} of {total}</strong> session{total === 1 ? "" : "s"} done
      </p>
      <ProgressBar value={(done / total) * 100} label={`Program progress: ${done} of ${total} sessions done`} />
    </div>
  );
}

/** A second tap on Done within this time is the same tap (a bounce, a shaky hand), not an undo. */
const DOUBLE_TAP_MS = 700;

function ageText(hours: number): string {
  if (hours < 24) return `${Math.round(hours)} hour${Math.round(hours) === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** The shared record terms (record-labels.ts), lower-case for use mid-sentence; 1RM keeps its capitals. */
const RECORD_LABEL: Record<string, string> = Object.fromEntries(Object.entries(RECORD_TYPE_LABEL).map(([k, v]) => [k, v.replace(/^([A-Z])([a-z])/, (_, a: string, b: string) => a.toLowerCase() + b)]));

function defaultName(): string {
  const d = new Date();
  const part = d.getHours() < 12 ? "Morning" : d.getHours() < 17 ? "Afternoon" : "Evening";
  return `${part} workout`;
}

function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    setTimeout(() => ctx.close(), 600);
  } catch {
    /* audio not available */
  }
}

export function WorkoutLogger({ userId, units, catalog, alternatives, serverDraft, serverDrafts, template, previous = {}, targets: initialTargets = {}, restAlerts = { sound: true, vibrate: true }, notice = null, deload = false }: LoggerProps) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("loading");
  const [draft, setDraft] = useState<WorkoutDraft | null>(null);
  const [pendingExisting, setPendingExisting] = useState<WorkoutDraft | null>(null);
  // Several unfinished workouts (started on different devices): the member picks one; none is dropped (F-29).
  const [choices, setChoices] = useState<WorkoutDraft[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [choiceError, setChoiceError] = useState<string | null>(null);
  // What happened when this device's copy met another device's (combined, finished or discarded elsewhere).
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date().toISOString());
  const [sync, setSync] = useState<SyncState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [substituteKey, setSubstituteKey] = useState<string | null>(null);
  const [skipKey, setSkipKey] = useState<string | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<FinishResult | null>(null);
  const [online, setOnline] = useState(true);
  const [prev, setPrev] = useState<Record<string, PreviousPerformance>>(previous);
  const [targets, setTargets] = useState(initialTargets);
  const asked = useRef(new Set(Object.keys(previous)));
  const [alerts, setAlerts] = useState(restAlerts);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [finishedDraft, setFinishedDraft] = useState<WorkoutDraft | null>(null);
  // While the current-set card (with its own rest timer) is on screen, the sticky header doesn't repeat the timer.
  const [cardVisible, setCardVisible] = useState(false);
  // Focus: only the sticky header and the current set on screen (the tab bar goes too), for a distraction-free
  // workout. Remembered for the session; everything is one tap away with "Show everything".
  const [focus, setFocus] = useSessionState("workout.focus", false);
  useEffect(() => {
    if (focus) document.documentElement.dataset.workoutFocus = "1";
    else delete document.documentElement.dataset.workoutFocus;
    return () => {
      delete document.documentElement.dataset.workoutFocus;
    };
  }, [focus]);
  // "Next exercise" from the card: the sets left on that exercise are marked not done, with one Undo.
  const [movedOn, setMovedOn] = useState<{ exerciseKey: string; name: string; setIds: string[] } | null>(null);
  const cardObserver = useRef<IntersectionObserver | null>(null);
  const observeCard = useCallback((el: HTMLDivElement | null) => {
    cardObserver.current?.disconnect();
    cardObserver.current = null;
    if (!el || typeof IntersectionObserver === "undefined") {
      setCardVisible(false);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setCardVisible(Boolean(entry?.isIntersecting)), { threshold: 0.25 });
    io.observe(el);
    cardObserver.current = io;
  }, []);
  const [templateName, setTemplateName] = useState("");
  const [templateState, setTemplateState] = useState<{ saving: boolean; error: string | null; savedId: string | null }>({ saving: false, error: null, savedId: null });
  const restWasRunning = useRef(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Nothing is saved (here or on the server) until the member has done something: opening the logger to look at
  // the session and leaving again must not leave a "Resume workout" behind.
  const touched = useRef(false);
  const latest = useRef<WorkoutDraft | null>(null);
  const retryDelay = useRef(0);
  // One backup request at a time: a newer snapshot asked for while one is on its way goes right after it, so an older
  // snapshot can never land last and overwrite a newer one.
  const pushing = useRef(false);
  const pushAgain = useRef(false);
  // A set was just completed or skipped: back it up to the account now rather than after the usual short wait.
  const saveNow = useRef(false);
  // The copy last saved on the device: a change of the revision alone is stored, not backed up again.
  const lastLocal = useRef<WorkoutDraft | null>(null);
  // The workout was finished or discarded on another device: backups stop (they would go nowhere); Finish still works.
  const closedElsewhere = useRef<null | "finished" | "discarded">(null);
  // Conflicts in a row (another device saving at the same moment each time): after a few, wait before trying again.
  const conflicts = useRef(0);
  const lastToggle = useRef(new Map<string, number>());
  const prefilled = useRef(new Set<string>());
  // "Rest over" on the card for a few seconds after the countdown ends.
  const [restOverAt, setRestOverAt] = useState<number | null>(null);
  const [staleHours, setStaleHours] = useState<number | null>(null);
  const [sameSession, setSameSession] = useState(false);

  const catalogById = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);
  // Exercises that need a weight before a set is logged (T8), read inside the reducer guard below.
  const loadedIds = useRef(new Set<string>());
  loadedIds.current = useMemo(() => new Set(catalog.filter((c) => c.loaded).map((c) => c.id)), [catalog]);
  const [weightAsk, setWeightAsk] = useState<{ exerciseKey: string; setId: string } | null>(null);

  const freshFromTemplate = useCallback((): WorkoutDraft => {
    const nowIso = new Date().toISOString();
    if (template) {
      return createDraft({ name: template.name, now: nowIso, userProgramId: template.userProgramId, programDayId: template.programDayId, templateId: template.templateId ?? null, exercises: template.exercises });
    }
    return createDraft({ name: defaultName(), now: nowIso });
  }, [template]);

  // Restore on mount. Copies of the same workout (this device's and the account's) are combined; different unfinished
  // workouts are all offered, never one silently dropped for another (F-29).
  useEffect(() => {
    const discarded = new Set(discardedWorkoutIds(userId));
    const local = loadLocalDraft(userId);
    const rows = serverDrafts ?? (serverDraft ? [{ draft: serverDraft, rev: undefined as number | undefined }] : []);
    // Drafts saved by an older version of the app (v1) are migrated to the current format. A server copy carries the
    // account's revision, which a backup must name to be accepted.
    const fromServer = rows.flatMap((r) => {
      const d = migrateDraft(r.draft);
      return d ? [{ ...d, baseRev: r.rev ?? null }] : [];
    });
    // A workout discarded here while offline stays discarded, although its server copy isn't deleted yet.
    const keep = (d: WorkoutDraft | null) => (d && !discarded.has(d.clientId) ? d : null);
    const candidates = restoreCandidates(
      keep(local),
      fromServer.filter((d) => keep(d)),
      new Date().toISOString(),
    );
    if (candidates.length > 1) {
      setChoices(candidates);
      setPhase("choose");
      return;
    }
    const existing = candidates[0] ?? null;
    if (existing) {
      const wantsDifferentSession = template && (template.programDayId !== existing.programDayId || (template.templateId ?? null) !== (existing.templateId ?? null));
      // A draft from hours or days ago is not resumed silently: the member says whether it is still this workout.
      const age = draftAgeHours(existing, new Date().toISOString());
      if (wantsDifferentSession || age >= STALE_DRAFT_HOURS) {
        setPendingExisting(existing);
        setStaleHours(age >= STALE_DRAFT_HOURS ? age : null);
        setSameSession(!wantsDifferentSession);
        setPhase("conflict");
        return;
      }
      touched.current = true;
      setDraft(existing);
    } else {
      setDraft(freshFromTemplate());
    }
    setPhase("active");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clock tick for elapsed + rest timers.
  useEffect(() => {
    if (phase !== "active") return;
    const t = setInterval(() => setNow(new Date().toISOString()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // Another tab or window of this account saved the same workout (a `storage` event fires only in the other tabs):
  // switch to its newer copy, so two tabs converge on the latest sets instead of the slower one writing its older draft
  // over the other's on its next change.
  // The copy taken from another tab. That tab has already saved it on the device and backs it up itself; saving it again
  // from here raced with that tab's next save (each tab sees the other's writes a moment late) and could put the older
  // copy back over a set just completed there, on the device and on the account.
  const fromOtherTab = useRef<WorkoutDraft | null>(null);
  useEffect(() => {
    if (phase !== "active") return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== localDraftKey(userId) || !e.newValue) return;
      const other = draftFromOtherTab(latest.current, loadLocalDraft(userId));
      if (!other) return;
      touched.current = true;
      fromOtherTab.current = other;
      setDraft(other);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [phase, userId]);

  // The workout was discarded or finished, or this screen was left: nothing more is backed up from here. Without
  // this, a retry timer set by a failed backup outlived the workout, sent the old draft again minutes later, and the
  // server (which no longer had the workout) created it afresh: a discarded workout came back as "Resume workout".
  const closed = useRef(false);
  const stopBackups = useCallback(() => {
    closed.current = true;
    pushAgain.current = false;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = null;
  }, []);
  useEffect(() => {
    closed.current = false;
    return stopBackups;
  }, [stopBackups]);

  const pushToServer = useCallback(async (d: WorkoutDraft) => {
    if (closed.current || closedElsewhere.current) return;
    if (!navigator.onLine) {
      setSync("local");
      return;
    }
    if (pushing.current) {
      pushAgain.current = true;
      return;
    }
    pushing.current = true;
    setSync("saving");
    // A request that hangs (gym Wi-Fi with no internet behind it) must not hold up every later backup, and a timeout is
    // never taken as saved: it counts as not saved, the copy on the device stays, and the next attempt sends again.
    const res = await withTimeout(syncWorkoutDraftAction(draftSnapshot(d)), BACKUP_TIMEOUT_MS).catch(() => ({ ok: false as const, error: "offline" }));
    pushing.current = false;
    if (closed.current) return;
    // Only "saved" means the account has this copy (older servers answer with no status: saved).
    const out = res.ok ? (res.data ?? { status: "saved" as const, rev: undefined }) : null;
    // The account's new revision goes onto this device's copy, and onto whatever was typed since (it was built on the
    // copy just saved), so the next backup is accepted on it.
    const newRev = out?.status === "saved" && typeof out.rev === "number" ? out.rev : null;
    let current = latest.current;
    if (newRev !== null && current?.clientId === d.clientId && current.baseRev !== newRev) {
      current = { ...current, baseRev: newRev };
      latest.current = current;
      const rev = newRev;
      setDraft((x) => (x && x.clientId === d.clientId ? { ...x, baseRev: rev } : x));
    }
    if (pushAgain.current && (!out || out.status === "saved")) {
      // Changes arrived while this one was on its way: send the latest now, on the revision just confirmed.
      pushAgain.current = false;
      if (current) void pushToServer(current);
      return;
    }
    pushAgain.current = false;
    if (out?.status === "saved") {
      retryDelay.current = 0;
      conflicts.current = 0;
      // "Synced" only when the account has what is on screen: a change made while this one was on its way (still in
      // the typing debounce) is not on the account yet.
      setSync(current?.clientId === d.clientId && sameButRevision(current, d) ? "synced" : "local");
      return;
    }
    if (out?.status === "conflict") {
      // Another device or tab saved this workout since this copy was built: nothing was stored. Combine the account's
      // copy with this one (no completed set from either is dropped) and send the result on the account's revision.
      setSync("local");
      const theirs = migrateDraft(out.draft);
      const mine = latest.current;
      if (theirs && mine && theirs.clientId === mine.clientId && conflicts.current < 3) {
        conflicts.current += 1;
        const merged = mergeDrafts(mine, theirs, new Date().toISOString());
        const differences = differenceNotice(merged.differing, (kg) => formatKg(kg, units));
        if (merged.fromOther > 0) {
          setSyncNotice([`Updated with your other device's changes: ${merged.fromOther} ${merged.fromOther === 1 ? "set" : "sets"} added. Nothing from this device was lost.`, differences].filter(Boolean).join(" "));
        } else if (merged.changed || differences) {
          setSyncNotice([differences ? "Updated with your other device's changes." : "Updated with your other device's changes. Nothing from this device was lost.", differences].filter(Boolean).join(" "));
        }
        touched.current = true;
        saveNow.current = true;
        setDraft({ ...merged.draft, baseRev: out.rev });
        return;
      }
      // Several conflicts in a row: wait a little (the other device is saving too) and try again from the start.
      conflicts.current = 0;
    } else if (out?.status === "finished" || out?.status === "discarded") {
      // Finished or discarded on another device. This device keeps its copy; backups stop (there is nothing to back
      // up to). Finish adds its sets to the saved workout (or saves it again, if it was discarded).
      closedElsewhere.current = out.status;
      setSync("local");
      setSyncNotice(
        out.status === "finished"
          ? "This workout was finished on another device. Tap Finish to add this device's sets to it, or discard this copy."
          : "This workout was discarded on another device. It's still here: tap Finish to save it, or discard it.",
      );
      return;
    }
    setSync("local");
    // Signed out mid-workout: say so (once per message); the copy on the device stays and backups keep trying.
    if (!res.ok && res.error === SIGNED_OUT_WORKOUT_MESSAGE) setError(SIGNED_OUT_WORKOUT_MESSAGE);
    // Try again later, waiting longer each time (gym Wi-Fi with no internet behind it, a server hiccup) rather than
    // hammering the connection; the next edit tries again sooner.
    retryDelay.current = Math.min(120_000, retryDelay.current ? retryDelay.current * 3 : 5_000);
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => {
      if (latest.current) void pushToServer(latest.current);
    }, retryDelay.current);
  }, [units]);

  // Persist every change locally immediately, and to the server (debounced), once the member has done something.
  useEffect(() => {
    latest.current = draft;
    if (!draft || phase !== "active" || !touched.current || closed.current) return;
    // Only the confirmed revision changed: keep it on the device copy; there is nothing new to back up.
    const before = lastLocal.current;
    lastLocal.current = draft;
    if (before && before.clientId === draft.clientId && before.baseRev !== draft.baseRev && sameButRevision(before, draft)) {
      saveLocalDraft(userId, draft);
      return;
    }
    if (draft === fromOtherTab.current) return;
    // Another tab may have saved a newer copy of this workout since this one last looked (its storage event arrives
    // later): switch to that copy instead of writing this older one over it on the device.
    const newer = draftFromOtherTab(draft, loadLocalDraft(userId));
    if (newer) {
      fromOtherTab.current = newer;
      setDraft(newer);
      return;
    }
    const ok = saveLocalDraft(userId, draft);
    if (!ok) setError("This device couldn't store your workout locally. Keep this tab open until you finish.");
    // This change isn't on the account until a backup confirms it: never leave "Synced" showing meanwhile.
    else setSync((s) => (s === "synced" || s === "idle" ? "local" : s));
    if (syncTimer.current) clearTimeout(syncTimer.current);
    if (saveNow.current) {
      // A completed (or skipped) set is backed up to the account straight away, not after the typing debounce.
      saveNow.current = false;
      void pushToServer(draft);
      return;
    }
    syncTimer.current = setTimeout(() => void pushToServer(draft), 2000);
    return () => {
      if (syncTimer.current) clearTimeout(syncTimer.current);
    };
  }, [draft, phase, userId, pushToServer]);

  // Leaving the app (home button, locking the phone, switching apps): send the latest numbers now instead of waiting
  // for the debounce, which may never run in the background. The device copy is already saved on every change.
  useEffect(() => {
    if (phase !== "active") return;
    const send = () => {
      if (!touched.current || !latest.current) return;
      if (syncTimer.current) clearTimeout(syncTimer.current);
      void pushToServer(latest.current);
    };
    const flush = () => {
      if (document.visibilityState === "hidden") send();
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", send);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", send);
    };
  }, [phase, pushToServer]);

  // Empty fields take last time's numbers, once per exercise (the reducer remembers it in the draft, so a value
  // cleared on purpose isn't refilled on resume). An exercise never logged before takes the target the member accepted
  // from the training review or the coach, if there is one. In a deload week the weights stay empty: the week is meant
  // to be lighter, so copying a normal week's loads would be the wrong number to start from.
  useEffect(() => {
    if (!draft || phase !== "active") return;
    for (const e of draft.exercises) {
      // Keyed by the exercise too: after a substitution the card keeps its id but is a different exercise.
      const fillKey = `${e.id}:${e.exerciseId}`;
      if (e.prefilled || prefilled.current.has(fillKey)) continue;
      const p = prev[e.exerciseId];
      const t = targets[e.exerciseId];
      const working = p
        ? p.sets
            .filter((x) => x.completed && !x.isWarmup)
            .map((x) => ({ reps: x.reps, weightKg: deload ? null : x.weightKg, durationSeconds: x.durationSeconds, distanceM: x.distanceM }))
        : t && !e.isTimed && !e.usesDistance && (t.weightKg != null || t.reps != null)
          ? [{ reps: t.reps, weightKg: deload ? null : t.weightKg, durationSeconds: null, distanceM: null }]
          : [];
      if (!working.length) continue;
      prefilled.current.add(fillKey);
      setDraft((d) => (d ? workoutReducer(d, { type: "prefillFromPrevious", exerciseKey: e.id, sets: working }) : d));
    }
  }, [draft, prev, targets, phase, deload]);

  // "Last time" for exercises added during the workout (the page preloads the starting ones).
  const exerciseIds = draft ? draft.exercises.map((e) => e.exerciseId).join(",") : "";
  useEffect(() => {
    if (!exerciseIds || !navigator.onLine) return;
    const missing = [...new Set(exerciseIds.split(","))].filter((id) => !asked.current.has(id));
    if (!missing.length) return;
    missing.forEach((id) => asked.current.add(id));
    void previousPerformanceAction(missing)
      .then((res) => {
        if (res.ok) {
          setPrev((p) => ({ ...p, ...res.data }));
          if (res.targets) setTargets((t) => ({ ...t, ...res.targets }));
        }
      })
      .catch(() => missing.forEach((id) => asked.current.delete(id)));
  }, [exerciseIds]);

  // Re-sync when coming back online (on that change only: a failed attempt schedules its own retry).
  useEffect(() => {
    if (online && phase === "active" && touched.current && latest.current) void pushToServer(latest.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const dispatch = useCallback((action: DraftAction) => {
    if (action.type === "toggleSetComplete") {
      const t = Date.now();
      if (t - (lastToggle.current.get(action.setId) ?? 0) < DOUBLE_TAP_MS) return;
      lastToggle.current.set(action.setId, t);
      void hapticSuccess();
      setRestOverAt(null);
    }
    if (action.type === "toggleSetComplete" || action.type === "skipSet" || action.type === "unskipSet") saveNow.current = true;
    touched.current = true;
    setDraft((d) => {
      if (!d) return d;
      // T8: a loaded exercise's set is never logged without its weight or an explicit "no added weight".
      if (action.type === "toggleSetComplete") {
        const ex = d.exercises.find((e) => e.id === action.exerciseKey);
        const set = ex?.sets.find((x) => x.id === action.setId);
        if (ex && set && needsWeightFirst(ex, set, loadedIds.current.has(ex.exerciseId))) {
          // A refused tap isn't a completion: the next tap (after the weight is entered) must not look like a double tap.
          lastToggle.current.delete(set.id);
          queueMicrotask(() => setWeightAsk({ exerciseKey: ex.id, setId: set.id }));
          return d;
        }
      }
      if (action.type === "confirmNoWeight" || action.type === "updateSet") queueMicrotask(() => setWeightAsk(null));
      return workoutReducer(d, action);
    });
  }, []);

  // Undo on the current-set card is a deliberate second control, not a double tap: it always applies, and it resets
  // the double-tap guard so completing the set again right away works too.
  const undoSet = useCallback((exerciseKey: string, setId: string) => {
    lastToggle.current.delete(setId);
    touched.current = true;
    saveNow.current = true;
    const now = new Date().toISOString();
    setDraft((d) => {
      if (!d) return d;
      const set = d.exercises.find((e) => e.id === exerciseKey)?.sets.find((x) => x.id === setId);
      if (!set?.completed) return d;
      return workoutReducer(workoutReducer(d, { type: "toggleSetComplete", exerciseKey, setId, now }), { type: "clearRest" });
    });
  }, []);

  // Native: schedule a local notification for the end of rest so it fires while the app is backgrounded (only when
  // the member wants rest alerts at all), naming the exercise the next set is on.
  const restEndsAt = draft?.rest.endsAt ?? null;
  const nextName = draft ? (draft.exercises.find((e) => e.id === nextUp(draft)?.exerciseKey)?.name ?? null) : null;
  const wantsAlert = alerts.sound || alerts.vibrate;
  useEffect(() => {
    if (restEndsAt && wantsAlert) void scheduleRestNotification(restEndsAt, nextName ?? undefined);
    else void cancelRestNotification();
    // (The exercise name only matters at scheduling time.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restEndsAt, wantsAlert]);

  // Rest timer completion feedback.
  const rest = draft ? restRemaining(draft, now) : 0;
  useEffect(() => {
    if (!draft) return;
    if (rest > 0) restWasRunning.current = true;
    else if (restWasRunning.current && draft.rest.endsAt) {
      restWasRunning.current = false;
      if (alerts.vibrate) void vibrate([200, 100, 200]);
      if (alerts.sound) beep();
      setRestOverAt(Date.now());
      dispatch({ type: "clearRest" });
    }
  }, [rest, draft, dispatch, alerts]);

  const saveAlerts = async (next: { sound: boolean; vibrate: boolean }) => {
    const before = alerts;
    setAlerts(next);
    setAlertsError(null);
    if (next.sound && !before.sound) beep(); // a short preview, which also unlocks audio on iOS
    if (next.vibrate && !before.vibrate) void vibrate([80]);
    const res = await updateRestAlertsAction(next).catch(() => ({ ok: false as const, message: "You appear to be offline." }));
    if (!res.ok) {
      setAlerts(before);
      setAlertsError(res.message ?? "Couldn't save that setting.");
    }
  };

  if (phase === "loading" || (!draft && phase === "active")) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground" role="status">
        <Loader2 className="mr-2 size-5 animate-spin" aria-hidden /> Restoring your workout…
      </div>
    );
  }

  // Continue one of several unfinished workouts (F-29). This device keeps one workout in progress; if the one it has
  // now isn't the one chosen and the account doesn't have its latest copy yet, it is saved to the account first, so
  // switching never drops it. Offline (or refused), the member is told and stays on this screen.
  const chooseWorkout = async (c: WorkoutDraft) => {
    setChoiceError(null);
    const local = loadLocalDraft(userId);
    if (local && local.clientId !== c.clientId && !discardedWorkoutIds(userId).includes(local.clientId)) {
      setChoosing(true);
      let copy = local;
      let saved = false;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        const res = await withTimeout(syncWorkoutDraftAction(draftSnapshot(copy)), BACKUP_TIMEOUT_MS).catch(() => null);
        const out = res?.ok ? (res.data ?? { status: "saved" as const }) : null;
        if (out?.status === "saved" || out?.status === "finished") saved = true;
        else if (out?.status === "conflict") {
          // The account's copy of that workout moved on: combine and try again (nothing from either is dropped).
          const theirs = migrateDraft(out.draft);
          if (!theirs || theirs.clientId !== copy.clientId) break;
          copy = { ...mergeDrafts(copy, theirs, new Date().toISOString()).draft, baseRev: out.rev };
          saveLocalDraft(userId, copy);
        } else break;
      }
      setChoosing(false);
      if (!saved) {
        setChoiceError(
          `${local.name} is only on this device and couldn't be saved to your account just now${typeof navigator !== "undefined" && !navigator.onLine ? " (you're offline)" : ""}. Continue it, or try again when you're connected.`,
        );
        return;
      }
    }
    const age = draftAgeHours(c, new Date().toISOString());
    const resumed = age >= STALE_DRAFT_HOURS ? workoutReducer(c, { type: "continueAfterGap", now: new Date().toISOString() }) : c;
    touched.current = true;
    setChoices([]);
    setDraft(resumed);
    setPhase("active");
  };

  const discardChoice = async (c: WorkoutDraft) => {
    const ok = await confirmDialog({
      title: `Discard ${c.name}?`,
      message: "This unfinished workout and the sets you logged in it are deleted, on every device. This can't be undone.",
      confirmLabel: "Discard",
      destructive: true,
    });
    if (!ok) return;
    setChoosing(true);
    try {
      const res = await discardWorkoutAction(c.clientId).catch(() => null);
      rememberDiscard(userId, c.clientId, Boolean(res?.ok));
      if (loadLocalDraft(userId)?.clientId === c.clientId) clearLocalDraft(userId);
      const left = choices.filter((x) => x.clientId !== c.clientId);
      setChoices(left);
      if (left.length === 0) {
        setDraft(freshFromTemplate());
        setPhase("active");
      }
    } finally {
      setChoosing(false);
    }
  };

  if (phase === "choose") {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-gold-muted/60 bg-card p-6" data-testid="workout-chooser">
        <h1 className="font-display text-2xl font-bold uppercase">{choices.length > 1 ? "Unfinished workouts" : "Unfinished workout"}</h1>
        <p className="text-sm text-muted-foreground">
          {choices.length > 1
            ? `You have ${choices.length} unfinished workouts, probably started on different devices. All of them are kept: choose the one to continue now. The others stay saved until you finish or discard them.`
            : "Continue it, or discard it."}
        </p>
        {choiceError && <Notice tone="error">{choiceError}</Notice>}
        <ul className="space-y-3">
          {choices.map((c) => {
            const done = draftSummary(c).completedSets;
            const deviceOnly = c.baseRev === undefined || c.baseRev === null;
            return (
              <li key={c.clientId} className="rounded-xl border border-border p-4" data-testid="workout-choice">
                <p className="font-semibold">{c.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Started {new Date(c.startedAt).toLocaleString()} · {done} {done === 1 ? "set" : "sets"} logged
                  {deviceOnly ? " · on this device only, not on your account yet" : ""}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button disabled={choosing} onClick={() => void chooseWorkout(c)}>
                    Continue {c.name}
                  </Button>
                  <Button variant="secondary" disabled={choosing} onClick={() => void discardChoice(c)}>
                    Discard
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  if (phase === "conflict" && pendingExisting) {
    const done = draftSummary(pendingExisting).completedSets;
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-gold-muted/60 bg-card p-6">
        <h1 className="font-display text-2xl font-bold uppercase">{staleHours !== null ? "Unfinished workout" : "Workout in progress"}</h1>
        <p className="text-sm text-muted-foreground">
          You have an unfinished workout, <strong className="text-foreground">{pendingExisting.name}</strong>
          {staleHours !== null ? ` (last used ${ageText(staleHours)}, ${done} ${done === 1 ? "set" : "sets"} logged)` : `, started ${new Date(pendingExisting.startedAt).toLocaleString()}`}.{" "}
          {sameSession || !template ? "Carry on with it, or discard it and start fresh?" : `Resume it, or discard it and start ${template.name}?`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              // Time away is not training time; a rest that ended long ago is gone.
              const resumed = workoutReducer(pendingExisting, { type: "continueAfterGap", now: new Date().toISOString() });
              touched.current = true;
              setDraft(resumed);
              setPendingExisting(null);
              setPhase("active");
            }}
          >
            Resume {pendingExisting.name}
          </Button>
          <Button
            variant="secondary"
            disabled={discarding}
            onClick={async () => {
              // Discarding deletes the unfinished workout, so it asks first.
              const ok = await confirmDialog({
                title: `Discard ${pendingExisting.name}?`,
                message: "The unfinished workout and the sets you logged in it are deleted. This can't be undone.",
                confirmLabel: "Discard",
                destructive: true,
              });
              if (!ok) return;
              setDiscarding(true);
              try {
                const res = await discardWorkoutAction(pendingExisting.clientId).catch(() => null);
                // Never restore it again; offline (or no answer), its server copy is deleted once back online.
                rememberDiscard(userId, pendingExisting.clientId, Boolean(res?.ok));
                clearLocalDraft(userId);
                void cancelRestNotification();
                setPendingExisting(null);
                setDraft(freshFromTemplate());
                setPhase("active");
              } finally {
                setDiscarding(false);
              }
            }}
          >
            {discarding ? "Discarding…" : "Discard & start new"}
          </Button>
        </div>
      </div>
    );
  }

  if (phase === "finished" && result) {
    return (
      <div className="mx-auto max-w-xl space-y-6 text-center">
        <Celebration pieces={result.records.length > 0 || result.milestones.length > 0 ? 160 : 70} />
        <div className="mx-auto flex size-24 animate-bounce-in items-center justify-center rounded-full bg-gold-gradient text-black shadow-[0_0_48px_-6px_rgba(230,199,110,0.75)]">
          <Check className="size-12" strokeWidth={3} aria-hidden />
        </div>
        <div>
          <h1 className="font-display text-[2.125rem] font-bold leading-tight text-gold-gradient">Workout Complete!</h1>
          <p className="mt-1 text-lg text-foreground/90">{finishedDraft?.name ?? draft?.name ?? "Workout"}</p>
          <p className="mt-1 text-sm text-muted-foreground">Faithful in the small things. Well done.</p>
          {result.syncNote && (
            <p className="mt-2 text-sm text-foreground/90" data-testid="finish-sync-note">
              {result.syncNote}
            </p>
          )}
        </div>
        {(() => {
          const totals = finishedDraft ? completionTotals(finishedDraft) : null;
          const prs = result.records.filter((r) => !r.first).length;
          const tile = (label: string, value: string, testId: string, Icon: typeof Clock3) => (
            <div className="flex min-h-[4.75rem] items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left" data-testid={testId}>
              <Icon className="size-7 shrink-0 text-gold" aria-hidden />
              <div className="min-w-0">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="truncate font-display text-[1.375rem] font-bold leading-tight tabular-nums">{value}</dd>
              </div>
            </div>
          );
          return (
            <>
              <dl className="stagger grid grid-cols-2 gap-3" data-testid="completion-stats">
                {tile("Duration", formatDuration(result.durationSeconds), "stat-duration", Clock3)}
                {tile("Volume", result.volumeKg > 0 ? formatVolume(result.volumeKg, units) : "—", "stat-volume", Dumbbell)}
                {tile("Sets", totals && totals.setsPlanned > result.completedSets ? `${result.completedSets}/${totals.setsPlanned}` : String(result.completedSets), "stat-sets", Layers)}
                {tile("Reps", totals && totals.reps > 0 ? String(totals.reps) : "—", "stat-reps", Repeat)}
                <div className="col-span-2 flex items-center justify-center gap-4 text-sm text-muted-foreground">
                  <span data-testid="stat-exercises">
                    <dt className="inline">Exercises </dt>
                    <dd className="inline font-semibold text-foreground tabular-nums">{totals ? `${totals.exercisesDone}/${totals.exercisesPlanned}` : "—"}</dd>
                  </span>
                  <span aria-hidden>·</span>
                  <span data-testid="stat-records">
                    <dt className="inline">New PRs </dt>
                    <dd className="inline font-semibold text-foreground tabular-nums">{prs}</dd>
                  </span>
                </div>
              </dl>
              {totals && totals.setsPlanned > totals.setsDone && (
                <p className="-mt-3 text-sm text-muted-foreground" data-testid="partial-note">
                  {totals.setsDone} of {totals.setsPlanned} planned working sets done. Only completed sets count toward volume, records and badges.
                </p>
              )}
            </>
          );
        })()}
        {(() => {
          const line = comparedWithLastTime(result.volumeKg, result.previous, (kg) => formatVolume(kg, units));
          return line ? (
            <p className="-mt-3 text-sm text-muted-foreground" data-testid="compared-with-last-time">
              {line}
            </p>
          ) : null;
        })()}
        <MilestoneCelebration milestones={result.milestones} />
        {result.records.some((r) => !r.first) && (
          <section className="card-gold-strong animate-card-in rounded-2xl p-4 text-left [animation-delay:250ms]" aria-labelledby="prs-title">
            <h2 id="prs-title" className="flex items-center gap-2 font-display text-lg font-bold text-gold-gradient">
              <Trophy className="size-5 text-gold" aria-hidden /> New Personal Record!
            </h2>
            <ul className="mt-1 space-y-1 text-body">
              {result.records.filter((r) => !r.first).map((r, i) => (
                <li key={i}>
                  <strong>{catalogById.get(r.exerciseId)?.name ?? "Exercise"}</strong> – {RECORD_LABEL[r.recordType] ?? r.recordType}:{" "}
                  {formatRecordValue(r.recordType, r.value, units)}
                </li>
              ))}
            </ul>
          </section>
        )}
        {result.reflection && (
          <section className="rounded-2xl border border-border bg-card p-4" data-testid="workout-reflection">
            <blockquote className="font-serif text-lg italic leading-relaxed text-foreground/95">
              <ScriptureText parts={result.reflection.parts} />
            </blockquote>
            <p className="mt-1 text-sm text-gold-highlight">{result.reflection.reference} (BSB)</p>
            <details className="mt-2 text-left">
              <summary className="min-h-11 cursor-pointer text-sm text-muted-foreground">Reflect on it (optional)</summary>
              <p className="mt-1 text-sm">{result.reflection.prompt}</p>
              <Link
                href={`/faith/journal/new?kind=reflection&ref=${encodeURIComponent(result.reflection.reference)}`}
                className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-gold-highlight underline-offset-4 hover:underline"
              >
                Write a reflection
              </Link>
            </details>
          </section>
        )}
        <div className="space-y-2">
          <Button asChild size="lg" className="h-14 w-full text-lg">
            <Link href={result.next && !result.next.programDone ? "/train" : "/home"} data-testid="next-workout">
              {result.next && !result.next.programDone ? "Next Workout" : "Back to Home"} <ArrowRight aria-hidden />
            </Link>
          </Button>
          <Button asChild variant="secondary" size="lg" className="h-12 w-full">
            <Link href={`/train/history/${result.sessionId}`} data-testid="view-summary">
              View Summary
            </Link>
          </Button>
        </div>
        {result.next && (
          <section className="rounded-2xl border border-border bg-card p-4 text-left" aria-labelledby="next-title">
            <h2 id="next-title" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {result.next.programDone ? "Program complete" : "Up next"}
            </h2>
            {result.next.programDone ? (
              <p className="mt-1 text-sm">
                That was the last session of <strong>{result.next.programName}</strong>.{" "}
                <Link href="/train/programs" className="font-semibold text-gold-highlight underline-offset-4 hover:underline">
                  Choose your next program
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="mt-1 text-lg font-semibold">{result.next.name}</p>
                <p className="text-sm text-muted-foreground">
                  Week {result.next.week} of {result.next.durationWeeks} · Day {result.next.day} of {result.next.daysPerWeek}
                  {result.next.date ? ` · ${new Date(`${result.next.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })}` : ""}
                  {result.next.minutes ? ` · ~${result.next.minutes} min` : ""}
                </p>
                <ProgramProgress next={result.next} />
              </>
            )}
          </section>
        )}
        {result.records.some((r) => r.first) && (
          <section className="rounded-2xl border border-border bg-card p-4 text-left" aria-labelledby="baselines-title">
            <h2 id="baselines-title" className="mb-1 font-display text-lg font-semibold uppercase">
              Baselines set
            </h2>
            <p className="mb-2 text-xs text-muted-foreground">First time logged: your next sessions are measured against these.</p>
            <ul className="space-y-1 text-sm">
              {[...new Set(result.records.filter((r) => r.first).map((r) => r.exerciseId))].map((id) => {
                const best = result.records.find((r) => r.exerciseId === id && r.first && r.recordType === "max_weight") ?? result.records.find((r) => r.exerciseId === id && r.first);
                if (!best) return null;
                return (
                  <li key={id}>
                    <strong>{catalogById.get(id)?.name ?? "Exercise"}</strong> — {RECORD_LABEL[best.recordType] ?? best.recordType}:{" "}
                    {formatRecordValue(best.recordType, best.value, units)}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {result.badges.length > 0 && (
          <section className="space-y-2 text-left" aria-labelledby="badges-unlocked-title">
            <h2 id="badges-unlocked-title" className="font-display text-lg font-semibold uppercase text-gold-highlight">
              Badge unlocked!
            </h2>
            <ul className="space-y-2">
              {result.badges.map((b) => (
                <li key={b.id} className="flex items-center gap-4 rounded-2xl border border-gold-muted bg-gold/5 p-4 motion-safe:animate-fade-up">
                  <BadgeMedallion icon={b.icon} tier={b.tier} earned />
                  <div>
                    <p className="font-semibold">{b.name}</p>
                    <p className="text-sm text-muted-foreground">{b.description}</p>
                  </div>
                </li>
              ))}
            </ul>
            <Link href="/progress/badges" className="inline-flex min-h-11 items-center text-sm font-semibold text-gold-highlight underline-offset-4 hover:underline">
              See all badges
            </Link>
          </section>
        )}
        {finishedDraft && finishedDraft.exercises.some((e) => !e.skipped) && (
          <section className="rounded-2xl border border-border bg-card p-4 text-left" aria-labelledby="save-template-title">
            <h2 id="save-template-title" className="font-display text-lg font-semibold uppercase">
              Save as a template
            </h2>
            {templateState.savedId ? (
              <p className="mt-1 text-sm" role="status">
                Saved to{" "}
                <Link href="/train/templates" className="font-semibold text-gold-highlight underline-offset-4 hover:underline">
                  My workouts
                </Link>
                . Start it again any time.
              </p>
            ) : (
              <form
                className="mt-2 flex flex-col gap-2 sm:flex-row"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setTemplateState({ saving: true, error: null, savedId: null });
                  const input = { ...templateFromDraft(finishedDraft), name: templateName.trim() || finishedDraft.name };
                  const res = await createTemplateAction(input).catch(() => ({ ok: false as const, error: "You appear to be offline. Try again when you're connected." }));
                  setTemplateState(res.ok ? { saving: false, error: null, savedId: res.data.id } : { saving: false, error: res.error, savedId: null });
                }}
              >
                <label htmlFor="template-name" className="sr-only">
                  Template name
                </label>
                <Input id="template-name" value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder={finishedDraft.name} maxLength={120} className="flex-1" />
                <Button type="submit" variant="secondary" disabled={templateState.saving} aria-busy={templateState.saving}>
                  {templateState.saving ? <Loader2 className="animate-spin" aria-hidden /> : <BookmarkPlus aria-hidden />} Save template
                </Button>
              </form>
            )}
            {templateState.error && <Notice tone="error" className="mt-2">{templateState.error}</Notice>}
          </section>
        )}
        {template?.cooldown && template.cooldown.length > 0 && (
          <section className="rounded-2xl border border-border bg-card p-4 text-left">
            <h2 className="mb-2 font-display text-lg font-semibold uppercase">Cooldown</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {template.cooldown.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        )}
        <div className="flex flex-wrap justify-center gap-4 text-sm">
          <Link href="/home" className="min-h-11 py-2 font-semibold text-gold-highlight underline-offset-4 hover:underline">
            Back to home
          </Link>
          <Link href="/train/history" className="min-h-11 py-2 font-semibold text-gold-highlight underline-offset-4 hover:underline">
            View history
          </Link>
        </div>
      </div>
    );
  }

  if (!draft) return null;
  const elapsed = elapsedSeconds(draft, now);
  const summary = draftSummary(draft);
  const paused = Boolean(draft.pausedAt);
  // The set to do next: the first exercise with work left — inside a superset, alternating A1, B1, A2, B2.
  const up = nextUp(draft);
  const currentKey = up?.exerciseKey;
  const current = currentSetInfo(draft);
  // Superset letters in order of appearance.
  const letters = new Map<string, string>();
  for (const e of draft.exercises) if (e.supersetId && !letters.has(e.supersetId)) letters.set(e.supersetId, String.fromCharCode(65 + letters.size));
  const substituteTarget = draft.exercises.find((e) => e.id === substituteKey) ?? null;

  const nextExercise = (exerciseKey: string) => {
    const ex = draft.exercises.find((e) => e.id === exerciseKey);
    if (!ex) return;
    const setIds = ex.sets.filter((x) => !x.completed && !x.skipped).map((x) => x.id);
    for (const setId of setIds) dispatch({ type: "skipSet", exerciseKey, setId });
    dispatch({ type: "clearRest" });
    setMovedOn(setIds.length ? { exerciseKey, name: ex.name, setIds } : null);
  };

  const finish = async () => {
    setSaving(true);
    setError(null);
    // The end time is when Finish was first tapped: a retry after the network came back doesn't stretch the workout.
    const asked = workoutReducer(draft, { type: "requestFinish", now: new Date().toISOString() });
    if (asked !== draft) setDraft(asked);
    const endedAt = asked.finishRequestedAt!;
    const finalDraft = asked.pausedAt ? workoutReducer(asked, { type: "resume", now: endedAt }) : asked;
    // A Finish that never answers counts as not saved (the device copy stays and Finish can be tapped again; a retry
    // reuses the same workout id and end time, so a late success of the first can't make two workouts).
    const attempt = (d: WorkoutDraft) =>
      withTimeout(finishWorkoutAction(finishPayload(d, endedAt)), FINISH_TIMEOUT_MS).catch(() => ({ ok: false as const, error: finishFailureMessage(navigator.onLine) }));
    let current = finalDraft;
    let res = await attempt(current);
    // The account's copy changed since this one was built (another device or tab): combine them (no completed set from
    // either is dropped) and finish the combined workout (F-30).
    let combined = 0;
    const differing: ReturnType<typeof mergeDrafts>["differing"] = [];
    for (let i = 0; i < 3 && !res.ok && "conflict" in res; i++) {
      const theirs = migrateDraft(res.conflict.draft);
      if (!theirs || theirs.clientId !== current.clientId) break;
      const merged = mergeDrafts(current, theirs, new Date().toISOString());
      combined += merged.fromOther;
      differing.push(...merged.differing);
      current = { ...merged.draft, baseRev: res.conflict.rev, finishRequestedAt: current.finishRequestedAt ?? endedAt };
      saveLocalDraft(userId, current);
      setDraft(current);
      res = await attempt(current);
    }
    setSaving(false);
    if (!res.ok) {
      setError("conflict" in res ? "This workout is being changed on another device right now. Your sets are safe here: try Finish again in a moment." : res.error);
      setFinishOpen(false);
      return;
    }
    const addedSets = res.data.addedSets ?? 0;
    const differingSets = res.data.differingSets ?? 0;
    const syncNoteMain =
      addedSets > 0
        ? `This workout had already been finished on another device: ${addedSets} ${addedSets === 1 ? "set" : "sets"} from this device ${addedSets === 1 ? "was" : "were"} added to it.`
        : res.data.alreadyCompleted && closedElsewhere.current === "finished"
          ? "This workout had already been finished on another device, with everything this device logged."
          : combined > 0
            ? `${combined} ${combined === 1 ? "set" : "sets"} from your other device ${combined === 1 ? "was" : "were"} included.`
            : null;
    // Sets logged with different numbers on two devices are never resolved silently: say which (or how many) to check.
    const syncNote =
      [
        syncNoteMain,
        differenceNotice(differing, (kg) => formatKg(kg, units)),
        differingSets > 0
          ? `${differingSets} ${differingSets === 1 ? "set was" : "sets were"} logged with different numbers on your other device; the numbers saved first were kept. Check ${differingSets === 1 ? "it" : "them"} in History.`
          : null,
      ]
        .filter(Boolean)
        .join(" ") || null;
    const finalDraftSaved = current;
    stopBackups();
    clearLocalDraft(userId);
    void cancelRestNotification();
    // Today's workout reminder (and the Faith fitness-goal one) aren't needed any more on this phone.
    void cancelDoneToday(deviceToday(), { workout: true, fitness: true });
    setFinishedDraft(finalDraftSaved);
    setTemplateName(finalDraftSaved.name);
    setResult({
      sessionId: res.data.sessionId,
      volumeKg: res.data.volumeKg,
      records: res.data.records,
      badges: res.data.badges ?? [],
      milestones: res.data.milestones ?? [],
      durationSeconds: elapsedSeconds(finalDraftSaved, endedAt),
      next: res.data.next ?? null,
      completedSets: finalDraftSaved.exercises.filter((e) => !e.skipped).reduce((n, e) => n + e.sets.filter((s) => s.completed && !s.isWarmup).length, 0),
      previous: res.data.previous ?? null,
      reflection: res.data.reflection ?? null,
      syncNote,
    });
    setPhase("finished");
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Sticky header. On phones it starts at the very top of the screen (pulled up over the page's own top
          padding) and pads itself below the status bar, so nothing scrolls into view above or behind it. */}
      <div className="sticky top-0 z-20 -mx-4 -mt-[calc(env(safe-area-inset-top)+0.25rem)] border-b border-border bg-background/90 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] backdrop-blur-xl md:-mx-8 md:mt-0 md:px-8 md:pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="workout-name" className="sr-only">
              Workout name
            </label>
            <Input
              id="workout-name"
              value={draft.name}
              onChange={(e) => dispatch({ type: "rename", name: e.target.value })}
              className="h-9 overflow-hidden text-ellipsis border-transparent bg-transparent px-0 font-display text-xl font-bold uppercase focus-visible:border-border focus-visible:px-2"
              maxLength={120}
            />
            <p className="flex items-center gap-2 overflow-hidden whitespace-nowrap text-xs text-muted-foreground">
              <span className={cn("font-display text-base font-semibold tabular-nums", paused ? "text-gold" : "text-foreground")} aria-live="off">
                {formatDuration(elapsed)}
              </span>
              {paused && <span className="text-gold">Paused</span>}
              <span aria-hidden>·</span>
              <span className="whitespace-nowrap">
                {summary.completedSets}/{summary.totalSets - summary.skippedSets} sets
              </span>
              {/* The separator only when there is a sync status after it (none before the first save). */}
              {sync !== "idle" && <span aria-hidden>·</span>}
              {/* An icon beside the timer, with its words for screen readers and on long press: the words were
                  clipped off narrow phones. Being offline also shows a full-width notice below. */}
              <span
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap"
                role="status"
                title={sync === "synced" ? "Synced" : sync === "saving" ? "Saving" : sync === "local" ? "Saved on device" : undefined}
              >
                {sync === "synced" ? (
                  <>
                    <Cloud className="size-3.5" aria-hidden /> <span className="sr-only">Synced</span>
                  </>
                ) : sync === "saving" ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" aria-hidden /> <span className="sr-only">Saving</span>
                  </>
                ) : sync === "local" ? (
                  <>
                    <CloudOff className="size-3.5 text-gold" aria-hidden /> <span className="sr-only">Saved on device</span>
                  </>
                ) : null}
              </span>
            </p>
          </div>
          <Button variant="secondary" size="icon" onClick={() => setFocus(!focus)} aria-pressed={focus} aria-label={focus ? "Show everything" : "Focus on the current set"} data-testid="workout-focus">
            {focus ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
          </Button>
          <Button
            variant="secondary"
            size="icon"
            onClick={() => dispatch({ type: paused ? "resume" : "pause", now: new Date().toISOString() })}
            aria-label={paused ? "Resume workout" : "Pause workout"}
          >
            {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          </Button>
          <Button onClick={() => setFinishOpen(true)}>
            <Flag aria-hidden /> Finish
          </Button>
        </div>

        {summary.totalSets > 0 && (
          <div className="mt-2" data-testid="workout-progress">
            <ProgressBar
              value={summary.totalSets - summary.skippedSets > 0 ? (summary.completedSets / (summary.totalSets - summary.skippedSets)) * 100 : 0}
              label={`Workout progress: ${summary.completedSets} of ${summary.totalSets - summary.skippedSets} sets done`}
            />
          </div>
        )}

        {(rest > 0 || draft.rest.pausedRemaining) && !cardVisible && (
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-gold-muted/60 bg-gold/10 px-3 py-2" role="timer" aria-label="Rest timer" data-testid="header-rest">
            <Timer className="size-5 text-gold" aria-hidden />
            <div className="flex-1">
              <p className="font-display text-2xl font-bold tabular-nums text-gold-highlight">
                {formatDuration(rest)}
              </p>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-elevated">
                <div className="h-full bg-gold-gradient transition-[width] duration-1000" style={{ width: `${draft.rest.durationSeconds ? (rest / draft.rest.durationSeconds) * 100 : 0}%` }} />
              </div>
            </div>
            <Button size="icon-sm" variant="ghost" onClick={() => dispatch({ type: "adjustRest", deltaSeconds: -30, now: new Date().toISOString() })} aria-label="Subtract 30 seconds">
              <Minus aria-hidden />
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => dispatch({ type: "adjustRest", deltaSeconds: 30, now: new Date().toISOString() })} aria-label="Add 30 seconds">
              <Plus aria-hidden />
            </Button>
            <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "clearRest" })}>
              Skip
            </Button>
          </div>
        )}
      </div>

      {notice && <p className="rounded-xl border border-gold-muted/50 bg-gold/5 px-4 py-3 text-sm">{notice}</p>}
      {deload && (
        <p data-testid="deload-notice" className="rounded-xl border border-gold-muted/50 bg-gold/5 px-4 py-3 text-sm">
          Deload week: lighter on purpose. Last time&apos;s weights aren&apos;t filled in; use about 60% of your recent working loads.
        </p>
      )}
      {!online && <Notice tone="warning">You&apos;re offline. Keep logging — everything is saved on this device and will sync when you reconnect.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {syncNotice && (
        <div data-testid="workout-sync-notice">
          <Notice tone="info">{syncNotice}</Notice>
        </div>
      )}

      {draft.exercises.length > 0 && (
        <div ref={observeCard}>
          <CurrentSetCard
            loaded={current ? loadedIds.current.has(current.exercise.exerciseId) : false}
            info={current}
            units={units}
            dispatch={dispatch}
            lastTime={current ? lastTimeText(prev[current.exercise.exerciseId], units, current.exercise.isTimed) : null}
            target={current ? (targetText(targets[current.exercise.exerciseId], units) ?? (exerciseTargetText(current.exercise, units) ? `Target ${exerciseTargetText(current.exercise, units)}` : null)) : null}
            rest={rest}
            restTotal={draft.rest.durationSeconds}
            paused={paused}
            onShowExercise={(key) => document.getElementById(`ex-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
            onFinish={() => setFinishOpen(true)}
            onUndo={undoSet}
            onSkipExercise={(key) => setSkipKey(key)}
            onNextExercise={nextExercise}
            after={afterCurrent(draft)}
            restOver={restOverAt !== null && Date.parse(now) - restOverAt < 10_000}
            restElsewhere={!cardVisible}
            form={current ? formOf(catalogById.get(current.exercise.exerciseId)) : null}
            onSubstitute={(key) => setSubstituteKey(key)}
            onTogglePause={() => dispatch({ type: paused ? "resume" : "pause", now: new Date().toISOString() })}
            exerciseByKey={(key) => draft.exercises.find((e) => e.id === key) ?? null}
          />
        </div>
      )}

      {movedOn && (
        <p className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm" role="status" data-testid="moved-on">
          <span>
            Moved on from {movedOn.name}: {movedOn.setIds.length} {movedOn.setIds.length === 1 ? "set" : "sets"} left undone.
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              for (const setId of movedOn.setIds) dispatch({ type: "unskipSet", exerciseKey: movedOn.exerciseKey, setId });
              setMovedOn(null);
            }}
          >
            <Undo2 aria-hidden /> Undo
          </Button>
        </p>
      )}

      {focus && draft.exercises.length > 0 && (
        <Button variant="outline" className="w-full" onClick={() => setFocus(false)}>
          <Minimize2 aria-hidden /> Show everything
        </Button>
      )}

      {!focus && template && template.warmup.length > 0 && summary.completedSets === 0 && (
        <details className="rounded-2xl border border-border bg-card p-4">
          <summary className="cursor-pointer font-display text-lg font-semibold uppercase">Warm-up</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {template.warmup.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      {!focus && (
        <>
      {draft.exercises.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center">
          <p className="font-semibold">No exercises yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add your first exercise to start logging.</p>
        </div>
      )}

      {draft.exercises.map((e, i) => {
        const members = e.supersetId ? supersetMembers(draft, e.id) : [];
        const nextEx = draft.exercises[i + 1];
        return (
          <ExerciseCard
            key={e.id}
            loaded={loadedIds.current.has(e.exerciseId)}
            weightAsk={weightAsk?.exerciseKey === e.id ? weightAsk.setId : null}
            current={e.id === currentKey}
            exercise={e}
            index={i}
            total={draft.exercises.length}
            units={units}
            dispatch={dispatch}
            onSubstitute={() => setSubstituteKey(e.id)}
            onSkip={() => setSkipKey(e.id)}
            lastTime={lastTimeText(prev[e.exerciseId], units, e.isTimed)}
            coachTarget={targetText(targets[e.exerciseId], units)}
            firstTime={!prev[e.exerciseId] && !targets[e.exerciseId]}
            nextSetId={up?.exerciseKey === e.id ? up.setId : null}
            superset={{
              letter: e.supersetId ? (letters.get(e.supersetId) ?? null) : null,
              position: members.findIndex((m) => m.id === e.id),
              size: members.length,
              canLinkNext: Boolean(nextEx && (!e.supersetId || nextEx.supersetId !== e.supersetId)),
            }}
          />
        );
      })}

      <Button variant="outline" className="w-full" onClick={() => setPickerOpen(true)}>
        <Plus aria-hidden /> Add exercise
      </Button>

      <details className="group rounded-2xl border border-border bg-card" data-testid="workout-more">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 px-4 text-body font-semibold [&::-webkit-details-marker]:hidden">
          <span>More: rest alerts, notes, discard</span>
          <ChevronDown className="size-5 text-gold transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-4 px-4 pb-4">
          <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="rest-alerts-title">
            <h2 id="rest-alerts-title" className="font-display text-lg font-semibold uppercase">
              Rest timer alerts
            </h2>
            <p className="text-xs text-muted-foreground">When a rest ends. Saved to your profile.</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button type="button" variant={alerts.sound ? "default" : "secondary"} aria-pressed={alerts.sound} onClick={() => void saveAlerts({ ...alerts, sound: !alerts.sound })}>
                <BellRing aria-hidden /> Sound {alerts.sound ? "on" : "off"}
              </Button>
              <Button type="button" variant={alerts.vibrate ? "default" : "secondary"} aria-pressed={alerts.vibrate} onClick={() => void saveAlerts({ ...alerts, vibrate: !alerts.vibrate })}>
                <Vibrate aria-hidden /> Vibrate {alerts.vibrate ? "on" : "off"}
              </Button>
            </div>
            {typeof navigator !== "undefined" && !canVibrate() && alerts.vibrate && (
              <p className="mt-1 text-xs text-muted-foreground">This browser can&apos;t vibrate (iPhone Safari doesn&apos;t support it); the iPhone app vibrates and sends its own alert.</p>
            )}
            {alertsError && <Notice tone="error" className="mt-2">{alertsError}</Notice>}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4">
            <label htmlFor="workout-notes" className="font-display text-lg font-semibold uppercase">
              Workout notes
            </label>
            <Textarea id="workout-notes" className="mt-2" value={draft.notes} onChange={(e) => dispatch({ type: "setNotes", notes: e.target.value })} placeholder="How did the session feel?" maxLength={2000} />
          </section>

          <Button variant="ghost" className="w-full text-destructive-foreground" onClick={() => setDiscardOpen(true)}>
            <Trash2 aria-hidden /> Discard workout
          </Button>
        </div>
      </details>
        </>
      )}

      <ExercisePicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title="Add exercise"
        catalog={catalog}
        onPick={(item) => dispatch({ type: "addExercise", exercise: { id: item.id, slug: item.slug, name: item.name, isTimed: item.isTimed }, restSeconds: item.isTimed ? 45 : 90 })}
      />
      <ExercisePicker
        open={Boolean(substituteTarget)}
        onOpenChange={(o) => !o && setSubstituteKey(null)}
        title="Substitute exercise"
        description={
          substituteTarget
            ? (() => {
                const done = substituteTarget.sets.filter((x) => x.completed).length;
                return done
                  ? `The ${done} ${done === 1 ? "set" : "sets"} you've done stay logged under ${substituteTarget.name}; the rest move to the new exercise (reps carry over, weight resets).`
                  : `Replace ${substituteTarget.name}. Reps carry over; the weight resets for the new exercise.`;
              })()
            : undefined
        }
        catalog={catalog}
        suggestedIds={substituteTarget ? (alternatives[substituteTarget.exerciseId] ?? []) : []}
        excludeId={substituteTarget?.exerciseId}
        onPick={(item) =>
          substituteTarget &&
          dispatch({ type: "substituteExercise", exerciseKey: substituteTarget.id, replacement: { id: item.id, slug: item.slug, name: item.name, isTimed: item.isTimed } })
        }
      />

      <Dialog open={Boolean(skipKey)} onOpenChange={(o) => !o && setSkipKey(null)}>
        <DialogContent side="bottom">
          <DialogHeader>
            <DialogTitle>Skip exercise</DialogTitle>
            <DialogDescription>
              If an exercise causes pain, stop and skip it. This app can&apos;t assess injuries — persistent or sharp pain should be checked by a qualified
              professional.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["pain", "Causes pain"],
                ["equipment", "No equipment"],
                ["time", "Short on time"],
                ["other", "Other reason"],
              ] as const
            ).map(([reason, label]) => (
              <Button
                key={reason}
                variant="secondary"
                onClick={() => {
                  if (skipKey) dispatch({ type: "skipExercise", exerciseKey: skipKey, reason });
                  setSkipKey(null);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={finishOpen} onOpenChange={setFinishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{summary.workingRemaining > 0 ? "Finish early?" : "Finish workout?"}</DialogTitle>
            <DialogDescription data-testid="finish-summary">
              {summary.workingCompleted} of {summary.workingTotal} working sets done across {summary.exercises} exercises · {formatDuration(elapsed)}.
              {summary.workingCompleted < summary.workingTotal
                ? ` The ${summary.workingTotal - summary.workingCompleted} ${summary.workingRemaining === 0 ? "skipped" : "unfinished"} ${summary.workingTotal - summary.workingCompleted === 1 ? "set isn't" : "sets aren't"} counted: only completed sets go toward volume, records and badges.${summary.workingRemaining > 0 ? " Keep training, or finish now." : ""}`
                : " Only sets marked complete count toward volume and records."}
            </DialogDescription>
          </DialogHeader>
          {summary.completedSets === 0 && <Notice tone="warning">Mark at least one set complete before finishing.</Notice>}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setFinishOpen(false)}>
              Keep training
            </Button>
            <Button onClick={finish} disabled={saving || summary.completedSets === 0} aria-busy={saving}>
              {saving && <Loader2 className="animate-spin" aria-hidden />}
              {saving ? "Saving…" : "Finish & save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard this workout?</DialogTitle>
            <DialogDescription>Everything logged in this session will be deleted. This can&apos;t be undone.</DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDiscardOpen(false)}>
              <X aria-hidden /> Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                // No backup may land after the discard (a backup already on its way finishes first: requests go in order).
                stopBackups();
                const res = await discardWorkoutAction(draft.clientId).catch(() => ({ ok: false as const, error: "offline" }));
                if (!res.ok && navigator.onLine) {
                  // Not discarded: the workout carries on and is backed up again from the next change.
                  closed.current = false;
                  setError("Couldn't discard on the server. Please try again.");
                  setDiscardOpen(false);
                  return;
                }
                // Never restore it again; offline, its server copy is deleted once the device is back online.
                rememberDiscard(userId, draft.clientId, res.ok);
                clearLocalDraft(userId);
                void cancelRestNotification();
                router.push("/train");
              }}
            >
              Discard
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The current exercise's cues, mistakes and muscles from the library (null when the library has none of them). */
function formOf(item: CatalogItem | undefined): CurrentExerciseForm | null {
  if (!item) return null;
  return { steps: item.steps ?? [], cues: item.cues ?? [], mistakes: item.mistakes ?? [], primary: item.primary ?? [], secondary: item.secondary ?? [], category: item.category };
}
