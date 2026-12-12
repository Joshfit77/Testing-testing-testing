import { NextResponse, type NextRequest } from "next/server";
import { getServerSupabase, getServiceSupabase } from "@/lib/supabase/server";
import { demoAdminAccount, isDemoMode, isDemoUser } from "@/server/demo";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";

/**
 * Opens the separate demo administrator account: signs out whoever is signed in, signs in as the demo administrator and
 * goes to the admin sign-in check (/admin/mfa), where the authenticator code is set up the first time and asked for
 * every time. Nothing admin happens before that code: this only replaces typing the demo administrator's password.
 * Demo servers with a seeded demo administrator only (DEMO_ADMIN_ACCOUNT=on); anywhere else this address doesn't exist.
 */
export async function GET(request: NextRequest) {
  const account = demoAdminAccount();
  if (!isDemoMode() || !account) return new NextResponse("Not found", { status: 404 });
  const to = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin), 303);
  const supabase = await getServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (data.user && data.user.email?.toLowerCase() !== account.email.toLowerCase()) await supabase.auth.signOut({ scope: "local" });
  if (!data.user || data.user.email?.toLowerCase() !== account.email.toLowerCase()) {
    const { data: signedIn, error } = await supabase.auth.signInWithPassword(account);
    if (error || !signedIn.user) {
      logError("demo.enter_admin", error);
      return to("/login");
    }
    // Only an account the demo created as its administrator: a demo account (app_metadata, server-set) with the admin role.
    const { data: profile } = await getServiceSupabase().from("profiles").select("role").eq("id", signedIn.user.id).maybeSingle();
    if (!isDemoUser(signedIn.user) || profile?.role !== "admin") {
      await supabase.auth.signOut({ scope: "local" });
      return to("/login");
    }
  }
  return to("/admin/mfa");
}
