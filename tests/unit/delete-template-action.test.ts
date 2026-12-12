import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Deleting a workout template from My workouts (TRAINING-7): the action reports what happened, so the ActionButton
 * shows an error (and does not refresh as if it worked) when the delete fails.
 */
const state = { deleteError: null as Error | null };

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth", () => ({ requireUser: vi.fn(async () => ({ id: "user-1" })), getUserPlan: vi.fn(async () => "free") }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: vi.fn(async () => ({})) }));
vi.mock("@/server/services/templates", async () => {
  class TemplateError extends Error {
    constructor(
      message: string,
      readonly code: "not_found" | "invalid" | "db" = "db",
    ) {
      super(message);
    }
  }
  return {
    TemplateError,
    createTemplate: vi.fn(),
    updateTemplate: vi.fn(),
    deleteTemplate: vi.fn(async () => {
      if (state.deleteError) throw state.deleteError;
    }),
  };
});

const ID = "33333333-3333-4333-8333-333333333333";
const form = (id: string) => {
  const fd = new FormData();
  fd.set("id", id);
  return fd;
};

describe("deleteTemplateAction", () => {
  beforeEach(() => {
    state.deleteError = null;
    vi.clearAllMocks();
  });

  it("reports a failed delete instead of looking like it worked", async () => {
    const { deleteTemplateAction } = await import("@/server/actions/templates");
    state.deleteError = new Error("network down");
    const res = await deleteTemplateAction(form(ID));
    expect(res).toMatchObject({ ok: false });
    expect((res as { message?: string } | undefined)?.message).toBe("We couldn't delete your workout template. Please try again.");
  });

  it("reports success and refreshes My workouts when the template is deleted", async () => {
    const { deleteTemplateAction } = await import("@/server/actions/templates");
    const { revalidatePath } = await import("next/cache");
    const res = await deleteTemplateAction(form(ID));
    expect(res).toMatchObject({ ok: true });
    expect(revalidatePath).toHaveBeenCalledWith("/train/templates");
  });

  it("treats a template that is already gone as deleted", async () => {
    const { deleteTemplateAction } = await import("@/server/actions/templates");
    const { TemplateError } = await import("@/server/services/templates");
    state.deleteError = new TemplateError("Template not found", "not_found");
    expect(await deleteTemplateAction(form(ID))).toMatchObject({ ok: true });
  });

  it("refuses an id that is not a template id", async () => {
    const { deleteTemplateAction } = await import("@/server/actions/templates");
    expect(await deleteTemplateAction(form("nope"))).toMatchObject({ ok: false });
  });
});
