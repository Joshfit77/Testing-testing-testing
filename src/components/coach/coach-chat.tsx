"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { AlertTriangle, Bot, Check, CheckCircle2, ClipboardList, Copy, Loader2, RotateCcw, Search, Send, ShieldCheck, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/common/states";
import { confirmDialog } from "@/components/ui/confirm";
import { prefersReducedMotion } from "@/lib/keyboard";
import { DraftRestoredNotice } from "@/components/drafts/draft-notice";
import { clearDraft, readDraft, writeDraft } from "@/lib/drafts";
import { useDraft, useDraftUserId } from "@/lib/use-draft";
import { cn } from "@/lib/utils";
import { formatDuration } from "@/lib/domain/units";
import type { AiPlanProposal, PlanReview } from "@/lib/coach/plan-review";
import type { CoachProposal } from "@/lib/coach/tools";
import { applyProposalAction, deleteConversationAction, dismissProposalAction } from "@/server/actions/coach";
import { setConversationMemoryOffAction } from "@/server/actions/coach-memory";
import { chatCreated, initialChatKey, nextChatKey } from "@/lib/coach/chat-key";
import { BEGINNER_QUESTIONS } from "@/lib/coach/context";
import { detectProgramRequest } from "@/lib/coach/intent";

/** A random id for one message (RFC 4122 v4), also where crypto.randomUUID isn't available. */
export function newRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
import { Markdown } from "./markdown";
import { SuggestionCard } from "./suggestion-card";
import { CoachFeedback } from "./coach-feedback";
import { FounderAnswerChip, FounderTestTotals } from "@/components/ai/founder-test-readout";
import type { FounderTestReadout } from "@/lib/ai/founder-test";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  proposal: AiPlanProposal | CoachProposal | null;
  proposal_status: "proposed" | "applied" | "dismissed" | null;
  created_at: string;
}

interface Props {
  conversationId: string | null;
  initialMessages: ChatMessage[];
  /** Suggested follow-ups under the last reply, worked out on the server (N-2); each new reply brings its own. */
  initialFollowUps?: string[];
  initialQuestion: string;
  enabled: boolean;
  disabledReason: string | null;
  canGeneratePlans: boolean;
  usage: { used: number; limit: number };
  /** Advanced (larger-model) requests this month, shown before a program generation uses one. */
  advanced?: { used: number; limit: number };
  exerciseNames: Record<string, string>;
  /** Starter questions built from the user's own data. */
  suggestions?: string[];
  /** Coaching memory (Pro): whether it's on, and whether this chat is "don't remember". Null without the AI coach. */
  memory?: { enabled: boolean; chatOff: boolean } | null;
  /** TestFlight "Was this coaching advice useful?" under replies: only when the owner has switched it on. */
  feedbackEnabled?: boolean;
  /** The membership doesn't include the coach: an earlier chat can be read, but there's no box to type in. */
  readOnly?: boolean;
  /**
   * With `readOnly`: whether to link to the plans. False while the coach is unavailable to members (memberAiAvailability),
   * when upgrading wouldn't open it.
   */
  offerPlans?: boolean;
}

/** Keeps a new chat on screen while it moves to its own URL; another chat, or "New chat", starts fresh (see chat-key). */
export function CoachChat(props: Props) {
  const [chat, setChat] = useState(() => initialChatKey(props.conversationId));
  const next = nextChatKey(chat, props.conversationId);
  if (next !== chat) setChat(next);
  return <CoachChatView key={next.key} {...props} onCreated={(id) => setChat((c) => chatCreated(c, id))} />;
}

/** "Today at 9:24 AM", "Yesterday at 6:10 PM", or "Nov 3 at 7:00 AM": when a message was sent, in the member's clock. */
function messageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, now)) return `Today at ${time}`;
  if (sameDay(d, yesterday)) return `Yesterday at ${time}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} at ${time}`;
}

const subscribeNever = () => () => {};
/**
 * The time stamp under a message, rendered in the browser only: the server runs on its own clock and time zone, so text
 * built from "now" there would differ from the member's and break hydration (React #418). Empty on the server pass.
 */
