// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

/** DD-S18: the unused /api/v1 routes are off unless PUBLIC_API_V1=on, and the one write route caps its body. */
describe("/api/v1 switch", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("answers 404 on every route while the switch is off (the default), before reading any credentials", async () => {
    vi.stubEnv("PUBLIC_API_V1", "");
    const req = (path: string, init?: RequestInit) => new NextRequest(`http://localhost/api/v1/${path}`, init as never);
    const me = await import("@/app/api/v1/me/route");
    const programs = await import("@/app/api/v1/programs/route");
    const workouts = await import("@/app/api/v1/workouts/route");
    for (const res of [await me.GET(req("me")), await programs.GET(req("programs")), await workouts.GET(req("workouts")), await workouts.POST(req("workouts", { method: "POST", body: "{}" }))]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: "not_found" });
    }
  });

  it("is on only for the exact value 'on'", async () => {
    const { apiV1Enabled } = await import("@/server/api-response");
    for (const [value, on] of [["on", true], [" ON ", true], ["true", false], ["1", false], ["", false]] as const) {
      vi.stubEnv("PUBLIC_API_V1", value);
      expect(apiV1Enabled(), value).toBe(on);
    }
  });

  it("caps the JSON body by what arrives, not by what the header claims", async () => {
    const { readJsonCapped } = await import("@/server/api-response");
    const ok = await readJsonCapped(new Request("http://x", { method: "POST", body: JSON.stringify({ a: 1 }) }), 100);
    expect(ok).toEqual({ ok: true, body: { a: 1 } });
    const big = await readJsonCapped(new Request("http://x", { method: "POST", body: JSON.stringify({ a: "x".repeat(500) }) }), 100);
    expect(big).toEqual({ ok: false, status: 413 });
    const declared = await readJsonCapped(new Request("http://x", { method: "POST", body: "{}", headers: { "content-length": "999999" } }), 100);
    expect(declared).toEqual({ ok: false, status: 413 });
    const bad = await readJsonCapped(new Request("http://x", { method: "POST", body: "not json" }), 100);
    expect(bad).toEqual({ ok: false, status: 400 });
  });
});
