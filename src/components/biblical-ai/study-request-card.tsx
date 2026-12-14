"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { GraduationCap, Loader2, MessageSquareText, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { STUDY_DURATIONS, type StudyDuration } from "@/lib/biblical-ai/config";
import { STUDY_DEFERRED_LINE, type DeferredStudy } from "@/lib/biblical-ai/study-request";
import type { FounderTestReadout } from "@/lib/ai/founder-test";
import { runSafely } from "@/lib/use-safe-transition";
import { generateStudyAction } from "@/server/actions/biblical-ai";

export interface CreatedStudy {
  id: string;
  title: string;
  days: number;
  /** The fixed crisis guidance, when the request called for it (it is also at the top of the study). */
  safety?: string;
}

/**
 * A personalized study requested in the conversation. The member confirms the topic and length before anything is
 * generated (a study is a larger AI request than a question). One request id per card, so pressing Create twice, or
 * again after a dropped connection, never makes two studies. Free members see that studies are part of Pro and can
 * ask their message as an ordinary question instead.
 */
export function StudyRequestCard(props: {
  message: string;
  initialDays: StudyDuration | null;
  initialTopic: string;
  passage: string | null;
  canPlan: boolean;
  /** The conversation the request was made in (null for a new one); the created study is recorded in it. */
  conversationId: string | null;
  /** `founderTest`: founder live testing only (never sent for a member): the study's label, cost and running totals. */
  onCreated: (study: CreatedStudy, conversationId: string | null, founderTest?: FounderTestReadout) => void;
  /** The request was set aside for crisis guidance (no study made); it is recorded in the conversation. */
  onDeferred: (deferred: DeferredStudy, conversationId: string | null) => void;
  onAskInstead: () => void;
  onDismiss: () => void;
}) {
  const [topic, setTopic] = useState(props.initialTopic);
  const [days, setDays] = useState<StudyDuration | null>(props.initialDays);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef<string>(crypto.randomUUID());
  const ready = topic.trim().length >= 3 && days !== null;

  async function create() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    await runSafely(
      async () => {
        const r = await generateStudyAction({ topic: topic.trim(), days: days!, passage: props.passage, requestId: requestId.current, conversationId: props.conversationId, message: props.message });
        if (!r.ok && r.code === "deferred") {
          // The crisis guidance comes first: shown in the conversation in place of the card, and no study is made.
          props.onDeferred({ safety: r.guidance }, r.conversationId ?? null);
          return;
        }
        if (!r.ok) {
          setError(r.error);
          // A failed attempt saved and counted nothing; the next press is a new request.
          requestId.current = crypto.randomUUID();
          return;
        }
        props.onCreated({ id: r.studyId, title: r.study.title, days: r.study.durationDays, ...(r.study.safety ? { safety: r.study.safety } : {}) }, r.conversationId ?? null, r.founderTest);
      },
      (message) => setError(message),
    );
    setBusy(false);
  }

  return (
    <div className="space-y-3 rounded-2xl border border-gold-muted/60 bg-card p-4" data-testid="biblical-ai-study-offer" aria-labelledby="study-offer-title">
      <p id="study-offer-title" className="flex items-center gap-2 font-semibold">
        <GraduationCap className="size-5 text-gold" aria-hidden /> Personalized Bible study
      </p>
      {!props.canPlan ? (
        <>
          <p className="text-sm text-muted-foreground">Personalized day-by-day studies are included with Pro All Access. You can still ask this as a question.</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/profile/billing" className="inline-flex min-h-11 items-center rounded-full bg-gold-gradient px-4 text-sm font-semibold text-black">
              See Pro All Access
            </Link>
            <Button type="button" variant="secondary" size="sm" onClick={props.onAskInstead}>
              <MessageSquareText aria-hidden /> Ask as a question
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={props.onDismiss}>
              Edit my message
            </Button>
          </div>
        </>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <p className="text-sm text-muted-foreground">Daily readings from the Berean Standard Bible, explanations in context, reflection questions and application. Every reading is checked before the study is saved.</p>
          <div className="space-y-1">
            <label htmlFor="study-offer-topic" className="block text-sm font-semibold">
              Topic
            </label>
            <Input id="study-offer-topic" value={topic} maxLength={160} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Prayer, or the book of James" disabled={busy} />
          </div>
          <fieldset disabled={busy}>
            <legend className="mb-1 text-sm font-semibold">Length</legend>
            <div className="flex flex-wrap gap-2">
              {STUDY_DURATIONS.map((d) => (
                <label key={d} className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold-highlight ${days === d ? "border-gold bg-gold/15 text-gold-highlight" : "border-border"}`}>
                  <input type="radio" name="study-offer-days" value={d} checked={days === d} onChange={() => setDays(d)} className="sr-only" />
                  {d} days
                </label>
              ))}
            </div>
          </fieldset>
          {props.passage && <p className="text-sm text-muted-foreground">Starting from {props.passage}.</p>}
          {error && (
            <p role="alert" className="whitespace-pre-line rounded-xl border border-destructive/50 bg-destructive/10 p-2 text-sm">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={!ready || busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />} {busy ? "Preparing and checking your study…" : "Create study"}
            </Button>
            {!busy && (
              <>
                <Button type="button" variant="ghost" size="sm" onClick={props.onAskInstead}>
                  Ask as a question instead
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={props.onDismiss}>
                  Edit my message
                </Button>
              </>
            )}
          </div>
          {busy && (days ?? 0) >= 30 && (
            <p className="text-xs text-muted-foreground" role="status">
              Longer studies can take up to two minutes.
            </p>
          )}
        </form>
      )}
    </div>
  );
}

/** A study created in this conversation: where to find it. */
export function CreatedStudyCard({ study }: { study: CreatedStudy }) {
  return (
    <div className="space-y-2" data-testid="biblical-ai-study-created">
      {study.safety && (
        <p role="alert" className="whitespace-pre-line rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm font-medium" data-testid="biblical-ai-study-crisis">
          {study.safety}
        </p>
      )}
      <p className="flex items-center gap-2 font-semibold">
        <GraduationCap className="size-5 text-gold" aria-hidden /> {study.title}
      </p>
      <p className="text-sm text-muted-foreground">Your {study.days}-day study is ready and saved to your studies.</p>
      <Link href={`/faith/biblical-ai/studies/${study.id}`} className="inline-flex min-h-11 items-center rounded-full bg-gold-gradient px-4 text-sm font-semibold text-black">
        Open the study
      </Link>
    </div>
  );
}

/**
 * A study request set aside because the member's words call for crisis guidance: the fixed guidance first, then a
 * gentle line that the study can be asked for later. No study was made.
 */
export function DeferredStudyCard({ deferred }: { deferred: DeferredStudy }) {
  return (
    <div className="space-y-2" data-testid="biblical-ai-study-deferred">
      <p role="alert" className="whitespace-pre-line rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm font-medium" data-testid="biblical-ai-study-crisis">
        {deferred.safety}
      </p>
      <p className="text-sm text-muted-foreground">{STUDY_DEFERRED_LINE}</p>
    </div>
  );
}
