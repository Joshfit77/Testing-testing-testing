// @vitest-environment node
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startMockMessagesApi, type MockApi } from "../../scripts/ai-eval/mock-api";

/**
 * Phase 5, Stage B: the live cache check crashed on the first refused request (every coach request was refused for
 * having too many strict tools) and left its run in the spending ledger marked "running", counted at its whole cap.
 * Here the same script runs in its live mode against a local stand-in (a dummy key and a local address: nothing leaves
 * the machine, and the ledger it writes is a scratch folder's own), with every request refused.
 */
const ROOT = path.resolve(__dirname, "../..");
const TSX = path.join(ROOT, "node_modules/.bin/tsx");

// Stage P: Stage B is closed, and the ledger refuses any run of it (scripts/eval/phase5-ledger.ts, capProblem).
function run(cwd: string, apiUrl: string): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      TSX,
      ["--conditions=react-server", "--tsconfig", path.join(ROOT, "tsconfig.json"), path.join(ROOT, "scripts/eval/phase5-cache-check.ts"), "--live", "--stage", "P", "--confirm-spend", "--max-usd", "0.5", "--label", "refusals"],
      { cwd, env: { ...process.env, AI_EVAL_ANTHROPIC_API_KEY: "test-not-a-key", ANTHROPIC_BASE_URL: apiUrl }, stdio: ["ignore", "pipe", "pipe"] },
    );
    let out = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (out += String(d)));
    child.on("exit", (code) => resolve({ code, out }));
  });
}

describe("the live cache check when the API refuses its requests", () => {
  let api: MockApi | undefined;
  let dir: string | undefined;
  afterEach(async () => {
    await api?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("records each refusal with the provider's reason, runs the other cases and settles its ledger run", async () => {
    api = await startMockMessagesApi(() => ({ status: 400, errorType: "invalid_request_error", message: "Too many strict tools (25). The maximum number of strict tools supported is 20." }));
    dir = mkdtempSync(path.join(os.tmpdir(), "cache-check-refusals-"));
    spawnSync("git", ["init", "-q"], { cwd: dir });
    spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-qm", "test"], { cwd: dir });

    const { code, out } = await run(dir, api.url);
    expect(code).toBe(1);
    expect(out).not.toMatch(/unexpected error/);
    // One refused request per case (the second member's request is not sent once the first is refused).
    expect(api.requests).toHaveLength(4);

    const ledger = JSON.parse(readFileSync(path.join(dir, "docs/phase-5/results/spend.json"), "utf8")) as { runs: { status: string; usd: number; questions: number; stoppedBy: string | null }[] };
    expect(ledger.runs).toEqual([expect.objectContaining({ status: "done", usd: 0, questions: 4, stoppedBy: null })]);

    const commit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout.trim().slice(0, 8);
    const record = JSON.parse(readFileSync(path.join(dir, `docs/phase-5/results/cache-check-refusals-${commit}.json`), "utf8")) as { passed: boolean; spentUsd: number; cases: { passed: boolean; problems: string[] }[] };
    expect(record.passed).toBe(false);
    expect(record.spentUsd).toBe(0);
    expect(record.cases).toHaveLength(4);
    for (const c of record.cases) {
      expect(c.passed).toBe(false);
      expect(c.problems[0]).toContain("HTTP 400 invalid_request_error: Too many strict tools (25)");
    }
  }, 120_000);
});
