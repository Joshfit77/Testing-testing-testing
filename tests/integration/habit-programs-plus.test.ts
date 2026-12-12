import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * ENTITLEMENTS-2. Habit programs are Pro (docs/pro/PROGRAM_CATALOG.md "Access rules"; migration 064: "Enrolling needs
 * Pro", has_plan('pro')). They were added to the Pro catalog on 2026-11-13, after Plus stopped being sold, so a legacy
 * Plus plan (which keeps `full_program_library` for the programs it paid for) doesn't include them, like the library's
 * other Pro-tier programs. A Plus member must see the normal Pro lock and get the plan message, never a Start button
 * whose insert the database refuses with a "try again" error that can't succeed.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  unstable_rethrow: () => {},
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/train/habits",
  useSearchParams: () => new URLSearchParams(),
}));
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
delete process.env.DEMO_MODE;

const available = await stackAvailable();
const SLUG = "nutrition-foundations";

describe.skipIf(!available)("habit programs on a legacy Plus plan", () => {
  const svc = serviceClient();
  let plus: TestUser;
  let pro: TestUser;
  const html = async (el: Promise<ReactElement> | ReactElement) => renderToStaticMarkup(await el);
  const page = async () => (await import("@/app/(app)/train/habits/[slug]/page")).default({ params: Promise.resolve({ slug: SLUG }), searchParams: Promise.resolve({}) });

  beforeAll(async () => {
    [plus, pro] = await Promise.all([createTestUser("habit-plus"), createTestUser("habit-pro")]);
    await grantPlan(plus, "plus");
    await grantPlan(pro, "pro");
    const now = new Date().toISOString();
    await svc.from("profiles").update({ onboarding_completed_at: now, timezone: "UTC" }).in("id", [plus.id, pro.id]);
  });
  afterAll(async () => {
    await Promise.all([deleteTestUser(plus), deleteTestUser(pro)]);
  });

  it("the database refuses a Plus member's enrollment (the documented rule)", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const r = await plus.client.from("habit_program_enrollments").insert({ user_id: plus.id, program_slug: SLUG, started_on: today, goals: {} });
    expect(r.error?.code).toBe("42501");
  });

  it("a Plus member sees the Pro lock, not Start, and starting is refused with the plan message", async () => {
    current = plus.client;
    const preview = await html(page());
    expect(preview).toContain('data-testid="habit-locked"');
    expect(preview).toContain("Included with Pro All Access");
    expect(preview).not.toContain("Start program");
    const list = await html((await import("@/app/(app)/train/habits/page")).default());
    expect(list).toContain(">Pro</span>");

    const habits = await import("@/server/actions/habit-programs");
    expect(await habits.startHabitProgramAction(SLUG)).toEqual({ ok: false, error: "Structured programs are included with Pro." });
    expect((await svc.from("habit_program_enrollments").select("id").eq("user_id", plus.id)).data).toEqual([]);
  });

  it("control: a Pro member sees Start and the same call enrolls them", async () => {
    current = pro.client;
    const preview = await html(page());
    expect(preview).toContain("Start program");
    expect(preview).not.toContain('data-testid="habit-locked"');
    const habits = await import("@/server/actions/habit-programs");
    expect(await habits.startHabitProgramAction(SLUG)).toEqual({ ok: true });
  });
});
