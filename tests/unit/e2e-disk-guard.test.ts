import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The browser suite refuses to start on a nearly full disk (11 December 2026: a full disk lost logs and work in
// progress). The check runs before the server starts, so this test never starts a server.
describe("scripts/e2e-mocked.sh disk guard", () => {
  const script = readFileSync("scripts/e2e-mocked.sh", "utf8");

  it("checks free space before starting the server", () => {
    const guard = script.indexOf("E2E_MIN_FREE_MB");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(script.indexOf("npx next start"));
    expect(script).toMatch(/MIN_FREE=\$\{E2E_MIN_FREE_MB:-500\}/);
  });

  it("refuses to run when there is less free space than required", () => {
    const run = spawnSync("bash", ["scripts/e2e-mocked.sh"], {
      env: { ...process.env, E2E_MIN_FREE_MB: "999999999", E2E_PORT: "3998" },
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(run.status).toBe(1);
    expect(run.stdout).toMatch(/the browser suite needs at least 999999999 MB/);
  });
});
