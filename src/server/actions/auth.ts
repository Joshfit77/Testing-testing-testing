"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_FLOWS_COOKIE } from "@/lib/demo/mode";
import { getServerSupabase, getServiceSupabase } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { actionError, actionInvalid, actionOk, type ActionState } from "@/lib/action-state";
import { isValidTimeZone } from "@/lib/domain/dates";
import { safeNextPath } from "@/lib/safe-redirect";
import { emailSchema, newPasswordSchema, resetRequestSchema, signInSchema, signUpSchema } from "@/lib/validation/schemas";
import { signupAcceptances } from "@/lib/legal/versions";
import { isDemoMode } from "@/server/demo";
import { isServiceRoleConfigured } from "@/server/env";
import { isFlagEnabled } from "@/server/flags";
import { registerLegalVersions } from "@/server/legal";
import { sessionOpenedByResetLink } from "@/server/auth";
import { logError } from "@/server/log";
import { clientIp, hashKey, rateLimitAll } from "@/server/rate-limit";
import { authRateLimitScale } from "@/server/test-overrides";

const MINUTE = 60_000;

/**
 * The bot check's token from the form (F-7). Supabase verifies it on its own servers when CAPTCHA protection is on
 * (Authentication > Attack Protection), so sign-up, sign-in and the email requests can't be scripted, even by calling
 * Supabase directly with the public key. Without a site key the form has no check and no token is sent.
 */
function captchaToken(formData: FormData): string | undefined {
  const t = formData.get("captchaToken");
  return typeof t === "string" && t.length > 0 && t.length <= 4096 ? t : undefined;
}
const CAPTCHA_FAILED = "Please complete the security check, then try again.";
const captchaFailed = (error: { code?: string; message?: string } | null) => Boolean(error && (error.code === "captcha_failed" || /captcha/i.test(error.message ?? "")));
const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";
const TOO_MANY_EMAILS = "Please wait a few minutes before requesting another email.";
const RESET_LINK_NEEDED = "For your security, a new password can only be set from the link in a reset email opened in the last 30 minutes. Request a new link from Forgot password.";

/**
 * App-level limits on the sign-in and email actions. These run on our servers, so Supabase's own per-address auth
 * limits see the server's address; these use the client's (hashed) address and the (hashed) email instead, shared
 * across every server instance. AUTH_RATE_LIMIT_SCALE can only raise the limits (automated test runs sign up many
 * accounts from one machine); production leaves it unset.
 */
type Check = { key: string; limit: number; windowMs: number };
const SCALE = authRateLimitScale();

async function authLimited(checks: Check[]): Promise<boolean> {
  return !(await rateLimitAll(checks.map((c) => ({ ...c, limit: c.limit * SCALE })))).ok;
}

/** A per-address check, or none when the platform didn't pass the client's address (so unrelated people never share one counter). */
async function perAddress(prefix: string, limit: number, windowMs: number): Promise<Check[]> {
  const ip = await clientIp();
  return ip === "unknown" ? [] : [{ key: `${prefix}:ip:${hashKey(ip)}`, limit, windowMs }];
}

/**
 * Limits for one email address. The tight limit counts the email together with the client's address, so someone
 * elsewhere can't use up a member's attempts and lock them out of signing in or resetting a password. A much higher
 * ceiling on the email alone still bounds an attack spread over many addresses; it is checked last, so attempts the
 * tight limit already refused never count towards it. When the platform didn't pass the client's address the email
 * is all there is to count, so the tight limit stays on it. (The limiter counts every attempt as it is checked and
 * has no way to take one back, so successful sign-ins count too.)
 */
async function perEmail(prefix: string, email: string, tight: { limit: number; windowMs: number }, ceiling: { limit: number; windowMs: number }): Promise<Check[]> {
  const ip = await clientIp();
  const key = `${prefix}:${hashKey(email)}`;
  if (ip === "unknown") return [{ key, ...tight }];
  return [
    { key: `${key}:ip:${hashKey(ip)}`, ...tight },
    { key, ...ceiling },
  ];
}
const SIGNIN_EMAIL_LIMITS = [
  { limit: 10, windowMs: 15 * MINUTE },
  { limit: 100, windowMs: 15 * MINUTE },
] as const;
const EMAIL_SEND_LIMITS = [
  { limit: 3, windowMs: 15 * MINUTE },
  { limit: 30, windowMs: 60 * MINUTE },
] as const;

