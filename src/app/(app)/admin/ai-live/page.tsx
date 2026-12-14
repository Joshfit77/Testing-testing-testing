import Link from "next/link";
import { AdminNav } from "@/components/admin/admin-nav";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader } from "@/components/common/page-header";
import { Notice } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usdPrecise } from "@/lib/domain/ai-cost-report";
import { requireAdmin } from "@/server/auth";
import { isAiConfigured, isServiceRoleConfigured } from "@/server/env";
import { isFlagOn } from "@/server/flags";
import { addAiLiveTesterAction, removeAiLiveTesterAction } from "@/server/actions/admin-ai-live-testers";
import { approveFounderAiTestAction, stopFounderAiTestAction } from "@/server/actions/admin-founder-ai-test";
import { founderAdminView } from "@/server/services/founder-ai-test";
import { FOUNDER_TEST_MAX_ENV, usd } from "@/lib/ai/founder-test";
import { AI_PUBLIC_FLAG, currentAnswerSource, listAiLiveTesters, listRecentAiRequests } from "@/server/services/ai-live-testers";

export const metadata = { title: "Admin · Live AI" };

const SOURCE_LABEL = { live: "Live", simulated: "Simulated", stand_in: "Test stand-in" } as const;
const n = (v: number) => Number(v ?? 0).toLocaleString("en-US");
const th = "px-4 py-3";
const td = "px-4 py-2";

/**
 * Founder-only live AI testing (Phase 4): who may get answers from the real AI provider while it is closed to members,
 * and the most recent AI requests with what answered them, the model, tokens, cost and time taken. No member is
 * identified in the request list.
 */
