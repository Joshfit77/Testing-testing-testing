"use client";

import { useActionState } from "react";
import { ShieldCheck } from "lucide-react";
import { FieldError, FormMessage, SubmitButton } from "@/components/common/form-status";
import { initialActionState } from "@/lib/action-state";
import { allowSleepTrackingAction } from "@/server/actions/sleep";

/** Shown until the member allows storing optional wellness information (the same consent as recovery check-ins). */
export function SleepConsentCard() {
  const [state, action] = useActionState(allowSleepTrackingAction, initialActionState);
  return (
    <section className="rounded-2xl border border-tone/40 bg-card p-5" aria-labelledby="sleep-consent-title">
      <h2 id="sleep-consent-title" className="flex items-center gap-2 font-display text-xl font-bold uppercase">
        <ShieldCheck className="size-5 text-tone-text" aria-hidden /> Before you start
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Sleep times, naps and check-ins are optional wellness information. They are stored in your account, shown only to you and deleted with your account. If you have allowed the AI Coach, a summary of the sleep you logged yourself and your check-ins is sent to its AI provider when you ask it about sleep or recovery, and your week&apos;s sleep totals are sent for your weekly progress report. Sleep your watch or ring recorded is sent only if you turn that on separately under You → Privacy &amp; data. You can delete any entry at any time.
      </p>
      <div className="mt-3 rounded-xl bg-elevated p-3 text-sm">
        <p className="font-semibold">Once it&apos;s on, you can</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
          <li>connect Apple Health or Health Connect in the phone app, so your watch&apos;s nights arrive by themselves</li>
          <li>tap the sleep timer at bedtime and again when you get up</li>
          <li>enter last night by hand in under a minute</li>
        </ul>
        <p className="mt-2 text-muted-foreground">Then this page shows last night, your week and one thing worth trying.</p>
      </div>
      <form action={action} className="mt-4 space-y-3">
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="consent" className="size-5 accent-gold" aria-describedby={state.fieldErrors?.consent ? "sleep-consent-error" : undefined} />
          <span>I agree to store my sleep and wellness information in my account.</span>
        </label>
        <FieldError id="sleep-consent-error" message={state.fieldErrors?.consent} />
        <FormMessage state={state} />
        <SubmitButton pendingLabel="Saving…">Allow sleep logging</SubmitButton>
      </form>
    </section>
  );
}
