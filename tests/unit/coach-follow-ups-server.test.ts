import { describe, expect, it } from "vitest";
import { followUpsForMessages, proposalKind } from "@/server/coach-follow-ups";
import { followUpSuggestions } from "@/lib/coach/follow-ups";

const user = (content: string) => ({ role: "user", content });
const reply = (content: string, extra: { proposal?: unknown; proposal_status?: string | null } = {}) => ({ role: "assistant", content, ...extra });

describe("follow-ups worked out on the server (N-2)", () => {
  it("match the rule for the last reply, reading the member's last three messages", () => {
    const msgs = [user("I'm 15 and play football"), reply("…"), user("How do I get faster?"), reply("…"), user("How much protein should I eat?"), reply("About 1.6 g per kg.")];
    expect(followUpsForMessages(msgs)).toEqual(followUpSuggestions({ userMessage: "How much protein should I eat?", earlierMessages: ["I'm 15 and play football", "How do I get faster?"], proposal: null, reply: "About 1.6 g per kg." }));
    expect(followUpsForMessages(msgs)).toEqual([]);
  });

  it("offer the topic set for an ordinary question", () => {
    expect(followUpsForMessages([user("How much protein should I eat?"), reply("About 1.6 g per kg.")])).toContain("Ideas for a high-protein snack");
  });

  it("offer none unless the last message is the coach's reply", () => {
    expect(followUpsForMessages([])).toEqual([]);
    expect(followUpsForMessages([user("How much protein should I eat?")])).toEqual([]);
  });

  it("read what came with the reply the way the chat did", () => {
    expect(proposalKind(reply("x", { proposal: { kind: "bodyweight_log" }, proposal_status: "proposed" }))).toBe("change");
    expect(proposalKind(reply("x", { proposal: { title: "Plan" }, proposal_status: "proposed" }))).toBe("plan");
    expect(proposalKind(reply("x", { proposal: { title: "Plan" }, proposal_status: "applied" }))).toBeNull();
    expect(proposalKind(reply("x"))).toBeNull();
  });
});
