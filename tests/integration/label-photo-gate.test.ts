import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, setFeatureFlag, stackAvailable, type TestUser } from "./helpers";

/**
 * The label-photo route reads and decodes an upload of up to 5 MB before the AI is asked anything. While the AI is
 * switched off, or live AI is not open to the member, that work must not happen: the route refuses first, with the
 * same answer the AI request itself would give (503 `disabled`, 403 `not_open`), before a byte of the upload is
 * parsed. The probe is a file with a PNG signature and nothing decodable after it: a route that decodes it answers
 * 415 `invalid_image`.
 */
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
// Nothing may reach a real AI provider from this test: a request that got that far fails on this closed port.
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
const available = await stackAvailable();
const UNDECODABLE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe.skipIf(!available)("label photos: the AI switch and the live-AI rule are checked before the upload is read", () => {
  const svc = serviceClient();
  let pro: TestUser;
  let tester: TestUser;
  const restore: (() => Promise<void>)[] = [];
  const token = async (u: TestUser) => (await u.client.auth.getSession()).data.session!.access_token;
  const upload = async (u: TestUser) => {
    const { POST } = await import("@/app/api/ai/label-photo/route");
    const form = new FormData();
    form.append("photo", new Blob([UNDECODABLE_PNG], { type: "image/png" }), "label.png");
    const built = new Request("http://localhost:3000/api/ai/label-photo", { method: "POST", body: form });
    const body = await built.arrayBuffer();
    const res = await POST(new NextRequest(built.url, { method: "POST", headers: { authorization: `Bearer ${await token(u)}`, "content-type": built.headers.get("content-type")!, "content-length": String(body.byteLength) }, body }));
    return { status: res.status, body: (await res.json()) as { error: string; message: string } };
  };

  beforeAll(async () => {
    restore.push(await setFeatureFlag("ai_coach_public", false));
    [pro, tester] = await Promise.all([createTestUser("label-gate-pro"), createTestUser("label-gate-tester")]);
    await Promise.all([grantPlan(pro, "pro"), grantPlan(tester, "pro")]);
    const now = new Date().toISOString();
    await svc.from("profiles").update({ ai_data_consent_at: now, food_photo_consent_at: now }).in("id", [pro.id, tester.id]);
    expect((await svc.from("ai_live_testers").insert({ user_id: tester.id, note: "Integration: label photo gate control" })).error).toBeNull();
    // The live-AI rule applies here as it does with the real provider.
    vi.stubEnv("AI_LIVE_GATE", "enforce");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await svc.from("ai_live_testers").delete().eq("user_id", tester.id);
    await Promise.all([deleteTestUser(pro), deleteTestUser(tester)]);
    for (const r of restore.reverse()) await r();
  });

  it("live AI not open to a Pro member: 403 not_open, and the upload is never decoded", async () => {
    const r = await upload(pro);
    expect(r.status).toBe(403);
    expect(r.body.error).toBe("not_open");
  });

  it("the AI switched off: 503 disabled for everyone, tester included, and the upload is never decoded", async () => {
    const back = await setFeatureFlag("ai_coach", false);
    try {
      for (const u of [pro, tester]) {
        const r = await upload(u);
        expect(r.status).toBe(503);
        expect(r.body.error).toBe("disabled");
      }
    } finally {
      await back();
    }
  });

  it("a tester on the live AI list is refused like any member: founder live testing covers the coach and Biblical AI only", async () => {
    const r = await upload(tester);
    expect(r.status).toBe(403);
    expect(r.body.error).toBe("not_open");
  });

  it("control: with live AI open to members, a Pro member gets past both checks to the decoding step (415 for the undecodable probe)", async () => {
    const back = await setFeatureFlag("ai_coach_public", true);
    try {
      const r = await upload(pro);
      expect(r.status).toBe(415);
      expect(r.body.error).toBe("invalid_image");
    } finally {
      await back();
    }
  });
});
