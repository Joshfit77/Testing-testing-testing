import { NextResponse, type NextRequest } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { demoAccount, isDemoMode } from "@/server/demo";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";

/**
 * One address that opens the demo: signs in as the sample member and goes to Home (or to `next`, a path inside the
 * app). The private preview sends a signed-out visit of its address here, so nothing has to be typed or tapped
 * first. Demo servers only: anywhere else this address doesn't exist.
 */
export async function GET(request: NextRequest) {
  if (!isDemoMode()) return new NextResponse("Not found", { status: 404 });
  const wanted = request.nextUrl.searchParams.get("next") ?? "";
  const next = /^\/[a-z0-9][a-z0-9/_-]*$/i.test(wanted) ? wanted : "/home";
  const to = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin), 303);
  const account = demoAccount();
  if (!account) return to("/login");
  const supabase = await getServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (data.user) return to(next);
  const { error } = await supabase.auth.signInWithPassword(account);
  if (error) {
    logError("demo.enter_link", error);
    return to("/login");
  }
  return to(next);
}
