import { GLOBAL_BUDGET_HEADROOM, MICROS_PER_USD } from "@/lib/domain/ai-economics";

/**
 * The app-wide AI budget's administrative settings (migration 112) and the deployment ceilings that bound them
 * (docs/phase-5/APP-WIDE-AI-BUDGET.md). Pure: the server (ai-budget.ts), the admin page and the admin action all use
 * these rules, and they are unit-tested.
 *
 * Two keys. An administrator sets the values on the admin AI budget page (stored in the database, every change audited);
 * the deployment owner sets the ceilings as environment variables. A database value is only ever used up to its
 * ceiling, and without AI_GLOBAL_HARD_CAP_USD scaled mode cannot turn on, whatever the database says. Raising a ceiling
 * is a deployment change, by design.
 *
 *   AI_GLOBAL_HARD_CAP_USD              C's ceiling (required for scaled mode)
 *   AI_GLOBAL_BUDGET_MAX_UTILISATION    u's ceiling (default 2; never above 10)
 *   AI_GLOBAL_BUDGET_MAX_GRANTED_CAP    T_cap's ceiling (default 100)
 *   AI_GLOBAL_BUDGET_MAX_FREE_CAP       N_free_cap's ceiling (default 2,000)
 *
 * With no settings row, the environment's own values apply: AI_GLOBAL_BUDGET_MODE, AI_GLOBAL_HARD_CAP_USD and
 * AI_GLOBAL_BUDGET_HEADROOM (u), as before migration 112; T_cap 0 and N_free_cap 1,000 unless set in the database.
 */

/** The absolute bounds, the same as the CHECK constraints in migration 112. The deployment ceilings are tighter. */
export const AI_BUDGET_SETTING_BOUNDS = {
  hardCapUsd: { min: 0, max: 1_000_000 },
  utilisation: { min: 1, max: 10 },
  grantedCap: { min: 0, max: 100_000 },
  freeCap: { min: 0, max: 1_000_000 },
} as const;

/** Defaults when neither the database nor the environment sets a value. */
export const AI_BUDGET_SETTING_DEFAULTS = {
  utilisation: GLOBAL_BUDGET_HEADROOM,
  /** Members given AI without a payment (admin grants, trials, testers) add nothing until the founder sets a cap. */
  grantedCap: 0,
  /** At most 1,000 Free members who used AI ($300 at $0.30 each) are budgeted for unless the founder sets otherwise. */
  freeCap: 1_000,
  maxUtilisation: 2,
  maxGrantedCap: 100,
  maxFreeCap: 2_000,
} as const;

export type BudgetMode = "fixed" | "scaled";
export type ValueSource = "database" | "environment" | "default";

/** The settings row as stored (null columns: not set here). */
export interface AiBudgetSettingsRow {
  mode: BudgetMode;
  hardCapUsd: number | null;
  utilisation: number | null;
  grantedCap: number | null;
  freeCap: number | null;
  emergencyStop: boolean;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** A row as PostgREST returns it, checked. Anything unexpected throws: an unreadable row is treated as unreadable. */
export function settingsRowFrom(raw: Record<string, unknown>): AiBudgetSettingsRow {
  const num = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error("ai_budget_settings: a value is not a finite number");
    return n;
  };
  if (raw.mode !== "fixed" && raw.mode !== "scaled") throw new Error("ai_budget_settings: unknown mode");
  return {
    mode: raw.mode,
    hardCapUsd: num(raw.hard_cap_usd),
    utilisation: num(raw.utilisation),
    grantedCap: num(raw.granted_cap),
    freeCap: num(raw.free_cap),
    emergencyStop: raw.emergency_stop === true,
    version: num(raw.version) ?? 0,
    updatedAt: typeof raw.updated_at === "string" ? raw.updated_at : null,
    updatedBy: typeof raw.updated_by === "string" ? raw.updated_by : null,
  };
}

export const AI_BUDGET_SETTINGS_COLUMNS = "mode, hard_cap_usd, utilisation, granted_cap, free_cap, emergency_stop, version, updated_at, updated_by";

export interface DeploymentCeilings {
  /** AI_GLOBAL_HARD_CAP_USD in micros; null when unset or invalid (scaled mode then cannot turn on). */
  hardCapMicros: number | null;
  maxUtilisation: number;
  maxGrantedCap: number;
  maxFreeCap: number;
  /** AI_GLOBAL_BUDGET_MODE (only the exact word "scaled", any case, turns it on). */
  envMode: BudgetMode;
  /** AI_GLOBAL_BUDGET_HEADROOM when set and valid (1 to 10); else null. */
  envUtilisation: number | null;
}

