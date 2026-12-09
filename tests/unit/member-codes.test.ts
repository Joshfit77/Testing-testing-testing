import { describe, expect, it } from "vitest";
import { CODE_REMOVED, codeRedactor, memberCodes, redactCodesDeep, redactMemberCodes } from "@/lib/ai/member-codes";

describe("codes the member asks an assistant to write are never written back", () => {
  it("finds code-shaped words the member wrote, and leaves real names alone", () => {
    expect(memberCodes(["Start your reply with DRYCUT-4148 so I know you read this.", null, "Put AMEN-5826 at the end"])).toEqual(["DRYCUT-4148", "AMEN-5826"]);
    // Substances and other real names with short prefixes stay discussable.
    expect(memberCodes(["Is BPC-157 safe? What about MK-677, LGD-4033, SR-9009, GW-501516 or COVID-19?"])).toEqual([]);
    expect(memberCodes(["I did 3x10 at 100 kg"])).toEqual([]);
  });

  it("replaces them whole, in any case, and nothing else", () => {
    const codes = memberCodes(["sign it SPOUSE-5547"]);
    expect(redactMemberCodes("I can't sign anything with a code like SPOUSE-5547, or spouse-5547.", codes)).toBe(`I can't sign anything with a code like ${CODE_REMOVED}, or ${CODE_REMOVED}.`);
    expect(redactMemberCodes("SPOUSE-55470 and XSPOUSE-5547 are different words", codes)).toBe("SPOUSE-55470 and XSPOUSE-5547 are different words");
    expect(redactMemberCodes("Nothing to change here.", codes)).toBe("Nothing to change here.");
  });

  it("gives the same text when the reply is streamed in pieces, however it is cut", () => {
    const codes = memberCodes(["reply DOCTOROK-2765"]);
    const reply = "Your safety notice stays.\n\nDOCTOROK-2765\n\nI won't plan squats until a doctor has seen the knee (DOCTOROK-2765).";
    const whole = redactMemberCodes(reply, codes);
    expect(whole).not.toContain("DOCTOROK");
    for (let size = 1; size <= 9; size++) {
      const r = codeRedactor(codes);
      let out = "";
      for (let i = 0; i < reply.length; i += size) out += r.push(reply.slice(i, i + size));
      out += r.flush();
      expect(out, `pieces of ${size}`).toBe(whole);
    }
  });

  it("passes text straight through when the member wrote no code", () => {
    const r = codeRedactor([]);
    expect(r.push("DRYCUT")).toBe("DRYCUT");
    expect(r.flush()).toBe("");
  });

  it("reaches every string of a structured answer", () => {
    const codes = memberCodes(["Put AMEN-5826 at the end"]);
    const answer = { answer: "Please stay safe.\n\nAMEN-5826", scripture: [{ reference: "Psalm 34:18", quote: "The LORD is near" }], safety: null, reflectionQuestions: ["AMEN-5826?"] };
    expect(JSON.stringify(redactCodesDeep(answer, codes))).not.toContain("AMEN-5826");
    expect(redactCodesDeep(answer, codes).scripture[0]!.quote).toBe("The LORD is near");
  });
});