function MessageTime({ iso }: { iso?: string }) {
  const label = useSyncExternalStore(subscribeNever, () => messageTime(iso ?? new Date().toISOString()), () => "");
  return <p className="mt-1 min-h-4 px-1 text-xs text-muted-foreground">{label}</p>;
}

/** The coach's gold medallion beside its messages. */
function CoachAvatar({ className }: { className?: string }) {
  return (
    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full bg-gold-gradient text-black shadow-bronze", className)} aria-hidden>
      <Bot className="size-5" />
    </span>
  );
}

/** Used only if the page couldn't build questions from the member's data: safe for someone on day one. */
const DEFAULT_SUGGESTIONS: readonly string[] = BEGINNER_QUESTIONS;

const MUSCLE_NAMES: Record<string, string> = { chest: "Chest", back: "Back", delts: "Shoulders", quads: "Quads", glutes_hams: "Glutes & hams", biceps: "Biceps", triceps: "Triceps", calves: "Calves" };

function ExerciseLink({ slug, names }: { slug: string; names: Record<string, string> }) {
  return (
    <Link href={`/train/exercises/${slug}`} className="text-foreground underline decoration-gold-muted underline-offset-2 hover:text-gold-highlight">
      {names[slug] ?? slug}
    </Link>
  );
}

