import { AdminNav } from "@/components/admin/admin-nav";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader } from "@/components/common/page-header";
import { Notice } from "@/components/common/states";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usdPrecise } from "@/lib/domain/ai-cost-report";
import type { EffectiveValue, ValueSource } from "@/lib/domain/ai-budget-settings";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireAdmin } from "@/server/auth";
import { isServiceRoleConfigured } from "@/server/env";
import { liftAiFailurePauseAction, saveAiBudgetSettingsAction, setAiEmergencyStopAction, setAiFailureIncidentAction } from "@/server/actions/admin-ai-budget";
import { loadAiBudgetOverview } from "@/server/services/ai-budget-admin";

export const metadata = { title: "Admin · AI budget" };
export const dynamic = "force-dynamic";

const n = (v: number) => Number(v ?? 0).toLocaleString("en-US");
const card = "rounded-2xl border border-border bg-card p-5";
const SOURCE: Record<ValueSource, string> = { database: "set on this page", environment: "the deployment's setting", default: "the built-in default" };
const th = "px-3 py-2";
const td = "px-3 py-2 align-top";

function source<T>(v: EffectiveValue<T>, fmt: (x: T) => string): string {
  return `${SOURCE[v.source]}${v.heldFrom !== undefined ? ` (${fmt(v.heldFrom)} asked for, held at the deployment's limit)` : ""}`;
}

/**
 * The app-wide AI budget (migration 112; docs/phase-5/APP-WIDE-AI-BUDGET.md): the emergency stop, what is enforced and
 * why, the counts it is worked out from, the formula with today's numbers, and the settings an administrator may change
 * within the deployment's ceilings. Every change needs a reason and a ticked confirmation, and is audited.
 */
export default async function AdminAiBudgetPage() {
  await requireAdmin();
  if (!isServiceRoleConfigured()) {
    return (
      <div>
        <PageHeader eyebrow="Admin" title="AI budget" />
        <AdminNav current="/admin/ai-budget" />
        <Notice tone="warning">SUPABASE_SERVICE_ROLE_KEY is required to show the AI budget.</Notice>
      </div>
    );
  }
  const o = await loadAiBudgetOverview(await getServerSupabase());
  const e = o.effective;
  const c = o.ceilings;
  const stopped = e.emergencyStop.value;
  const capText = (m: number | null) => (m === null ? "not set" : usdPrecise(m));
  const spent = o.status ? o.status.spentMicros : null;
  const monthBudget = o.status?.budgetMicros ?? o.enforced.monthlyMicros;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin"
        title="AI budget"
        description="The most the whole app may spend on AI each month, how it is worked out, and the emergency stop. Every change is recorded with who made it and why."
      />
      <AdminNav current="/admin/ai-budget" />

      {o.settingsError && <Notice tone="error">The settings could not be read. Every server uses the fixed budget until they can; changes are not offered until then.</Notice>}

      <section className={`${card} space-y-3`} aria-labelledby="stop-title" data-testid="ai-emergency-stop">
        <h2 id="stop-title" className="font-display text-lg font-semibold uppercase">
          Emergency stop
        </h2>
        <p className="text-sm">
          {stopped ? (
            <strong data-testid="ai-stop-state">AI is STOPPED for everyone.</strong>
          ) : (
            <strong data-testid="ai-stop-state">AI is running</strong>
          )}{" "}
          {stopped
            ? "Every new AI request is refused, on every server, from the moment the stop was saved. The rest of the app works as usual."
            : "(within every usual limit). Stopping refuses every new AI request at once, on every server; requests already running finish within about three minutes."}
        </p>
        {!o.settingsError && (
          <ActionForm action={setAiEmergencyStopAction} submitLabel={stopped ? "Resume AI" : "Stop all AI now"} className="grid gap-3 sm:grid-cols-2" resetOnSuccess>
            <input type="hidden" name="stop" value={stopped ? "off" : "on"} />
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="stop-reason">Why (kept in the audit log)</Label>
              <Input id="stop-reason" name="reason" required minLength={5} maxLength={500} placeholder={stopped ? "Cost spike explained and fixed" : "Unexpected cost spike"} />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="confirm" value="yes" required className="size-5 accent-gold" />
              {stopped ? "I confirm AI should run again for everyone." : "I confirm: stop AI for every member now."}
            </label>
          </ActionForm>
        )}
      </section>

      <section className={`${card} space-y-3`} aria-labelledby="incident-title" data-testid="ai-failure-incident">
        <h2 id="incident-title" className="font-display text-lg font-semibold uppercase">
          Provider incident (failed requests)
        </h2>
        {o.failures === null ? (
          <p className="text-sm">The failed-request settings could not be read.</p>
        ) : (
          <>
            <p className="text-sm">
              {o.failures.incidentUntil ? (
                <strong data-testid="ai-incident-state">Incident declared until {o.failures.incidentUntil.slice(0, 16).replace("T", " ")} UTC.</strong>
              ) : (
                <strong data-testid="ai-incident-state">No incident declared.</strong>
              )}{" "}
              Failures the system causes (timeouts, unreadable or unusable answers, provider errors) never count against a member. Failures a member&apos;s
              request can cause (the model declining, an answer cut off, a cancel) are free for the first {n(o.failures.freePerDay)} in any 24 hours, then
              count as ordinary requests. While an incident is declared, none of those count either. The per-member limits (requests per minute, and the
              pause after many failed requests) stay on in every case.
            </p>
            {!o.failures.incidentUntil && o.failures.suspected && (
              <p className="text-sm" role="status" data-testid="ai-incident-suspected">
                <strong>The last 15 minutes look like a provider incident</strong> (many failed requests across at least 10 members). This changes
                nothing by itself: check the provider&apos;s status page, then declare an incident below if it is one.
              </p>
            )}
            {o.failures.suspected === null && <p className="text-sm">The automatic incident check could not be read.</p>}
            {!o.settingsError && (
              <ActionForm action={setAiFailureIncidentAction} submitLabel={o.failures.incidentUntil ? "Change or end the incident" : "Declare an incident"} className="grid gap-3 sm:grid-cols-2" resetOnSuccess>
                <div className="space-y-1">
                  <Label htmlFor="incident-hours">Hours (1 to 72; 0 ends it)</Label>
                  <Input id="incident-hours" name="hours" inputMode="numeric" required pattern="[0-9]{1,2}" defaultValue={o.failures.incidentUntil ? "0" : "6"} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="incident-reason">Why (kept in the audit log)</Label>
                  <Input id="incident-reason" name="reason" required minLength={5} maxLength={500} placeholder="Provider status page reports elevated errors" />
                </div>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" name="confirm" value="yes" required className="size-5 accent-gold" />I confirm the change to how failed requests are counted.
                </label>
              </ActionForm>
            )}
          </>
        )}
      </section>

      <section className={`${card} space-y-3`} aria-labelledby="pause-lift-title" data-testid="ai-failure-pause-lift">
        <h2 id="pause-lift-title" className="font-display text-lg font-semibold uppercase">
          Lift one member&apos;s pause (failed requests)
        </h2>
        <p className="text-sm">
          A member whose AI requests keep failing on the system&apos;s side (10 in an hour, or 30 or $1.00 of them in a day) is paused for a while. None of
          those failures count against their allowance. If the cause was a provider outage or an app defect rather than misuse, lift the pause here: the
          failures recorded so far stop counting toward it, and the member can use AI again at once. New failures count as usual, including the hourly
          limit. Their cost stays in the app&apos;s spend. Look for a defect first (server log <code>ai.failures_slow_down</code>).
        </p>
        {!o.settingsError && (
          <ActionForm action={liftAiFailurePauseAction} submitLabel="Lift this member's pause" className="grid gap-3 sm:grid-cols-2" resetOnSuccess>
            <div className="space-y-1">
              <Label htmlFor="lift-account">Member (email address or user id)</Label>
              <Input id="lift-account" name="account" required minLength={3} maxLength={320} autoComplete="off" placeholder="member@example.com" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="lift-reason">Why (kept in the audit log)</Label>
              <Input id="lift-reason" name="reason" required minLength={5} maxLength={500} placeholder="Failures caused by the provider outage this morning" />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="confirm" value="yes" required className="size-5 accent-gold" />I have checked this member&apos;s failures were not misuse.
            </label>
          </ActionForm>
        )}
        {o.pauseLifts === null ? (
          <p className="text-sm">Recent lifts could not be read.</p>
        ) : o.pauseLifts.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm" data-testid="ai-failure-pause-lifts">
              <thead className="text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className={th}>When (UTC)</th>
                  <th className={th}>Member</th>
                  <th className={th}>Failures set aside</th>
                  <th className={th}>By</th>
                  <th className={th}>Why</th>
                </tr>
              </thead>
              <tbody>
                {o.pauseLifts.map((l) => (
                  <tr key={l.id} className="border-t border-border">
                    <td className={td}>{l.liftedAt.slice(0, 19).replace("T", " ")}</td>
                    <td className={`${td} font-mono text-xs`}>{l.memberId}</td>
                    <td className={td}>{n(l.failuresSetAside)}</td>
                    <td className={`${td} font-mono text-xs`}>{l.liftedBy}</td>
                    <td className={td}>{l.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className={`${card} space-y-2`} aria-labelledby="now-title" data-testid="ai-budget-now">
        <h2 id="now-title" className="font-display text-lg font-semibold uppercase">
          Right now
        </h2>
        <p className="text-sm">
          Mode enforced: <strong data-testid="ai-budget-enforced-mode">{o.enforced.mode === "scaled" ? "scaled" : "fixed"}</strong>. {o.enforced.reason}
        </p>
        <p className="text-sm">
          Monthly budget: <strong data-testid="ai-budget-monthly">{usdPrecise(o.enforced.monthlyMicros)}</strong> · daily budget (UTC): <strong>{usdPrecise(o.enforced.dailyMicros)}</strong>
        </p>
        <p className="text-sm">
          This month so far: {spent === null ? "could not be read" : `${usdPrecise(spent)} spent of ${usdPrecise(monthBudget)}`}
          {o.status?.reservedMicros ? ` (${usdPrecise(o.status.reservedMicros)} held by requests in progress)` : ""}
          {o.status ? `. Today: ${usdPrecise(o.status.day.spentMicros)} spent of ${usdPrecise(o.status.day.budgetMicros)}.` : "."}
        </p>
        <p className="text-xs text-muted-foreground">
          These always stay in force, in both modes: each member&apos;s own monthly limits ({usdPrecise(o.fixed.memberMonthlyMicros)} for Pro), the per-request
          ceilings, the daily budget, the limit of {n(o.fixed.maxInflightPerMember)} requests at once per member, the app-wide in-flight limit, the AI kill
          switches (Feature flags) and the spending alerts.
        </p>
      </section>

      <section className={`${card} space-y-2`} aria-labelledby="counts-title" data-testid="ai-budget-counts">
        <h2 id="counts-title" className="font-display text-lg font-semibold uppercase">
          Who the budget covers this month
        </h2>
        {o.counts ? (
          <ul className="space-y-1 text-sm">
            <li>
              Paying members with AI (P): <strong>{n(o.counts.aiPlanMembers)}</strong> <span className="text-muted-foreground">(Stripe, App Store or Google Play Pro, or legacy paid AI terms)</span>
            </li>
            <li>
              Members given AI without paying (T): <strong>{n(o.counts.grantedMembers ?? 0)}</strong> <span className="text-muted-foreground">(admin grants, free trials, testers)</span>
            </li>
            <li>
              Free members who used AI (N<sub>free</sub>): <strong>{n(o.counts.freeAiMembers)}</strong>
            </li>
          </ul>
        ) : (
          <Notice tone="warning">The member counts could not be read.</Notice>
        )}
        <p className="text-xs text-muted-foreground">Each is the month&apos;s highest count, so members leaving mid-month don&apos;t shrink the budget. Counts only; no member is identified.</p>
      </section>

      <section className={`${card} space-y-3`} aria-labelledby="settings-title">
        <h2 id="settings-title" className="font-display text-lg font-semibold uppercase">
          Settings and where each comes from
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="ai-budget-settings">
            <thead className="text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className={th}>Setting</th>
                <th className={th}>In force</th>
                <th className={th}>From</th>
                <th className={th}>Deployment limit</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-border">
                <td className={td}>Mode</td>
                <td className={td}>{e.mode.value}</td>
                <td className={td}>{source(e.mode, String)}</td>
                <td className={td}>scaled needs the deployment hard cap</td>
              </tr>
              <tr className="border-t border-border">
                <td className={td}>Hard cap C (most per month)</td>
                <td className={td}>{capText(e.hardCapMicros.value)}</td>
                <td className={td}>{source(e.hardCapMicros, (m) => capText(m as number | null))}</td>
                <td className={td}>{capText(c.hardCapMicros)} (AI_GLOBAL_HARD_CAP_USD)</td>
              </tr>
              <tr className="border-t border-border">
                <td className={td}>Floor F (fixed budget)</td>
                <td className={td}>{usdPrecise(o.fixed.globalMonthlyMicros)}</td>
                <td className={td}>the deployment&apos;s setting (AI_GLOBAL_MONTHLY_BUDGET_USD)</td>
                <td className={td}>—</td>
              </tr>
              <tr className="border-t border-border">
                <td className={td}>Utilisation u (paying members)</td>
                <td className={td}>{e.utilisation.value}×</td>
                <td className={td}>{source(e.utilisation, (x) => `${x}×`)}</td>
                <td className={td}>1 to {c.maxUtilisation}×</td>
              </tr>
              <tr className="border-t border-border">
                <td className={td}>
                  T<sub>cap</sub> (members given AI without paying)
                </td>
                <td className={td}>{n(e.grantedCap.value)}</td>
                <td className={td}>{source(e.grantedCap, (x) => n(x))}</td>
                <td className={td}>at most {n(c.maxGrantedCap)}</td>
              </tr>
              <tr className="border-t border-border">
                <td className={td}>
                  N<sub>free</sub> cap (Free members who used AI)
                </td>
                <td className={td}>{n(e.freeCap.value)}</td>
                <td className={td}>{source(e.freeCap, (x) => n(x))}</td>
                <td className={td}>at most {n(c.maxFreeCap)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className={`${card} space-y-2`} aria-labelledby="formula-title" data-testid="ai-budget-formula">
        <h2 id="formula-title" className="font-display text-lg font-semibold uppercase">
          The formula, worked out
        </h2>
        <p className="font-mono text-xs">
          budget = min(C, max(F, ⌈u × A × P + A<sub>free</sub> × min(N<sub>free</sub>, N<sub>free</sub> cap) + A × min(T, T<sub>cap</sub>)⌉))
        </p>
        {o.scaled && o.counts ? (
          <p className="font-mono text-xs">
            = min({usdPrecise(o.scaled.scaling.hardCapMicros)}, max({usdPrecise(o.scaled.scaling.floorMicros)}, ⌈{o.scaled.scaling.headroom} × {usdPrecise(o.fixed.memberMonthlyMicros)} ×{" "}
            {n(o.counts.aiPlanMembers)} + {usdPrecise(o.freeMemberMonthlyMicros)} × min({n(o.counts.freeAiMembers)}, {n(o.scaled.scaling.freeCap)}) +{" "}
            {usdPrecise(o.fixed.memberMonthlyMicros)} × min({n(o.scaled.scaling.grantedMembers)}, {n(o.scaled.scaling.grantedCap)})⌉)) = min({usdPrecise(o.scaled.scaling.hardCapMicros)}, max(
            {usdPrecise(o.scaled.scaling.floorMicros)}, {usdPrecise(o.scaled.scaling.neededMicros)})) = <strong>{usdPrecise(o.scaled.monthlyMicros)}</strong>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {c.hardCapMicros === null ? "The deployment has no hard cap, so scaled mode cannot be worked out or turned on: the fixed budget applies." : "The member counts are needed to work it out."}
          </p>
        )}
        {o.scaled && o.enforced.mode !== "scaled" && (
          <p className="text-xs text-muted-foreground">Scaled mode is off: this is what it would give. The fixed budget of {usdPrecise(o.fixed.globalMonthlyMicros)} is what applies.</p>
        )}
      </section>

      {!o.settingsError && (
        <section className={`${card} space-y-3`} aria-labelledby="change-title">
          <h2 id="change-title" className="font-display text-lg font-semibold uppercase">
            Change the settings
          </h2>
          <p className="text-sm text-muted-foreground">
            Leave a field blank to use the deployment&apos;s setting or the default. Nothing here can go above the deployment&apos;s limits shown above: raising
            those is a change to the deployment that only the owner can make. Servers pick up a change within 15 seconds.
          </p>
          <ActionForm action={saveAiBudgetSettingsAction} submitLabel="Save settings" className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="expectedVersion" value={String(o.row?.version ?? 0)} />
            <div className="space-y-1">
              <Label htmlFor="b-mode">Mode</Label>
              <NativeSelect id="b-mode" name="mode" defaultValue={o.row?.mode ?? c.envMode}>
                <option value="fixed">Fixed (the floor F every month)</option>
                <option value="scaled" disabled={c.hardCapMicros === null}>
                  Scaled (grows with paying members, up to C)
                </option>
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="b-cap">Hard cap C, dollars a month</Label>
              <Input id="b-cap" name="hardCapUsd" inputMode="decimal" defaultValue={o.row?.hardCapUsd ?? ""} placeholder={c.hardCapMicros === null ? "no deployment hard cap" : `at most ${(c.hardCapMicros / 1_000_000).toFixed(2)}`} disabled={c.hardCapMicros === null} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="b-u">Utilisation u</Label>
              <Input id="b-u" name="utilisation" inputMode="decimal" defaultValue={o.row?.utilisation ?? ""} placeholder={`1 to ${c.maxUtilisation}`} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="b-t">
                T<sub>cap</sub>
              </Label>
              <Input id="b-t" name="grantedCap" inputMode="numeric" defaultValue={o.row?.grantedCap ?? ""} placeholder={`0 to ${c.maxGrantedCap}`} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="b-f">
                N<sub>free</sub> cap
              </Label>
              <Input id="b-f" name="freeCap" inputMode="numeric" defaultValue={o.row?.freeCap ?? ""} placeholder={`0 to ${c.maxFreeCap}`} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="b-reason">Why (kept in the audit log)</Label>
              <Textarea id="b-reason" name="reason" required minLength={5} maxLength={500} rows={2} />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="confirm" value="yes" required className="size-5 accent-gold" /> I have checked these figures and want them applied to every
              member.
            </label>
          </ActionForm>
        </section>
      )}

      <section aria-labelledby="audit-title">
        <h2 id="audit-title" className="mb-2 font-display text-lg font-semibold uppercase">
          Recent changes
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="ai-budget-audit">
            <thead className="bg-elevated text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className={th}>When (UTC)</th>
                <th className={th}>Change</th>
                <th className={th}>By</th>
                <th className={th}>Why</th>
              </tr>
            </thead>
            <tbody>
              {o.audit.map((a) => (
                <tr key={a.id} className="border-t border-border">
                  <td className={td}>{a.changedAt.slice(0, 19).replace("T", " ")}</td>
                  <td className={td}>
                    {a.action === "failure_incident"
                      ? a.newValues.failure_incident_until
                        ? `Provider incident until ${String(a.newValues.failure_incident_until).slice(0, 16).replace("T", " ")} UTC`
                        : "Provider incident ended"
                      : a.action === "emergency_stop"
                      ? a.newValues.emergency_stop
                        ? "Emergency stop ON"
                        : "Emergency stop off"
                      : `mode ${String(a.newValues.mode)}, C ${a.newValues.hard_cap_usd ?? "—"}, u ${a.newValues.utilisation ?? "—"}, T cap ${a.newValues.granted_cap ?? "—"}, N free cap ${a.newValues.free_cap ?? "—"}`}
                  </td>
                  <td className={`${td} font-mono text-xs`}>{a.changedBy}</td>
                  <td className={td}>{a.reason}</td>
                </tr>
              ))}
              {o.audit.length === 0 && (
                <tr>
                  <td className={td} colSpan={4}>
                    No changes yet: the deployment&apos;s settings apply.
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
