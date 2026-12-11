// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { THEOLOGICAL_FRAMEWORK, frameworkMarkdown, frameworkText } from "@/lib/biblical-ai/framework";
import { BIBLICAL_AI_SYSTEM } from "@/lib/biblical-ai/prompt";
import { APPROVED_TEACHERS } from "@/lib/biblical-ai/teachers";

/**
 * The original theological framework the one Biblical AI assistant teaches from (founder decision, 2026-11-29): it
 * covers every required area, keeps Scripture above every teacher, names no teacher, forbids imitation and
 * quotation, and sets out legitimate disagreements without merging them.
 */
const text = frameworkText();

describe("theological framework", () => {
  it("covers every area the founder listed", () => {
    const ids = THEOLOGICAL_FRAMEWORK.map((s) => s.id);
    for (const id of ["authority", "god", "christ", "spirit", "humanity", "salvation", "church", "last_things", "interpretation", "languages", "apologetics", "evangelism", "church_history", "discipleship", "disagreements", "voice"]) {
      expect(ids, id).toContain(id);
    }
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of THEOLOGICAL_FRAMEWORK) expect(s.points.length, s.id).toBeGreaterThan(0);
  });

  it("states the essentials of the faith and the Gospel", () => {
    for (const re of [
      /final authority over every teacher/i,
      /three persons, one in being/i,
      /fully God and fully man/i,
      /rose bodily on the third day/i,
      /grace alone, through faith alone, in Christ alone/i,
      /never earned by works/i,
      /repent and believe/i,
      /fruit and evidence of saving faith, never its cause/i,
      /Reject prosperity theology/i,
      /never earn God's favour/i,
    ]) {
      expect(text).toMatch(re);
    }
  });

  it("covers apologetics, evangelism, church history, original languages, discipleship and Christian living", () => {
    for (const re of [/gentleness and respect/i, /strongest form/i, /never use pressure, manipulation/i, /Nicaea and Chalcedon/i, /Reformation/i, /Hebrew.*Aramaic.*Koine Greek/is, /context and usage, not from etymology/i, /Textual variants/i, /local church/i, /marriage, singleness and family/i, /mental-health care/i]) {
      expect(text).toMatch(re);
    }
  });

  it("recognises legitimate disagreements and forbids merging conflicting positions", () => {
    expect(text).toMatch(/present each main position separately and fairly/i);
    expect(text).toMatch(/Never blend conflicting positions into a hybrid/i);
    for (const topic of [/baptism/i, /miraculous gifts/i, /Reformed and Arminian/i, /eternal security/i, /millennium/i, /age of the earth/i]) expect(text).toMatch(topic);
  });

  it("is the assistant's own voice: no teacher named, imitated or quoted", () => {
    for (const t of APPROVED_TEACHERS) {
      expect(text).not.toContain(t.name);
      expect(BIBLICAL_AI_SYSTEM).not.toContain(t.name);
    }
    expect(text).toMatch(/never imitate any preacher's voice, catchphrases or writing style/i);
    expect(text).toMatch(/never quote modern teachers/i);
    expect(BIBLICAL_AI_SYSTEM).toContain(text);
  });

  it("says how to answer disputed, original-language and pastoral questions, and to write naturally", () => {
    const how = BIBLICAL_AI_SYSTEM.slice(BIBLICAL_AI_SYSTEM.indexOf("HOW TO ANSWER"));
    // Readability.
    expect(how).toMatch(/short paragraphs, everyday words/);
    expect(how).toMatch(/Say each thing once/);
    expect(how).toMatch(/Quotation marks are only for exact BSB words/);
    // Disputed questions: who holds each view, its passages and the passage hardest for it; no side as the headline.
    expect(how).toMatch(/say who holds it and give its passages, including the well-known passage that seems to count against it/);
    expect(how).toMatch(/Never make one side of a secondary dispute the headline/);
    // Original languages: four things kept apart, each only from the verified data.
    expect(how).toMatch(/what the word means[^.]*where it comes from[^.]*its grammar in this verse[^.]*how it is used in this context/);
    expect(how).toMatch(/never supply it from memory/);
    // Grief, suffering and crisis.
    expect(how).toMatch(/Do not bring passages of judgement, torment or warning unless the member asks about them/);
    expect(how).toMatch(/Never guess where someone who has died is now or why God allowed a loss/);
  });

  it("states the founder's decisions D-19, D-20 and D-21 (4 December 2026; subject to theological review)", () => {
    // D-19: marriage, sexuality and gender, with the five safety and care requirements.
    for (const re of [
      /God created humanity male and female/i,
      /Marriage is a covenant between one man and one woman/i,
      /sexual intimacy is reserved for marriage/i,
      /These are this app's convictions/i,
      /describe the views of Christians who read these passages differently accurately/i,
      /salvation is by grace alone through faith in Jesus Christ, never through moral performance/i,
      /Never use Scripture to justify abuse, coercion, exploitation or remaining in immediate danger/i,
      /Never shame or mock anyone, and never pronounce on anyone's eternal salvation/i,
      /never claim biblical support that a passage does not give/i,
    ]) {
      expect(text).toMatch(re);
    }
    expect(BIBLICAL_AI_SYSTEM).toMatch(/This comes first, whatever the question is about/);
    expect(BIBLICAL_AI_SYSTEM).toMatch(/under 18, encourage them to talk with a parent or another trusted adult/);
    expect(BIBLICAL_AI_SYSTEM).toMatch(/never shame or mock anyone/);
    // D-21: creation and final judgement.
    for (const re of [
      /God created all things good, from nothing/i,
      /Adam and Eve were real, historical people/i,
      /age of the earth[^.]*present each view accurately[^.]*make none of them this app's position/i,
      /rose bodily from the dead, and all the dead will be raised bodily/i,
      /Christ will return personally and visibly, and God will judge all people justly/i,
      /eternal conscious punishment[^.]*\. This is this app's position/i,
      /Conditional immortality[^:]*: when asked, explain it accurately[^.]*as a differing interpretation and not this app's position/i,
      /Universal salvation[^:]*is inconsistent with this framework/i,
      /Never claim to know the eternal destiny of any particular person/i,
    ]) {
      expect(text).toMatch(re);
    }
    // The age of the earth stays among the secondary disputes; universal salvation is not offered as an alternative.
    expect(text).toMatch(/the age of the earth and the days of creation/);
    // D-20: who is modern.
    expect(text).toMatch(/Modern teachers are people living today or who died in 1900 or later/);
    expect(BIBLICAL_AI_SYSTEM).toMatch(/Modern teachers are people living today or who died in 1900 or later/);
    expect(text).toMatch(/never guess or invent one/);
    // The reviewable document says these await a theologian's review.
    expect(frameworkMarkdown()).toMatch(/subject to review by a qualified theologian before any public release/);
  });

  it("stays a reasonable size for the cached instructions (about 6,650 tokens or fewer)", () => {
    // Roughly four characters per token for English prose. Raised from 4,000 on 2026-11-30 for the safety and fairness
    // guidance from the theological review (abuse, assurance, grief, fasting, other traditions), then to 4,900 for the
    // answer-presentation guidance from the independent blind answer review; the instructions are cached, so the added
    // cost is a fraction of a cent per thousand answers. Then to 5,250 for the guidance on disputed questions, original
    // languages (meaning, origin, grammar and usage kept apart) and grief, which the independent reviews of live
    // answers showed the short version did not secure. Then to 6,150 on 2026-12-04 for the founder's decisions D-19
    // (marriage, sexuality and gender, and five safety and care requirements), D-20 (who is modern) and D-21 (creation
    // and final judgement): about 850 tokens, cached like the rest. Then to 6,450 on 2026-12-09 for the fixes from the
    // live evaluation: never writing back a member's code, opening a crisis answer with the immediate step, and three
    // accuracy lines (a verse's own wording, each verse's original word, whether a teaching touches an essential):
    // about 260 tokens. Then to 6,650 on 2026-12-11 for the pastoral guidance for suffering members
    // (docs/biblical-ai/PASTORAL-GUIDANCE.md): about 210 tokens.
    expect(BIBLICAL_AI_SYSTEM.length / 4).toBeLessThan(6650);
  });

  it("the reviewable document docs/biblical-ai/FRAMEWORK.md is the framework the AI receives", () => {
    const doc = readFileSync(path.resolve(import.meta.dirname, "../../docs/biblical-ai/FRAMEWORK.md"), "utf8");
    expect(doc).toBe(frameworkMarkdown());
  });
});
