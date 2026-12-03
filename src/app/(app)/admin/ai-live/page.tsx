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
  const [testers, recent, publicOn] = await Promise.all([listAiLiveTesters(), listRecentAiRequests(50), isFlagOn(AI_PUBLIC_FLAG)]);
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
            <strong data-testid="live-ai-public">{publicOn ? "open to every member whose plan includes it" : "closed: only the testers below"}</strong>{" "}
            <span className="text-muted-foreground">
              (the <code>{AI_PUBLIC_FLAG}</code> switch on <Link href="/admin/flags" className="underline">Feature flags</Link>)
            </span>
          </li>
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          Every other limit still applies to testers: their plan, their AI consent, the monthly allowance, the money budgets and the rate limits.
        </p>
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
