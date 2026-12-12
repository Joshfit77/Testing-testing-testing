// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { previewLiveAiOn } from "@/lib/demo/preview-live-ai";

/**
 * The owner's private demo codespace (docs/demo-2026-12/OWNER_DEMO.md): Home greets the owner by name, a separate demo
 * administrator exists, and every AI reply stays simulated whatever Codespaces secrets exist. Made-up values only.
 */
const FAKE_KEY = "preview-FAKE-TEST-ONLY-not-a-key";
const FOUNDER = "0b8f2c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("the sample member's name", () => {
  it("is the owner's chosen name when it is a short plain name, and the fictional default otherwise", async () => {
    const { sampleMemberName, DEFAULT_SAMPLE_MEMBER_NAME } = await import("@/server/demo-seed");
    expect(DEFAULT_SAMPLE_MEMBER_NAME).toBe("Jordan Hayes");
    expect(sampleMemberName({ DEMO_MEMBER_NAME: "Josh" })).toBe("Josh");
    expect(sampleMemberName({ DEMO_MEMBER_NAME: "  Josh   Smith " })).toBe("Josh Smith");
    expect(sampleMemberName({})).toBe("Jordan Hayes");
    expect(sampleMemberName({ DEMO_MEMBER_NAME: "" })).toBe("Jordan Hayes");
    expect(sampleMemberName({ DEMO_MEMBER_NAME: "<script>alert(1)</script>" })).toBe("Jordan Hayes");
    expect(sampleMemberName({ DEMO_MEMBER_NAME: "x".repeat(41) })).toBe("Jordan Hayes");
  });

  it("is set to Josh by the owner's demo codespace, with the administrator and simulated-only AI", () => {
    const config = readFileSync(".devcontainer/devcontainer.json", "utf8");
    expect(config).toMatch(/"DEMO_MEMBER_NAME": "Josh"/);
    expect(config).toMatch(/"DEMO_ADMIN_ACCOUNT": "on"/);
    expect(config).toMatch(/"PREVIEW_AI_SIMULATED_ONLY": "1"/);
  });
});

describe("simulated-only AI in the owner's demo", () => {
  const ON = { DEMO_MODE: "true", PREVIEW_LIVE_AI: "founder", PREVIEW_ANTHROPIC_API_KEY: FAKE_KEY, PREVIEW_LIVE_AI_USER_ID: FOUNDER };
  it("the app never answers live while PREVIEW_AI_SIMULATED_ONLY=1, even with every live setting present", () => {
    expect(previewLiveAiOn(ON)).toBe(true);
    expect(previewLiveAiOn({ ...ON, PREVIEW_AI_SIMULATED_ONLY: "1" })).toBe(false);
  });

  it("the start-up leaves live AI off with a key secret present, and writes neither the key nor the switch", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "owner-demo-"));
    mkdirSync(path.join(dir, ".preview"));
    writeFileSync(path.join(dir, ".preview/memory.key"), "memory-FAKE-TEST-ONLY\n");
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      PATH: process.env.PATH ?? "",
      HOME: dir,
      CODESPACE_NAME: "owner",
      PREVIEW_AI_SIMULATED_ONLY: "1",
      PREVIEW_ANTHROPIC_API_KEY: FAKE_KEY,
      PREVIEW_PUBLIC_ORIGIN: "https://owner-3000.app.github.dev",
      ANON_KEY: "anon-FAKE",
      SERVICE_ROLE_KEY: "service-FAKE",
      // Nothing answers here: had the guard not stopped it, the tester-list write would fail instead of being skipped.
      API_URL: "http://127.0.0.1:9",
      DEMO_ACCOUNT_EMAIL: "sample@example.com",
      DEMO_ACCOUNT_PASSWORD: "Sample-FAKE-1",
      DEMO_ADMIN_EMAIL: "admin@example.com",
      DEMO_ADMIN_PASSWORD: "Admin-FAKE-1",
      PREVIEW_VERSION: "abc1234, 12 Dec 2026 12:00 UTC",
    };
    execFileSync("bash", ["-c", `. "${path.resolve("scripts/preview/lib.sh")}"; preview_live_ai; write_app_env`], { cwd: dir, env, stdio: "ignore" });
    const read = (f: string) => readFileSync(path.join(dir, f), "utf8");
    expect(read(".preview/live-ai")).toContain("PREVIEW_AI_SIMULATED_ONLY");
    const appEnv = read(".preview/app.env");
    expect(appEnv).toMatch(/^PREVIEW_LIVE_AI=$/m);
    expect(appEnv).not.toContain(FAKE_KEY);
    // The demo administrator's sign-in reaches the app (for /demo/enter-admin), as the sample member's does.
    expect(appEnv).toMatch(/^DEMO_ADMIN_EMAIL=admin@example.com$/m);
    expect(appEnv).toMatch(/^DEMO_ADMIN_PASSWORD=Admin-FAKE-1$/m);
  });
});

