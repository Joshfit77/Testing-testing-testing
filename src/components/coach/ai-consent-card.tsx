"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setAiDataConsentAction } from "@/server/actions/profile";

/**
 * Asks before any AI feature sends anything to the AI provider (App Store guideline 5.1.2(i)). One permission
 * (profiles.ai_data_consent_at) covers the AI Coach, Biblical AI and the older Bible questions, AI meal plans, meal-photo
 * and label checks, "Ask AI about this food" and the written part of weekly reports, so the card names every one of them
 * wherever it is shown. The list matches what `src/server/coach/snapshot.ts`, the coach tools and the Biblical AI service
 * read; keep them in step. WORDING PENDING OWNER AND COUNSEL APPROVAL.
 */
export function AiConsentCard() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const allow = () =>
    start(async () => {
      setError(null);
      const res = await setAiDataConsentAction(true);
      if (!res.ok) setError(res.message ?? "Couldn't save your choice. Please try again.");
      else router.refresh();
    });

  return (
    <section className="space-y-4 rounded-2xl border border-gold-muted/60 bg-card p-5" aria-labelledby="ai-consent-title">
      <h2 id="ai-consent-title" className="flex items-center gap-2 text-lg font-semibold">
        <ShieldCheck className="size-5 text-gold" aria-hidden /> Before you start: your data and our AI features
      </h2>
      <p className="text-sm text-muted-foreground">
        This one permission covers every AI feature in the app: the AI Coach, Biblical AI and Bible questions, AI meal plans, meal-photo and label
        checks, &ldquo;Ask AI about this food&rdquo; and the written summary in weekly reports. They are powered by Claude, an AI model made by
        Anthropic. To answer you, each message or question you send goes to Anthropic together with the parts of your account that feature needs:
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>
          For Biblical AI and Bible questions: your question, your earlier questions in that conversation, any text you choose to add, and the Bible
          passages it looks up. Questions about faith, prayer or struggles can reveal your religious beliefs or health matters. If you report an
          answer, that question and answer go to our team to check.
        </li>
        <li>For the AI Coach and weekly reports: your goals, schedule, equipment and basic details (age, height, sex, units)</li>
        <li>Your current program, recent workouts and personal records</li>
        <li>Your food log, nutrition targets and supplement stack</li>
        <li>Bodyweight, recovery check-ins and step counts you entered yourself</li>
        <li>When you ask about sleep or recovery: a summary of the sleep you logged yourself and your sleep check-ins</li>
        <li>
          Data imported from Apple Health or Health Connect (imported step counts, and sleep your watch or ring recorded: time asleep, stages, overnight
          heart rate, heart-rate variability and breathing rate) is <strong>not</strong> sent unless you turn that on separately under You → Privacy &amp;
          data. Your device&apos;s name is never sent.
        </li>
        <li>Limitation notes, only if you agreed to store wellness information</li>
        <li>Prayer-journal entries, only the ones you mark &ldquo;Share with AI Coach&rdquo;</li>
        <li>Coaching memories you chose to keep, only if you turn memory on</li>
        <li>For an AI meal plan: your targets, planner settings (diet, budget, allergies, dislikes), your notes and the dish list</li>
        <li>Meal photos you choose to analyse, only after you agree to that separately (they aren&apos;t stored)</li>
        <li>For &ldquo;Ask AI about this food&rdquo;: the product&apos;s Open Food Facts data with your goal, diet style, daily targets and food filters</li>
      </ul>
      <p className="text-sm text-muted-foreground">
        Progress photos, Body Scan photos and unshared journal entries are never sent. Nothing is sent until you allow it, and you can turn this off any time in
        Profile &amp; Settings → Privacy &amp; data.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={allow} disabled={pending}>
          {pending ? "Saving…" : "Allow and continue"}
        </Button>
        <Button asChild variant="secondary">
          <Link href="/home">Not now</Link>
        </Button>
      </div>
    </section>
  );
}
