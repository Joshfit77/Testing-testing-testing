"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookMarked, History, Plus, RotateCcw, Send, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { AnswerView, type ShownPassage } from "@/components/biblical-ai/answer-view";
import { CreatedStudyCard, DeferredStudyCard, StudyRequestCard, type CreatedStudy } from "@/components/biblical-ai/study-request-card";
import { HistoryPanel } from "@/components/biblical-ai/history-panel";
import { StudyProgress } from "@/components/biblical-ai/study-progress";
import { DEPTHS, MAX_QUESTION, type Depth, type StudyDuration } from "@/lib/biblical-ai/config";
import { CHAT_PATH } from "@/lib/biblical-ai/links";
import { parseStudyRequest, type DeferredStudy, type StudyRequest } from "@/lib/biblical-ai/study-request";
import { screenStudyRequestAction } from "@/server/actions/biblical-ai";
import type { ValidatedAnswer } from "@/lib/biblical-ai/answer";
import { cn } from "@/lib/utils";
import { FounderAnswerChip, FounderTestTotals } from "@/components/ai/founder-test-readout";
import type { FounderTestReadout } from "@/lib/ai/founder-test";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  answer?: ValidatedAnswer | null;
  passages?: ShownPassage[];
  /** A saved copy of this answer exists. */
  saved?: boolean;
  /** A personalized study created from this conversation (shown here; the study itself is in Saved studies). */
  study?: CreatedStudy;
  /** A study request set aside for crisis guidance: the guidance only (no study was made). */
  deferred?: DeferredStudy;
}

const STATUS_TEXT: Record<string, string> = {
  sending: "Sending your question…",
  retrieving: "Finding passages in the Berean Standard Bible…",
  answering: "Studying the passages…",
  checking: "Checking every reference and quotation against the BSB…",
  saving: "Saving your study…",
};

/** `guidance`: the fixed crisis guidance, shown while the answer is still being written (the answer carries it too). */
type Pending = { question: string; requestId: string; status: string; depth: Depth; startedAt: number; guidance?: string };
type Failed = { question: string; requestId: string; error: string; retryable: boolean };

/**
 * The one Biblical AI conversation screen. There is no category to choose: the server routes every question to the
 * knowledge areas it touches. A question is sent once per request id: Retry re-sends the same id, so a question that
 * was in fact answered is returned from the server instead of being asked (and counted) twice. A message asking for a
 * personalized study ("Create a 30-day study on prayer") opens a confirmation card in the conversation instead of
 * being sent as a question.
 */
/** Ways to go on after an answer: they fill the question box for the member to send or change. */
const FOLLOW_UPS = ["Explain that more simply.", "How do I live this out this week?", "What does the original language add here?", "Which passages should I read next?"];

