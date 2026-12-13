import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Report 16, E-13a: memberAiRelease reads the same three switches every AI request checks (the `ai_coach` kill switch,
 * the live-AI rule, the `biblical_ai` flag) and any switch it can't read counts as off, so a failed read never shows
 * an AI entry point.
 */

const sw = { killSwitch: true as boolean | Error, liveOpen: true as boolean | Error, biblicalFlag: true as boolean | Error, configured: true, demo: false, founder: "none" as string | Error };
const answer = (v: boolean | Error) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
vi.mock("@/server/flags", () => ({ isFlagEnabled: (key: string) => (key === "ai_coach" ? answer(sw.killSwitch) : Promise.resolve(true)) }));
vi.mock("@/server/services/ai-live-testers", () => ({ liveAiAllowed: () => answer(sw.liveOpen) }));
vi.mock("@/server/services/biblical-ai", () => ({ biblicalAiFlagOn: () => answer(sw.biblicalFlag) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => sw.configured }));
vi.mock("@/lib/demo/mode", () => ({ demoModeOn: () => sw.demo }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({}) }));
// Founder live testing (migration 134): the route the database decided for this account's own sign-in.
vi.mock("@/server/services/founder-ai-test", () => ({ founderRoute: async () => (sw.founder instanceof Error ? Promise.reject(sw.founder) : { kind: sw.founder }) }));

const { memberAiAvailability, memberAiRelease } = await import("@/server/ai-release");

describe("memberAiRelease", () => {
  beforeEach(() => Object.assign(sw, { killSwitch: true, liveOpen: true, biblicalFlag: true, configured: true, demo: false, founder: "none" }));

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
  beforeEach(() => Object.assign(sw, { killSwitch: true, liveOpen: true, biblicalFlag: true, configured: true, demo: false, founder: "none" }));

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

/*
 * Founder live testing (migration 134): the approved founder's own account sees the coach and Biblical AI while the
 * public switches (`ai_coach_public`, `biblical_ai`) stay off. Nothing else opens: not the older helper, not the kill
 * switch off, not a route the database refused or couldn't read.
 */
describe("founder live testing on the AI screens", () => {
  beforeEach(() => Object.assign(sw, { killSwitch: true, liveOpen: false, biblicalFlag: false, configured: true, demo: false, founder: "none" }));

  it("the approved founder sees the coach and Biblical AI without the public switches, and not the older helper", async () => {
    sw.founder = "founder";
    expect(await memberAiRelease("u1")).toEqual({ coach: true, biblical: true, founderOnly: true });
    expect(await memberAiAvailability("u1")).toEqual({ coach: true, biblical: true, bibleHelper: false });
  });

  it("refused, unread, or the kill switch off: nothing opens", async () => {
    for (const founder of ["refused", "none", "simulated", new Error("status unreadable")]) {
      sw.founder = founder;
      expect(await memberAiRelease("u1")).toEqual({ coach: false, biblical: false });
    }
    sw.founder = "founder";
    sw.killSwitch = false;
    expect(await memberAiRelease("u1")).toEqual({ coach: false, biblical: false });
  });
});
