import { describe, expect, it } from "vitest";
import { pointsBack } from "@/lib/biblical-ai/follow-up";

// Phase 5, QC-1: whether a question in a conversation points back to what came before, so that only such a question
// gets the earlier question's passages, words and topics. The phrases are written for these tests (no evaluation set).
describe("a question that points back to the conversation (QC-1)", () => {
  it("carries on from it, opens with a pronoun for something not in it, or names what came before", () => {
    for (const q of [
      "Does that apply to non-Christians too?",
      "does that apply to non christians too or just believers?",
      "Why did he stay silent?",
      "Who is the servant there?",
      "What about people who never heard?",
      "And for unbelievers?",
      "wait, is that the same guy who was at Stephen's stoning?",
      "Ok but what does that look like in normal life?",
      "Or is it from the Hebrew?",
      "What does it mean in the Greek?",
      "Is it used anywhere else?",
      "Is it related to the word for love?",
      "How should I apply that this week?",
      "Can you explain that verse more simply?",
      "What did you mean by grace there?",
      "The meek one bugs me. Why would Jesus want us to be doormats?",
      "Where does the New Testament quote it?",
      "Does the New Testament quote this?",
      "What's its root?",
      "Which one is older?",
      "Who wrote it?",
      "Why did God allow that?",
      "Paul too?",
      "Same for women?",
    ]) {
      expect(pointsBack(q), q).toBe(true);
    }
  });
  it("asks for more of the same answer or moves within the earlier passage, with no subject of its own", () => {
    for (const q of ["Tell me more.", "Why?", "How so?", "Can you go deeper?", "Give me another example.", "Make it shorter", "In what way?", "Keep reading", "Read on", "What comes next?", "What happened next?", "Then what?", "Where else?", "Verse 12?", "Is this in the other gospels?"]) {
      expect(pointsBack(q), q).toBe(true);
    }
  });
  it("corrects the earlier question or answer", () => {
    for (const q of ["No, I meant Romans 8:38.", "Sorry, I meant the other passage.", "I meant the Old Testament one.", "No. The one about the lost sheep.", "Nope, the Hebrew word.", "Not that verse, the one before it.", "That's not what I asked."]) {
      expect(pointsBack(q), q).toBe(true);
    }
  });
  it("a question that stands alone does not, even with words follow-ups use ('it', 'keep reading', 'quoting', 'no', 'same')", () => {
    for (const q of [
      "What does it mean to persevere?",
      "Is it okay to listen to old sermons by a disgraced pastor?",
      "Is it wrong for a Christian to drink alcohol?",
      "Is it un-Christian to set boundaries with my parents?",
      "Is it a sin to get a tattoo?",
      "Does the Bible teach that Jesus is God?",
      "how many Herods are there??",
      "So many Christians talk about manifesting. Is it biblical?",
      "Is this app endorsed by a ministry?",
      "What does the Bible say about worry? I can't stop thinking about it.",
      'My favourite proverb is "plans to prosper you". What did Solomon mean by it?',
      '"The truth will set you free" - where is that and what is going on around it?',
      "How do I fight temptation?",
      "Is gambling a sin?",
      "What is grace?",
      "Should I keep reading Christian novels?",
      "People keep quoting 'judge not' at me. Is judging always wrong?",
      "Is it okay to read on the Sabbath?",
      "What happens after we die?",
      "Where else can I find peace besides church?",
      "Which one of the gospels was written first?",
      "In what way does God speak today?",
      "Same-sex marriage: is it biblical?",
      "No one understands me. Does God?",
      "I mean well but I keep failing. What does grace say to that?",
      "Sorry to bother you, but what is the gospel?",
      "Afterwards I always feel guilty. Is that the Holy Spirit?",
    ]) {
      expect(pointsBack(q), q).toBe(false);
    }
  });
});