// /demo/enter-admin: the route, with the session client and the database stood in for.
const auth = { getUser: vi.fn(), signOut: vi.fn(), signInWithPassword: vi.fn() };
const profileRole = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({ auth }),
  getServiceSupabase: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profileRole() }) }) }) }) }),
}));
vi.mock("@/server/log", () => ({ logError: vi.fn() }));

describe("/demo/enter-admin", () => {
  const saved = { ...process.env };
  const request = () => ({ nextUrl: new URL("https://owner-3000.app.github.dev/demo/enter-admin") }) as never;
  const adminUser = { id: "a", email: "admin@example.com", app_metadata: { demo: true } };
  beforeEach(() => {
    vi.resetAllMocks();
    Object.assign(process.env, { DEMO_MODE: "true", DEMO_ADMIN_EMAIL: "admin@example.com", DEMO_ADMIN_PASSWORD: "Admin-FAKE-1" });
    auth.getUser.mockResolvedValue({ data: { user: null } });
    auth.signInWithPassword.mockResolvedValue({ data: { user: adminUser }, error: null });
    profileRole.mockReturnValue({ role: "admin" });
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it("doesn't exist outside demo mode or without a seeded demo administrator", async () => {
    const { GET } = await import("@/app/demo/enter-admin/route");
    process.env.DEMO_MODE = "false";
    expect((await GET(request())).status).toBe(404);
    process.env.DEMO_MODE = "true";
    delete process.env.DEMO_ADMIN_PASSWORD;
    expect((await GET(request())).status).toBe(404);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("is refused in demo mode on production or real money", async () => {
    const { GET } = await import("@/app/demo/enter-admin/route");
    process.env.VERCEL_ENV = "production";
    expect((await GET(request())).status).toBe(404);
  });

  it("signs out the sample member, signs in the demo administrator and stops at the authenticator check", async () => {
    const { GET } = await import("@/app/demo/enter-admin/route");
    auth.getUser.mockResolvedValue({ data: { user: { id: "s", email: "sample@example.com", app_metadata: { demo: true } } } });
    const r = await GET(request());
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "admin@example.com", password: "Admin-FAKE-1" });
    expect(r.status).toBe(303);
    expect(new URL(r.headers.get("location")!).pathname).toBe("/admin/mfa");
  });

  it("refuses an account that isn't a demo account with the admin role", async () => {
    const { GET } = await import("@/app/demo/enter-admin/route");
    profileRole.mockReturnValue({ role: "user" });
    let r = await GET(request());
    expect(new URL(r.headers.get("location")!).pathname).toBe("/login");
    expect(auth.signOut).toHaveBeenCalled();
    profileRole.mockReturnValue({ role: "admin" });
    auth.signInWithPassword.mockResolvedValue({ data: { user: { ...adminUser, app_metadata: {} } }, error: null });
    r = await GET(request());
    expect(new URL(r.headers.get("location")!).pathname).toBe("/login");
  });
});
