import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_FLOWS_COOKIE } from "@/lib/demo/mode";
import { getServerSupabase } from "@/lib/supabase/server";
import { isPageLoad, markLaunch } from "@/lib/supabase/middleware";
import { demoAccount, isDemoMode } from "@/server/demo";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";

/**
 * One address that opens the demo: signs in as the sample member and goes to Home (or to `next`, a path inside the
 * app). The private preview sends every signed-out arrival here, so nothing has to be typed or tapped first. Demo
 * servers only: anywhere else this address doesn't exist.
 *
 * The preview's front door answers "/" itself and sends the arrival here, so the app never sees that launch. When the
 * sample sign-in fails the arrival ends on sign-in, a page where the opening stays off unless a launch ended there, so
 * that redirect carries the launch mark (docs/OPENING.md, "Where a launch goes"). Home needs no mark: the opening plays
 * on every full load of it.
 */
export async function GET(request: NextRequest) {
  if (!isDemoMode()) return new NextResponse("Not found", { status: 404 });
  const wanted = request.nextUrl.searchParams.get("next") ?? "";
  const next = /^\/[a-z0-9][a-z0-9/_-]*$/i.test(wanted) ? wanted : "/home";
  const to = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin), 303);
  const toSignIn = () => (isPageLoad(request) ? markLaunch(to("/login"), request) : to("/login"));
  const account = demoAccount();
  if (!account) return toSignIn();
  const supabase = await getServerSupabase();
  // Whoever the browser was signed in as before (a half-made account from an earlier visit, a session the test
  // database no longer knows), this address always ends on the sample member.
  (await cookies()).delete(DEMO_FLOWS_COOKIE);
  const { data } = await supabase.auth.getUser();
  if (data.user?.email?.toLowerCase() === account.email.toLowerCase()) return to(next);
  if (data.user) await supabase.auth.signOut({ scope: "local" });
  const { error } = await supabase.auth.signInWithPassword(account);
  if (error) {
    logError("demo.enter_link", error);
    return toSignIn();
  }
  return to(next);
}
