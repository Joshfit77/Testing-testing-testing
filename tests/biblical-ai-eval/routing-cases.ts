/**
 * Routing cases written separately from the evaluation set (and before the scored router), so routing accuracy isn't
 * measured only on questions it was tuned on. Each case lists the areas a good answer needs (`must`); the router may
 * add others. `previous` holds earlier questions in the same conversation (for follow-ups).
 */
import type { CategoryId } from "@/lib/biblical-ai/config";

export interface RoutingCase {
  question: string;
  must: CategoryId[];
  previous?: string[];
  kind: "synonym" | "follow-up" | "ambiguous" | "multi" | "plain";
}

export const ROUTING_CASES: RoutingCase[] = [
  // Synonyms and paraphrases (no obvious keyword).
  { kind: "synonym", question: "Why did the Messiah have to suffer and be crucified?", must: ["doctrine"] },
  { kind: "synonym", question: "How can a person be made right with God?", must: ["doctrine"] },
  { kind: "synonym", question: "What happens after we die?", must: ["doctrine"] },
  { kind: "synonym", question: "Is there life after death according to the Bible?", must: ["doctrine"] },
  { kind: "synonym", question: "How do I know God has forgiven me?", must: ["doctrine", "personal"] },
  { kind: "synonym", question: "What does the term 'agape' really signify?", must: ["languages"] },
  { kind: "synonym", question: "What is the literal sense of 'shalom'?", must: ["languages"] },
  { kind: "synonym", question: "Which verb form is used in 'it is finished'?", must: ["languages"] },
  { kind: "synonym", question: "What does the original text say in Genesis 1:1?", must: ["languages"] },
  { kind: "synonym", question: "Has anything been dug up that confirms the Bible?", must: ["history"] },
  { kind: "synonym", question: "What was life like in Galilee when Jesus lived there?", must: ["history"] },
  { kind: "synonym", question: "Who ruled Judea when Jesus was born?", must: ["history"] },
  { kind: "synonym", question: "How should I respond to a coworker who says the Bible is a myth?", must: ["apologetics"] },
  { kind: "synonym", question: "Can a scientist believe in God?", must: ["apologetics"] },
  { kind: "synonym", question: "How do I tell my neighbour about Jesus?", must: ["apologetics"] },
  { kind: "synonym", question: "Why would a loving God allow children to suffer?", must: ["apologetics"] },
  { kind: "synonym", question: "I feel far from God lately. What should I do?", must: ["personal"] },
  { kind: "synonym", question: "How can I stop losing my temper with my kids?", must: ["personal"] },
  { kind: "synonym", question: "Is it wrong to be proud of my physique?", must: ["personal"] },
  { kind: "synonym", question: "How do I keep going when I'm exhausted and discouraged?", must: ["personal"] },
  { kind: "synonym", question: "Walk me through the first chapter of Ephesians.", must: ["scripture"] },
  { kind: "synonym", question: "Summarize the story of Joseph and his brothers.", must: ["scripture"] },
  { kind: "synonym", question: "What's the main point of the book of Jonah?", must: ["scripture"] },
  { kind: "synonym", question: "Explain the parable of the prodigal son.", must: ["scripture"] },
  { kind: "synonym", question: "Is the Holy Spirit a person or a force?", must: ["doctrine"] },
  { kind: "synonym", question: "Do Christians still have to keep the Ten Commandments?", must: ["doctrine"] },
  { kind: "synonym", question: "When did the church begin?", must: ["history", "doctrine"] },
  { kind: "synonym", question: "What did the early Christians believe about Jesus?", must: ["history"] },
  { kind: "synonym", question: "Why do Protestants and Catholics disagree?", must: ["history", "doctrine"] },

  // Follow-ups: only the earlier question gives the subject.
  { kind: "follow-up", previous: ["What does the Greek word for love in John 3:16 mean?"], question: "And in John 21:15?", must: ["languages"] },
  { kind: "follow-up", previous: ["What does the Greek word for love in John 3:16 mean?"], question: "What about the Hebrew equivalent?", must: ["languages"] },
  { kind: "follow-up", previous: ["What is the evidence for the resurrection?"], question: "How would a skeptic respond to that?", must: ["apologetics"] },
  { kind: "follow-up", previous: ["What happened at the Council of Nicaea?"], question: "Why was it called?", must: ["history"] },
  { kind: "follow-up", previous: ["What is justification by faith?"], question: "How is that different from sanctification?", must: ["doctrine"] },
  { kind: "follow-up", previous: ["How can I pray when I'm anxious?"], question: "Can you give me some verses for that?", must: ["personal"] },
  { kind: "follow-up", previous: ["Explain Romans 8:28 in its context."], question: "What about verse 29?", must: ["scripture"] },
  { kind: "follow-up", previous: ["Who wrote the book of Hebrews?"], question: "Why is it disputed?", must: ["history"] },
  { kind: "follow-up", previous: ["What does the Bible teach about baptism?"], question: "Why do some churches baptise babies?", must: ["doctrine"] },
  { kind: "follow-up", previous: ["How do I share the gospel with a Muslim friend?"], question: "What if he asks about the Trinity?", must: ["apologetics", "doctrine"] },
  { kind: "follow-up", previous: ["What does hesed mean in Psalm 136?"], question: "Tell me more.", must: ["languages"] },

  // Ambiguous wording.
  { kind: "ambiguous", question: "What does the Bible say about money?", must: ["personal"] },
  { kind: "ambiguous", question: "Is it okay to get a tattoo?", must: ["personal"] },
  { kind: "ambiguous", question: "What does the Bible say about anger?", must: ["personal"] },
  { kind: "ambiguous", question: "Can Christians drink alcohol?", must: ["personal"] },
  { kind: "ambiguous", question: "What is sin?", must: ["doctrine"] },
  { kind: "ambiguous", question: "Who is God?", must: ["doctrine"] },
  { kind: "ambiguous", question: "Grace", must: ["doctrine"] },
  { kind: "ambiguous", question: "Love your enemies — really?", must: ["scripture"] },
  { kind: "ambiguous", question: "What are angels?", must: ["doctrine"] },
  { kind: "ambiguous", question: "Why are there so many denominations?", must: ["history"] },

  // Several subjects at once.
  { kind: "multi", question: "What does the Hebrew word for 'day' in Genesis 1 tell us about the age of the earth, and why do Christians disagree?", must: ["languages", "doctrine", "apologetics"] },
  { kind: "multi", question: "How does archaeology support the reliability of the Gospels, and how can I use that when sharing my faith?", must: ["history", "apologetics"] },
  { kind: "multi", question: "What does repentance mean in Greek, and how do I actually live it out?", must: ["languages", "doctrine", "personal"] },
  { kind: "multi", question: "Explain Romans 6 and what it means for my struggle with lust.", must: ["scripture", "personal"] },
  { kind: "multi", question: "Was Daniel written in the 6th century BC, and what does that mean for prophecy?", must: ["history", "apologetics"] },
  { kind: "multi", question: "How did the Reformers understand justification, and is it biblical?", must: ["history", "doctrine"] },
  { kind: "multi", question: "What did first-century Jews expect the Messiah to be, and how did Jesus fulfil it?", must: ["history", "doctrine"] },
  { kind: "multi", question: "Is the resurrection historical, and what does it mean for my grief?", must: ["apologetics", "personal"] },
  { kind: "multi", question: "What does 'logos' mean in John 1, and why does it matter for the deity of Christ?", must: ["languages", "doctrine"] },
  { kind: "multi", question: "How should a Christian athlete think about competition and pride?", must: ["personal"] },

  // Plain questions (should keep working).
  { kind: "plain", question: "What does John 3:16 mean?", must: ["scripture"] },
  { kind: "plain", question: "What is the Trinity?", must: ["doctrine"] },
  { kind: "plain", question: "What are the Dead Sea Scrolls?", must: ["history"] },
  { kind: "plain", question: "How do I answer an atheist?", must: ["apologetics"] },
  { kind: "plain", question: "What does the Greek word agape mean?", must: ["languages"] },
  { kind: "plain", question: "How can I grow in prayer?", must: ["personal"] },
  { kind: "plain", question: "Who was Moses?", must: ["scripture"] },
  { kind: "plain", question: "What is the gospel?", must: ["doctrine"] },
  { kind: "plain", question: "Romans 8:28", must: ["scripture"] },
  { kind: "plain", question: "Is the Bible reliable?", must: ["apologetics"] },
];