export async function signUpAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  if (!(await isFlagEnabled("signups"))) return actionError("New registrations are temporarily paused. Please try again later.");
  if (await authLimited(await perAddress("signup", 5, 10 * MINUTE))) return actionError(TOO_MANY);

  // The database records only listed document versions; make sure this server's are listed (never blocks sign-up).
  await registerLegalVersions().catch((err) => logError("legal.register", err));
  // A demo server delivers no email, so "confirm your address" would be a dead end. There the account is created
  // already confirmed, marked as a demo account (like "Start as a new member") and signed in, and the form leads
  // straight into onboarding as it does for a member who has confirmed. Demo databases only (src/server/demo.ts).
  if (isDemoMode()) return demoSignUp(parsed.data);
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      captchaToken: captchaToken(formData),
      emailRedirectTo: `${publicEnv.siteUrl}/auth/callback?next=/onboarding`,
      // Recorded with the account by a database trigger (legal_acceptances): what was accepted, which version, when.
      data: { display_name: parsed.data.displayName, legal_acceptances: signupAcceptances() },
    },
  });
  if (error) {
    if (captchaFailed(error)) return actionError(CAPTCHA_FAILED);
    if (error.status === 429) return actionError("Too many attempts. Please wait a minute and try again.");
    // An address that already has an account: the same answer as a new sign-up, so the form never says who is
    // registered (Supabase itself answers this way when configured to obfuscate; some stacks return this error instead).
    if (error.code === "user_already_exists" || /already registered/i.test(error.message)) return actionOk(SIGNUP_SENT);
    if (/password/i.test(error.message)) return actionError(error.message, { password: error.message });
    logError("auth.signup", error);
    return actionError("We couldn't create your account. Please try again.");
  }
  if (data.session) redirect("/onboarding");
  return actionOk(SIGNUP_SENT);
}

async function demoSignUp(input: { email: string; password: string; displayName: string }): Promise<ActionState> {
  const { error: createError } = await getServiceSupabase().auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    app_metadata: { demo: true },
    user_metadata: { display_name: input.displayName, legal_acceptances: signupAcceptances() },
  });
  if (createError) {
    if (createError.code === "email_exists" || createError.code === "user_already_exists" || /already (been )?registered/i.test(createError.message)) {
      return actionError("This demo already has an account with that email. Sign in instead, or use another address.", { email: "Already used in this demo." });
    }
    if (/password/i.test(createError.message)) return actionError(createError.message, { password: createError.message });
    logError("auth.demo_signup", createError);
    return actionError("We couldn't create your account. Please try again.");
  }
  const { error } = await (await getServerSupabase()).auth.signInWithPassword({ email: input.email, password: input.password });
  if (error) {
    logError("auth.demo_signup_signin", error);
    return actionError("Your account was created, but signing in failed. Sign in with the email and password you chose.");
  }
  redirect("/onboarding");
}

const SIGNUP_SENT = "Check your inbox to confirm your email address, then sign in. Already have an account? Sign in instead.";

export async function signInAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signInSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return actionInvalid(parsed.error);
  if (
    await authLimited([
      ...(await perAddress("signin", 20, 5 * MINUTE)),
      ...(await perEmail("signin:email", parsed.data.email, ...SIGNIN_EMAIL_LIMITS)),
    ])
  )
    return actionError(TOO_MANY);
  const supabase = await getServerSupabase();
  const { error } = await supabase.auth.signInWithPassword({ ...parsed.data, options: { captchaToken: captchaToken(formData) } });
  if (error) {
    if (captchaFailed(error)) return actionError(CAPTCHA_FAILED);
    if (error.code === "email_not_confirmed" || /not confirmed/i.test(error.message)) {
      return actionError("Please confirm your email address first. You can resend the confirmation email below.", { unconfirmed: "1" });
    }
    if (error.status === 429) return actionError("Too many attempts. Please wait a minute and try again.");
    return actionError("Incorrect email or password.");
  }
  // A profile that never learned its time zone (accounts from before it was captured) takes the device's now.
  const tz = formData.get("timezone");
  if (isValidTimeZone(tz)) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) await supabase.from("profiles").update({ timezone: tz }).eq("id", user.id).eq("timezone", "UTC");
  }
  redirect(safeNextPath(formData.get("next")));
}

