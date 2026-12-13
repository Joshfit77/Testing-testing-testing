import "server-only";
import type { NextRequest } from "next/server";
import { isAuthRetryableFetchError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { getServerSupabase, getTokenSupabase } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { planFromEntitlement } from "@/lib/domain/plans";
import type { Plan } from "@/lib/domain/types";
import { sessionMaxAgeDays, sessionTooOld } from "@/lib/auth/session-age";
import { readCapped } from "@/server/read-capped";
import { getUserWithin, jwtShaped } from "@/lib/supabase/auth-check";

export interface ApiAuth {
  user: User;
  supabase: SupabaseClient;
  via: "cookie" | "bearer";
}

/**
 * Why a request isn't authenticated. `authUnavailable`: Supabase Auth couldn't be reached (a network failure or a 5xx),
 * so the session couldn't be checked; it is still "unauthorized" for every route that doesn't look at it.
 */
export type ApiAuthFailure = { error: "unauthorized"; authUnavailable?: true } | { error: "forbidden_origin" };

const unauthorized = (error: unknown): ApiAuthFailure => (isAuthRetryableFetchError(error) ? { error: "unauthorized", authUnavailable: true } : { error: "unauthorized" });

/**
 * Authenticate an API request.
 * - Native/mobile clients send `Authorization: Bearer <supabase access token>` (not CSRF-prone).
 * - Browser requests use the cookie session; state-changing methods must be same-origin (CSRF protection).
 */
export async function authenticateRequest(request: NextRequest): Promise<ApiAuth | ApiAuthFailure> {
  const header = request.headers.get("authorization");
  if (header?.startsWith("Bearer ")) {
    const token = header.slice(7).trim();
    // Not a JWT: signed out, without asking Auth (and never read as "Auth unreachable").
    if (!jwtShaped(token)) return { error: "unauthorized" };
    const deadline = new AbortController();
    const supabase = getTokenSupabase(token, { authDeadline: deadline.signal });
    const { data, error } = await getUserWithin(() => supabase.auth.getUser(token), deadline);
    if (error || !data.user) return unauthorized(error);
    // The same maximum sign-in age as the website (a copied token can't be used past it here either).
    if (sessionTooOld(token, Date.now(), sessionMaxAgeDays(process.env.SESSION_MAX_AGE_DAYS))) return { error: "unauthorized" };
    return { user: data.user, supabase, via: "bearer" };
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !isSameOrigin(request)) return { error: "forbidden_origin" };
  const deadline = new AbortController();
  const supabase = await getServerSupabase({ authDeadline: deadline.signal });
  const { data, error } = await getUserWithin(() => supabase.auth.getUser(), deadline);
  if (error || !data.user) return unauthorized(error);
  // The same maximum sign-in age on the cookie path as on the website's pages (getCurrentUser) and the bearer path (SEC-08).
  const cookieToken = (await supabase.auth.getSession()).data.session?.access_token;
  if (sessionTooOld(cookieToken, Date.now(), sessionMaxAgeDays(process.env.SESSION_MAX_AGE_DAYS))) return { error: "unauthorized" };
  return { user: data.user, supabase, via: "cookie" };
}

/** Told to a member whose request couldn't be authenticated because Supabase Auth was unreachable. */
export const AUTH_UNAVAILABLE_TEXT = "We couldn't check your sign-in just now (you're still signed in). Please try again in a moment.";

/** Headers for that answer (503): try again shortly, and never from a cache. */
export const AUTH_UNAVAILABLE_HEADERS = { "Retry-After": "5", "Cache-Control": "no-store" };

/**
 * The JSON body of a request that couldn't be authenticated because Supabase Auth was unreachable, read (capped) only
 * so the member's words can be screened for crisis guidance; null when it is too large or isn't a JSON object.
 */
export async function bodyToScreen(request: NextRequest, maxBytes: number): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length") ?? "0") > maxBytes) return null;
  try {
    const raw = await readCapped(request, maxBytes);
    const body: unknown = raw === null ? null : JSON.parse(raw);
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * The member's plan, read through the session that authenticated this request (cookie or bearer token).
 * `getUserPlan` in src/server/auth.ts reads through the cookie session only; on a bearer request that client is an
 * anonymous visitor, sees no entitlement row under RLS, and would report a paying member as Free.
 */
export async function planForAuth(auth: ApiAuth): Promise<Plan> {
  const { data, error } = await auth.supabase.from("user_entitlements").select("plan, valid_until").eq("user_id", auth.user.id).maybeSingle();
  if (error) throw error;
  return planFromEntitlement(data as { plan: string; valid_until: string | null } | null);
}

export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  const allowed = new Set([request.nextUrl.origin, publicEnv.siteUrl]);
  return allowed.has(origin);
}