type Env = Record<string, string | undefined>;

function envNumber(env: Env, name: string): number | null {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function bounded(n: number | null, min: number, max: number, fallback: number): number {
  return n !== null && n >= min && n <= max ? n : fallback;
}

/** The deployment's ceilings, from the environment. Invalid values fall back to the defaults, never to "no limit". */
export function deploymentCeilings(env: Env = process.env): DeploymentCeilings {
  const cap = envNumber(env, "AI_GLOBAL_HARD_CAP_USD");
  const headroom = envNumber(env, "AI_GLOBAL_BUDGET_HEADROOM");
  const d = AI_BUDGET_SETTING_DEFAULTS;
  const b = AI_BUDGET_SETTING_BOUNDS;
  return {
    hardCapMicros: cap !== null && cap >= 0 ? Math.round(Math.min(cap, b.hardCapUsd.max) * MICROS_PER_USD) : null,
    maxUtilisation: bounded(envNumber(env, "AI_GLOBAL_BUDGET_MAX_UTILISATION"), b.utilisation.min, b.utilisation.max, d.maxUtilisation),
    maxGrantedCap: Math.floor(bounded(envNumber(env, "AI_GLOBAL_BUDGET_MAX_GRANTED_CAP"), b.grantedCap.min, b.grantedCap.max, d.maxGrantedCap)),
    maxFreeCap: Math.floor(bounded(envNumber(env, "AI_GLOBAL_BUDGET_MAX_FREE_CAP"), b.freeCap.min, b.freeCap.max, d.maxFreeCap)),
    envMode: (env.AI_GLOBAL_BUDGET_MODE ?? "").trim().toLowerCase() === "scaled" ? "scaled" : "fixed",
    envUtilisation: headroom !== null && headroom >= b.utilisation.min && headroom <= b.utilisation.max ? headroom : null,
  };
}

export interface EffectiveValue<T> {
  /** What is enforced. */
  value: T;
  /** Where the asked-for value came from. */
  source: ValueSource;
  /** The asked-for value, when a deployment ceiling held it down. */
  heldFrom?: T;
}

export interface EffectiveBudgetSettings {
  /** The mode enforced: scaled only with both keys (a scaled request and the deployment's hard cap). */
  mode: EffectiveValue<BudgetMode>;
  /** Scaled mode was asked for but the deployment has no AI_GLOBAL_HARD_CAP_USD. */
  blockedNoCeiling: boolean;
  /** C in micros; null without the deployment ceiling. */
  hardCapMicros: EffectiveValue<number | null>;
  utilisation: EffectiveValue<number>;
  grantedCap: EffectiveValue<number>;
  freeCap: EffectiveValue<number>;
  emergencyStop: EffectiveValue<boolean>;
}

/**
 * What is enforced, given the settings row (null: none) and the deployment ceilings. Every database value is held at
 * its ceiling; the hard cap is never above AI_GLOBAL_HARD_CAP_USD, and without it scaled mode stays off.
 */
export function effectiveBudgetSettings(row: AiBudgetSettingsRow | null, ceilings: DeploymentCeilings): EffectiveBudgetSettings {
  const d = AI_BUDGET_SETTING_DEFAULTS;
  const askedMode: EffectiveValue<BudgetMode> = row ? { value: row.mode, source: "database" } : { value: ceilings.envMode, source: ceilings.envMode === "scaled" ? "environment" : "default" };
  const blockedNoCeiling = askedMode.value === "scaled" && ceilings.hardCapMicros === null;
  const mode: EffectiveValue<BudgetMode> = blockedNoCeiling ? { value: "fixed", source: askedMode.source, heldFrom: "scaled" } : askedMode;

  let hardCapMicros: EffectiveValue<number | null>;
  if (ceilings.hardCapMicros === null) hardCapMicros = { value: null, source: row?.hardCapUsd != null ? "database" : "default" };
  else if (row?.hardCapUsd != null && Number.isFinite(row.hardCapUsd) && row.hardCapUsd >= 0) {
    const asked = Math.round(row.hardCapUsd * MICROS_PER_USD);
    hardCapMicros = asked > ceilings.hardCapMicros ? { value: ceilings.hardCapMicros, source: "database", heldFrom: asked } : { value: asked, source: "database" };
  } else hardCapMicros = { value: ceilings.hardCapMicros, source: "environment" };

  const held = <T extends number>(asked: number, source: ValueSource, max: number, valid: boolean, fallback: number): EffectiveValue<T> => {
    const v = valid ? asked : fallback;
    return (v > max ? { value: max, source, heldFrom: v } : { value: v, source }) as EffectiveValue<T>;
  };
  const uAsked = row?.utilisation ?? ceilings.envUtilisation;
  const uSource: ValueSource = row?.utilisation != null ? "database" : ceilings.envUtilisation !== null ? "environment" : "default";
  const utilisation = held<number>(uAsked ?? d.utilisation, uSource, ceilings.maxUtilisation, uAsked !== null && Number.isFinite(uAsked) && uAsked >= 1, d.utilisation);
  const count = (v: number | null) => v !== null && Number.isFinite(v) && v >= 0;
  const grantedCap = held<number>(Math.floor(row?.grantedCap ?? d.grantedCap), row?.grantedCap != null ? "database" : "default", ceilings.maxGrantedCap, count(row?.grantedCap ?? d.grantedCap), d.grantedCap);
  const freeCap = held<number>(Math.floor(row?.freeCap ?? d.freeCap), row?.freeCap != null ? "database" : "default", ceilings.maxFreeCap, count(row?.freeCap ?? d.freeCap), d.freeCap);
  return {
    mode,
    blockedNoCeiling,
    hardCapMicros,
    utilisation,
    grantedCap,
    freeCap,
    emergencyStop: row ? { value: row.emergencyStop, source: "database" } : { value: false, source: "default" },
  };
}

// ------------------------------------------------------------------------------------------- administrator input

export interface BudgetSettingsInput {
  mode: BudgetMode;
  hardCapUsd: number | null;
  utilisation: number | null;
  grantedCap: number | null;
  freeCap: number | null;
  reason: string;
  expectedVersion: number;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: Record<string, string> };

const DECIMAL = /^\d{1,9}(\.\d{1,3})?$/;
const INTEGER = /^\d{1,9}$/;

/** A plain non-negative decimal (no sign, exponent, "NaN" or "Infinity"); blank is null. Undefined: not a number. */
function parseDecimal(raw: unknown, decimals: number): number | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") return undefined;
  const s = raw.trim();
  if (s === "") return null;
  if (!DECIMAL.test(s)) return undefined;
  const [, frac = ""] = s.split(".");
  if (frac.length > decimals) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function parseInteger(raw: unknown): number | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") return undefined;
  const s = raw.trim();
  if (s === "") return null;
  return INTEGER.test(s) ? Number(s) : undefined;
}

