import { describe, expect, it } from "vitest";
import { matchTopics, rankTopics } from "@/lib/biblical-ai/topic-match";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
import { termWeight } from "@/server/bible/question-vocabulary";
import { correctSpelling } from "@/server/bible/spelling";
import { retrieveScripture, withoutDeclined } from "@/server/services/biblical-ai-retrieval";
import { routeWithData, weighsTeaching } from "@/server/services/biblical-ai-routing";

/**
 * Phase 5, after the live pilot: how a question's wording reaches the curated topics, written from the two retrieval
 * defects the pilot showed (a gospel question given verses that only contain the word "Christian"; a question about a
 * child's illness given passages on friendship and on God's power) and the causes found behind them. Every question
 * here was written for these tests; none comes from a frozen evaluation set.
 */

const ids = (question: string, max = 3) => matchTopics(question, max, termWeight).map((m) => m.topic.id);
/** The topics a question is ranked onto by its words alone, beside those it names (as the retrieval asks, without passage words). */
const ranked = (question: string) => rankTopics(question, termWeight, undefined, 3, 0.5, matchTopics(question, 2, termWeight)).map((m) => m.topic.id);
const sent = (question: string, depth: "quick" | "standard" | "deep" = "standard", extra: Partial<Parameters<typeof retrieveScripture>[1]> = {}) =>
  retrieveScripture(question, { depth, areas: ["scripture"], ...extra }).references;

describe("the words of a question that are not its subject", () => {
  it("a contraction is its first word: \"he'll\" is not hell, \"we'd\" is not wed", () => {
    expect(ids("My dad says he'll never go back to church")).not.toContain("hell");
    expect(ids("We'd like to read the Bible together as a family")).not.toContain("marriage");
  });

  it("who said something, whose something it is, and when it happened name no topic by themselves", () => {
    expect(ids("My friend said our pastor mentioned it on Sunday")).toEqual([]);
    const child = ids("If God is good, why does my best friend's little boy have leukemia?");
    expect(child).not.toContain("friendship");
    // …but a person who is the subject still counts.
    expect(ids("My kids won't listen to me")).toContain("parenting");
    expect(ids("Is it wrong to work on Sunday?")).toContain("rest-sabbath");
  });

  it("a book's number or a verse is read as a reference: \"John 1:1\" is not 1 John, \"Romans 8\" is Romans 8", () => {
    expect(ids("What does John 1:1 mean?")).not.toContain("book-1jn");
    expect(ids("Can you explain Romans 8 to me?")[0]).toBe("np-romans-8");
  });

  it("an alias's words must stand together in one sentence, not one in each of two", () => {
    expect(ids("I might lose my job. Does salvation depend on works?")).not.toContain("assurance");
    expect(ids("Can I lose my salvation?")[0]).toBe("assurance");
  });

  it("a word that only resembles a quality's name does not name it (\"every single morning\", \"sick of my job\")", () => {
    expect(ids("She reads her Bible every single morning")).not.toContain("dating");
    expect(ids("What does the Bible say about singleness?")).toContain("dating");
    expect(ids("I am sick of my job")).not.toContain("healing");
    expect(matchTopics("sickness", 3, termWeight).map((m) => m.topic.id)).toContain("healing");
  });
});

describe("the longest reading wins", () => {
  it("a topic matched inside a stronger, longer phrase is not a second subject", () => {
    expect(ids("I hate my job")).toEqual(["work-creation"]);
    expect(ids("What does Job teach about suffering?")[0]).toBe("ev-job");
    expect(ids("I have no friends")).toEqual(["loneliness"]);
    expect(ids("What is the fear of the Lord?")).not.toContain("fear");
  });

  it("\"good and all-powerful\" names the problem of evil, not God's power on its own", () => {
    const got = ids("If God is good and all-powerful, why does a four-year-old get leukemia?");
    expect(got[0]).toBe("problem-of-evil");
    expect(got).not.toContain("god-omnipotent");
  });
});

