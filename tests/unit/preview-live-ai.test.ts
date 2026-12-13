// @vitest-environment node
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PREVIEW_AI_BUDGET_USD, previewAnswersLive, previewLiveAccount, previewLiveAiKey, previewLiveAiOn } from "@/lib/demo/preview-live-ai";

/**
 * Live AI in the private preview, for the founder's own account only (src/lib/demo/preview-live-ai.ts,
 * docs/phase-5/FOUNDER-TEST-GUIDE.md). Nothing here calls a provider: the key used is a made-up string that says what it
 * is and has the shape of no real key.
 */
const FAKE_KEY = "preview-FAKE-TEST-ONLY-not-a-key";
const FOUNDER = "0b8f2c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER = "11111111-2222-4333-8444-555555555555";
const ON = { DEMO_MODE: "true", PREVIEW_LIVE_AI: "founder", PREVIEW_ANTHROPIC_API_KEY: FAKE_KEY, PREVIEW_LIVE_AI_USER_ID: FOUNDER };

describe("when live AI is switched on in the preview", () => {
  it("needs the demo, the exact switch, a key and the founder's account id; anything missing means off", () => {
    expect(previewLiveAiOn(ON)).toBe(true);
    expect(previewLiveAiOn({ ...ON, DEMO_MODE: undefined })).toBe(false);
    expect(previewLiveAiOn({ ...ON, PREVIEW_LIVE_AI: "true" })).toBe(false);
    expect(previewLiveAiOn({ ...ON, PREVIEW_LIVE_AI: "" })).toBe(false);
    expect(previewLiveAiOn({ ...ON, PREVIEW_ANTHROPIC_API_KEY: undefined })).toBe(false);
    // A secret saved as spaces or a line break is no key.
    expect(previewLiveAiOn({ ...ON, PREVIEW_ANTHROPIC_API_KEY: " \n\t" })).toBe(false);
    expect(previewLiveAiOn({ ...ON, PREVIEW_LIVE_AI_USER_ID: "" })).toBe(false);
    expect(previewLiveAiOn({ ...ON, PREVIEW_LIVE_AI_USER_ID: "sample-member" })).toBe(false);
  });

  it("is never on where real members or real money are (the demo itself is refused there)", () => {
    expect(previewLiveAiOn({ ...ON, VERCEL_ENV: "production" })).toBe(false);
    expect(previewLiveAiOn({ ...ON, STRIPE_LIVE_APPROVED: "true" })).toBe(false);
    expect(previewLiveAiKey({ ...ON, VERCEL_ENV: "production" })).toBe("");
  });

  it("gives the key (as pasted, without surrounding spaces) and the account only while it is on", () => {
    expect(previewLiveAiKey({ ...ON, PREVIEW_ANTHROPIC_API_KEY: `  ${FAKE_KEY}\n` })).toBe(FAKE_KEY);
    expect(previewLiveAiKey({ ...ON, PREVIEW_LIVE_AI: "" })).toBe("");
    expect(previewLiveAccount(ON)).toBe(FOUNDER);
    expect(previewLiveAccount({ ...ON, PREVIEW_ANTHROPIC_API_KEY: "" })).toBeNull();
  });

  it("answers live only for the founder's account, and only while it is on the tester list", () => {
    expect(previewAnswersLive({ account: FOUNDER, userId: FOUNDER, tester: true })).toBe(true);
    expect(previewAnswersLive({ account: FOUNDER, userId: FOUNDER.toUpperCase(), tester: true })).toBe(true);
    expect(previewAnswersLive({ account: FOUNDER, userId: OTHER, tester: true })).toBe(false);
    expect(previewAnswersLive({ account: FOUNDER, userId: FOUNDER, tester: false })).toBe(false);
    // The list couldn't be read: not knowing means simulated.
    expect(previewAnswersLive({ account: FOUNDER, userId: FOUNDER, tester: null })).toBe(false);
    expect(previewAnswersLive({ account: null, userId: FOUNDER, tester: true })).toBe(false);
  });
});

