import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_FLOWS_COOKIE } from "@/lib/demo/mode";
import { getServerSupabase } from "@/lib/supabase/server";
import { demoAccount, isDemoMode } from "@/server/demo";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";

/**
 * One address that opens the demo: signs in as the sample member and goes to Home (or to `next`, a path inside the
 * app). The private preview sends every signed-out arrival here, so nothing has to be typed or tapped first. Demo
 * servers only: anywhere else this address doesn't exist.
 */
export async function GET(request: NextRequest) {
  if (!isDemoMode()) return new NextResponse("Not found", { status: 404 });
  const wanted = request.nextUrl.searchParams.get("next") ?? "";
  const next = /^\/[a-z0-9][a-z0-9/_-]*$/i.test(wanted) ? wanted : "/home";
  const to = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin), 303);
  const account = demoAccount();
  if (!account) return to("/login");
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
    return to("/login");
  }
  return to(next);
}
