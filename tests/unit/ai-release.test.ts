import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Report 16, E-13a: memberAiRelease reads the same three switches every AI request checks (the `ai_coach` kill switch,
 * the live-AI rule, the `biblical_ai` flag) and any switch it can't read counts as off, so a failed read never shows
 * an AI entry point.
 */

const sw = { killSwitch: true as boolean | Error, liveOpen: true as boolean | Error, biblicalFlag: true as boolean | Error, configured: true, demo: false };
const answer = (v: boolean | Error) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
vi.mock("@/server/flags", () => ({ isFlagEnabled: (key: string) => (key === "ai_coach" ? answer(sw.killSwitch) : Promise.resolve(true)) }));
vi.mock("@/server/services/ai-live-testers", () => ({ liveAiAllowed: () => answer(sw.liveOpen) }));
vi.mock("@/server/services/biblical-ai", () => ({ biblicalAiFlagOn: () => answer(sw.biblicalFlag) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => sw.configured }));
vi.mock("@/lib/demo/mode", () => ({ demoModeOn: () => sw.demo }));

const { memberAiAvailability, memberAiRelease } = await import("@/server/ai-release");

describe("memberAiRelease", () => {
  beforeEach(() => Object.assign(sw, { killSwitch: true, liveOpen: true, biblicalFlag: true, configured: true, demo: false }));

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

/*
 * Phase 8 owner instruction: the AI screens decide between their assistant and the shared unavailable state (no Pro
 * offer) from one rule, memberAiAvailability: the release above, an AI provider on the server, and for the older Bible
 * study helper (/faith/ask) not the demo, where it refuses every question.
 */
describe("memberAiAvailability", () => {
  beforeEach(() => Object.assign(sw, { killSwitch: true, liveOpen: true, biblicalFlag: true, configured: true, demo: false }));

  it("available only when released and the server has an AI provider", async () => {
    expect(await memberAiAvailability("u1")).toEqual({ coach: true, biblical: true, bibleHelper: true });
    sw.configured = false;
    expect(await memberAiAvailability("u1")).toEqual({ coach: false, biblical: false, bibleHelper: false });
  });

  it("the kill switch, the live-AI rule or an unreadable switch makes every assistant unavailable", async () => {
    sw.killSwitch = false;
    expect(await memberAiAvailability("u1")).toEqual({ coach: false, biblical: false, bibleHelper: false });
    sw.killSwitch = true;
    sw.liveOpen = false;
    expect(await memberAiAvailability("u1")).toEqual({ coach: false, biblical: false, bibleHelper: false });
    sw.liveOpen = new Error("tester list unreadable");
    expect(await memberAiAvailability("u1")).toEqual({ coach: false, biblical: false, bibleHelper: false });
  });

  it("the Biblical AI flag closes Biblical AI only", async () => {
    sw.biblicalFlag = false;
    expect(await memberAiAvailability("u1")).toEqual({ coach: true, biblical: false, bibleHelper: true });
  });

  it("the demo keeps the coach and Biblical AI (simulated answers) and closes only the older helper", async () => {
    sw.demo = true;
    expect(await memberAiAvailability("u1")).toEqual({ coach: true, biblical: true, bibleHelper: false });
  });
});