export function parseReason(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  return s.length >= 5 && s.length <= 500 ? s : null;
}

/**
 * Check an administrator's settings form against the bounds and the deployment's ceilings. Blank fields mean "not
 * set here" (the deployment value or the default applies). Nothing above a ceiling is accepted: raising a ceiling is a
 * deployment change. The database checks the absolute bounds again (CHECK constraints).
 */
export function parseBudgetSettingsInput(form: Record<string, unknown>, ceilings: DeploymentCeilings): ParseResult<BudgetSettingsInput> {
  const errors: Record<string, string> = {};
  const mode = form.mode === "fixed" || form.mode === "scaled" ? form.mode : null;
  if (!mode) errors.mode = "Choose fixed or scaled.";
  if (mode === "scaled" && ceilings.hardCapMicros === null)
    errors.mode = "Scaled mode needs the deployment's hard cap (AI_GLOBAL_HARD_CAP_USD), which only the owner can set in the deployment.";

  const hardCapUsd = parseDecimal(form.hardCapUsd, 2);
  if (hardCapUsd === undefined) errors.hardCapUsd = "Enter an amount in dollars, like 500 or 500.50, or leave it blank.";
  else if (hardCapUsd !== null) {
    if (ceilings.hardCapMicros === null) errors.hardCapUsd = "There is no deployment hard cap, so a hard cap cannot be set here. Leave it blank.";
    else if (Math.round(hardCapUsd * MICROS_PER_USD) > ceilings.hardCapMicros)
      errors.hardCapUsd = `At most $${(ceilings.hardCapMicros / MICROS_PER_USD).toFixed(2)}, the deployment's hard cap. A higher figure needs a deployment change by the owner.`;
  }

  const utilisation = parseDecimal(form.utilisation, 3);
  if (utilisation === undefined) errors.utilisation = "Enter a number like 1.2, or leave it blank.";
  else if (utilisation !== null && (utilisation < AI_BUDGET_SETTING_BOUNDS.utilisation.min || utilisation > ceilings.maxUtilisation))
    errors.utilisation = `Between 1 and ${ceilings.maxUtilisation} (the deployment's limit).`;

  const grantedCap = parseInteger(form.grantedCap);
  if (grantedCap === undefined) errors.grantedCap = "Enter a whole number, or leave it blank.";
  else if (grantedCap !== null && grantedCap > ceilings.maxGrantedCap) errors.grantedCap = `At most ${ceilings.maxGrantedCap} (the deployment's limit).`;

  const freeCap = parseInteger(form.freeCap);
  if (freeCap === undefined) errors.freeCap = "Enter a whole number, or leave it blank.";
  else if (freeCap !== null && freeCap > ceilings.maxFreeCap) errors.freeCap = `At most ${ceilings.maxFreeCap} (the deployment's limit).`;

  const reason = parseReason(form.reason);
  if (!reason) errors.reason = "Say why (5 to 500 characters). It is kept in the audit log.";
  if (form.confirm !== "yes") errors.confirm = "Tick the box to confirm the change.";
  const expectedVersion = parseInteger(form.expectedVersion);
  if (expectedVersion === null || expectedVersion === undefined) errors.expectedVersion = "Reload the page and try again.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: { mode: mode!, hardCapUsd: hardCapUsd ?? null, utilisation: utilisation ?? null, grantedCap: grantedCap ?? null, freeCap: freeCap ?? null, reason: reason!, expectedVersion: expectedVersion! },
  };
}