describe("what answers each account in the preview (answerSourceFor)", () => {
  const rpc = vi.fn();
  // The signed-in account's own session: founder_ai_test_status (ready unless a test says otherwise).
  const own = vi.fn();
  const saved = { ...process.env };
  beforeEach(() => {
    vi.resetModules();
    rpc.mockReset();
    own.mockReset();
    own.mockResolvedValue({ data: [{ eligible: true, reason: "ready" }], error: null });
    vi.doMock("@/lib/supabase/server", () => ({
      getServiceSupabase: () => ({ rpc: (...a: unknown[]) => rpc(...a) }),
      getServerSupabase: async () => ({ rpc: (...a: unknown[]) => own(...a) }),
    }));
    vi.doMock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
    vi.doMock("@/server/flags", () => ({ isFlagOn: async () => false }));
    for (const k of ["VERCEL_ENV", "STRIPE_LIVE_APPROVED", "ANTHROPIC_BASE_URL", "AI_LIVE_GATE"]) delete process.env[k];
    Object.assign(process.env, ON, { SUPABASE_SERVICE_ROLE_KEY: "service-role-FAKE-TEST-ONLY", FOUNDER_AI_TEST_MAX_USD: "2" });
    delete process.env.PREVIEW_AI_SIMULATED_ONLY;
  });
  afterEach(() => {
    process.env = { ...saved };
    vi.doUnmock("@/lib/supabase/server");
    vi.doUnmock("@/server/log");
    vi.doUnmock("@/server/flags");
  });
  const load = () => import("@/server/services/ai-live-testers");

  it("the founder's account on the tester list: the real provider", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    expect(await (await load()).answerSourceFor(FOUNDER)).toBe("live");
    expect(rpc).toHaveBeenCalledWith("is_ai_live_tester", { p_user_id: FOUNDER });
  });

  it("on the tester list, but founder testing isn't ready for the signed-in account: simulated, never 'live'", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const mod = await load();
    // The preview's sample member is a demo account; an approval may be missing; the second step may not be done.
    for (const reason of ["demo_account", "not_admin", "not_tester", "signed_out"]) {
      own.mockResolvedValueOnce({ data: [{ eligible: false, reason }], error: null });
      expect(await mod.answerSourceFor(FOUNDER), reason).toBe("simulated");
    }
    own.mockResolvedValueOnce({ data: [{ eligible: true, reason: "not_approved" }], error: null });
    expect(await mod.answerSourceFor(FOUNDER)).toBe("simulated");
    own.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await mod.answerSourceFor(FOUNDER)).toBe("simulated");
    own.mockRejectedValueOnce(new Error("network"));
    expect(await mod.answerSourceFor(FOUNDER)).toBe("simulated");
    expect(own).toHaveBeenCalledWith("founder_ai_test_status");
  });

  it("no founder testing ceiling, or the preview held to simulated answers: simulated, without reading the list", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    delete process.env.FOUNDER_AI_TEST_MAX_USD;
    expect(await (await load()).answerSourceFor(FOUNDER)).toBe("simulated");
    process.env.FOUNDER_AI_TEST_MAX_USD = "0";
    expect(await (await load()).answerSourceFor(FOUNDER)).toBe("simulated");
    process.env.FOUNDER_AI_TEST_MAX_USD = "2";
    process.env.PREVIEW_AI_SIMULATED_ONLY = "1";
    expect(await (await load()).answerSourceFor(FOUNDER)).toBe("simulated");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("every other account: simulated, without even reading the list", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    expect(await (await load()).answerSourceFor(OTHER)).toBe("simulated");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("the founder's account off the list, or a list that can't be read: simulated, never an error", async () => {
    rpc.mockResolvedValueOnce({ data: false, error: null });
    const mod = await load();
    expect(await mod.answerSourceFor(FOUNDER)).toBe("simulated");
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await mod.answerSourceFor(FOUNDER)).toBe("simulated");
    rpc.mockRejectedValueOnce(new Error("network"));
    expect(await mod.answerSourceFor(FOUNDER)).toBe("simulated");
  });

  it("no key added (the secret missing or empty): simulated for everyone", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    process.env.PREVIEW_ANTHROPIC_API_KEY = "";
    expect(await (await load()).answerSourceFor(FOUNDER)).toBe("simulated");
    delete process.env.PREVIEW_ANTHROPIC_API_KEY;
    expect(await (await load()).answerSourceFor(FOUNDER)).toBe("simulated");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a local test stand-in is recorded as a stand-in, never as live", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
    expect(await (await load()).answerSourceFor(FOUNDER)).toBe("stand_in");
  });

  it("outside the demo nothing changes: the preview's switch is ignored", async () => {
    delete process.env.DEMO_MODE;
    const mod = await load();
    expect(await mod.answerSourceFor(OTHER)).toBe(mod.currentAnswerSource());
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("the client each account's requests go to (answererFor)", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    vi.resetModules();
    vi.doMock("@/server/services/ai-live-testers", () => ({ currentAnswerSource: () => "live", liveAiAllowed: async () => true }));
    for (const k of ["VERCEL_ENV", "STRIPE_LIVE_APPROVED", "ANTHROPIC_BASE_URL"]) delete process.env[k];
    Object.assign(process.env, ON);
  });
  afterEach(() => {
    process.env = { ...saved };
    vi.doUnmock("@/server/services/ai-live-testers");
  });

  it("the founder pathway uses the preview's own key and the provider's address; anything else the in-process script", async () => {
    const { answererFor } = await import("@/server/services/ai-coach");
    const live = await answererFor(FOUNDER, { kind: "founder" });
    expect(live.source).toBe("live");
    expect(live.client.apiKey).toBe(FAKE_KEY);
    expect(live.client.baseURL).toBe("https://api.anthropic.com");
    for (const kind of ["simulated", "refused", "none"] as const) {
      const sim = await answererFor(OTHER, { kind });
      expect(sim.source).toBe("simulated");
      expect(sim.client.apiKey).toBe("demo-simulated");
      expect(sim.client.baseURL).toBe("https://demo.invalid");
    }
  });

  it("if the key has gone by the time a request is sent, it is simulated, and recorded as simulated", async () => {
    const { answererFor } = await import("@/server/services/ai-coach");
    process.env.PREVIEW_ANTHROPIC_API_KEY = "";
    const r = await answererFor(FOUNDER, { kind: "founder" });
    expect(r.source).toBe("simulated");
    expect(r.client.apiKey).toBe("demo-simulated");
  });
});

