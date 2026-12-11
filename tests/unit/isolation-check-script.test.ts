// @vitest-environment node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** E-03c: the two-account isolation script refuses unsafe set-ups before it sends anything. */
const root = path.resolve(__dirname, "../..");
const run = (env: Record<string, string>) =>
  spawnSync("npx", ["tsx", "--conditions=react-server", "scripts/ops/isolation-check.ts"], {
    cwd: root,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env } as unknown as NodeJS.ProcessEnv,
    encoding: "utf8",
    timeout: 60_000,
  });
const fakeJwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;
const accounts = { ISO_A_EMAIL: "a@example.test", ISO_A_PASSWORD: "x", ISO_B_EMAIL: "b@example.test", ISO_B_PASSWORD: "y" };

describe("scripts/ops/isolation-check.ts", () => {
  it("needs its settings", () => {
    const r = run({});
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("ISO_SUPABASE_URL is not set");
  });
  it("refuses plain http except for localhost", () => {
    const r = run({ ISO_SUPABASE_URL: "http://staging.example.org", ISO_ANON_KEY: fakeJwt({ role: "anon" }), ...accounts });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("non-https");
  });
  it("refuses a service-role key: the check must run with members' own rights", () => {
    const r = run({ ISO_SUPABASE_URL: "https://staging.example.org", ISO_ANON_KEY: fakeJwt({ role: "service_role", iss: "supabase" }), ...accounts });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("service-role key");
  });
}, 120_000);