export default async function AdminLiveAiPage() {
  await requireAdmin();
  if (!isServiceRoleConfigured()) {
    return (
      <div>
        <PageHeader eyebrow="Admin" title="Live AI" />
        <AdminNav current="/admin/ai-live" />
        <Notice tone="warning">SUPABASE_SERVICE_ROLE_KEY is required to manage live AI testing.</Notice>
      </div>
    );
  }
  const [testers, recent, publicOn, founder] = await Promise.all([listAiLiveTesters(), listRecentAiRequests(50), isFlagOn(AI_PUBLIC_FLAG), founderAdminView()]);
  const source = currentAnswerSource();
  const configured = isAiConfigured();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin"
        title="Live AI"
        description="Who gets answers from the real AI provider while the AI Coach is closed to members, and what recent requests cost and how long they took."
      />
      <AdminNav current="/admin/ai-live" />

      <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="live-state" data-testid="live-ai-state">
        <h2 id="live-state" className="font-display text-lg font-semibold uppercase">
          Right now
        </h2>
        <ul className="mt-2 space-y-1 text-sm">
          <li>
            This server&apos;s AI answers come from:{" "}
            <strong>{source === "live" ? (configured ? "the real AI provider (paid)" : "the real AI provider, but no key is set, so AI is off") : source === "simulated" ? "the demo's scripted, simulated replies (free)" : "a local test stand-in (free)"}</strong>
          </li>
          <li>
            Live AI for members:{" "}
            <strong data-testid="live-ai-public">{publicOn ? "open to every member whose plan includes it" : "closed: only an approved founder test (below) answers live"}</strong>{" "}
            <span className="text-muted-foreground">
              (the <code>{AI_PUBLIC_FLAG}</code> switch on <Link href="/admin/flags" className="underline">Feature flags</Link>)
            </span>
          </li>
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          Every other limit still applies to the founder: their plan, their AI consent, the app-wide money budgets, the emergency stop and the rate limits. The member monthly allowance does not decide for founder tests: the founder caps below do.
        </p>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="founder-title" data-testid="founder-ai-test">
        <h2 id="founder-title" className="font-display text-lg font-semibold uppercase">
          Founder live testing
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          While live AI is closed to members, only the founder&apos;s own account can get live answers, and only the AI Coach and Biblical AI: an
          administrator signed in with two-step verification, on the tester list, under an approval below. Every request reserves its worst-case
          cost first, so the total and daily caps can&apos;t be passed. The deployment&apos;s own ceiling (<code>{FOUNDER_TEST_MAX_ENV}</code>) also caps both;
          it is $0.00 unless set, which keeps founder testing off.
        </p>
        <ul className="mt-3 space-y-1 text-sm">
          <li>
            Deployment ceiling: <strong data-testid="founder-ceiling">{usd(founder.ceilingMicros)}</strong>
            {founder.ceilingMicros <= 0 && <span className="text-muted-foreground"> (off)</span>}
          </li>
          <li>
            Approval in force:{" "}
            {founder.current ? (
              <strong data-testid="founder-current">
                {usd(founder.current.totalCapMicros)} in all, {usd(founder.current.dailyCapMicros)} a day, until {founder.current.expiresAt.slice(0, 10)}
              </strong>
            ) : (
              <strong data-testid="founder-current">none: founder testing is off</strong>
            )}
          </li>
          {founder.current && (
            <li>
              Used: {usdPrecise(founder.current.totalMicros)} in all, {usdPrecise(founder.current.dayMicros)} today (UTC) in {founder.current.dayRequests} request
              {founder.current.dayRequests === 1 ? "" : "s"}
            </li>
          )}
        </ul>
        {founder.current && (
          <ActionForm action={stopFounderAiTestAction} submitLabel="Stop now" className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="space-y-1">
              <Label htmlFor="ft-reason">Why stop (recorded)</Label>
              <Input id="ft-reason" name="reason" required minLength={5} maxLength={500} placeholder="Testing finished for today" />
            </div>
          </ActionForm>
        )}
        <h3 className="mt-5 text-sm font-semibold">Approve a new cap (replaces the one in force)</h3>
        <ActionForm action={approveFounderAiTestAction} submitLabel="Approve" className="mt-2 grid gap-3 sm:grid-cols-3" resetOnSuccess>
          <div className="space-y-1">
            <Label htmlFor="ft-total">Total cap (US$, at most 25)</Label>
            <Input id="ft-total" name="totalUsd" required inputMode="decimal" placeholder="2.00" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ft-daily">Daily cap (US$, at most 10)</Label>
            <Input id="ft-daily" name="dailyUsd" required inputMode="decimal" placeholder="1.00" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ft-expires">Ends on (within 90 days)</Label>
            <Input id="ft-expires" name="expiresOn" type="date" required />
          </div>
          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="ft-statement">Approval, in your words, quoting both amounts</Label>
            <Input id="ft-statement" name="statement" required minLength={20} maxLength={500} placeholder="I approve up to $2.00 in all and $1.00 a day for founder live AI testing" />
          </div>
        </ActionForm>
        {founder.approvals.length > 0 && (
          <ul className="mt-4 divide-y divide-border text-xs text-muted-foreground" aria-label="Recent founder testing approvals">
            {founder.approvals.map((a) => (
              <li key={a.id} className="py-2">
                {a.approvedAt.slice(0, 10)}: {usd(a.totalCapMicros)} in all, {usd(a.dailyCapMicros)} a day, until {a.expiresAt.slice(0, 10)} ·{" "}
                {a.revokedAt ? `stopped ${a.revokedAt.slice(0, 10)}${a.revokeReason ? ` (${a.revokeReason})` : ""}` : a.supersededAt ? "replaced" : "in force"}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="testers-title">
        <h2 id="testers-title" className="font-display text-lg font-semibold uppercase">
          Live AI testers
        </h2>
        <ul className="mt-3 divide-y divide-border text-sm" aria-label="Live AI testers">
          {testers.map((t) => (
            <li key={t.userId} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="font-semibold">{t.displayName ?? "—"}</span> <span className="text-muted-foreground">· {t.note}</span>
                <span className="block font-mono text-xs text-muted-foreground">{t.userId}</span>
                <span className="block text-xs text-muted-foreground">
                  Added {new Date(t.createdAt).toLocaleDateString()} · {t.expiresAt ? `${t.active ? "until" : "expired"} ${new Date(t.expiresAt).toLocaleDateString()}` : "no end date"}
                </span>
              </span>
              <form action={removeAiLiveTesterAction}>
                <input type="hidden" name="userId" value={t.userId} />
                <Button type="submit" size="sm" variant="outline" aria-label={`Remove ${t.displayName ?? t.userId} from live AI testers`}>
                  Remove
                </Button>
              </form>
            </li>
          ))}
          {testers.length === 0 && <li className="py-3 text-muted-foreground">No live AI testers. While live AI is closed, nobody gets answers from the real provider.</li>}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          Being on this list alone no longer opens live AI: it marks the founder&apos;s account for founder live testing (above).
        </p>
        <ActionForm action={addAiLiveTesterAction} submitLabel="Add tester" className="mt-4 grid gap-3 sm:grid-cols-3" resetOnSuccess>
          <div className="space-y-1">
            <Label htmlFor="lt-account">Account email or user id</Label>
            <Input id="lt-account" name="account" required autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="lt-note">Who and why</Label>
            <Input id="lt-note" name="note" required maxLength={200} placeholder="Founder: isolated test account" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="lt-expires">Ends on (optional)</Label>
            <Input id="lt-expires" name="expiresOn" type="date" />
          </div>
        </ActionForm>
      </section>

      <section aria-labelledby="recent-title">
        <h2 id="recent-title" className="mb-2 font-display text-lg font-semibold uppercase">
          Recent AI requests
        </h2>
        <p className="mb-2 text-xs text-muted-foreground">
          The last 50, newest first. Cost is measured from the provider&apos;s token counts at published prices. Time runs from the first call to the provider to the
          recorded answer, tool rounds included. Requests that failed are given back to the member and aren&apos;t listed.
        </p>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[760px] text-left text-sm" data-testid="recent-ai-requests">
            <thead className="bg-elevated text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                {["When (UTC)", "Feature", "Answered by", "Model", "Input", "From cache", "Output", "Cost", "Time"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {recent.map((r, i) => (
                <tr key={`${r.createdAt}-${i}`} className="border-t border-border">
                  <td className={td}>{r.createdAt.slice(0, 19).replace("T", " ")}</td>
                  <td className={td}>{r.kind.replace(/_/g, " ")}</td>
                  <td className={td}>{r.source ? SOURCE_LABEL[r.source] : "—"}</td>
                  <td className={td}>
                    {r.model ?? "—"} <span className="text-muted-foreground">({r.tier === "smart" ? "advanced" : "standard"})</span>
                  </td>
                  <td className={td}>{n(r.inputTokens)}</td>
                  <td className={td}>{n(r.cacheReadTokens)}</td>
                  <td className={td}>{n(r.outputTokens)}</td>
                  <td className={td}>{r.finished ? usdPrecise(r.costMicros) : "in progress"}</td>
                  <td className={td}>{r.latencyMs == null ? "—" : `${(r.latencyMs / 1000).toFixed(1)} s`}</td>
                </tr>
              ))}
              {recent.length === 0 && (
                <tr>
                  <td className={td} colSpan={9}>
                    No AI requests recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
