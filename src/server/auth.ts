import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isAuthRetryableFetchError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { authUnavailableLocation, logAuthUnavailable, logDataUnavailable, REQUEST_PATH_HEADER } from "@/lib/auth-unavailable-page";
import { isReadOutage, isReadOutageError } from "@/lib/supabase/read-error";
import { openedByRecentEmailLink } from "@/lib/auth/password-reset-session";
import { sessionMaxAgeDays, sessionTooOld } from "@/lib/auth/session-age";
import { isProductionDeployment } from "@/lib/deployment";
import { getServerSupabase } from "@/lib/supabase/server";
import { getUserWithin } from "@/lib/supabase/auth-check";
import { hasFeature, planFromEntitlement, type Feature } from "@/lib/domain/plans";
import type { Plan } from "@/lib/domain/types";
import type { ProfileRow } from "@/lib/types/db";
import { isServiceRoleConfigured } from "@/server/env";
import { hasCurrentAcceptance, reacceptRequired } from "@/server/legal";
import { resetLinkSessionOpen } from "@/server/reset-link-session";
import { insideServerAction } from "@/server/server-action-phase";

/**
 * Supabase Auth couldn't be reached (a network failure or a 5xx), so this server action's session couldn't be checked.
 * The member hasn't signed out: the action answers "try again" instead of sending them to sign in. (A page is sent to
 * the outage page instead; see requireUser.)
 */
export class AuthUnavailableError extends Error {
  constructor() {
    super("Sign-in couldn't be checked just now");
    this.name = "AuthUnavailableError";
  }
}

/** The verified member of this request, and whether a missing one is only because Supabase Auth couldn't be reached. */
const verifiedMember = cache(async (): Promise<{ user: User | null; unavailable: boolean }> => {
  const deadline = new AbortController();
  const supabase = await getServerSupabase({ authDeadline: deadline.signal });
  const { data, error } = await getUserWithin(() => supabase.auth.getUser(), deadline);
  if (error || !data.user) return { user: null, unavailable: !data.user && isAuthRetryableFetchError(error) };
  // A sign-in older than SESSION_MAX_AGE_DAYS counts as signed out (F-14; the middleware also clears it).
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (sessionTooOld(token, Date.now(), sessionMaxAgeDays(process.env.SESSION_MAX_AGE_DAYS))) return { user: null, unavailable: false };
  return { user: data.user, unavailable: false };
});

/** The verified member, or null: signed out, and also while Supabase Auth can't be reached (callers treat both alike). */
export const getCurrentUser = cache(async (): Promise<User | null> => (await verifiedMember()).user);

/**
 * True when this request's session was opened by a password reset email's link in the last 30 minutes: an emailed-link
 * sign-in (lib/auth/password-reset-session.ts) that the link routes recorded as a reset (server/reset-link-session.ts,
 * migration 123). A session opened by a sign-up confirmation or sign-in link is not enough. getClaims verifies the
 * access token before its claims are trusted. Without the service role the record can't be read: in local
 * development only the emailed-link check applies, and in production (isProductionDeployment) no session may set a
 * password, since any emailed link would then do.
 */
export async function sessionOpenedByResetLink(): Promise<boolean> {
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return false;
  if (!openedByRecentEmailLink(data.claims.amr, Math.floor(Date.now() / 1000))) return false;
  if (!isServiceRoleConfigured()) return !isProductionDeployment();
  const sessionId = (data.claims as { session_id?: unknown }).session_id;
  return typeof data.claims.sub === "string" && typeof sessionId === "string" && resetLinkSessionOpen(data.claims.sub, sessionId);
}

/**
 * The verified member. Signed out: to /login. Supabase Auth unreachable (not a sign-out): a server action gets
 * AuthUnavailableError, to answer with its own "try again"; a page is sent to the "you're still signed in, try again"
 * page (/try-again, a 503), with the way back to the page it asked for. The middleware's own check answers that way
 * when it can't reach Auth, but under load its check can pass and this one, a moment later, fail; a page can't answer
 * 503 itself, and the error otherwise reached the generic error screen (a 500). "A server action" means the action
 * function itself: the page Next re-renders after an action, in the same POST, is a page here (it checks the member
 * again, and if that check fails it goes to /try-again too; the action's own result has already been decided).
 */
export async function requireUser(): Promise<User> {
  const { user, unavailable } = await verifiedMember();
  if (user) return user;
  if (unavailable) {
    const requestHeaders = await headers();
    const requestedPath = requestHeaders.get(REQUEST_PATH_HEADER);
    const action = insideServerAction(requestHeaders);
    logAuthUnavailable(action ? "action" : "page", requestedPath);
    if (action) throw new AuthUnavailableError();
    redirect(authUnavailableLocation(requestedPath));
  }
  redirect("/login");
}

/**
 * The member's data couldn't be read just now (the database request failed: a network error, a 5xx, or no answer
 * within its deadline). Like AuthUnavailableError it is not a sign-out, and nothing is missing: a server action answers
 * "try again" (every handler of AuthUnavailableError handles this too), and a page is sent to the same "try again" page.
 */
