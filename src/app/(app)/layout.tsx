import { Suspense } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { ScrollMemory } from "@/components/shell/scroll-memory";
import { HashFoldOpener } from "@/components/common/hash-fold-opener";
import { KeyboardAvoidance } from "@/components/platform/keyboard-avoidance";
import { DraftUserProvider } from "@/lib/use-draft";
import { SetupRequired } from "@/components/common/setup-required";
import { isSupabaseConfigured } from "@/lib/env";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { signOutAction } from "@/server/actions/auth";
import { getPlans } from "@/lib/domain/plans";
import { JourneyCheckinSync } from "@/components/faith/journey-checkin-sync";
import { NotificationSync } from "@/components/notifications/notification-sync";
import { getNotificationSyncAction, importDeviceWorkoutReminderAction } from "@/server/actions/notifications";
import { DemoBar } from "@/components/demo/demo-bar";
import { demoAccount, isDemoMode, isDemoUser } from "@/server/demo";
import { answerSourceFor } from "@/server/services/ai-live-testers";
import { isoDateInTz } from "@/lib/domain/dates";
import { memberAiAvailability } from "@/server/ai-release";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) return <SetupRequired />;
  const { user, profile } = await requireOnboardedUser();
  // AI entry points in the shell (sidebar link, header pill) follow the coach's availability (memberAiAvailability: the
  // release AND an AI provider on this server), the rule /coach itself uses: hidden while it would say unavailable.
  // The plan and the availability are read side by side so every (app) page doesn't wait for one after the other.
  const [plan, aiRelease] = await Promise.all([getUserPlan(user.id), memberAiAvailability(user.id)]);
  // The demo bar says what answers this account's AI requests: the script, or (the founder's own account in the private
  // preview, once its key is added) the real AI model.
  const aiSource = isDemoMode() ? await answerSourceFor(user.id) : null;
  return (
    <AppShell
      userId={user.id}
      displayName={profile.display_name ?? "Athlete"}
      textSize={profile.text_size ?? "default"}
      reduceMotion={profile.reduce_motion ?? false}
      redLetters={profile.bible_red_letters ?? true}
      biblePageTheme={profile.bible_page_theme ?? "dark"}
      isAdmin={profile.role === "admin"}
      aiCoach={aiRelease.coach}
      plan={getPlans()[plan].name}
      signOutAction={signOutAction}
      today={isoDateInTz(new Date(), profile.timezone)}
    >
      {/* Stage 1C: scroll + section memory, keyboard avoidance and per-user form drafts. */}
      <Suspense fallback={null}>
        <ScrollMemory />
        {/* Deep links into a folded section (Home's "Habits today" → Faith practices) open the fold. */}
        <HashFoldOpener />
      </Suspense>
      <KeyboardAvoidance />
      {/* In the iPhone/Android app: keep this phone's reminders (Faith, workouts, food, recovery) in line with the account. */}
      <NotificationSync load={getNotificationSyncAction} importWorkout={importDeviceWorkoutReminderAction} />
      {/* Journey check-ins tapped offline are sent from any screen once the connection is back. */}
      <JourneyCheckinSync userId={user.id} />
      {isDemoMode() && <DemoBar plan={plan} canSwitch={isDemoUser(user)} canReset={isDemoUser(user) && user.email === demoAccount()?.email} aiSimulated={aiSource === "simulated"} aiLive={aiSource !== null && aiSource !== "simulated"} />}
      <DraftUserProvider userId={user.id}>{children}</DraftUserProvider>
    </AppShell>
  );
}
