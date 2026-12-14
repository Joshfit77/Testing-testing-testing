// @vitest-environment node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isLoopbackHost, remoteRefusal, typedHostConfirms } from "../../scripts/ops/remote-guard";

/**
 * scripts/ops/encrypt-memories.ts reads and rewrites members' coaching memories with the service-role key, and its
 * --decrypt mode writes them back as plain text. It runs against this computer only, unless the operator passes the
 * remote flag AND names the exact host (the backup scripts' rule), and --decrypt needs the host name typed. Every
 * refusal happens before any connection: the addresses below never answer (a reserved .invalid name, a closed port).
 */
const root = path.resolve(__dirname, "../..");
const KEY = Buffer.alloc(32, 7).toString("base64");
const run = (args: string[], env: Record<string, string>, input = "") =>
  spawnSync(path.join(root, "node_modules/.bin/tsx"), ["scripts/ops/encrypt-memories.ts", ...args], {
    cwd: root,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", SUPABASE_SERVICE_ROLE_KEY: "not-a-real-key", MEMORY_ENCRYPTION_KEY: KEY, ...env } as unknown as NodeJS.ProcessEnv,
    input,
    encoding: "utf8",
    timeout: 60_000,
  });

describe("remote-guard", () => {
  it("treats only this computer as local", () => {
    for (const h of ["localhost", "127.0.0.1", "127.1.2.3", "::1", "[::1]"]) expect(isLoopbackHost(h)).toBe(true);
    for (const h of ["abc.supabase.co", "127.0.0.1.example.com", "10.0.0.5", "db.internal", ""]) expect(isLoopbackHost(h)).toBe(false);
  });

  it("allows a local database without any flag", () => {
    expect(remoteRefusal("database", "http://127.0.0.1:54321", [], {})).toBeNull();
    expect(remoteRefusal("database", "http://localhost:54321", [], {})).toBeNull();
  });

  it("refuses a remote host unless the flag AND the exact host are both given", () => {
    const url = "https://abcd.supabase.co";
    expect(remoteRefusal("database", url, [], {})).toMatch(/refusing: .*hosted Supabase project/);
    expect(remoteRefusal("database", url, ["--i-understand-this-is-remote"], {})).toMatch(/^refusing/);
    expect(remoteRefusal("database", url, [], { NGF_CONFIRM_REMOTE_HOST: "abcd.supabase.co" })).toMatch(/^refusing/);
    expect(remoteRefusal("database", url, ["--i-understand-this-is-remote"], { NGF_CONFIRM_REMOTE_HOST: "supabase.co" })).toMatch(/^refusing/);
    expect(remoteRefusal("database", url, ["--i-understand-this-is-remote"], { NGF_CONFIRM_REMOTE_HOST: "*.supabase.co" })).toMatch(/^refusing/);
    expect(remoteRefusal("database", url, ["--i-understand-this-is-remote"], { NGF_CONFIRM_REMOTE_HOST: "abcd.supabase.co" })).toBeNull();
    expect(remoteRefusal("database", url, ["--i-understand-this-is-remote"], { NGF_CONFIRM_REMOTE_HOST: "other.example abcd.supabase.co" })).toBeNull();
  });

  it("refuses an address it can't read", () => {
    expect(remoteRefusal("database", "not a url", ["--i-understand-this-is-remote"], { NGF_CONFIRM_REMOTE_HOST: "not a url" })).toMatch(/^refusing/);
  });

  it("accepts only the exact host as a typed confirmation", () => {
    expect(typedHostConfirms("abcd.supabase.co", "abcd.supabase.co")).toBe(true);
    expect(typedHostConfirms("  abcd.supabase.co\n", "abcd.supabase.co")).toBe(true);
    for (const a of ["", "y", "yes", "abcd", "ABCD.SUPABASE.CO", null, undefined]) expect(typedHostConfirms(a, "abcd.supabase.co")).toBe(false);
  });
});

describe("scripts/ops/encrypt-memories.ts", () => {
  it("refuses a remote database without the flag and the confirmed host, before connecting", () => {
    const r = run(["--dry-run"], { SUPABASE_URL: "https://ngf-memories-test.invalid" });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("refusing: the database (ngf-memories-test.invalid)");
    expect(r.stderr).not.toContain(KEY);
  });

  it("refuses a remote database with only one of the two confirmations", () => {
    expect(run(["--dry-run", "--i-understand-this-is-remote"], { SUPABASE_URL: "https://ngf-memories-test.invalid" }).status).toBe(2);
    expect(run(["--dry-run"], { SUPABASE_URL: "https://ngf-memories-test.invalid", NGF_CONFIRM_REMOTE_HOST: "ngf-memories-test.invalid" }).status).toBe(2);
  });

  it("refuses --decrypt unless the host name is typed, before anything is read", () => {
    const none = run(["--decrypt"], { SUPABASE_URL: "http://127.0.0.1:9" });
    expect(none.status).toBe(2);
    expect(none.stderr).toContain("--decrypt needs the host name (127.0.0.1) typed exactly");
    const wrong = run(["--decrypt"], { SUPABASE_URL: "http://127.0.0.1:9" }, "yes\n");
    expect(wrong.status).toBe(2);
    expect(wrong.stderr).toContain("Nothing was read or written");
  });

  it("goes past the guard when the host name is typed (and then fails only because nothing is listening)", () => {
    const r = run(["--decrypt", "--dry-run"], { SUPABASE_URL: "http://127.0.0.1:9" }, "127.0.0.1\n");
    expect(r.stderr).not.toContain("refusing");
    expect(r.status).not.toBe(0);
  });
}, 120_000);
