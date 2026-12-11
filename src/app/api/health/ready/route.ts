import { NextResponse, type NextRequest } from "next/server";
import { clientIpFrom, hashKey, rateLimit } from "@/server/rate-limit";
import { getReadiness, READINESS_TOKEN_HEADER, readinessBody, readinessDetailsAllowed, readinessTokenConfigured } from "@/server/services/readiness";

export const dynamic = "force-dynamic";

/**
 * GET /api/health/ready: database-aware readiness for uptime monitors and post-deploy checks (E-09a). 200 when ready,
 * 503 when not, body { ok, commit } only. /api/health is unchanged and stays the liveness check the iOS workflow uses.
 *
 * Details (per-check status and counts, src/server/services/readiness.ts) only for a matching x-readiness-token
 * (READINESS_TOKEN, 16+ characters; unset means never). While a token is configured, requests carrying the header are
 * limited to 30 a minute per address and get a fresh check; a wrong token, or one over the limit, gets the public
 * answer as if none was sent. With no token configured the header is ignored entirely (no limiter write, no fresh
 * check). Public answers reuse a result up to 10 seconds old and share a check already running, so repeated probes
 * reach the database at most once per window per server.
 */
export async function GET(request: NextRequest) {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.NGF_BUILD_SHA ?? null;
  const presented = request.headers.get(READINESS_TOKEN_HEADER);
  const token = process.env.READINESS_TOKEN;
  let withDetails = false;
  if (presented && readinessTokenConfigured(token)) {
    const limit = await rateLimit(`readiness:${hashKey(clientIpFrom(request.headers))}`, 30, 60_000);
    withDetails = limit.ok && readinessDetailsAllowed(presented, token);
  }
  const result = await getReadiness({ fresh: withDetails });
  return NextResponse.json(readinessBody(result, withDetails, commit), { status: result.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
