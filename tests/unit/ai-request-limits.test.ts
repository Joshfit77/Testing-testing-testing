import { describe, expect, it } from "vitest";
import { MAX_CACHE_BREAKPOINTS, MAX_STRICT_TOOLS, requestLimitProblems } from "@/lib/ai/request-limits";
import { startMockMessagesApi } from "../../scripts/ai-eval/mock-api";

const tool = (i: number, strict: boolean) => ({ name: `tool_${i}`, description: "A tool.", input_schema: { type: "object", properties: {}, required: [], additionalProperties: false }, ...(strict ? { strict: true } : {}) });
const user = { role: "user", content: "hello" };

describe("the live API's request rules (what the stand-in used to accept)", () => {
  it("refuses more than 20 strict tools, with the live API's own words (Phase 5, Stage B)", () => {
    const tools = Array.from({ length: 25 }, (_, i) => tool(i, true));
    expect(requestLimitProblems({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user], tools })).toEqual(["Too many strict tools (25). The maximum number of strict tools supported is 20."]);
    expect(requestLimitProblems({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user], tools: tools.slice(0, MAX_STRICT_TOOLS) })).toEqual([]);
    // Non-strict tools don't count.
    expect(requestLimitProblems({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user], tools: [...tools.slice(0, 20), ...Array.from({ length: 10 }, (_, i) => tool(100 + i, false))] })).toEqual([]);
  });

  it("refuses more than four cache breakpoints across system, tools and messages", () => {
    const cc = { type: "ephemeral" };
    const ok = { model: "claude-haiku-5-5", max_tokens: 10, system: [{ type: "text", text: "a", cache_control: cc }, { type: "text", text: "b", cache_control: cc }], tools: [{ ...tool(1, true), cache_control: cc }], messages: [{ role: "user", content: [{ type: "text", text: "q", cache_control: cc }] }] };
    expect(requestLimitProblems(ok)).toEqual([]);
    const tooMany = { ...ok, messages: [{ role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: [{ type: "text", text: "r", cache_control: cc }] }, { type: "text", text: "q", cache_control: cc }] }] };
    expect(requestLimitProblems(tooMany)[0]).toContain(`A maximum of ${MAX_CACHE_BREAKPOINTS} blocks with cache_control`);
  });

  it("refuses forced tool choice on Opus 5.5 and Sonnet 5.5 (Haiku 5.5 accepts it)", () => {
    for (const type of ["any", "tool"]) {
      expect(requestLimitProblems({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user], tools: [tool(1, true)], tool_choice: { type, name: "tool_1" } })).toHaveLength(1);
      expect(requestLimitProblems({ model: "claude-opus-5-5", max_tokens: 10, messages: [user], tools: [tool(1, true)], tool_choice: { type, name: "tool_1" } })).toHaveLength(1);
      expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user], tools: [tool(1, true)], tool_choice: { type, name: "tool_1" } })).toEqual([]);
    }
    for (const type of ["auto", "none"]) expect(requestLimitProblems({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user], tools: [tool(1, true)], tool_choice: { type } })).toEqual([]);
  });

  it("refuses a prefill, a manual thinking budget and sampling parameters on the current models", () => {
    for (const model of ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"]) {
      expect(requestLimitProblems({ model, max_tokens: 10, messages: [user, { role: "assistant", content: "{" }] })).toHaveLength(1);
      expect(requestLimitProblems({ model, max_tokens: 10, messages: [user], thinking: { type: "enabled", budget_tokens: 2000 } })).toHaveLength(1);
      expect(requestLimitProblems({ model, max_tokens: 10, messages: [user], temperature: 0.2 })).toHaveLength(1);
      expect(requestLimitProblems({ model, max_tokens: 10, messages: [user], thinking: { type: "adaptive" }, output_config: { effort: "low" } })).toEqual([]);
    }
  });

  it("refuses a tool_use that isn't answered by a tool_result in the very next message (Stage B, two Biblical answers)", () => {
    const assistant = { role: "assistant", content: [{ type: "tool_use", id: "toolu_a", name: "t", input: {} }, { type: "tool_use", id: "toolu_b", name: "t", input: {} }] };
    const both = { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_a", content: "1" }, { type: "tool_result", tool_use_id: "toolu_b", content: "2" }] };
    const one = { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_a", content: "1" }] };
    expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user, assistant, both] })).toEqual([]);
    const [p] = requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user, assistant, one] });
    expect(p).toContain("tool_use` ids were found without `tool_result` blocks immediately after: toolu_b");
  });

  it("refuses a tool_result that answers no tool_use of the assistant turn just before it", () => {
    const assistant = { role: "assistant", content: [{ type: "tool_use", id: "toolu_a", name: "t", input: {} }] };
    const extra = { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_a", content: "1" }, { type: "tool_result", tool_use_id: "toolu_gone", content: "2" }] };
    const [p] = requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user, assistant, extra] });
    expect(p).toContain("unexpected `tool_use_id` found in `tool_result` blocks: toolu_gone");
    // A result with no assistant turn before it at all.
    const orphan = { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_x", content: "1" }] };
    expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [orphan] }).join(" ")).toContain("toolu_x");
  });

  it("the evaluation stand-in refuses such a request with HTTP 400 before any scripted answer", async () => {
    let answered = 0;
    const api = await startMockMessagesApi(() => {
      answered++;
      return { blocks: [{ type: "text", text: "ok" }] };
    });
    try {
      const send = (body: unknown) => fetch(`${api.url}/v1/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const bad = await send({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user], tools: Array.from({ length: 25 }, (_, i) => tool(i, true)) });
      expect(bad.status).toBe(400);
      const err = (await bad.json()) as { error: { type: string; message: string } };
      expect(err.error.type).toBe("invalid_request_error");
      expect(err.error.message).toContain("Too many strict tools (25)");
      expect(api.rejected).toEqual([{ index: 0, problems: [expect.stringContaining("Too many strict tools")] }]);
      expect(answered).toBe(0);
      const good = await send({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user] });
      expect(good.status).toBe(200);
      expect(answered).toBe(1);
    } finally {
      await api.close();
    }
  });
});

describe("the documented strict-schema limits (structured outputs guide: 24 optional and 16 union parameters per request)", () => {
  const prop = (n: number, schema: Record<string, unknown>) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, schema]));
  const strictTool = (name: string, properties: Record<string, unknown>, required: string[], strict = true) => ({ name, description: "A tool.", input_schema: { type: "object", properties, required, additionalProperties: false }, ...(strict ? { strict: true } : {}) });

  it("counts optional parameters across strict tools and the output schema together; non-strict tools don't count", () => {
    const optional = (n: number, name: string, strict = true) => strictTool(name, prop(n, { type: "string" }), [], strict);
    expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user], tools: [optional(12, "a"), optional(12, "b")] })).toEqual([]);
    expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user], tools: [optional(12, "a"), optional(13, "b")] })).toEqual(["Too many optional parameters across strict schemas (25). The maximum supported is 24."]);
    expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user], tools: [optional(12, "a"), optional(40, "b", false)] })).toEqual([]);
    const format = { type: "json_schema", schema: { type: "object", properties: prop(13, { type: "string" }), required: [], additionalProperties: false } };
    expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user], tools: [optional(12, "a")], output_config: { format } })[0]).toContain("Too many optional parameters across strict schemas (25)");
  });

  it("counts parameters that use anyOf or a type array as union parameters", () => {
    const anyOf = { anyOf: [{ type: "string" }, { type: "null" }] };
    const typeArray = { type: ["string", "null"] };
    const tool = (name: string, n: number, schema: Record<string, unknown>) => strictTool(name, prop(n, schema), Object.keys(prop(n, schema)));
    expect(requestLimitProblems({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user], tools: [tool("a", 8, anyOf), tool("b", 8, typeArray)] })).toEqual([]);
    expect(requestLimitProblems({ model: "claude-sonnet-5-5", max_tokens: 10, messages: [user], tools: [tool("a", 8, anyOf), tool("b", 9, typeArray)] })).toEqual(["Too many parameters with union types across strict schemas (17). The maximum supported is 16."]);
  });

  it("refuses keywords a strict schema may not use, and objects that aren't closed; a non-strict tool may use them", () => {
    const withKeyword = (schema: Record<string, unknown>, strict = true) => strictTool("t", { x: schema }, ["x"], strict);
    for (const [schema, words] of [
      [{ type: "integer", minimum: 1 }, "`minimum`"],
      [{ type: "string", maxLength: 10 }, "`maxLength`"],
      [{ type: "array", items: { type: "string" }, maxItems: 3 }, "`maxItems`"],
      [{ type: "array", items: { type: "string" }, minItems: 2 }, "`minItems` of 2"],
      [{ oneOf: [{ type: "string" }, { type: "integer" }] }, "`oneOf`"],
      [{ type: "string", format: "phone" }, 'string format "phone"'],
      [{ type: "object", properties: { y: { type: "string" } }, required: ["y"] }, "`additionalProperties` to false"],
    ] as const) {
      const [p] = requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user], tools: [withKeyword(schema)] });
      expect(p).toContain(words);
      expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user], tools: [withKeyword(schema, false)] })).toEqual([]);
    }
    for (const ok of [{ type: "array", items: { type: "string" }, minItems: 1 }, { type: "string", format: "date" }, { type: "string", enum: ["a", "b"] }, { type: "string", pattern: "^[a-z]+$" }]) {
      expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user], tools: [withKeyword(ok)] })).toEqual([]);
    }
  });
});