export function BiblicalAiChat(props: {
  conversationId: string | null;
  initialMessages: ChatMessage[];
  depth: Depth;
  allowedDepths: Depth[];
  initialQuestion?: string;
  passage?: string | null;
  shared?: { label: string; text: string } | null;
  remainingToday: number;
  /** The month's questions are used up; they come back on `renewsOn` (e.g. "1 December"). */
  monthUsedUp?: boolean;
  renewsOn?: string;
  /** Personalized studies are included in the member's plan (Pro). */
  canPlan: boolean;
  /** Optional starting questions for an empty conversation. */
  suggestions: string[];
  freePlan: boolean;
}) {
  const router = useRouter();
  const [conversationId, setConversationId] = useState(props.conversationId);
  const [messages, setMessages] = useState(props.initialMessages);
  const [question, setQuestion] = useState(props.initialQuestion ?? "");
  const [depth, setDepth] = useState<Depth>(props.allowedDepths.includes(props.depth) ? props.depth : "standard");
  const [shared, setShared] = useState(props.shared ?? null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [left, setLeft] = useState(props.remainingToday);
  // Founder live testing only (the server sends a readout for the founder's own account): each answer's label and cost,
  // and the running totals against the approved caps, for this visit.
  const [founderTests, setFounderTests] = useState<Record<string, FounderTestReadout>>({});
  const [founderTotals, setFounderTotals] = useState<FounderTestReadout | null>(null);
  // The server's count after a refresh (a cancelled question that had already been sent is counted there).
  useEffect(() => setLeft(props.remainingToday), [props.remainingToday]);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** A study request waiting for the member's confirmation (topic and length can be changed first). */
  const [studyOffer, setStudyOffer] = useState<{ id: string; message: string; days: StudyDuration | null; topic: string } | null>(null);
  /** A study request is being screened for crisis signs before it is offered (a moment; nothing is sent to the AI). */
  const [screening, setScreening] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const lastAnswer = useRef<HTMLLIElement | null>(null);
  /** One short line for screen readers (the conversation itself isn't read out in full). */
  const [announce, setAnnounce] = useState("");
  /**
   * A cancelled question, kept so sending it again unchanged reuses its id: an answer the server had already saved
   * comes back instead of a second, counted one. (A question the server stopped after sending it is counted, as the
   * cancel message says, and sending it again is a new question.)
   */
  const cancelled = useRef<{ question: string; requestId: string } | null>(null);
  /** Why the request was stopped: the member's Cancel, or the screen's own timer. */
  const stopReason = useRef<"cancel" | "timeout" | "reset" | null>(null);
  /** Set synchronously while a request is being sent, so a double tap can't send it twice. */
  const inFlight = useRef(false);
  /**
   * Which study-request screening is current. Starting a new conversation or opening another one moves it on, so a
   * screening that finishes afterwards is dropped instead of sending into, or offering a study in, the conversation
   * the member left.
   */
  const screenToken = useRef(0);
  const dropScreening = () => {
    screenToken.current += 1;
    inFlight.current = false;
    setScreening(false);
  };
  /**
   * Counts conversation switches that cancelled a screening during render. Render must not touch refs (React can throw
   * a render away), so the render only changes state; the token moves on in the layout effect below, which runs only
   * for a render that was committed.
   */
  const [screeningDrops, setScreeningDrops] = useState(0);
  const committedDrops = useRef(0);
  useLayoutEffect(() => {
    if (committedDrops.current === screeningDrops) return;
    committedDrops.current = screeningDrops;
    screenToken.current += 1;
    inFlight.current = false;
  }, [screeningDrops]);
  const back = conversationId ? `${CHAT_PATH}?c=${conversationId}` : CHAT_PATH;

  // Another conversation opened on this screen (History, Back or Forward): show it. The conversation this chat itself
  // started (the URL changes to it after the first answer) is the same one, so nothing is reset and nothing remounts.
  const [shownId, setShownId] = useState(props.conversationId);
  if (props.conversationId !== shownId) {
    setShownId(props.conversationId);
    if (props.conversationId !== conversationId) {
      setConversationId(props.conversationId);
      setMessages(props.initialMessages);
      setQuestion(props.initialQuestion ?? "");
      setShared(props.shared ?? null);
      setFailed(null);
      setStudyOffer(null);
      cancelled.current = null;
      if (screening) {
        setScreening(false);
        setScreeningDrops((n) => n + 1);
      }
    }
  }

  // While a question is being answered, keep the status and Cancel in view (above the bottom navigation).
  useEffect(() => {
    if (pending) bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [pending]);
  useEffect(() => () => abort.current?.abort(), []);
  // Opening a conversation (on arrival, or another one from History): its latest answer comes into view, and a
  // question still being answered for the previous one is stopped.
  const selfStarted = useRef<string | null>(null);
  useEffect(() => {
    if (shownId && shownId === selfStarted.current) return;
    if (abort.current) {
      stopReason.current = "reset";
      abort.current.abort();
    }
    requestAnimationFrame(() => lastAnswer.current?.scrollIntoView({ block: "start" }));
  }, [shownId]);

  async function send(q: string, requestId: string) {
    if (pending || inFlight.current) return;
    inFlight.current = true;
    setFailed(null);
    setPending({ question: q, requestId, status: "sending", depth, startedAt: Date.now() });
    setAnnounce("Studying your question…");
    const ctrl = new AbortController();
    abort.current = ctrl;
    stopReason.current = null;
    // Longer than the server's own limit (140 s), so the server normally answers first with a clear reason.
    const timer = setTimeout(() => {
      stopReason.current = "timeout";
      ctrl.abort();
    }, 170_000);
    try {
      const res = await fetch("/api/biblical-ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify({ question: q, depth, requestId, conversationId, passage: props.passage ?? null, memberShared: shared?.text ?? null }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
        const msg = res.status === 401 ? "Please sign in again." : (body?.message ?? (typeof body?.error === "string" && body.error.length > 20 ? body.error : "Biblical AI couldn't answer just now."));
        setFailed({ question: q, requestId, error: msg, retryable: res.status >= 500 || res.status === 429 });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          let ev:
            | { type: "ping" }
            | { type: "status"; status: string }
            | { type: "crisis"; guidance: string }
            | { type: "done"; result: { conversationId: string; messageId: string; answer: ValidatedAnswer; passages: ShownPassage[]; replayed: boolean; founderTest?: FounderTestReadout } }
            | { type: "error"; code: string; error: string };
          try {
            ev = JSON.parse(line);
          } catch {
            continue;
          }
          if (ev.type === "ping") continue;
          const unused = null as unknown as
            | { type: "status"; status: string }
            | { type: "crisis"; guidance: string }
            | { type: "done"; result: { conversationId: string; messageId: string; answer: ValidatedAnswer; passages: ShownPassage[]; replayed: boolean; founderTest?: FounderTestReadout } }
            | { type: "error"; code: string; error: string };
          void unused;
          if (ev.type === "status") {
            setPending((p) => (p ? { ...p, status: ev.status } : p));
            if (STATUS_TEXT[ev.status]) setAnnounce(STATUS_TEXT[ev.status]!);
          }
          else if (ev.type === "crisis") setPending((p) => (p ? { ...p, guidance: ev.guidance } : p));
          else if (ev.type === "done") {
            finished = true;
            const r = ev.result;
            setMessages((m) => [...m, { id: `${r.messageId}-q`, role: "user", content: q }, { id: r.messageId, role: "assistant", content: r.answer.answer, answer: r.answer, passages: r.passages }]);
            if (!r.replayed) setLeft((n) => Math.max(0, n - 1));
            const readout = r.founderTest;
            if (readout) {
              setFounderTests((t) => ({ ...t, [r.messageId]: readout }));
              setFounderTotals(readout);
            }
            setShared(null);
            cancelled.current = null;
            setAnnounce("Answer ready.");
            // The answer's start (not its end) comes into view, and focus moves to it for screen readers.
            requestAnimationFrame(() => {
              lastAnswer.current?.scrollIntoView({ block: "start" });
              lastAnswer.current?.focus({ preventScroll: true });
            });
            if (!conversationId) {
              setConversationId(r.conversationId);
              selfStarted.current = r.conversationId;
              setShownId(r.conversationId);
              // Through the router, so Back and Forward return to this conversation with its answers (a raw
              // history.replaceState would leave the router's cached empty page behind this address).
              router.replace(`${CHAT_PATH}?c=${r.conversationId}`, { scroll: false });
            }
          } else {
            finished = true;
            if (ev.code === "consent_required" || ev.code === "unavailable") router.refresh();
            // Shown in the alert below, which screen readers announce (not repeated in the status line).
            setFailed({ question: q, requestId, error: ev.error, retryable: ev.code === "error" || ev.code === "rate_limited" || ev.code === "timeout" });
            setAnnounce("");
          }
        }
      }
      if (!finished) setFailed({ question: q, requestId, error: "The connection was interrupted.", retryable: true });
    } catch (err) {
      if (ctrl.signal.aborted && stopReason.current === "reset") {
        // "New conversation" while answering: the old question belongs to the old conversation; nothing to restore.
      } else if (ctrl.signal.aborted && stopReason.current === "timeout") {
        setFailed({ question: q, requestId, error: "That took too long. Please try again.", retryable: true });
        router.refresh();
      } else if (ctrl.signal.aborted) {
        setQuestion(q);
        cancelled.current = { question: q, requestId };
        // A question that had already been sent to the AI still counts (the server says so); the count below is
        // reloaded so it shows what is really left.
        toast.info("Cancelled. If your question had already been sent, it still counts toward today's questions.");
        setAnnounce("Cancelled. If your question had already been sent, it still counts toward today's questions.");
        window.setTimeout(() => router.refresh(), 1500);
        requestAnimationFrame(() => input.current?.focus());
      } else {
        setFailed({ question: q, requestId, error: err instanceof Error && /fetch|network/i.test(err.message) ? "Couldn't reach Biblical AI. Check your connection." : "Something went wrong.", retryable: true });
      }
    } finally {
      clearTimeout(timer);
      abort.current = null;
      inFlight.current = false;
      setPending(null);
    }
  }

  /** The conversation a study request was recorded in becomes this screen's, when it had none yet. */
  function adoptConversation(inConversation: string | null) {
    if (conversationId || !inConversation) return;
    selfStarted.current = inConversation;
    setConversationId(inConversation);
    setShownId(inConversation);
    router.replace(`${CHAT_PATH}?c=${inConversation}`, { scroll: false });
  }

  /**
   * A study request set aside for crisis guidance (owner instruction, 12 December 2026): the request and the fixed
   * guidance, with a gentle line that the study can be asked for later, join the conversation (the server has recorded
   * them). No study is made and nothing is counted.
   */
  function showDeferred(q: string, deferred: DeferredStudy, inConversation: string | null) {
    const key = crypto.randomUUID();
    setMessages((m) => [...m, { id: `${key}-q`, role: "user", content: q }, { id: `deferred-${key}`, role: "assistant", content: deferred.safety, deferred }]);
    setStudyOffer(null);
    // The guidance is an alert, read out as it appears; the status line stays quiet so it isn't read twice.
    setAnnounce("");
    requestAnimationFrame(() => {
      lastAnswer.current?.scrollIntoView({ block: "start" });
      lastAnswer.current?.focus({ preventScroll: true });
    });
    adoptConversation(inConversation);
  }

  /**
   * A study request is offered for confirmation, unless the member's words (or their earlier questions in this
   * conversation) tell of an acute crisis: then the study is set aside and the fixed guidance is shown first, for every
   * member (Free or out of questions included), with no study offer. A crisis subject that is not acute ("care": a study
   * about suicide or grief after one) is offered to a member who can make studies (the study carries the guidance at its
   * top); anyone else's message is sent as a question, whose answer or refusal carries the guidance, so no Pro offer is
   * shown in its place. The server screens a study again before making it.
   */
  async function offerStudy(q: string, study: StudyRequest) {
    if (inFlight.current) return;
    inFlight.current = true;
    setScreening(true);
    const token = ++screenToken.current;
    let screened: Awaited<ReturnType<typeof screenStudyRequestAction>> = { crisis: false };
    try {
      screened = await screenStudyRequestAction({ message: q, conversationId });
    } catch {
      // Not reachable: the offer is shown, and generating the study screens the request on the server all the same.
    }
    // The member moved to another conversation meanwhile: this request belonged to the one they left.
    if (token !== screenToken.current) return;
    inFlight.current = false;
    setScreening(false);
    if (screened.crisis) {
      showDeferred(q, { safety: screened.guidance }, screened.conversationId);
      return;
    }
    if (screened.care && !props.canPlan) {
      void send(q, crypto.randomUUID());
      return;
    }
    setStudyOffer({ id: crypto.randomUUID(), message: q, days: study.days, topic: study.topic });
    setAnnounce("A personalized study is ready to create. Check the topic and length.");
  }

  function submit() {
    const q = question.trim();
    if (q.length < 3 || pending || studyOffer || screening || inFlight.current) return;
    // Out of questions: only a study request (offered for confirmation, not counted here) can go ahead.
    if (left === 0 && !parseStudyRequest(q)) return;
    setQuestion("");
    // "Create a 14-day study on prayer": offered as a personalized study (confirmed first), not sent as a question.
    const study = parseStudyRequest(q);
    if (study) {
      void offerStudy(q, study);
      return;
    }
    // Sending a cancelled question again unchanged reuses its id: if the server had already saved it, that answer
    // comes back instead of a second, counted one.
    const reuse = cancelled.current?.question === q ? cancelled.current.requestId : null;
    cancelled.current = null;
    void send(q, reuse ?? crypto.randomUUID());
  }

  /** A fresh conversation on this screen (the page itself isn't reloaded, so its state is reset here). */
  function newConversation() {
    if (abort.current) {
      stopReason.current = "reset";
      abort.current.abort();
    }
    if (screening) dropScreening();
    setMessages([]);
    setConversationId(null);
    setShownId(null);
    setFailed(null);
    setStudyOffer(null);
    setQuestion("");
    // Nothing from the previous conversation stays attached: a shared journal entry or a chosen depth.
    setShared(null);
    setDepth(props.allowedDepths.includes(props.depth) ? props.depth : "standard");
    cancelled.current = null;
    // Also refresh what the page rendered for the previous conversation (its title, a passage or shared journal entry
    // it was opened with), so nothing from it is attached to the new one.
    router.replace(CHAT_PATH, { scroll: false });
    setAnnounce("New conversation.");
    requestAnimationFrame(() => input.current?.focus());
  }

  const empty = messages.length === 0 && !pending && !studyOffer && !screening;
  // After an answer, a few ways to go on, offered as text for the composer (never sent by themselves). They are the
  // same for every answer: this is a prompt for the member, not something the model wrote.
  const last = messages[messages.length - 1];
  const followUps = !pending && !studyOffer && !screening && last?.role === "assistant" && last.answer && left > 0 ? FOLLOW_UPS.filter((f) => !last.answer!.originalLanguage.length || !/original/i.test(f)) : [];
  // The question box grows with what is typed, up to a few lines, and shrinks back when it is sent.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [question]);

  return (
    <div className="space-y-4">
      <nav aria-label="Biblical AI" className="-mx-1 flex items-center gap-1 overflow-x-auto px-1" data-testid="biblical-ai-toolbar">
        <Button type="button" size="sm" variant="secondary" className="shrink-0" onClick={newConversation} aria-label="New conversation" data-testid="biblical-ai-new">
          <Plus aria-hidden /> New
        </Button>
        <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={() => setHistoryOpen(true)} aria-haspopup="dialog" data-testid="biblical-ai-history">
          <History aria-hidden /> History
        </Button>
        <Button asChild size="sm" variant="ghost" className="shrink-0">
          <Link href="/faith/biblical-ai/saved">
            <BookMarked aria-hidden /> Saved studies
          </Link>
        </Button>
      </nav>
      <HistoryPanel open={historyOpen} onOpenChange={setHistoryOpen} currentId={conversationId} />

      {empty && (
        <section aria-labelledby="biblical-ai-welcome" className="space-y-3 rounded-2xl border border-gold-muted/60 bg-[radial-gradient(120%_120%_at_100%_0%,rgba(212,175,55,0.14),transparent_60%)] bg-card p-4" data-testid="biblical-ai-welcome">
          <h2 id="biblical-ai-welcome" className="font-semibold">
            Ask anything about the Bible
          </h2>
          <p className="text-sm text-muted-foreground">
            Scripture, the Gospel and doctrine, defending the faith, Hebrew, Aramaic and Greek, history and archaeology, or your own walk with Christ. Every answer is checked against the Berean Standard Bible.
            {props.canPlan ? " Ask for a personalized study, too: “Create a 30-day study on prayer.”" : ""}
          </p>
          {props.suggestions.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Suggested questions" data-testid="biblical-ai-suggestions">
              {props.suggestions
                .filter((s) => props.canPlan || !parseStudyRequest(s))
                .map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      className="min-h-11 rounded-full border border-border bg-background/40 px-3 py-1.5 text-left text-sm hover:border-gold-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight"
                      onClick={() => {
                        setQuestion(s);
                        requestAnimationFrame(() => input.current?.focus());
                      }}
                    >
                      {s}
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </section>
      )}
      {founderTotals && <FounderTestTotals readout={founderTotals} />}
      {messages.length > 0 && (
        <ol className="space-y-4 [overflow-wrap:anywhere]" aria-label="Conversation">
          {messages.map((m, i) => (
            <li
              key={m.id}
              ref={i === messages.length - 1 && m.role === "assistant" ? lastAnswer : undefined}
              tabIndex={i === messages.length - 1 && m.role === "assistant" ? -1 : undefined}
              className={m.role === "user" ? "ml-8 rounded-2xl bg-gold/10 p-3" : "rounded-2xl border border-border bg-card p-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight"}
            >
              <p className={m.role === "user" ? "sr-only" : "mb-1 flex items-center gap-2 text-xs font-semibold text-muted-foreground"}>
                {m.role === "user" ? "You asked" : "Narrow Gate Biblical AI"}
                {m.role === "assistant" && founderTests[m.id] && <FounderAnswerChip readout={founderTests[m.id]!} />}
              </p>
              {m.role === "assistant" && m.deferred ? (
                <DeferredStudyCard deferred={m.deferred} />
              ) : m.role === "assistant" && m.study ? (
                <CreatedStudyCard study={m.study} />
              ) : m.role === "assistant" && m.answer ? (
                <AnswerView answer={m.answer} passages={m.passages ?? []} back={back} messageId={m.id} question={messages[i - 1]?.content} saved={m.saved} />
              ) : (
                <p className="whitespace-pre-wrap text-body">{m.content}</p>
              )}
            </li>
          ))}
        </ol>
      )}

      <p className="sr-only" role="status" aria-live="polite" data-testid="biblical-ai-announce">
        {announce}
      </p>
      {pending && (
        <div className="space-y-2">
          <p className="ml-8 rounded-2xl bg-gold/10 p-3 text-body">{pending.question}</p>
          {pending.guidance && (
            <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm font-medium" data-testid="biblical-ai-live-crisis">
              {pending.guidance}
            </p>
          )}
          <div className="flex items-start justify-between gap-2 rounded-2xl border border-border bg-card p-3" data-testid="biblical-ai-status">
            <StudyProgress status={pending.status} depth={pending.depth} startedAt={pending.startedAt} />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                stopReason.current = "cancel";
                abort.current?.abort();
              }}
            >
              <Square aria-hidden /> Cancel
            </Button>
          </div>
        </div>
      )}

      {studyOffer && (
        <div className="space-y-2">
          <p className="ml-8 rounded-2xl bg-gold/10 p-3 text-body">{studyOffer.message}</p>
          <StudyRequestCard
            key={studyOffer.id}
            message={studyOffer.message}
            initialDays={studyOffer.days}
            initialTopic={studyOffer.topic}
            passage={props.passage ?? null}
            canPlan={props.canPlan}
            conversationId={conversationId}
            onCreated={(study, inConversation, readout) => {
              setMessages((m) => [...m, { id: `${study.id}-q`, role: "user", content: studyOffer.message }, { id: `study-${study.id}`, role: "assistant", content: study.title, study }]);
              // Founder live testing only: the study is labelled as an answer is, and the totals move.
              if (readout) {
                setFounderTests((t) => ({ ...t, [`study-${study.id}`]: readout }));
                setFounderTotals(readout);
              }
              setStudyOffer(null);
              setAnnounce("Your study is ready.");
              adoptConversation(inConversation);
            }}
            onDeferred={(deferred, inConversation) => showDeferred(studyOffer.message, deferred, inConversation)}
            onAskInstead={() => {
              const q = studyOffer.message;
              setStudyOffer(null);
              void send(q, crypto.randomUUID());
            }}
            onDismiss={() => {
              setQuestion(studyOffer.message);
              setStudyOffer(null);
              requestAnimationFrame(() => input.current?.focus());
            }}
          />
        </div>
      )}

      {failed && (
        <div role="alert" className="space-y-2 rounded-2xl border border-destructive/50 bg-destructive/10 p-3 text-sm" data-testid="biblical-ai-error">
          <p className="whitespace-pre-line">{failed.error}</p>
          <div className="flex flex-wrap gap-2">
            {failed.retryable && (
              <Button type="button" size="sm" variant="secondary" onClick={() => void send(failed.question, failed.requestId)}>
                <RotateCcw aria-hidden /> Try again
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuestion(failed.question);
                setFailed(null);
              }}
            >
              Edit the question
            </Button>
          </div>
        </div>
      )}
      {/* The fixed bottom navigation covers the last 5rem (plus the safe area): keep scrolled-to content above it. */}
      <div ref={bottom} className="scroll-mb-28" />

      {followUps.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Follow-up questions" data-testid="biblical-ai-followups">
          {followUps.map((f) => (
            <li key={f}>
              <button
                type="button"
                className="min-h-11 rounded-full border border-border bg-card px-3 py-1.5 text-left text-sm hover:border-gold-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight"
                onClick={() => {
                  setQuestion(f);
                  requestAnimationFrame(() => input.current?.focus());
                }}
              >
                {f}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* The composer stays within reach while a long answer is read: pinned above the tab bar on a phone (above the
          keyboard when it is open), at the bottom of the window on a laptop. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="biblical-ai-composer sticky z-30 space-y-2 rounded-2xl border border-border bg-card/95 p-2 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.8)] backdrop-blur"
        data-testid="biblical-ai-form"
      >
        {shared && (
          <div className="space-y-1 rounded-xl border border-border bg-background/50 p-2 text-sm" data-testid="biblical-ai-shared">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">Shared with this question: {shared.label}</p>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Don't share this" onClick={() => setShared(null)}>
                <X aria-hidden />
              </Button>
            </div>
            <p className="line-clamp-4 whitespace-pre-wrap text-muted-foreground">{shared.text}</p>
            <p className="text-xs text-muted-foreground">This text is sent to our AI provider with your question only because you chose to share it. Remove it to ask without it.</p>
          </div>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="biblical-ai-question" className="sr-only">
            Your question
          </label>
          <Textarea
            ref={input}
            id="biblical-ai-question"
            rows={1}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={MAX_QUESTION}
            placeholder={props.passage ? `Ask about ${props.passage}…` : messages.length ? "Ask a follow-up…" : "Ask anything about the Bible…"}
            className="max-h-40 min-h-11 flex-1 resize-none py-2.5"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
            }}
          />
          <Button type="submit" size="icon" className="shrink-0" aria-label="Ask" disabled={Boolean(pending) || Boolean(studyOffer) || screening || question.trim().length < 3 || (left === 0 && !parseStudyRequest(question))}>
            <Send aria-hidden />
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <fieldset className="flex flex-wrap gap-1" aria-label="Study depth">
            <legend className="sr-only">Study depth</legend>
            {DEPTHS.map((d) => {
              const allowed = props.allowedDepths.includes(d.id);
              return (
                <label
                  key={d.id}
                  className={cn(
                    "relative inline-flex min-h-9 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold after:absolute after:-inset-1 after:content-[''] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold-highlight",
                    depth === d.id ? "border-gold bg-gold/15 text-gold-highlight" : "border-border text-muted-foreground",
                    !allowed && "cursor-not-allowed opacity-50",
                  )}
                  title={allowed ? d.description : "Included with Pro All Access"}
                >
                  <input type="radio" name="depth" value={d.id} checked={depth === d.id} disabled={!allowed} onChange={() => setDepth(d.id)} className="sr-only" />
                  {d.label}
                  {!allowed && " · Pro"}
                </label>
              );
            })}
          </fieldset>
          <span className="text-xs text-muted-foreground" data-testid="biblical-ai-remaining">
            {left > 0 ? (
              `${left} question${left === 1 ? "" : "s"} left today`
            ) : (
              <>
                {props.monthUsedUp ? `No questions left this month; they come back on ${props.renewsOn ?? "the 1st"}.` : "No questions left today; they come back over the next 24 hours."}{" "}
                {props.freePlan && (
                  <>
                    <a href="/profile/billing" className="font-semibold text-gold-highlight underline-offset-4 hover:underline">
                      Pro All Access
                    </a>{" "}
                    includes more.{" "}
                  </>
                )}
                The Bible is always free to read.
              </>
            )}
          </span>
        </div>
      </form>
    </div>
  );
}
