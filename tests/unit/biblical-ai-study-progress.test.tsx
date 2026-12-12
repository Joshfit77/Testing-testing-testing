import { describe, expect, it } from "vitest";
import { STUDY_STAGES, expectedWait, stageStates } from "@/components/biblical-ai/study-progress";

describe("Biblical AI study progress", () => {
  it("lists the server's stages in the order it reports them", () => {
    expect(STUDY_STAGES.map((s) => s.id)).toEqual(["retrieving", "answering", "checking", "saving"]);
  });

  it("has nothing started while the question is still being sent", () => {
    expect(stageStates("sending")).toEqual(["waiting", "waiting", "waiting", "waiting"]);
  });

  it("marks earlier stages done and the reported one current", () => {
    expect(stageStates("retrieving")).toEqual(["current", "waiting", "waiting", "waiting"]);
    expect(stageStates("answering")).toEqual(["done", "current", "waiting", "waiting"]);
    expect(stageStates("checking")).toEqual(["done", "done", "current", "waiting"]);
    expect(stageStates("saving")).toEqual(["done", "done", "done", "current"]);
  });

  it("treats an unknown status as the answering stage", () => {
    expect(stageStates("something-new")).toEqual(["done", "current", "waiting", "waiting"]);
  });

  it("promises a wait only for deep studies, where it was measured", () => {
    expect(expectedWait("deep")).toMatch(/20 to 30 seconds/);
    expect(expectedWait("standard")).toBeNull();
    expect(expectedWait("quick")).toBeNull();
  });
});