/** The preview's start-up (scripts/preview/lib.sh), run for real in a scratch folder with made-up values. */
describe("the preview's start-up", () => {
  const LIB = path.resolve("scripts/preview/lib.sh");
  const run = (script: string, env: Record<string, string> = {}) => {
    const dir = mkdtempSync(path.join(tmpdir(), "preview-live-ai-"));
    mkdirSync(path.join(dir, ".preview"));
    writeFileSync(path.join(dir, ".preview/memory.key"), "memory-FAKE-TEST-ONLY\n");
    const base: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: process.env.PATH ?? "", HOME: dir, PREVIEW_PUBLIC_ORIGIN: "https://owner-3000.app.github.dev", ANON_KEY: "anon-FAKE", SERVICE_ROLE_KEY: "service-FAKE", API_URL: "http://127.0.0.1:9", DEMO_ACCOUNT_EMAIL: "sample@example.com", DEMO_ACCOUNT_PASSWORD: "Sample-FAKE-1", PREVIEW_VERSION: "abc1234, 9 Dec 2026 12:00 UTC" };
    const out = execFileSync("bash", ["-c", `. "${LIB}"; ${script}`], { cwd: dir, env: { ...base, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const read = (f: string) => {
      try {
        return readFileSync(path.join(dir, f), "utf8");
      } catch {
        return "";
      }
    };
    return { dir, out, read };
  };

  it("uses the same spending limits as the app's description of them", () => {
    const lib = readFileSync("scripts/preview/lib.sh", "utf8");
    expect(lib).toContain(`PREVIEW_AI_DAILY_USD=${PREVIEW_AI_BUDGET_USD.daily}\n`);
    expect(lib).toContain(`PREVIEW_AI_MONTHLY_USD=${PREVIEW_AI_BUDGET_USD.monthly}\n`);
    expect(lib).toContain(`PREVIEW_AI_MEMBER_USD=${PREVIEW_AI_BUDGET_USD.member}\n`);
    expect(lib).toContain(`PREVIEW_AI_CONCURRENT=${PREVIEW_AI_BUDGET_USD.concurrent}\n`);
  });

  it("without the secret: simulated, the limits written, the switch empty, and no key anywhere", () => {
    const { read, out } = run("preview_live_ai; write_app_env", { CODESPACE_NAME: "owner" });
    expect(read(".preview/live-ai")).toContain("no PREVIEW_ANTHROPIC_API_KEY Codespaces secret");
    const env = read(".preview/app.env");
    expect(env).toMatch(/^AI_GLOBAL_BUDGET_MODE=fixed$/m);
    expect(env).toMatch(/^AI_GLOBAL_DAILY_BUDGET_USD=3$/m);
    expect(env).toMatch(/^AI_GLOBAL_MONTHLY_BUDGET_USD=10$/m);
    expect(env).toMatch(/^AI_MEMBER_MONTHLY_BUDGET_USD=10$/m);
    expect(env).toMatch(/^AI_MAX_CONCURRENT=2$/m);
    // Passage planning is the preview's default (Stage N); the app's own default stays off.
    expect(env).toMatch(/^BIBLICAL_AI_PASSAGE_PLANNER=on$/m);
    expect(env).toMatch(/^PREVIEW_LIVE_AI=$/m);
    expect(env).toMatch(/^PREVIEW_LIVE_AI_USER_ID=$/m);
    expect(env).toMatch(/^ANTHROPIC_API_KEY=$/m);
    expect(out).toBe("");
  });

  it("outside a codespace: simulated, whatever key is around", () => {
    const { read } = run("preview_live_ai; write_app_env", { PREVIEW_ANTHROPIC_API_KEY: FAKE_KEY });
    expect(read(".preview/live-ai")).toContain("not running in a codespace");
    expect(read(".preview/app.env")).toMatch(/^PREVIEW_LIVE_AI=$/m);
    expect(read(".preview/app.env")).not.toContain(FAKE_KEY);
  });

  it("with the secret but no sample member to read: simulated, the preview still starts, the key is never written or printed", () => {
    const { read, out } = run("preview_live_ai; write_app_env", { CODESPACE_NAME: "owner", PREVIEW_ANTHROPIC_API_KEY: FAKE_KEY });
    expect(read(".preview/live-ai")).toContain("the sample member's account could not be read");
    expect(read(".preview/live-ai-account")).toBe("");
    for (const f of [".preview/app.env", ".preview/live-ai", ".preview/live-ai-account"]) expect(read(f)).not.toContain(FAKE_KEY);
    expect(out).not.toContain(FAKE_KEY);
    expect(read(".preview/app.env")).toMatch(/^PREVIEW_LIVE_AI=$/m);
  });

  it("once the founder's account is on the tester list, the app is told which account, and still not the key", () => {
    const { read } = run(`printf '%s\\n' ${FOUNDER} > .preview/live-ai-account; write_app_env`, { CODESPACE_NAME: "owner", PREVIEW_ANTHROPIC_API_KEY: FAKE_KEY });
    const env = read(".preview/app.env");
    expect(env).toMatch(/^PREVIEW_LIVE_AI=founder$/m);
    expect(env).toMatch(new RegExp(`^PREVIEW_LIVE_AI_USER_ID=${FOUNDER}$`, "m"));
    expect(env).not.toContain(FAKE_KEY);
  });

  it("founder live testing's ceiling: $0.00 (off) unless PREVIEW_FOUNDER_AI_MAX_USD is a dollar amount from 0 to 25", () => {
    const ceiling = (value?: string) => {
      const { read } = run("write_app_env", value === undefined ? {} : { PREVIEW_FOUNDER_AI_MAX_USD: value });
      return /^FOUNDER_AI_TEST_MAX_USD=(.*)$/m.exec(read(".preview/app.env"))?.[1];
    };
    expect(ceiling()).toBe("0");
    expect(ceiling("")).toBe("0");
    expect(ceiling("2")).toBe("2");
    expect(ceiling("2.50")).toBe("2.50");
    expect(ceiling("25")).toBe("25");
    for (const bad of ["26", "100", "-1", "2.555", "two", "1e3", "$2", " 2", "2;touch x", "2\nANTHROPIC_API_KEY=x", "25.01"]) expect(ceiling(bad), bad).toBe("0");
  });

  it("builds the app without the key in its environment", () => {
    const bin = mkdtempSync(path.join(tmpdir(), "preview-live-ai-bin-"));
    // A stand-in for npm that only notes whether the key was in its environment.
    writeFileSync(path.join(bin, "npm"), '#!/usr/bin/env bash\necho "key: ${PREVIEW_ANTHROPIC_API_KEY:-absent}" > .preview/build-saw\n');
    chmodSync(path.join(bin, "npm"), 0o755);
    const { read } = run("write_app_env; build_app", { CODESPACE_NAME: "owner", PREVIEW_ANTHROPIC_API_KEY: FAKE_KEY, PATH: `${bin}:${process.env.PATH ?? ""}` });
    expect(read(".preview/build-saw")).toBe("key: absent\n");
  });
});
