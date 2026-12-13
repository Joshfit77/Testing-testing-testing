import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FAITH_REMINDER_KINDS, defaultFaithReminder } from "@/lib/faith-reminders";
import { APP_REMINDER_KINDS, defaultAppReminder } from "@/lib/notifications/catalog";
import { DEFAULT_NOTIFICATION_PREFS, NOTHING_DONE } from "@/lib/notifications/planner";

// The Faith-details switch only shows in the phone app.
vi.mock("@/lib/native", async (original) => ({ ...(await original<typeof import("@/lib/native")>()), isNativeApp: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/notifications", () => ({
  forgetDeviceAction: vi.fn(),
  getNotificationSyncAction: vi.fn(),
  saveNotificationSettingsAction: vi.fn(),
  setDeviceDeliveryAction: vi.fn(),
  setAccountTimeZoneAction: vi.fn(),
}));
vi.mock("@/lib/native-notifications", async (original) => ({
  ...(await original<typeof import("@/lib/native-notifications")>()),
  notificationPermission: async () => "granted",
}));

import { NotificationSettingsForm } from "@/components/notifications/notification-settings";

afterEach(cleanup);

describe("the switch for showing Faith details on the lock screen", () => {
  it("is described by the note that says what it shows, workout reminders in the faith style included", async () => {
    render(
      <NotificationSettingsForm
        initial={{ faith: FAITH_REMINDER_KINDS.map(defaultFaithReminder), app: APP_REMINDER_KINDS.map(defaultAppReminder), prefs: DEFAULT_NOTIFICATION_PREFS }}
        context={{ today: "2026-12-13", timezone: "UTC", journeyActive: false, done: NOTHING_DONE, training: { hasProgram: false, workoutDates: [] }, openPrayerRequests: 0 }}
        timezone="UTC"
        devices={[]}
        windDownSuggestion={null}
      />,
    );
    const toggle = await waitFor(() => screen.getByRole("switch", { name: /show what each faith reminder is about/i }));
    const noteId = toggle.getAttribute("aria-describedby");
    expect(noteId).toBeTruthy();
    const note = document.getElementById(noteId!);
    expect(note).not.toBeNull();
    expect(note).toHaveTextContent(/lock screen/i);
    expect(note).toHaveTextContent(/faith-style workout reminders/i);
  });
});