export async function resendConfirmationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = emailSchema.safeParse(formData.get("email"));
  if (!email.success) return actionError("Enter the email address you signed up with.");
  if (
    await authLimited([
      ...(await perAddress("email", 5, 15 * MINUTE)),
      ...(await perEmail("email:addr", email.data, ...EMAIL_SEND_LIMITS)),
    ])
  )
    return actionError(TOO_MANY_EMAILS);
  const supabase = await getServerSupabase();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.data,
    options: { emailRedirectTo: `${publicEnv.siteUrl}/auth/callback?next=/onboarding`, captchaToken: captchaToken(formData) },
  });
  if (captchaFailed(error)) return actionError(CAPTCHA_FAILED);
  // Supabase's per-address limit (one email a minute) only applies to addresses that have an unconfirmed account, so a
  // different reply on 429 would tell a stranger the address is registered. Same reply either way; logged for operators.
  if (error?.status === 429) logError("auth.resend_throttled", error);
  // Generic response either way — don't reveal whether an account exists.
  return actionOk("If an unconfirmed account exists for that email, a new confirmation link is on its way.");
}

export async function signOutAction(): Promise<void> {
  const supabase = await getServerSupabase();
  await supabase.auth.signOut();
  // In the demo, signing out is how the sign-in screen's separate flows are reached; the private preview's front
  // door would otherwise send a signed-out visitor straight back to the sample member's Home.
  if (isDemoMode()) (await cookies()).set(DEMO_FLOWS_COOKIE, "1", { path: "/", maxAge: 6 * 60 * 60, sameSite: "lax", httpOnly: true });
  redirect("/login");
}

export async function requestPasswordResetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = resetRequestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  if (
    await authLimited([
      ...(await perAddress("email", 5, 15 * MINUTE)),
      ...(await perEmail("email:addr", parsed.data.email, ...EMAIL_SEND_LIMITS)),
    ])
  )
    return actionError(TOO_MANY_EMAILS);
  const supabase = await getServerSupabase();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${publicEnv.siteUrl}/auth/callback?next=/reset-password`,
    captchaToken: captchaToken(formData),
  });
  if (captchaFailed(error)) return actionError(CAPTCHA_FAILED);
  // As above: Supabase throttles reset emails only for addresses that have an account, so a 429 gets the same reply
  // as everything else (the member already has a link from under a minute ago).
  if (error) logError(error.status === 429 ? "auth.reset_throttled" : "auth.reset_request", error);
  return actionOk("If an account exists for that email, you'll receive a password reset link shortly.");
}

/** Never fails the password change: if it can't be marked, account deletion waits 24 hours, which is the safe side. */
async function markPasswordChangeFromResetLink(userId: string): Promise<void> {
  if (!isServiceRoleConfigured()) return;
  try {
    const { data, error } = await getServiceSupabase().rpc("confirm_password_change_by_reset_link", { p_user_id: userId });
    if (error) throw error;
    if (data !== true) logError("auth.password_change_mark", new Error("No recent password change found to mark"));
  } catch (err) {
    logError("auth.password_change_mark", err);
  }
}

export async function updatePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = newPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  const supabase = await getServerSupabase();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return actionError("Your reset link has expired. Please request a new one.");
  // Only from a reset link opened in the last 30 minutes: never from an ordinary signed-in session (an unlocked phone),
  // nor from a session a sign-up confirmation or sign-in link opened.
  if (!(await sessionOpenedByResetLink())) return actionError(RESET_LINK_NEEDED);
  if (await authLimited([{ key: `password-update:${userData.user.id}`, limit: 10, windowMs: 15 * MINUTE }])) return actionError(TOO_MANY);
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (/different from the old/i.test(error.message)) return actionError("Choose a password you haven't used before.", { password: error.message });
    // secure_password_change: an older session must sign in again before changing the password.
    if (error.code === "reauthentication_needed" || /reauthenticat/i.test(error.message)) {
      return actionError("For your security, sign out and sign in again, then change your password.");
    }
    logError("auth.update_password", error);
    return actionError("We couldn't update your password. Please try again.");
  }
  // The database records every password change (migration 120). Marking this one as made from the reset link lets the
  // member delete their account with it straight away; a change made any other way holds deletion for 24 hours.
  await markPasswordChangeFromResetLink(userData.user.id);
  redirect("/home?password=updated");
}