/** What the app's own checks found (session length, weekly sets, equipment, pain skips); see plan-review.ts. */
function PlanChecks({ review }: { review: PlanReview }) {
  const warnings = review.checks.filter((c) => c.level === "warn");
  const sets = Object.entries(review.weeklySets);
  return (
    <div className="mt-3 rounded-xl border border-border/60 p-3 text-xs" data-testid="plan-checks">
      {warnings.length ? (
        <>
          <p className="flex items-center gap-1.5 font-semibold text-gold-highlight">
            <AlertTriangle className="size-4" aria-hidden /> Worth a look before you save
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
            {warnings.map((c, i) => (
              <li key={i}>{c.message}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="flex items-center gap-1.5 text-muted-foreground">
          <ShieldCheck className="size-4 text-gold" aria-hidden /> Checked by the app: session length, weekly sets per muscle, equipment and recent pain skips. Nothing to flag.
        </p>
      )}
      {sets.length > 0 && (
        <p className="mt-2 text-muted-foreground">
          <strong className="text-foreground">Weekly hard sets (busiest week):</strong> {sets.map(([m, n]) => `${MUSCLE_NAMES[m] ?? m} ${n}`).join(" · ")}
        </p>
      )}
      <p className="mt-1 text-muted-foreground">Times and set counts are the app&apos;s estimates. The checks are engineering limits, not a review by a qualified coach.</p>
    </div>
  );
}

function PlanPreview({ message, names, onChange }: { message: ChatMessage; names: Record<string, string>; onChange: (status: ChatMessage["proposal_status"]) => void }) {
  const plan = message.proposal as AiPlanProposal;
  const review = plan.review;
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string; slug?: string } | null>(null);
  const act = (fn: () => Promise<{ ok: true; message: string; programSlug?: string } | { ok: false; error: string }>, status: ChatMessage["proposal_status"]) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setResult({ ok: true, text: r.message, slug: r.programSlug });
        onChange(status);
      } else setResult({ ok: false, text: r.error });
    });
  const minutes = review?.dayMinutes.length ? [Math.min(...review.dayMinutes), Math.max(...review.dayMinutes)] : null;
  return (
    <div className="mt-3 rounded-2xl border border-gold-muted/60 bg-[#141210] p-4" data-testid="plan-preview">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-gold">
            <ClipboardList className="size-4" aria-hidden /> Proposed plan — review before saving
          </p>
          <p className="mt-1 font-display text-xl font-bold uppercase">{plan.name}</p>
          <p className="text-sm text-muted-foreground">{plan.summary}</p>
        </div>
        {message.proposal_status !== "proposed" && <Badge variant={message.proposal_status === "applied" ? "success" : "secondary"}>{message.proposal_status}</Badge>}
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <Badge variant="secondary">{plan.weeks} weeks</Badge>
        <Badge variant="secondary">{plan.days.length} days / week</Badge>
        <Badge variant="secondary">{minutes ? `~${minutes[0] === minutes[1] ? minutes[0] : `${minutes[0]}–${minutes[1]}`} min (estimated)` : `~${plan.session_minutes} min`}</Badge>
        <Badge variant="secondary">{plan.difficulty}</Badge>
      </div>
      {review && <PlanChecks review={review} />}
      <ol className="mt-3 space-y-3">
        {plan.days.map((d, i) => (
          <li key={i} className="rounded-xl bg-elevated/60 p-3">
            <p className="text-sm font-semibold">
              Day {i + 1}: {d.name} <span className="font-normal text-muted-foreground">· {d.focus}</span>
              {review?.dayMinutes[i] ? <span className="font-normal text-muted-foreground"> · ~{review.dayMinutes[i]} min</span> : null}
            </p>
            {d.warmup?.length ? <p className="mt-1 text-xs text-muted-foreground">Warm-up: {d.warmup.join(" · ")}</p> : null}
            <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              {d.exercises.map((e, j) => (
                <li key={j}>
                  <ExerciseLink slug={e.exercise_slug} names={names} /> — {e.sets} × {e.reps ?? (e.seconds ? formatDuration(e.seconds) : "")}
                  {e.rpe ? ` @ RPE ${e.rpe}` : ""}, rest {e.rest_seconds}s{e.notes ? ` · ${e.notes}` : ""}
                  {e.substitute_slugs?.length ? (
                    <span>
                      {" "}
                      · or{" "}
                      {e.substitute_slugs.map((s, k) => (
                        <span key={s}>
                          {k > 0 ? ", " : ""}
                          <ExerciseLink slug={s} names={names} />
                        </span>
                      ))}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-muted-foreground">
        <strong className="text-foreground">Progression:</strong> {plan.progression}
      </p>
      {(plan.deload || plan.weeks >= 4) && (
        <p className="mt-1 text-xs text-muted-foreground">
          <strong className="text-foreground">Deload:</strong> {plan.deload || "The final week is lighter (fewer sets, easier effort)."}
        </p>
      )}
      {message.proposal_status === "proposed" && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={() => act(() => applyProposalAction(message.id, true), "applied")}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Approve &amp; start
          </Button>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => applyProposalAction(message.id, false), "applied")}>
            Save for later
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => dismissProposalAction(message.id), "dismissed")}>
            <X aria-hidden /> Dismiss
          </Button>
        </div>
      )}
      {result && (
        <p role={result.ok ? "status" : "alert"} className={cn("mt-2 text-sm", result.ok ? "text-success-foreground" : "text-destructive-foreground")}>
          {result.text}{" "}
          {result.slug && (
            <Link href={`/train/programs/${result.slug}`} className="underline">
              View program
            </Link>
          )}
        </p>
      )}
    </div>
  );
}

const isCoachProposal = (p: ChatMessage["proposal"]): p is CoachProposal => Boolean(p && typeof p === "object" && "kind" in p);

interface Activity {
  label: string;
  done: boolean;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
      className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-muted-foreground hover:bg-elevated hover:text-foreground"
      aria-label={copied ? "Copied" : "Copy reply"}
    >
      {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />} {copied ? "Copied" : "Copy"}
    </button>
  );
}

function ActivityList({ items, status }: { items: Activity[]; status: string | null }) {
  if (!items.length && !status) return null;
  return (
    <ul className="space-y-1 text-xs text-muted-foreground" aria-label="Coach activity" data-testid="coach-activity">
      {items.map((a, i) => (
        <li key={i} className="flex items-center gap-1.5">
          {a.done ? <CheckCircle2 className="size-3.5 text-gold" aria-hidden /> : <Search className="size-3.5 animate-pulse text-gold" aria-hidden />}
          {a.label}
        </li>
      ))}
      {status && !items.some((a) => !a.done) && (
        <li className="flex items-center gap-1.5">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> {status}
        </li>
      )}
    </ul>
  );
}

type StreamEvent =
  | { type: "notice"; text: string }
  | { type: "status"; text: string }
  | { type: "tool"; name: string; label: string }
  | { type: "text"; delta: string }
  | { type: "reset" }
  | { type: "done"; result: { conversationId: string; userMessage: ChatMessage; assistantMessage: ChatMessage; usage: { used: number; limit: number }; followUps?: string[]; founderTest?: FounderTestReadout } }
  | { type: "error"; message?: string };

function CoachChatView({ conversationId: initialId, initialMessages, initialFollowUps, initialQuestion, enabled, disabledReason, canGeneratePlans, usage: initialUsage, advanced, exerciseNames, suggestions, memory, feedbackEnabled, readOnly = false, offerPlans = true, onCreated }: Props & { onCreated: (id: string) => void }) {
  const router = useRouter();
  const [conversationId, setConversationId] = useState(initialId);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  // The server's suggestions for the latest reply (N-2): the rule reads the safety screen, which stays on the server.
  const [serverFollowUps, setServerFollowUps] = useState<string[]>(initialFollowUps ?? []);
  // The unsent message is a draft on this device (per user and conversation): it survives tab switches,
  // reloads and failed sends (429/500/offline) until the coach has replied.
  const draftKey = `coach.input.${conversationId ?? "new"}`;
  const userId = useDraftUserId();
  const inputDraft = useDraft(draftKey, "");
  const input = inputDraft.value;
  const setInput = inputDraft.setValue;
  const [restoredNotice, setRestoredNotice] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [memoryOff, setMemoryOff] = useState(Boolean(memory?.chatOff));
  const [memoryNote, setMemoryNote] = useState<string | null>(null);
  const [usage, setUsage] = useState(initialUsage);
  const [draft, setDraft] = useState("");
  // The fixed safety notice, shown while the coach is still answering (it is also the start of the saved reply).
  const [notice, setNotice] = useState<string | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  // Founder live testing only (the server sends a readout for the founder's own account): each answer's label and cost,
  // and the running totals against the approved caps, for this visit.
  const [founderTests, setFounderTests] = useState<Record<string, FounderTestReadout>>({});
  const [founderTotals, setFounderTotals] = useState<FounderTestReadout | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const starters = suggestions?.length ? suggestions : DEFAULT_SUGGESTIONS;
  // Follow-ups under the latest reply only, as the server worked them out (none after a message its screen treats as
  // careful, F-3): none while sending, on error, or read-only, and none once a drafted program under the reply has
  // been applied or dismissed (they were about changing that draft).
  const lastReply = messages.at(-1);
  const followUps =
    sending || error || !enabled || readOnly || lastReply?.role !== "assistant" || lastReply.id.startsWith("tmp-") || (lastReply.proposal && !isCoachProposal(lastReply.proposal) && lastReply.proposal_status !== "proposed")
      ? []
      : serverFollowUps;
  // The same rule the server uses, so the member sees what a program draft costs before sending one.
  const draftingProgram = canGeneratePlans && detectProgramRequest(input);
  const pendingKey = "coach.pending";
  // The id of the message being sent, kept until it is answered: sending the same text again (after a dropped
  // connection, or after reopening the page) reuses it, so the server returns the reply it already saved instead
  // of answering, and charging, twice.
  const retryRef = useRef<{ message: string; requestId: string } | null>(null);

  // A link like /coach?q=… prefills the box (it wins over an older draft).
  useEffect(() => {
    if (initialQuestion) setInput(initialQuestion);
    // A message that was being sent when the page closed: bring it back unless it was saved.
    const pending = readDraft<{ message: string; conversationId: string | null; requestId?: string }>(userId, pendingKey);
    if (!pending) return;
    clearDraft(userId, pendingKey);
    const p = pending.value;
    const saved = initialMessages.some((m) => m.role === "user" && m.content === p.message);
    if (!saved && p.conversationId === initialId) {
      setInput((cur) => (cur.trim() ? cur : p.message));
      setRestoredNotice(true);
      if (p.requestId) retryRef.current = { message: p.message, requestId: p.requestId };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);
  const showRestored = restoredNotice || inputDraft.restored;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "end" });
  }, [messages, sending, draft, activity.length]);

  const finish = (json: Extract<StreamEvent, { type: "done" }>["result"], optimisticId: string) => {
    clearDraft(userId, pendingKey);
    retryRef.current = null;
    setMessages((m) => [...m.filter((x) => x.id !== optimisticId), json.userMessage, json.assistantMessage]);
    setServerFollowUps(json.followUps ?? []);
    setUsage(json.usage);
    const readout = json.founderTest;
    if (readout) {
      setFounderTests((t) => ({ ...t, [json.assistantMessage.id]: readout }));
      setFounderTotals(readout);
    }
    if (!conversationId) {
      setConversationId(json.conversationId);
      onCreated(json.conversationId);
      router.replace(`/coach?c=${json.conversationId}`, { scroll: false });
      router.refresh();
    }
  };

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setError(null);
    setDraft("");
    setNotice(null);
    setActivity([]);
    setServerFollowUps([]);
    setStatus("Thinking…");
    const optimistic: ChatMessage = { id: `tmp-${Date.now()}`, role: "user", content: message, proposal: null, proposal_status: null, created_at: new Date().toISOString() };
    setMessages((m) => [...m, optimistic]);
    const requestId = retryRef.current?.message === message ? retryRef.current.requestId : newRequestId();
    retryRef.current = { message, requestId };
    // Keep the message on the device until the coach has answered.
    writeDraft(userId, pendingKey, { message, conversationId, requestId });
    setInput("");
    setRestoredNotice(false);
    inputDraft.dismissRestored();
    const fail = (msg: string) => {
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      clearDraft(userId, pendingKey);
      setInput(message);
      setError(msg);
    };
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        // One coach: the server decides whether this asks for a new program (drafted for review) or a chat answer.
        body: JSON.stringify({ conversationId, message, mode: "auto", requestId, ...(conversationId ? {} : { memoryOff }) }),
      });
      if (!res.ok || !res.body) {
        const json = await res.json().catch(() => ({}));
        fail(json.message ?? "Something went wrong. Please try again.");
        return;
      }
      if (!(res.headers.get("content-type") ?? "").includes("ndjson")) {
        finish(await res.json(), optimistic.id);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;
      const handle = (e: StreamEvent) => {
        if (e.type === "notice") setNotice(e.text);
        else if (e.type === "status") setStatus(e.text);
        else if (e.type === "tool") setActivity((a) => [...a.map((x) => ({ ...x, done: true })), { label: e.label, done: false }]);
        else if (e.type === "text") {
          setActivity((a) => a.map((x) => ({ ...x, done: true })));
          setDraft((d) => d + e.delta);
        } else if (e.type === "reset") setDraft("");
        else if (e.type === "done") {
          done = true;
          finish(e.result, optimistic.id);
        } else if (e.type === "error") {
          done = true;
          fail(e.message ?? "Something went wrong. Please try again.");
        }
      };
      for (;;) {
        const { value, done: eof } = await reader.read();
        if (value) buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (line) {
            try {
              handle(JSON.parse(line) as StreamEvent);
            } catch {
              /* ignore a malformed line */
            }
          }
        }
        if (eof) break;
      }
      if (!done) fail("The connection dropped before the coach finished. Please try again.");
    } catch {
      fail(navigator.onLine ? "Couldn't reach the server. Please try again." : "You're offline. The AI coach needs a connection.");
    } finally {
      setSending(false);
      setDraft("");
      setActivity([]);
      setStatus(null);
    }
  };

  return (
    <div className="flex min-h-[60dvh] flex-col rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
        <span />
        <div className="flex items-center gap-3">
          {usage.limit > 0 && (
            <Link href="/coach/usage" className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline-offset-4 hover:underline">
              {usage.used}/{usage.limit} AI requests this month
            </Link>
          )}
          {conversationId && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Delete conversation"
              onClick={async () => {
                const ok = await confirmDialog({
                  title: "Delete this conversation?",
                  message: "The messages are removed from your account. Changes you already confirmed stay in place.",
                  confirmLabel: "Delete",
                  destructive: true,
                });
                if (!ok || deleting) return;
                setDeleting(true);
                try {
                  const res = await deleteConversationAction(conversationId);
                  if (!res.ok) {
                    setError(res.error);
                    return;
                  }
                  router.push("/coach");
                  router.refresh();
                } catch {
                  setError("Couldn't delete the conversation. Check your connection and try again.");
                } finally {
                  setDeleting(false);
                }
              }}
              disabled={deleting}
            >
              <Trash2 aria-hidden />
            </Button>
          )}
        </div>
      </div>

      {/* Screen readers hear each finished reply once (below), not the streamed text as it arrives. */}
      <p className="sr-only" aria-live="polite">
        {!sending && messages.at(-1)?.role === "assistant" ? `Coach replied: ${messages.at(-1)!.content.slice(0, 600)}` : ""}
      </p>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {founderTotals && <FounderTestTotals readout={founderTotals} />}
        {messages.length === 0 && (
          <div className="space-y-4">
            <div className="flex items-end gap-2">
              <CoachAvatar />
              <div className="min-w-0">
                <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-border bg-elevated/70 px-4 py-3 md:max-w-[80%]">
                  <p className="font-display text-lg font-semibold">How can I help you train?</p>
                  <p className="mt-1 text-sm text-foreground/85">
                    I read your goals, program, workouts, food log and bodyweight to give specific advice, and I can suggest changes for you to confirm.{" "}
                    {canGeneratePlans ? "Ask for a new program and I'll draft one for you to review before anything is saved." : ""}
                  </p>
                </div>
                <MessageTime />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pl-11" aria-label="Suggested questions">
              {starters.map((s) => (
                <button
                  key={s}
                  disabled={!enabled}
                  onClick={() => send(s)}
                  className="min-h-11 rounded-full border border-gold-muted/70 bg-[#141209] px-4 py-2 text-left text-sm font-medium text-gold-highlight hover:border-gold disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={cn("flex items-end gap-2", m.role === "user" ? "justify-end" : "justify-start")}>
            {m.role === "assistant" && <CoachAvatar />}
            <div className={cn("min-w-0 max-w-[92%] md:max-w-[80%]", m.role === "user" && "flex flex-col items-end")}>
            <div className={cn("rounded-2xl px-4 py-3", m.role === "user" ? "rounded-br-md bg-gold-gradient text-black" : "rounded-bl-md border border-border bg-elevated/70")} data-testid={m.role === "assistant" ? "coach-reply" : undefined}>
              {m.role === "assistant" ? <Markdown text={m.content} /> : <p className="whitespace-pre-wrap text-sm">{m.content}</p>}
              {m.proposal &&
                (isCoachProposal(m.proposal) ? (
                  <SuggestionCard
                    messageId={m.id}
                    proposal={m.proposal}
                    status={m.proposal_status}
                    onChange={(s) => setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, proposal_status: s } : x)))}
                  />
                ) : (
                  <PlanPreview
                    message={m}
                    names={exerciseNames}
                    onChange={(s) => setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, proposal_status: s } : x)))}
                  />
                ))}
              {m.role === "assistant" && (
                <div className="mt-1 flex items-center justify-end gap-2">
                  {founderTests[m.id] && <FounderAnswerChip readout={founderTests[m.id]!} />}
                  <CopyButton text={m.content} />
                </div>
              )}
              {feedbackEnabled && m.role === "assistant" && !m.id.startsWith("tmp-") && <CoachFeedback messageId={m.id} />}
            </div>
            <MessageTime iso={m.created_at} />
            </div>
          </div>
        ))}
        {followUps.length > 0 && (
          <div className="flex flex-wrap gap-2 pl-11" aria-label="Suggested follow-ups" data-testid="coach-follow-ups">
            {followUps.map((s) => (
              <button
                key={s}
                onClick={() => send(s)}
                className="min-h-11 rounded-full border border-gold-muted/50 bg-[#141209] px-3 py-1.5 text-left text-xs font-medium text-gold-highlight hover:border-gold"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {sending && (
          <div className="flex items-end gap-2" aria-busy="true">
            <CoachAvatar />
            <div className="max-w-[92%] space-y-2 rounded-2xl rounded-bl-md border border-border bg-elevated/70 px-4 py-3 md:max-w-[80%]">
              {notice && (
                <div role="alert" data-testid="coach-live-notice">
                  <Markdown text={notice} />
                </div>
              )}
              <ActivityList items={activity} status={draft ? null : status} />
              {draft && <Markdown text={draft} />}
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {readOnly ? (
        <div className="border-t border-border p-3 text-sm text-muted-foreground">
          {disabledReason}
          {offerPlans && (
            <>
              {" "}
              <Link href="/profile/billing" className="inline-flex min-h-11 items-center font-semibold text-gold-highlight underline">
                See plans
              </Link>
            </>
          )}
        </div>
      ) : (
      <div className="border-t border-border p-3">
        {!enabled && disabledReason && <Notice tone="info" className="mb-3">{disabledReason}</Notice>}
        {error && (
          <Notice tone="error" className="mb-3">
            <span className="block whitespace-pre-line">{error}</span>
            <span className="mt-1 block text-xs">Your message is still in the box below.</span>
            {enabled && input.trim() && (
              <Button type="button" size="sm" variant="secondary" className="mt-2" disabled={sending} onClick={() => void send(input)}>
                <RotateCcw aria-hidden /> Try again
              </Button>
            )}
          </Notice>
        )}
        {showRestored && !error && input.trim() !== "" && (
          <div className="mb-3">
            <DraftRestoredNotice
              label="Unsent message restored"
              onDiscard={() => {
                setRestoredNotice(false);
                inputDraft.clear();
              }}
              onDismiss={() => {
                setRestoredNotice(false);
                inputDraft.dismissRestored();
              }}
            />
          </div>
        )}
        {draftingProgram && advanced && advanced.limit > 0 && (
          <p className="mb-2 text-center text-xs text-muted-foreground" data-testid="advanced-notice">
            {advanced.used >= advanced.limit
              ? "Program generation needs an advanced request, and this month's are used up. They renew on the 1st."
              : `Generating a program uses 1 advanced request: ${advanced.limit - advanced.used} of ${advanced.limit} left this month.`}
          </p>
        )}
        <form
          className="flex items-end gap-2 rounded-[1.75rem] border border-border bg-[#101010] p-1.5 pl-4 focus-within:border-gold-muted"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <label htmlFor="coach-input" className="sr-only">
            Message the AI coach
          </label>
          <Textarea
            id="coach-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            disabled={!enabled}
            maxLength={4000}
            rows={1}
            className="max-h-40 min-h-11 resize-none border-0 bg-transparent px-0 py-2.5 text-base shadow-none focus-visible:ring-0"
            placeholder="Ask about training, food, recovery, or ask for a new program…"
          />
          <Button type="submit" size="icon" className="size-11 shrink-0 rounded-full" disabled={!enabled || sending || !input.trim()} aria-label="Send message">
            {sending ? <Loader2 className="animate-spin" aria-hidden /> : <Send className="ml-0.5 size-5" aria-hidden />}
          </Button>
        </form>
        {memory?.enabled && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
            <label className="inline-flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-gold"
                checked={!memoryOff}
                onChange={async (e) => {
                  const off = !e.target.checked;
                  setMemoryOff(off);
                  setMemoryNote(null);
                  if (!conversationId) return;
                  const r = await setConversationMemoryOffAction(conversationId, off);
                  if (!r.ok) {
                    setMemoryOff(!off);
                    setMemoryNote(r.error);
                  }
                }}
              />
              Coach may suggest things to remember from this chat
            </label>
            <Link href="/coach/memory" className="inline-flex min-h-11 items-center px-1 underline">
              Memory
            </Link>
            {memoryNote && <span role="alert" className="text-destructive-foreground">{memoryNote}</span>}
          </div>
        )}
        <details className="mt-1 text-xs text-muted-foreground" data-testid="coach-disclaimer">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">AI answers can be wrong and aren&apos;t medical advice. Changes only apply when you tap Confirm.</span>
            <span className="shrink-0 font-semibold text-gold-highlight underline">More</span>
          </summary>
          <p className="pb-1">
            You&apos;re chatting with an AI. Its answers can be wrong, incomplete or out of date, and it isn&apos;t a doctor, dietitian or physical therapist; this
            is not medical advice. Suggested changes only apply when you tap Confirm. Don&apos;t share sensitive health details you don&apos;t want stored. Stop any
            exercise that causes pain.
          </p>
        </details>
      </div>
      )}
    </div>
  );
}
