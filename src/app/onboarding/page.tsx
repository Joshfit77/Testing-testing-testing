import { redirect } from "next/navigation";
import { Logo } from "@/components/common/logo";
import { PreviewVersion } from "@/components/demo/preview-version";
import { SetupRequired } from "@/components/common/setup-required";
import { OnboardingQuestionnaire } from "@/components/onboarding/onboarding-questionnaire";
import { TRANSLATION } from "@/data/content";
import { scriptureText } from "@/data/scripture";
import { readOnboardingDraft } from "@/lib/domain/onboarding";
import { isSupabaseConfigured } from "@/lib/env";
import { getServerSupabase } from "@/lib/supabase/server";
import { getProfile, requireUser } from "@/server/auth";
import { isDemoMode } from "@/server/demo";
import { hasSignupAcceptances } from "@/server/legal";
import { memberAiAvailability } from "@/server/ai-release";

export const metadata = { title: "Get started" };

/** The two verses shown in the questionnaire: the BSB text, never typed by hand (src/data/scripture.ts). */
const WELCOME_VERSE = {
  reference: "1 Timothy 4:8",
  text: scriptureText("1 Timothy 4:8", "For physical exercise is of limited value, but godliness is valuable in every way, holding promise for the present life and for the one to come."),
};
const FAITH_VERSE = {
  reference: "1 Corinthians 6:19–20",
  text: scriptureText(
    "1 Corinthians 6:19–20",
    "Do you not know that your body is a temple of the Holy Spirit who is in you, whom you have received from God? You are not your own; you were bought at a price. Therefore glorify God with your body.",
  ),
};

export default async function OnboardingPage() {
  if (!isSupabaseConfigured()) return <SetupRequired />;
  const user = await requireUser();
  const profile = await getProfile(user.id);
  if (profile?.onboarding_completed_at) redirect("/home");
  // Finishing onboarding needs the sign-up acceptances (the database checks it too); without them, accept them first.
  if (!(await hasSignupAcceptances(user.id))) redirect("/legal/accept");

  // An unfinished questionnaire kept on the account (another device, a closed app, a new session). A missing table
  // (code ahead of its migration) or an unreadable row simply means starting from the tab's own copy, or fresh.
  const supabase = await getServerSupabase();
  // The AI Coach and Biblical AI are mentioned only when released to this member (kill switch, live-AI rule, flag).
  const [draftRes, aiRelease] = await Promise.all([
    supabase.from("onboarding_drafts").select("answers").eq("user_id", user.id).maybeSingle(),
    memberAiAvailability(user.id),
  ]);
  const savedDraft = readOnboardingDraft(draftRes.data?.answers);

  return (
    <div className="hero-glow min-h-dvh">
      <div className="safe-top mx-auto max-w-2xl px-4 pb-10 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <Logo />
          {/* Private preview only: which build is running. */}
          {isDemoMode() && <PreviewVersion compact />}
        </div>
        <div className="mt-6">
          <OnboardingQuestionnaire
            userId={user.id}
            initialName={profile?.display_name ?? ""}
            savedDraft={savedDraft}
            welcomeVerse={{ ...WELCOME_VERSE, translation: TRANSLATION.code }}
            faithVerse={{ ...FAITH_VERSE, translation: TRANSLATION.code }}
            biblicalAi={aiRelease.biblical}
            aiCoach={aiRelease.coach}
          />
        </div>
      </div>
    </div>
  );
}
