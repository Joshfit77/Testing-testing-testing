import type { NextRequest } from "next/server";
import { AUTH_UNAVAILABLE_HEADERS, authUnavailableHtml } from "@/lib/auth-unavailable-page";

/**
 * Where a page sends the member when its own sign-in check couldn't reach Supabase Auth (requireUser): the same
 * "you're still signed in, try again" page the middleware answers with, as a real 503 with Retry-After and no-store.
 * "Try again" goes back to `next` (a same-site path only). Public: no sign-in is needed and nothing of the member's
 * is shown, so it is not in the middleware's signed-in areas.
 */
export const dynamic = "force-dynamic";

export function GET(request: NextRequest): Response {
  return new Response(authUnavailableHtml(request.nextUrl.searchParams.get("next") ?? "/home"), { status: 503, headers: AUTH_UNAVAILABLE_HEADERS });
}