/**
 * The provider-incident switch on the admin AI budget page (migration 114, docs/phase-5/FAILED-REQUEST-PROTECTION.md):
 * declare an incident for 1 to 72 hours, during which no failed AI request counts against any member, or end one (0).
 */
export function parseFailureIncidentInput(form: Record<string, unknown>): ParseResult<{ hours: number; reason: string }> {
  const errors: Record<string, string> = {};
  const raw = typeof form.hours === "string" ? form.hours.trim() : "";
  const hours = /^\d{1,2}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(hours) || hours < 0 || hours > 72) errors.hours = "Enter a whole number of hours from 1 to 72, or 0 to end the incident.";
  const reason = parseReason(form.reason);
  if (!reason) errors.reason = "Say why (5 to 500 characters). It is kept in the audit log.";
  if (form.confirm !== "yes") errors.confirm = "Tick the box to confirm.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { hours, reason: reason! } };
}

/**
 * Lifting one member's pause after repeated failed requests (migration 115, docs/phase-5/FAILED-REQUEST-PROTECTION.md):
 * the member's account (email address or user id, looked up on the server), a reason and a ticked confirmation.
 * The database checks the administrator and the reason again (admin_lift_ai_failure_pause).
 */
export function parseFailurePauseLiftInput(form: Record<string, unknown>): ParseResult<{ account: string; reason: string }> {
  const errors: Record<string, string> = {};
  const account = typeof form.account === "string" ? form.account.trim() : "";
  if (account.length < 3 || account.length > 320 || /\s/.test(account)) errors.account = "Enter the member's email address or user id.";
  const reason = parseReason(form.reason);
  if (!reason) errors.reason = "Say why (5 to 500 characters). It is kept in the audit log.";
  if (form.confirm !== "yes") errors.confirm = "Tick the box to confirm.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { account, reason: reason! } };
}

export function parseEmergencyStopInput(form: Record<string, unknown>): ParseResult<{ stop: boolean; reason: string }> {
  const errors: Record<string, string> = {};
  const stop = form.stop === "on" ? true : form.stop === "off" ? false : null;
  if (stop === null) errors.stop = "Choose to stop or resume.";
  const reason = parseReason(form.reason);
  if (!reason) errors.reason = "Say why (5 to 500 characters). It is kept in the audit log.";
  if (form.confirm !== "yes") errors.confirm = "Tick the box to confirm.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { stop: stop!, reason: reason! } };
}
