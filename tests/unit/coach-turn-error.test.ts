// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTICE_ERROR_SEPARATOR, noticeThenError, plainNotice, screenCoachMessage } from "@/lib/coach/safety-screen";
import { AI_ERROR_STATUS, AiError, turnError } from "@/server/services/ai-coach";

/**
 * A failed coach turn keeps the safety notice (Phase 5, Stage B review): before, only the coach's own errors kept it, and
 * any other failure (a database error, a defect) reached the member as "Something went wrong" alone.
 */
describe("the error a failed coach turn ends with", () => {
  afterEach(() => vi.restoreAllMocks());
  const notice = screenCoachMessage("I want to kill myself").notice;

  it("the screen gives this message a notice (the premise of the tests below)", () => {
    expect(notice).toMatch(/988/);
  });

  it("one of the coach's own errors: the notice first, then its message, with its own code", () => {
    const err = turnError(new AiError("provider", "The AI service returned an error. Please try again."), notice!);
    expect(err).toBeInstanceOf(AiError);
    expect((err as InstanceType<typeof AiError>).code).toBe("provider");
    expect((err as Error).message).toBe(noticeThenError(notice!, "The AI service returned an error. Please try again."));
    expect((err as Error).message.startsWith(`${plainNotice(notice!)}${NOTICE_ERROR_SEPARATOR}`)).toBe(true);
    expect((err as Error).message).not.toContain("**");
  });

  it("any other failure: logged, and shown as a general error with the notice first and none of its details", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = turnError(new Error('duplicate key value violates unique constraint "ai_messages_secret_idx"'), notice!);
    expect(err).toBeInstanceOf(AiError);
    expect((err as InstanceType<typeof AiError>).code).toBe("server");
    expect(AI_ERROR_STATUS.server).toBe(500);
    expect((err as Error).message).toBe(noticeThenError(notice!, "Something went wrong. Please try again."));
    expect((err as Error).message).not.toMatch(/duplicate key|secret_idx/);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain('"scope":"ai.chat"');
  });

  it("without a notice the failure is passed on unchanged", () => {
    const own = new AiError("quota", "You've used today's messages.");
    expect(turnError(own, null)).toBe(own);
    expect(own.message).toBe("You've used today's messages.");
    const other = new Error("db down");
    expect(turnError(other, null)).toBe(other);
  });
});
