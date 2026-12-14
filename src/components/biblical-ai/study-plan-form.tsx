"use client";

import { useSafeTransition } from "@/lib/use-safe-transition";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { DeferredStudyCard } from "@/components/biblical-ai/study-request-card";
import { FounderAnswerChip, FounderTestTotals } from "@/components/ai/founder-test-readout";
import type { FounderTestReadout } from "@/lib/ai/founder-test";
import type { DeferredStudy } from "@/lib/biblical-ai/study-request";
import { generateStudyAction } from "@/server/actions/biblical-ai";

/** Topic and length for a personalized study. One request id per study, so pressing again never makes two. */
export function StudyPlanForm({ topics, durations, passage, initialTopic }: { topics: string[]; durations: number[]; passage: string | null; initialTopic: string }) {
  const router = useRouter();
  const [topic, setTopic] = useState(initialTopic || topics[0]!);
  const [custom, setCustom] = useState("");
  const [days, setDays] = useState(7);
  const [pending, start] = useSafeTransition();
  const requestId = useRef<string | null>(null);
  // A failed study on a crisis topic: the fixed guidance stays on screen (a toast would close after a few seconds).
  const [guidance, setGuidance] = useState<string | null>(null);
  // A request set aside for crisis guidance (no study made): the guidance is shown first, at the top of the form.
  const [deferred, setDeferred] = useState<DeferredStudy | null>(null);
  // Founder live testing only (the server sends a readout for the founder's own account): the study is labelled Live,
  // Test stand-in or Simulated with its cost and the running totals before it is opened. Members go straight to it.
  const [founderStudy, setFounderStudy] = useState<{ id: string; readout: FounderTestReadout } | null>(null);
  const chosen = topic === "__custom" ? custom.trim() : topic;
  return (
    <form
      className="space-y-3 rounded-2xl border border-gold-muted/60 bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen.length < 3) return;
        requestId.current ??= crypto.randomUUID();
        setGuidance(null);
        setDeferred(null);
        setFounderStudy(null);
        start(async () => {
          const r = await generateStudyAction({ topic: chosen, days, passage, requestId: requestId.current! });
          if (!r.ok) {
            if (r.code === "deferred") setDeferred({ safety: r.guidance });
            else if (r.crisis) setGuidance(r.error);
            else toast.error(r.error);
            // A new attempt after a failure is a new request (nothing was saved or counted for the failed one).
            requestId.current = null;
            return;
          }
          if (r.founderTest) {
            setFounderStudy({ id: r.studyId, readout: r.founderTest });
            requestId.current = null;
            return;
          }
          router.push(`/faith/biblical-ai/studies/${r.studyId}`);
        });
      }}
    >
      {deferred && <DeferredStudyCard deferred={deferred} />}
      {founderStudy && (
        <div className="space-y-2" data-testid="founder-study-ready">
          <FounderTestTotals readout={founderStudy.readout} />
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            Your study is ready <FounderAnswerChip readout={founderStudy.readout} />
          </p>
          <Link href={`/faith/biblical-ai/studies/${founderStudy.id}`} className="inline-flex min-h-11 items-center rounded-full bg-gold-gradient px-4 text-sm font-semibold text-black">
            Open the study
          </Link>
        </div>
      )}
      {guidance && (
        <p role="alert" className="whitespace-pre-line rounded-xl border border-destructive/50 bg-destructive/10 p-2 text-sm">
          {guidance}
        </p>
      )}
      <label htmlFor="study-topic" className="block text-sm font-semibold">
        Topic
      </label>
      <NativeSelect id="study-topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
        {topics.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
        <option value="__custom">Another topic…</option>
      </NativeSelect>
      {topic === "__custom" && (
        <>
          <label htmlFor="study-custom" className="block text-sm font-semibold">
            Your topic
          </label>
          <Input id="study-custom" value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={160} placeholder="e.g. Contentment" />
        </>
      )}
      <fieldset>
        <legend className="mb-1 text-sm font-semibold">Length</legend>
        <div className="flex flex-wrap gap-2">
          {durations.map((d) => (
            <label key={d} className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold ${days === d ? "border-gold bg-gold/15 text-gold-highlight" : "border-border"}`}>
              <input type="radio" name="days" value={d} checked={days === d} onChange={() => setDays(d)} className="sr-only" />
              {d} days
            </label>
          ))}
        </div>
      </fieldset>
      {passage && <p className="text-sm text-muted-foreground">Starting from {passage}.</p>}
      <Button type="submit" disabled={pending || chosen.length < 3}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />} {pending ? "Preparing and checking your study…" : "Create study"}
      </Button>
      {pending && days >= 30 && <p className="text-xs text-muted-foreground">Longer studies can take up to two minutes.</p>}
    </form>
  );
}
