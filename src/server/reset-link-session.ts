import "server-only";
import { getServiceSupabase } from "@/lib/supabase/server";
import { EMAIL_LINK_WINDOW_SECONDS } from "@/lib/auth/password-reset-session";
import { isServiceRoleConfigured } from "@/server/env";
import { logError } from "@/server/log";

/**
 * Which sessions a password reset email's link opened (migration 123).
 *
 * The auth server marks every emailed-link session the same way (`otp` in the token's `amr`, checked against the
 * local auth server for reset, sign-up confirmation and sign-in links), so it can't say which kind of link opened a
 * session. The link routes record the session themselves when they redeem a reset link, and only a recorded session may
 * set a new password in the app. A session opened by a sign-up confirmation or sign-in link, or copied from one, can't.
 *
 * What is recorded is how the link was redeemed (type=recovery), not which email it came from. The auth server accepts
 * an emailed sign-in (magic) link's token when it is redeemed as type=recovery, so someone holding a fresh sign-in link
 * can use it as a reset link. That is deliberate and no weaker than a reset: both prove control of the member's inbox
 * within the link's lifetime, and anyone with that access could ask for a reset email anyway. What this guards against
 * is a session that was opened some other way (a sign-up confirmation, or a sign-in link redeemed as a sign-in) being
 * used later to set a password. tests/integration/password-change-hold.test.ts covers both cases.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The member and session ids in an access token. Only for a token the auth server has just issued to this server. */
export function sessionIdsOf(accessToken: unknown): { userId: string; sessionId: string } | null {
  if (typeof accessToken !== "string") return null;
  const payload = accessToken.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown; session_id?: unknown };
    if (typeof claims.sub !== "string" || typeof claims.session_id !== "string") return null;
    if (!UUID.test(claims.sub) || !UUID.test(claims.session_id)) return null;
    return { userId: claims.sub, sessionId: claims.session_id };
  } catch {
    return null;
  }
}

/**
 * Record that a reset link just opened this session. Never fails the link: if it can't be recorded, the reset page
 * asks for a new link, which is the safe side.
 */
export async function recordResetLinkSession(session: { access_token?: unknown } | null | undefined): Promise<void> {
  if (!isServiceRoleConfigured()) return;
  const ids = sessionIdsOf(session?.access_token);
  if (!ids) return;
  try {
    const { error } = await getServiceSupabase().rpc("record_reset_link_session", { p_user_id: ids.userId, p_session_id: ids.sessionId });
    if (error) throw error;
  } catch (err) {
    logError("auth.reset_link_record", err);
  }
}

/** Whether this member's session (verified claims) was opened by a reset link within the email-link window. */
export async function resetLinkSessionOpen(userId: string, sessionId: string): Promise<boolean> {
  if (!UUID.test(userId) || !UUID.test(sessionId)) return false;
  try {
    const { data, error } = await getServiceSupabase().rpc("reset_link_session_open", {
      p_user_id: userId,
      p_session_id: sessionId,
      p_minutes: Math.round(EMAIL_LINK_WINDOW_SECONDS / 60),
    });
    if (error) throw error;
    return data === true;
  } catch (err) {
    logError("auth.reset_link_check", err);
    return false;
  }
}
