import { describe, expect, it } from "vitest";
import { isToolName } from "@/lib/coach/tools";

// A tool name comes from the model's reply. Every plain object answers to a few names it inherits from the language
// ("constructor", "toString", "__proto__"); none of them is one of the coach's tools (src/lib/own-entry.ts explains).
describe("the coach's tool names", () => {
  it.each(["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__", "isPrototypeOf"])("%s is not a tool", (name) => {
    expect(isToolName(name)).toBe(false);
  });

  it("the coach's own tools still are", () => {
    expect(isToolName("calculate")).toBe(true);
    expect(isToolName("analyze_lift_progress")).toBe(true);
  });
});
