// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { hashMemberId, logError, logInfo } from "@/server/log";

/** Server logs keep the kind of error, never who it was about: messages are scrubbed before they are written. */
describe("logError", () => {
  afterEach(() => vi.restoreAllMocks());

  const logged = (error: unknown, context?: Record<string, string | number | boolean | null>) => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("auth.signup", error, context);
    const line = spy.mock.calls[0]![0] as string;
    return { line, entry: JSON.parse(line) as Record<string, unknown> };
  };

  it("removes an email address from an error message (Supabase Auth names the address it refused)", () => {
    const { line, entry } = logged({ name: "AuthApiError", code: "email_address_invalid", status: 400, message: "Email address jane.doe+gym@example.com is invalid" });
    expect(line).not.toContain("jane.doe");
    expect(line).not.toContain("example.com");
    expect(entry).toMatchObject({ level: "error", scope: "auth.signup", name: "AuthApiError", code: "email_address_invalid", status: 400, message: "Email address <email> is invalid" });
  });

  it("scrubs ids and tokens too, for errors that aren't Error objects as well", () => {
    const { line } = logged("lookup failed for 3f2b8c1e-9a4d-4e2b-8f6a-1c2d3e4f5a6b (someone@example.org)");
    expect(line).toContain("<id>");
    expect(line).not.toContain("someone@example.org");
  });

  it("keeps the context it is given", () => {
    expect(logged(new Error("boom"), { status: 502 }).entry).toMatchObject({ message: "boom", status: 502, name: "Error" });
  });

  it("hashes member ids in the context, the same way each time, so lines can be grouped without naming the member", () => {
    const id = "3f2b8c1e-9a4d-4e2b-8f6a-1c2d3e4f5a6b";
    const { line, entry } = logged(new Error("boom"), { userId: id });
    expect(line).not.toContain(id);
    expect(entry.userId).toBe(hashMemberId(id));
    expect(hashMemberId(id)).toMatch(/^m_[0-9a-f]{16}$/);
    expect(hashMemberId(id)).toBe(hashMemberId(id));
    expect(hashMemberId(id)).not.toBe(hashMemberId("another-member"));
  });

  it("never writes health flags, whatever the caller passes", () => {
    const { entry } = logged(new Error("boom"), { eatingDisorder: true, crisisCategory: "self_harm", status: 500 });
    expect(entry).not.toHaveProperty("eatingDisorder");
    expect(entry).not.toHaveProperty("crisisCategory");
    expect(entry.status).toBe(500);
  });

  it("scrubs free-text context values", () => {
    expect(logged(new Error("boom"), { detail: "sent to someone@example.org" }).line).not.toContain("someone@example.org");
  });
});

describe("logInfo", () => {
  afterEach(() => vi.restoreAllMocks());
  it("applies the same rules as logError", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logInfo("ai.calorie_guard", { sentences: 2, eatingDisorder: true, memberId: "abc" });
    const entry = JSON.parse(spy.mock.calls[0]![0] as string) as Record<string, unknown>;
    expect(entry).toMatchObject({ level: "info", scope: "ai.calorie_guard", sentences: 2, memberId: hashMemberId("abc") });
    expect(entry).not.toHaveProperty("eatingDisorder");
  });
});

/**
 * Whether a member's turn was a crisis is mental-health data: no log line may carry it, under any key or in any value.
 * Lines that note an AI answer keep the event and counts only.
 */
describe("crisis signals in log context", () => {
  afterEach(() => vi.restoreAllMocks());
  const infoLine = (scope: string, context: Record<string, string | number | boolean | null>) => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logInfo(scope, context);
    return spy.mock.calls[0]![0] as string;
  };

  it("drops any key that names a crisis, not only the exact keys listed", () => {
    const line = infoLine("biblical_ai.answered", { depth: "quick", crisisComplexity: "several_kinds,doctrinal", crisisKind: "self_harm", crisis_kinds: 2, ms: 900 });
    const entry = JSON.parse(line) as Record<string, unknown>;
    expect(entry).toMatchObject({ depth: "quick", ms: 900 });
    expect(line).not.toMatch(/crisis|self_harm|several_kinds/i);
  });

  it("drops a value that names a crisis or self-harm, whatever its key", () => {
    const line = infoLine("biblical_ai.answered", { depth: "deep", modelRoute: "complex_crisis", kind: "self_harm", reasons: "suicidal ideation", repairs: 1 });
    const entry = JSON.parse(line) as Record<string, unknown>;
    expect(entry).toMatchObject({ depth: "deep", repairs: 1 });
    expect(entry).not.toHaveProperty("modelRoute");
    expect(line).not.toMatch(/crisis|self_harm|suicid/i);
  });
});
