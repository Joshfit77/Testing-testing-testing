import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Report 16, E-13a: memberAiRelease reads the same three switches every AI request checks (the `ai_coach` kill switch,
 * the live-AI rule, the `biblical_ai` flag) and any switch it can't read counts as off, so a failed read never shows
 * an AI entry point.
 */

const sw = { killSwitch: true as boolean | Error, liveOpen: true as boolean | Error, biblicalFlag: true as boolean | Error };
const answer = (v: boolean | Error) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
vi.mock("@/server/flags", () => ({ isFlagEnabled: (key: string) => (key === "ai_coach" ? answer(sw.killSwitch) : Promise.resolve(true)) }));
vi.mock("@/server/services/ai-live-testers", () => ({ liveAiAllowed: () => answer(sw.liveOpen) }));
vi.mock("@/server/services/biblical-ai", () => ({ biblicalAiFlagOn: () => answer(sw.biblicalFlag) }));

const { memberAiRelease } = await import("@/server/ai-release");

describe("memberAiRelease", () => {
  beforeEach(() => Object.assign(sw, { killSwitch: true, liveOpen: true, biblicalFlag: true }));

  it("is fully released only when every switch allows it", async () => {
    expect(await memberAiRelease("u1")).toEqual({ coach: true, biblical: true });
    sw.biblicalFlag = false;
    expect(await memberAiRelease("u1")).toEqual({ coach: true, biblical: false });
  });

  it("the kill switch or the live-AI rule closes both assistants", async () => {
    sw.killSwitch = false;
    expect(await memberAiRelease("u1")).toEqual({ coach: false, biblical: false });
    sw.killSwitch = true;
    sw.liveOpen = false;
    expect(await memberAiRelease("u1")).toEqual({ coach: false, biblical: false });
  });

  it("a switch that can't be read counts as off", async () => {
    sw.killSwitch = new Error("flags unreadable");
    expect(await memberAiRelease("u1")).toEqual({ coach: false, biblical: false });
    sw.killSwitch = true;
    sw.liveOpen = new Error("tester list unreadable");
    expect(await memberAiRelease("u1")).toEqual({ coach: false, biblical: false });
    sw.liveOpen = true;
    sw.biblicalFlag = new Error("flags unreadable");
    expect(await memberAiRelease("u1")).toEqual({ coach: true, biblical: false });
  });
});