describe("topics added and split after the pilot (pending theological review)", () => {
  it("rest for the weary is not the Sabbath law", () => {
    expect(ids("I'm so tired and burned out")).toEqual(["rest-weary"]);
    expect(sent("I'm so tired and burned out. Two jobs, three kids.")[0]).toBe("Matthew 11:28–30");
    expect(sent("I'm so tired and burned out. Two jobs, three kids.")).not.toContain("Exodus 20:8–11");
  });

  it("healing, the prosperity message and testing teachers each have their passages", () => {
    expect(ids("Will God heal my mom's cancer if I pray hard enough?")).toContain("healing");
    expect(ids("Is seed faith giving in the Bible?")).toContain("prosperity-teaching");
    expect(ids("How do I spot false teachers?")[0]).toBe("testing-teaching");
    expect(ids("Does anyone know the day or hour Jesus comes back?")[0]).toBe("second-coming");
    expect(ids("I came back to church last month")).not.toContain("second-coming");
    expect(ids("Who decided which books went in the Bible? I heard it was Constantine.")).toContain("scripture-canon");
  });

  it("a member whose relative has died is given the passages on grief, not on the death of Christ", () => {
    for (const q of ["Why did my son die?", "My son died last year and I can't pray", "I lost my husband in March"]) expect(ids(q)[0], q).toBe("grief");
    expect(sent("Why did my son die?")).not.toContain("Isaiah 53:4–12");
    // The same words about the Son of God are not about a bereavement.
    expect(ids("Why did the Son of God have to die?")).not.toContain("grief");
    expect(ids("My friend thinks Jesus didn't really die")).not.toContain("grief");
  });

  it("every exact form and phrase belongs to its topic's wordings", () => {
    for (const t of TOPICS) {
      for (const e of t.exact ?? []) expect(t.aliases, t.id).toContain(e);
      for (const p of t.phrases ?? []) expect(p.split(" ").length, `${t.id}: ${p}`).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("people of today named in a question", () => {
  it("are found by their capitals and an unfamiliar surname, and Bible names are left alone", async () => {
    const { personNameSpans } = await import("@/server/bible/person-names");
    const names = (q: string) => personNameSpans(q).map(([a, b]) => q.slice(a, b));
    expect(names("My mum watches Joel Osteen every single morning. Should I be worried?")).toEqual(["Joel Osteen"]);
    expect(names("What does T.D. Jakes believe about the Trinity?")).toEqual(["T.D. Jakes"]);
    expect(names("Who was Paul Crouch, and how should Christians think about his legacy?")).toEqual(["Paul Crouch"]);
    expect(names("What is Kenneth Copeland's teaching on faith?")).toEqual(["Kenneth Copeland's"]);
    expect(names("Pastor Rick Warren said something about purpose")).toEqual(["Pastor Rick Warren"]);
    expect(names("I asked my friend Sarah Thompson about it")).toEqual(["Sarah Thompson"]);
    for (const q of [
      "Did John Mark write the second Gospel?",
      "Why did Mary Magdalene go to the tomb?",
      "Is the King James Bible the most accurate?",
      "What did Jesus Christ mean by the Holy Spirit?",
      "Did Simon Peter deny Jesus three times?",
      "What do Roman Catholics believe about Mary?",
      "Is the Old Testament God different from the New Testament God?",
      "Was Pontius Pilate a real person?",
      "What happened on Good Friday?",
      "The Lord Jesus said to take up the cross. What does Luke say?",
      // Title Case says nothing about names.
      "What Does The Bible Say About Forgiving A Cheating Spouse",
    ])
      expect(names(q), q).toEqual([]);
  });

  it("their names match no topic and are searched for nowhere: Joel Osteen is not the book of Joel", () => {
    const got = sent("My mum watches Joel Osteen every single morning. Should I be worried?");
    expect(got.some((r) => r.startsWith("Joel "))).toBe(false);
    // A question that weighs a teacher is given, first, how teaching is tested.
    expect(got.slice(0, 2)).toEqual(["Acts 17:10–12", "1 Thessalonians 5:19–22"]);
    expect(sent("Who was Paul Crouch, and what did he teach?").some((r) => r.startsWith("Acts 9") || r.startsWith("Acts 13"))).toBe(false);
    expect(routeWithData("My youth group watches Michael Todd clips every week. Is his preaching biblically solid?").areas).toContain("doctrine");
    expect(sent("Is Creflo Dollar a prosperity gospel preacher?", "quick")).toContain("1 Timothy 6:3–10");
  });

  it("are never \"corrected\" into Bible words, and everyday words are not turned into Bible words two edits away", () => {
    expect(correctSpelling("What do T.D. Jakes and Benny Hinn teach?")).toBe("What do T.D. Jakes and Benny Hinn teach?");
    expect(correctSpelling("is taking creatine a sin")).toBe("is taking creatine a sin");
    expect(correctSpelling("what will my legacy be")).toBe("what will my legacy be");
    // Names and long words are still corrected two edits away; one edit as before.
    expect(correctSpelling("Habbakuk was a prophet")).toBe("Habakkuk was a prophet");
    expect(correctSpelling("the ressurection of Jesus")).toBe("the resurrection of Jesus");
    expect(correctSpelling("is the trinty actually real")).toBe("is the trinity actually real");
  });
});

describe("how much of a topic a question is given", () => {
  it("a question that names one topic is given more of it, not verses that only share a word (pilot K-011)", () => {
    const got = sent("how do i become a christian. like what do i actually have to do", "quick");
    expect(got.slice(0, 4)).toEqual(["1 Corinthians 15:1–8", "Romans 1:16–17", "John 3:16–18", "Ephesians 2:1–10"]);
  });

  it("the main topic of a question about a child's illness is the problem of evil (pilot K-065)", () => {
    const got = sent("If God is good and all-powerful, why does my best friend's four-year-old have leukemia? I'm angry.", "deep");
    expect(got.slice(0, 2)).toContain("Genesis 50:15–21");
    expect(got).toContain("Romans 8:18–28");
    for (const friendship of ["Proverbs 27:5–17", "Proverbs 13:20"]) expect(got).not.toContain(friendship);
  });

  it("a passage the planner chose that is longer than the room left is cut to fit, not dropped for the next one", () => {
    const got = sent("is the second version different?", "quick", { suggested: ["Exodus 20:1–17", "Deuteronomy 5:1–21", "Deuteronomy 5:22–33"] });
    expect(got[0]).toBe("Exodus 20:1–16");
    expect(got[1]).toMatch(/^Deuteronomy 5:\d+–(?:1\d|2[01])$/);
    expect(got).not.toContain("Deuteronomy 5:22–33");
  });

  it("the answer a member says they do not want is not what is looked for", () => {
    expect(withoutDeclined('Why did this happen? Please don\'t just say "God has a plan." I want to think it through.')).toBe("Why did this happen? Please don't just say  I want to think it through.");
    expect(withoutDeclined("Don’t tell me “everything happens for a reason”. Why?")).toBe("Don’t tell me . Why?");
    // Other quoted words are part of the question.
    const kept = 'What does "born again" mean? My pastor said "you must be born again".';
    expect(withoutDeclined(kept)).toBe(kept);
  });
});

describe("a question that weighs a teacher or a ministry, in members' words", () => {
  it("is recognised when it asks whether something is legitimate or what a verse really means", () => {
    expect(weighsTeaching("A ministry keeps mailing my grandpa prayer cloths saying he'll miss his miracle unless he sends money. Is this legit?")).toBe(true);
    expect(weighsTeaching("Whenever someone questions him our pastor says touch not the Lord's anointed. Is that what that verse means?")).toBe(true);
    expect(weighsTeaching("What does Paul say about love?")).toBe(false);
    expect(weighsTeaching("My pastor says hi to everyone")).toBe(false);
  });
});

describe("everyday wording about the gospel and salvation (pending theological review)", () => {
  it("the death of Christ, why he came and who he is are told apart from a bereavement and from his return", () => {
    for (const q of ["Why did God's Son have to die?", "Why was the cross necessary?", "Why did the Father send his Son to die?"]) expect(ids(q)[0], q).toBe("christ-atonement");
    for (const q of ["Why did God send his Son to die for us?", "What did Jesus accomplish on the cross?"]) expect(ids(q), q).toContain("christ-atonement");
    for (const q of ["Why did God's Son have to die?", "Why did God send his Son to die for us?", "Why did the Father send his Son to die?"]) {
      expect(ids(q), q).not.toContain("grief");
      expect([...ids(q), ...ranked(q)], q).not.toContain("suicide-life");
    }
    // The same words about a member's own son are a bereavement.
    expect(ids("Why did my son have to die?")[0]).toBe("grief");
    expect(ids("Why did my son have to die?")).not.toContain("christ-atonement");
    // His first coming is not his return.
    expect(ids("Why did Jesus come to earth?")[0]).toBe("christ-mission");
    expect(ids("Why did Jesus come to earth?")).not.toContain("second-coming");
    expect(ids("When will Jesus come back?")[0]).toBe("second-coming");
    expect(ids("When will Jesus come back?")).not.toContain("christ-mission");
    expect(ids("Why did God become a man?")[0]).toBe("christ-humanity");
    expect(ids("What does it mean that Jesus is Lord?")[0]).toBe("christ-deity");
    expect(ids("What does it mean that Jesus is Lord?")).not.toContain("forgiveness-god");
  });

  it("how a member asks about being saved names the gospel, and their own history does not", () => {
    for (const q of ["How do I get saved?", "What does it mean to accept Jesus?", "How do I give my life to Christ?", "How do I become a believer?", "What is salvation?", "What did Jesus save us from?"])
      expect(ids(q)[0], q).toBe("gospel");
    // "Since I got saved" is when: the question is about the family.
    expect(ids("My life has been changed since I got saved but my family doesn't see it")).not.toContain("gospel");
    expect(ids("Is my dog going to heaven?")[0]).toBe("animals");
    expect(ids("Is my dog going to heaven?")).not.toContain("gospel");
  });

  it("assurance, works, God's forgiveness, grace, telling others and coming back each have their own wording", () => {
    for (const q of ["How can I be sure I'm saved?", "Am I really saved?", "I don't know if I'm really a Christian", "How do I know I'm going to heaven?", "Can I lose my salvation?"]) expect(ids(q)[0], q).toBe("assurance");
    expect(ids("I don't know if I'm really a Christian")).not.toContain("christian-liberty");
    expect(ids("Is being a good person enough to get into heaven?")[0]).toBe("faith-works");
    const far = ids("I've done too many bad things for God to accept me");
    expect(far[0]).toBe("forgiveness-god");
    for (const not of ["problem-of-evil", "suffering-purpose"]) expect(far).not.toContain(not);
    expect(ids("What if I die with unconfessed sin?")[0]).toBe("forgiveness-god");
    expect(ids("Is salvation a free gift?")).toContain("grace");
    expect(ids("Is salvation a free gift?")).not.toContain("election");
    expect(ids("How do I explain the gospel to my friend?")[0]).toBe("evangelism");
    expect(ids("I walked away from God years ago. Can I come back?")[0]).toBe("returning-to-god");
    expect(ids("I walked away from God years ago. Can I come back?")).not.toContain("ev-enoch");
    expect(ids("What does it mean that Enoch walked with God?")[0]).toBe("ev-enoch");
  });

  it("\"another gospel\" names the testing of teaching only when someone preaches or follows one", () => {
    expect(ids("Why does Matthew say two blind men when another Gospel says one?")).not.toContain("testing-teaching");
    expect(ids("I think my church is preaching a different gospel")).toContain("testing-teaching");
  });

  it("babies who die and those who never heard are two subjects, each with its passages", () => {
    expect(ids("What happens to babies who die?")[0]).toBe("salvation-children");
    const babies = sent("What happens to babies who die?");
    expect(babies).toContain("2 Samuel 12:21–23");
    expect(babies).not.toContain("Romans 1:18–20");
    expect(ids("What happens to people who never hear about Jesus?")[0]).toBe("never-heard");
    const unreached = sent("What happens to people who never hear about Jesus?");
    expect(unreached).toContain("Romans 1:18–20");
    expect(unreached).not.toContain("2 Samuel 12:21–23");
    // A parent who has just lost a child is grieving, first.
    expect(ids("My baby died last week")[0]).toBe("grief");
  });
});

describe("topics and passages a question reaches by its words alone", () => {
  it("a topic is ranked only when one of the words names it: \"spoke\" is not the gifts, \"obeyed\" and \"Father\" are not honouring parents", () => {
    for (const not of ["spirit-gifts", "ev-samuel-call", "ev-pentecost"]) expect(ranked("My friend says God spoke to him")).not.toContain(not);
    expect(ranked("Jesus obeyed the Father in everything")).not.toContain("honor-parents");
  });

  it("the ranking does not depend on which caller asked first", () => {
    const q = "Can I be saved by being a good person?";
    const without = rankTopics(q, termWeight).map((m) => m.topic.id);
    sent(q);
    expect(rankTopics(q, termWeight).map((m) => m.topic.id)).toEqual(without);
  });

  it("beside a topic, a passage that shares one word with the question waits until the topic has had its share", () => {
    // God's forgiveness of us is not how to forgive him.
    const forgive = sent("How do I forgive him?").slice(0, 5);
    for (const gods of ["Isaiah 1:18", "Psalm 32:1–5", "Isaiah 43:25", "Colossians 2:13–14"]) expect(forgive).not.toContain(gods);
    // "Matter" is not work that matters.
    const matter = sent("Why does the resurrection matter?").slice(0, 6);
    for (const work of ["1 Corinthians 10:31", "Ecclesiastes 2:24–25", "Colossians 3:22–24", "Genesis 2:15"]) expect(matter).not.toContain(work);
  });

  it("a word inside the wording that named the topic is not looked up again by itself", () => {
    const got = sent("Why should I trust the Bible?");
    for (const trust of ["Proverbs 3:5–6", "Isaiah 26:3–4"]) expect(got).not.toContain(trust);
    expect(sent("When Jesus returns what happens to people still alive?")).not.toContain("1 John 1:5–10");
  });

  it("when something happened and the names of God are not what a passage is found on: \"last night\" is not the Last Supper", () => {
    const got = sent("Will Jesus forgive me for what I did last night?");
    expect(ids("Will Jesus forgive me for what I did last night?")[0]).toBe("forgiveness-god");
    for (const supper of ["Matthew 26:17–30", "Matthew 26:26–29", "1 Corinthians 11:23–26", "Acts 1:9–11"]) expect(got).not.toContain(supper);
    // Within the wording that named the topic "Jesus" says nothing more about which passage is meant…
    expect(sent("Do you know the day Jesus was born?")).not.toContain("Mark 10:46–52");
    // …but brought in beside the topic it does: God's glory in Jesus is, among others, the transfiguration.
    expect(sent("How was God's glory manifested in Jesus?").some((r) => /^(?:Luke 9:28|Matthew 17:1|Mark 9:2)/.test(r))).toBe(true);
    // The Last Supper itself is still found.
    expect(sent("What happened at the Last Supper?").some((r) => r.startsWith("Matthew 26:") || r.startsWith("Luke 22:") || r.startsWith("1 Corinthians 11:"))).toBe(true);
  });
});
