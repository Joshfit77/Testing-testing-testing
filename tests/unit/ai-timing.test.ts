import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { reportTiming, TurnTimer, timingLogContext } from "@/server/services/ai-timing";

/** A clock the test moves by hand. */
function clock(start = 1_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("TurnTimer (performance plan, rank 2)", () => {
  it("records marks from the turn's start, keeping the first time a step is reached", () => {
    const c = clock();
    const timer = new TurnTimer(c.now);
    c.advance(40);
    timer.mark("history");
    c.advance(25);
    timer.mark("allowance");
    c.advance(5);
    timer.mark("history");
    expect(timer.result().marks).toEqual([
      { name: "history", ms: 40 },
      { name: "allowance", ms: 65 },
    ]);
  });

  it("records each request's send, first text, finish and tokens; a second first-text call changes nothing", () => {
    const c = clock();
    const timer = new TurnTimer(c.now);
    c.advance(300);
    const r = timer.request("chat");
    c.advance(900);
    r.firstText();
    c.advance(100);
    r.firstText();
    c.advance(1_000);
    r.done({ input: 1_200, output: 340, cacheRead: 8_000, cacheWrite: 0 });
    c.advance(50);
    r.done({ input: 1, output: 1, cacheRead: 1, cacheWrite: 1 });
    const [req] = timer.result().requests;
    expect(req).toEqual({ kind: "chat", sentMs: 300, firstTextMs: 1_200, doneMs: 2_300, tokens: { input: 1_200, output: 340, cacheRead: 8_000, cacheWrite: 0 } });
  });

  it("times each tool call, including one that throws, and passes its result or error through", async () => {
    const c = clock();
    const timer = new TurnTimer(c.now);
    const value = await timer.tool("get_recent_workouts", async () => {
      c.advance(120);
      return "ok";
    });
    expect(value).toBe("ok");
    await expect(
      timer.tool("get_nutrition_summary", async () => {
        c.advance(30);
        throw new Error("db down");
      }),
    ).rejects.toThrow("db down");
    expect(timer.result().tools).toEqual([
      { name: "get_recent_workouts", ms: 120 },
      { name: "get_nutrition_summary", ms: 30 },
    ]);
  });

  it("gives a copy: later steps don't change a result already handed out", () => {
    const c = clock();
    const timer = new TurnTimer(c.now);
    const r = timer.request("chat");
    const before = timer.result();
    c.advance(10);
    r.done({ input: 1, output: 2, cacheRead: 0, cacheWrite: 0 });
    timer.mark("saved");
    expect(before.marks).toEqual([]);
    expect(before.requests[0]!.doneMs).toBeNull();
    expect(before.totalMs).toBe(0);
  });

  it("summarises for the log: first request, first text, totals and token sums; no text of any kind", async () => {
    const c = clock();
    const timer = new TurnTimer(c.now);
    c.advance(200);
    timer.mark("ready");
    const a = timer.request("chat");
    c.advance(700);
    a.done({ input: 100, output: 50, cacheRead: 900, cacheWrite: 10 });
    await timer.tool("get_program_week", async () => c.advance(80));
    const b = timer.request("chat");
    c.advance(400);
    b.firstText();
    c.advance(600);
    b.done({ input: 20, output: 300, cacheRead: 1_000, cacheWrite: 0 });
    const ctx = timingLogContext(timer.result());
    expect(ctx).toEqual({
      total_ms: 1_980,
      first_request_ms: 200,
      first_text_ms: 1_380,
      requests: 2,
      tools: 1,
      tools_ms: 80,
      input_tokens: 120,
      output_tokens: 350,
      cache_read_tokens: 1_900,
      cache_write_tokens: 10,
    });
    for (const v of Object.values(ctx)) expect(v === null || typeof v === "number").toBe(true);
  });

  it("reportTiming hands the timings over and logs them; a failing callback never throws into the turn", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const timer = new TurnTimer();
    timer.mark("ready");
    const got: unknown[] = [];
    reportTiming("ai.coach_timing", timer, { mode: "chat" }, (t) => got.push(t));
    expect(got).toHaveLength(1);
    expect(JSON.parse(String(info.mock.calls[0]![0]))).toMatchObject({ level: "info", scope: "ai.coach_timing", mode: "chat", requests: 0 });
    expect(() =>
      reportTiming("ai.coach_timing", timer, { mode: "chat" }, () => {
        throw new Error("harness bug");
      }),
    ).not.toThrow();
    expect(error).toHaveBeenCalledTimes(1);
    info.mockRestore();
    error.mockRestore();
  });
});