export class DataUnavailableError extends AuthUnavailableError {
  constructor() {
    super();
    this.message = "Your account couldn't be loaded just now";
    this.name = "DataUnavailableError";
  }
}

/**
 * A read the request can't go on without has failed. A server action (and an API route, which Next runs in the same
 * phase) gets DataUnavailableError; a page is sent to the "still signed in, try again" page with the way back, as when
 * Supabase Auth can't be reached (requireUser). Never "not found" and never onboarding: the data may well exist.
 */
export async function dataUnavailable(): Promise<never> {
  const requestHeaders = await headers();
  const requestedPath = requestHeaders.get(REQUEST_PATH_HEADER);
  const action = insideServerAction(requestHeaders);
  logDataUnavailable(action ? "action" : "page", requestedPath);
  if (action) throw new DataUnavailableError();
  redirect(authUnavailableLocation(requestedPath));
}

/**
 * For a page's loaders: a read that failed for an outage becomes dataUnavailable(): DatabaseReadError (from a loader
 * that can't show a correct page without it), or a read error a loader threw as it got it that is an outage
 * (isReadOutageError: no answer, or PostgREST unable to reach the database). Anything else is thrown on as it was.
 */
export async function outageOnReadError(err: unknown): Promise<never> {
  if (isReadOutageError(err)) return dataUnavailable();
  throw err;
}

/** This request's read of the member's profile row: the row, none (`null`), or `failed` when it couldn't be read. */
const readProfile = cache(async (userId: string): Promise<{ profile: ProfileRow | null; failed: boolean }> => {
  const supabase = await getServerSupabase();
  const result = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  // No answer (network error, read deadline) or a 5xx: unknown, not "no row". So is a 401 or 403: the database didn't
  // accept the request's credentials (for example its JWT errors after a signing-key change or clock skew), which says
  // nothing about whether the row exists, and as "no row" it would send every member to onboarding. Any other 4xx (a
  // query the database refused) keeps its old meaning (null).
  if (isReadOutage(result) || result.status === 401 || result.status === 403) return { profile: null, failed: true };
  return { profile: result.error ? null : ((result.data as ProfileRow | null) ?? null), failed: false };
});

/**
 * The member's profile, or null when there is no row. A read that failed is not "no row": it goes to dataUnavailable()
 * (the "try again" page, or DataUnavailableError in a server action), so a member who has finished onboarding is never
 * sent to onboarding, or treated as having default settings, because the database didn't answer.
 */
export async function getProfile(userId: string): Promise<ProfileRow | null> {
  const { profile, failed } = await readProfile(userId);
  if (failed) return dataUnavailable();
  return profile;
}

/** Require an authenticated user who has finished onboarding. */
export async function requireOnboardedUser(): Promise<{ user: User; profile: ProfileRow }> {
  const user = await requireUser();
  const profile = await getProfile(user.id);
  if (!profile?.onboarding_completed_at) redirect("/onboarding");
  // After a material change to the Terms (switched on by the owner), accept the current versions first.
  if (reacceptRequired() && !(await hasCurrentAcceptance(user.id))) redirect("/legal/accept");
  return { user, profile };
}

/**
 * Whether this request's session was verified with a second factor (an authenticator code): aal2 in the verified
 * access token. The database's is_admin() requires the same (migration 085).
 */
export async function sessionHasSecondFactor(): Promise<boolean> {
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.auth.getClaims();
  return !error && data?.claims?.aal === "aal2";
}

/**
 * An administrator, signed in with a second factor (F-8). An admin whose session is password-only is sent to
 * /admin/mfa to enrol an authenticator (first time) or enter its code; nothing admin happens until then. Everyone else
 * goes Home.
 */
export async function requireAdmin(): Promise<{ user: User; profile: ProfileRow }> {
  const user = await requireUser();
  const profile = await getProfile(user.id);
  if (profile?.role !== "admin") redirect("/home");
  if (!(await sessionHasSecondFactor())) redirect("/admin/mfa");
  return { user, profile: profile! };
}

/**
 * Effective plan for the user, read from user_entitlements (written only by the server and the billing webhooks;
 * users cannot modify it under RLS) with the given client. API routes pass the client they authenticated the
 * request with: a bearer-token request carries no session cookie, so the cookie client would see no row and read
 * every member as Free.
 */
export async function getPlanWith(supabase: SupabaseClient, userId: string): Promise<Plan> {
  const { data } = await supabase.from("user_entitlements").select("plan, valid_until").eq("user_id", userId).maybeSingle();
  return planFromEntitlement(data as { plan: string; valid_until: string | null } | null);
}

/** Effective plan for the signed-in user of this (cookie-session) request. */
export const getUserPlan = cache(async (userId: string): Promise<Plan> => getPlanWith(await getServerSupabase(), userId));

export class EntitlementError extends Error {
  constructor(public feature: Feature, public plan: Plan) {
    super(`Your ${plan} plan does not include ${feature}`);
    this.name = "EntitlementError";
  }
}

/** Server-side feature gate. Throws EntitlementError when not allowed. */
export async function assertFeature(userId: string, feature: Feature): Promise<Plan> {
  const plan = await getUserPlan(userId);
  if (!hasFeature(plan, feature)) throw new EntitlementError(feature, plan);
  return plan;
}
