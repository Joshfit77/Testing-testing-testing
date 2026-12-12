import Link from "next/link";
import { PageHeader } from "@/components/common/page-header";
import { BackLink } from "@/components/platform/back-link";
import { Button } from "@/components/ui/button";
import { allowanceRenewsOn, allowanceRules } from "@/lib/domain/ai-allowance";
import { mealPhotoCopy } from "@/lib/domain/meal-photo-copy";
import { PLAN_RESERVE } from "@/lib/coach/routing";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { AiError, getAiUsage } from "@/server/services/ai-coach";
import { globalBudgetStatus } from "@/server/services/ai-budget";
import { logError } from "@/server/log";
import { mealPhotoReleased } from "@/server/meal-photo";
import { AiUnavailable } from "@/components/common/ai-unavailable";
import { memberAiAvailability } from "@/server/ai-release";

export const metadata = { title: "AI usage" };

/**
 * The member's AI allowance this month: requests and advanced requests left, when they renew, and what counts. Read
 * from the same usage records the server enforces. No prices or margins are shown.
 */
export default async function AiUsagePage() {
  const { user } = await requireOnboardedUser();
  const plan = await getUserPlan(user.id);
  const now = new Date();
  const renews = allowanceRenewsOn(now);
  // Meal photo is named only once it is released to members (src/lib/domain/meal-photo-copy.ts).
  const released = await mealPhotoReleased();
  const rules = allowanceRules({ mealPhotoReleased: released });
  let usage: Awaited<ReturnType<typeof getAiUsage>> | null = null;
  let unavailable: string | null = null;
  try {
    usage = await getAiUsage(user.id, plan);
  } catch (err) {
    if (!(err instanceof AiError)) throw err;
    unavailable = err.message;
  }
  // When the whole app's AI budget is used up, say so plainly: it isn't the member's allowance.
  let paused = false;
  let pausedToday = false;
  try {
    const g = await globalBudgetStatus(now);
    paused = g.budgetMicros <= 0 || g.spentMicros + g.reservedMicros >= g.budgetMicros;
    pausedToday = !paused && (g.day.budgetMicros <= 0 || g.day.spentMicros + g.day.reservedMicros >= g.day.budgetMicros);
  } catch (err) {
    logError("ai.usage_page_global", err);
  }

  const entitled = Boolean(usage && usage.chatLimit > 0);
  // While the AI Coach is unavailable to members (the AI kill switch off, live AI not open to this member, or no AI
  // provider: memberAiAvailability, checked again on every request), every plan reads the same unavailable state as on
  // the coach, and a member without Pro gets no offer of Pro for AI that upgrading wouldn't open.
  const available = (await memberAiAvailability(user.id)).coach;
  const left = usage ? Math.max(0, usage.chatLimit - usage.chatUsed) : 0;
  const advancedLeft = usage ? Math.max(0, usage.smartLimit - usage.smartUsed) : 0;
  const card = "rounded-2xl border border-border bg-card p-5";

  return (
    <div className="space-y-6" data-testid="ai-usage">
      <BackLink href="/coach">AI Coach</BackLink>
      <PageHeader eyebrow="AI Coach" title="AI usage" description="Your AI allowance this month. Nothing is ever charged beyond your membership." />

      {unavailable && <p className={`${card} text-sm`}>{unavailable}</p>}

      {!unavailable && !available && <AiUnavailable assistant="coach" testId="ai-not-open" />}

      {!unavailable && !entitled && available && (
        <section className={`${card} space-y-3 text-sm`}>
          <p>AI features ({mealPhotoCopy(released).aiFeatures}) are included with Pro All Access.</p>
          <p className="text-muted-foreground">Everything else in Narrow Gate Fitness works without AI and stays available on Free.</p>
          <Button asChild>
            <Link href="/profile/billing">See Pro All Access</Link>
          </Button>
        </section>
      )}

      {entitled && usage && (
        <>
          {paused && (
            <p role="status" className={`${card} text-sm`} data-testid="ai-paused">
              AI features are temporarily unavailable for everyone. This isn&apos;t your allowance: your requests below are unchanged, and everything else in the
              app keeps working.
            </p>
          )}
          {pausedToday && (
            <p role="status" className={`${card} text-sm`} data-testid="ai-paused-today">
              AI features are paused for everyone for the rest of today and resume at midnight UTC. This isn&apos;t your allowance: your requests below are
              unchanged, and everything else in the app keeps working.
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3">
            <div className={card}>
              <dt className="text-xs text-muted-foreground">AI requests left</dt>
              <dd className="font-display text-3xl font-bold text-gold-highlight" data-testid="ai-requests-left">
                {left} <span className="text-base font-normal text-muted-foreground">of {usage.chatLimit}</span>
              </dd>
            </div>
            <div className={card}>
              <dt className="text-xs text-muted-foreground">Advanced requests left</dt>
              <dd className="font-display text-3xl font-bold text-gold-highlight" data-testid="ai-advanced-left">
                {advancedLeft} <span className="text-base font-normal text-muted-foreground">of {usage.smartLimit}</span>
              </dd>
            </div>
          </dl>
          <p className="text-sm text-muted-foreground" data-testid="ai-renews">
            Renews on {renews} (the 1st of every month, for monthly and yearly memberships alike).
          </p>
          {usage.budgetUsedPct >= 75 && left > 0 && (
            <p role="status" className={`${card} text-sm`} data-testid="ai-capacity-note">
              {usage.budgetUsedPct >= 100
                ? `This month's AI capacity is used up early, because of several unusually long requests. It renews on ${renews}. Nothing extra is charged.`
                : "Some of your requests this month were unusually long, so your remaining requests may run out a little early. Shorter, focused questions go further."}
            </p>
          )}
          {left === 0 && (
            <p role="status" className={`${card} text-sm`}>
              You&apos;ve used this month&apos;s AI requests. They renew on {renews}. Nothing extra is charged, and everything else in the app keeps working.
            </p>
          )}

          <section className={`${card} space-y-3 text-sm`} aria-labelledby="counts-title">
            <h2 id="counts-title" className="font-semibold">What uses a request</h2>
            <ul className="list-disc space-y-1 pl-5">
              {rules.requests.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <h2 className="pt-2 font-semibold">What uses an advanced request</h2>
            <p className="text-muted-foreground">Advanced requests come out of the same {usage.chatLimit}, and use the more capable model:</p>
            <ul className="list-disc space-y-1 pl-5">
              {rules.advanced.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <p className="text-muted-foreground">
              The last {PLAN_RESERVE} advanced requests are kept for generating a program. When an answer that needed the advanced model runs on the standard one,
              the answer says so.
            </p>
            <h2 className="pt-2 font-semibold">Included without using a request</h2>
            <ul className="list-disc space-y-1 pl-5">
              {rules.free.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
