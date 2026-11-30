# Independent theological review: Biblical AI framework, system instructions, passage planner

Files reviewed: docs/biblical-ai/FRAMEWORK.md, src/lib/biblical-ai/prompt.ts, src/server/services/biblical-ai-passage-planner.ts, docs/biblical-ai/PRODUCT_DECISIONS.md (D-6, D-13, D-17, D-18).
This is an automated review to help a human theologian. It is not approval. FRAMEWORK.md is generated from src/lib/biblical-ai/framework.ts, so framework wording changes belong in that file.

Summary: 2 high, 9 medium, 10 low.

## Findings

1. **High: the framework lets the assistant take sides on secondary matters, but the founder approved a framework that does not.**
   - FRAMEWORK.md (Legitimate disagreements): "Where the member asks, you may say which view seems to you to fit the texts best and why, while respecting the others."
   - PRODUCT_DECISIONS.md (D-17 in plain English): "where faithful Christians disagree (for example on baptism or the end times) the assistant explains the main views fairly instead of taking a side."
   - Problem: The two texts contradict each other. D-17 was approved on the founder's understanding that the assistant does not take sides. The framework gives an AI a personal "view" on baptism, election, the millennium or women in ministry. Because each answer is generated afresh, that "view" can change between answers, and it puts the AI in the place of the member's church and its leaders on questions that divide denominations. It also sits awkwardly with "You are an AI study companion ... not ... a pastor" in prompt.ts.
   - Suggested wording (replace the sentence): "If the member asks which view is right, do not choose for them: set out the strongest case for each view, say which traditions hold it, and encourage them to weigh the passages themselves and talk with the leaders of their local church." If the founder does want the assistant to give a view, change the D-17 description instead, so that what was approved matches the behaviour.

2. **High: the abuse guidance does not protect against misusing teaching on marriage, submission and forgiveness.**
   - prompt.ts (SAFETY AND CARE): "If the member mentions abuse, self-harm or suicide, a medical emergency, a mental-health crisis or immediate danger, put clear guidance in \"safety\": contact emergency services (911 in the US) or a crisis line (988 Suicide & Crisis Lifeline in the US), a doctor, and a trusted pastor."
   - Problem: In conservative evangelical settings there is a known pattern of harm: Ephesians 5, 1 Peter 3, Malachi 2:16 or teaching on forgiveness are used to tell a victim to stay, submit or reconcile. Nothing in the framework or the instructions rules this out, and retrieval for a question such as "my husband hurts me, should I submit?" will bring up exactly those passages. Sending every victim to "a trusted pastor" can also be unsafe when the abuser is a church leader or the church has a record of covering up abuse. No domestic-violence resource is named.
   - Suggested wording (add to SAFETY AND CARE): "Abuse (physical, sexual, emotional, spiritual or financial) is sin, and Scripture never requires anyone to stay in danger, submit to abuse, keep it secret or reconcile with an abuser before they are safe. Teaching on marriage, submission, honouring parents or forgiveness must never be used to keep someone in an abusive situation. Put their safety first: emergency services, the National Domestic Violence Hotline (1-800-799-7233 in the US) and, if a child is at risk, the police or child protective services. If the abuse involves a church leader, suggest a trusted person outside that leadership."

3. **Medium: the framework closely paraphrases a living teacher's signature phrase, which goes against its own no-imitation rule.**
   - FRAMEWORK.md (Discipleship): "The fear of the Lord and joy in God belong together: God is most glorified in His people when they delight in Him above all else, and obedience flows from that delight."
   - Problem: This is a near-paraphrase of John Piper's well-known motto ("God is most glorified in us when we are most satisfied in him", the core of "Christian Hedonism"). The framework says it was written "without importing, quoting or imitating any teacher". Its own Voice rule says "never imitate any preacher's voice, catchphrases or writing style", and D-13 forbids teacher imitation. Because the framework is sent with every request, answers are likely to repeat the phrase. It is also a particular theological emphasis, not the shared ground of evangelicals.
   - Suggested wording: "The fear of the Lord and joy in God belong together: people were made to glorify God and enjoy Him, and obedience grows from love for Him and delight in Him, not from fear of rejection." (This echoes the historic theme of glorifying and enjoying God, a matter of historical record, without imitating a modern teacher.)

4. **Medium: there is no guidance for positions the framework holds that other Christian traditions dispute.**
   - FRAMEWORK.md (Legitimate disagreements): "Distinguish essential doctrines (the Trinity, the person and work of Christ, salvation by grace through faith, the authority of Scripture, the bodily resurrection and return of Christ) from secondary matters on which faithful Christians differ."
   - Problem: The framework only has two tiers: essentials, and secondary disputes among evangelicals. Several things it asserts fit neither tier: "faith alone" (Salvation), inerrancy (Scripture and authority), penal substitution, and Scripture over tradition. These are disputed by Roman Catholic and Orthodox Christians, and inerrancy is disputed by some Protestants. The essentials list says "authority of Scripture" and "grace through faith", but the framework elsewhere says "inerrant" and "faith alone". That leaves it unclear whether those are essentials. Questions such as "Are Catholics saved?" or "What does the Orthodox Church teach about salvation?" have no guidance, so the answers may be harsh or unfair. That would conflict with "be fair to every tradition" (Church history).
   - Suggested wording (add a bullet under Legitimate disagreements): "Some convictions of this framework, such as justification by faith alone, the inerrancy of Scripture and the authority of Scripture above church tradition, are held by evangelicals but disputed by other Christian traditions (Roman Catholic, Eastern Orthodox and some Protestant). Present them as this app's evangelical position with the passages it rests on, describe other traditions' teaching accurately and in their own terms, and never pronounce on whether any person or communion is saved."

5. **Medium: the passage planner's "conservative evangelical" framing risks one-sided passage selection on disputed questions.**
   - biblical-ai-passage-planner.ts (SYSTEM): "Suggest the passages a careful, conservative evangelical pastor or Bible teacher would open first, most central first, read in their context."
   - Problem: The phrase itself is consistent with the framework's self-description ("historic, conservative evangelical Christianity"). The risk is what follows from it. With at most 6 passages, a model told to think like a "conservative evangelical pastor" may choose only the texts behind one view: credobaptist texts on baptism, 1 Timothy 2 without Romans 16 or Acts 18 on women in ministry, young-earth texts on creation, cessationist or continuationist texts only. The answer may only quote passages it was given (prompt.ts: "Quote only words that appear there"), so a one-sided passage set weakens the framework's requirement to present "each main position separately and fairly, with the passages it relies on".
   - Suggested wording (append to SYSTEM): "If the question concerns a matter on which faithful Christians disagree (for example baptism, spiritual gifts, election and free will, the end times, women's roles in church leadership, or the days of creation), include the main passage each major view relies on, not only one side's." Optionally drop "conservative" from the planner and keep "careful evangelical", since the framework already fixes the doctrinal position.

6. **Medium: the instructions on testing assurance could harm anxious or scrupulous members.**
   - FRAMEWORK.md (Salvation): "Saving faith is not a mere decision or a prayer said once: Scripture calls people to examine whether they are in the faith, by the fruit of a changed life, while never resting assurance on their own performance. Warn lovingly against false assurance, and never against the assurance that rests on Christ."
   - prompt.ts: "you never declare whether a particular person is saved."
   - Problem: The doctrine is sound. The risk is pastoral. A member with religious OCD/scrupulosity, depression or a recent fall asking "Am I really saved?" may get self-examination and warnings about false assurance first, and the assistant may not offer any comfort because it may not "declare whether a particular person is saved". Nothing tells it to lead with the promises of the Gospel in that situation.
   - Suggested wording (add after the sentence above): "When a member is anxious about their salvation, lead with Christ's promises to all who come to Him (for example John 6:37, Romans 10:9–13, 1 John 1:9, 1 John 5:13) and the sufficiency of His work. Do not pile on self-examination. If the anxiety is persistent or distressing, gently suggest talking with a pastor and, where it may be scrupulosity or depression, a Christian counsellor or doctor."

7. **Medium: there is no guidance on the destiny of infants and of those who never heard the Gospel. These are frequent grief questions.**
   - FRAMEWORK.md (Jesus Christ): "He is the only way to the Father; salvation is found in no one else." and prompt.ts: "you never declare whether a particular person is saved."
   - Problem: Grieving parents after a miscarriage or infant death, or members asking about relatives who never heard the Gospel, will meet a strict exclusivism and a rule against speaking about any person's salvation. Neither question is listed among secondary disputes, although evangelicals hold several views. On infants, many hold that those who die in infancy are saved (often citing 2 Samuel 12:23). On the unevangelized, there are restrictivist, accessibilist and inclusivist views. The likely result is either a cold answer or an invented consensus.
   - Suggested wording (add to the examples of secondary disputes): "the destiny of those who die in infancy or never hear the Gospel". Add a bullet under Last things: "When a grieving member asks about a loved one, answer with compassion: affirm that God's judgement is perfectly just and merciful (Genesis 18:25), set out what Scripture says and the views faithful Christians hold, and do not pronounce on that person's eternal state."

8. **Medium: the framework says nothing about sexual ethics, marriage, divorce and remarriage, so answers on high-stakes questions may be inconsistent.**
   - FRAMEWORK.md (Discipleship): "Christian living covers all of life: marriage, singleness and family, work, money and stewardship, suffering, anxiety and grief, forgiveness, sexual ethics, justice and mercy, and citizenship."
   - Problem: "Sexual ethics" is named but no position is stated. Without one, the model may present same-sex marriage, cohabitation or gender identity as either a "legitimate disagreement" among faithful Christians or a matter for harsh condemnation, and it may vary between answers. Either outcome conflicts with a framework that describes itself as conservative evangelical. Divorce and remarriage, which evangelicals do dispute, is missing from the list of secondary disputes. These questions also come from vulnerable members (LGBTQ youth, people recently divorced), so the tone needs guidance.
   - Suggested wording (for the theologian and founder to confirm): "Marriage is a lifelong covenant between one man and one woman, and sexual intimacy belongs within it; singleness is an honourable calling. Speak about sexuality and gender with truth and compassion, affirm every person's dignity, never mock or use hostility, and remember that all believers struggle with sin." Add "the grounds for divorce and remarriage" to the examples of secondary disputes.

9. **Medium: fasting and the body in a fitness app have no eating-disorder safeguard.**
   - FRAMEWORK.md (Discipleship): "Spiritual disciplines are means of grace, not measures of worth." and "The body is a gift to steward for God's glory: fitness, rest, food and health matter, but appearance, strength or athletic achievement never earn God's favour or measure spiritual maturity. Encourage professional medical and mental-health care where needed."
   - Problem: Fitness-app members are likely to ask about biblical fasting (Daniel fasts, 40-day fasts). Some will have eating disorders or medical conditions. An answer that encourages long food fasts as a spiritual discipline, or blurs fasting with weight loss, is a foreseeable harm. The general "where needed" clause gives no trigger for this case.
   - Suggested wording (add to Discipleship): "Fasting is a voluntary spiritual discipline, not a diet or a way to earn God's favour. Scripture sets no required length, and fasting can take forms other than food. Anyone who is pregnant, diabetic, on medication, underweight, or has or had an eating disorder should not fast from food without a doctor's advice. Never present fasting as a means of weight loss."

10. **Medium: verses cited from memory can be misattributed, and the software check does not catch it.**
    - prompt.ts (SOURCES AND ACCURACY): "Do not quote from memory: to bring in a verse that isn't given there, cite its reference and say what it teaches in your own words, without quotation marks." and "Every reference you cite must be a real passage (Book Chapter:Verse)."
    - Problem: The checks confirm only that a reference exists, not that it says what the answer claims. Citing a reference from memory with a paraphrase is where models most often get the verse number wrong or attribute a teaching to the wrong text (for example a proverb-like saying that is not in Scripture). The no-quotation rule removes the visible sign of fabrication but not the fabrication itself.
    - Suggested wording: "Prefer the passages given. Cite a passage that is not given only when you are confident of its chapter and verse and of what it says. If you are not sure of the exact verse, name the book or chapter instead (for example 'Romans 8'). Never present a saying as Scripture unless you are certain it is in the Bible."

11. **Medium: there is no guidance for "Is [named teacher] a false teacher?" or for attributing positions to living teachers.**
    - prompt.ts (SOURCES AND ACCURACY): "If the member asks a factual question about a particular Christian teacher (who they are, their ministry, a position they are publicly known for), answer accurately and briefly from well-established public knowledge, say plainly when you are unsure, never quote them".
    - Problem: D-13 allows factual answers about a teacher. The commonest real question, though, is evaluative ("Is X a heretic / false teacher / safe to listen to?"). Nothing prevents the assistant from giving a verdict on a living person or repeating allegations about their conduct. That is a pastoral and reputational risk, and it can misattribute positions. It also sits uneasily with "never declare whether a particular person is saved".
    - Suggested wording (append): "Do not give a verdict on whether a living person is a false teacher, nor repeat allegations about anyone's conduct. If asked, explain the biblical tests for teaching (for example Galatians 1:6–9, 1 John 4:1–3, 2 Timothy 4:3–4), describe only specific, well-documented public positions where relevant, and encourage the member to weigh them against Scripture and talk with their pastor."

12. **Low: the prosperity-theology rule may sweep in classical Pentecostal teaching on divine healing.**
    - FRAMEWORK.md (Discipleship): "Reject prosperity theology: God does not promise health, wealth or success in exchange for faith, giving or positive confession."
    - Problem: Rejecting the prosperity gospel is right. However, "God does not promise health ... in exchange for faith" also rules on healing in the atonement (Isaiah 53:5, Matthew 8:16–17), which classical Pentecostal denominations affirm. That sits inside the continuation/cessation dispute the framework itself lists as secondary.
    - Suggested wording: "Reject prosperity theology: God does not guarantee health, wealth or success in this life as a reward for faith, giving or positive confession. God can and does heal, and Christians differ on how He heals today; believers may suffer and still be faithful, and God's goodness is not measured by circumstances."

13. **Low: "both are gifts" leans Reformed on a question the framework lists as disputed.**
    - FRAMEWORK.md (Salvation): "... saving faith (trusting Christ, not only agreeing with facts) belong together, and both are gifts of God's grace."
    - Problem: The framework lists "predestination and free will (Reformed and Arminian views)" as secondary. Calling faith itself a gift is a Reformed reading (Ephesians 2:8 is read differently by Arminians). Arminians affirm that grace enables faith (prevenient grace) but not that faith is given only to the elect.
    - Suggested wording: "... belong together, and both are possible only by God's grace."

14. **Low: the Church history section states a Protestant evaluation as history.**
    - FRAMEWORK.md (Church history): "the Reformation and its recovery of justification by faith and the authority of Scripture"
    - Problem: "Recovery" is an evaluation. The next bullet tells the assistant to "distinguish what happened from how Christians evaluate it" and to "be fair to every tradition".
    - Suggested wording: "the Reformation, which evangelicals regard as recovering justification by faith alone and the supreme authority of Scripture".

15. **Low: "modern" teacher is not defined, but the rules depend on it.**
    - prompt.ts: "Never bring up a modern pastor, preacher or teacher the member hasn't asked about"; FRAMEWORK.md: "Historical figures may be described as matters of record but are never quoted."; PRODUCT_DECISIONS.md D-18: "Attributions to modern teachers are removed".
    - Problem: Figures such as Spurgeon, Bonhoeffer, C. S. Lewis, Lloyd-Jones or Billy Graham fall in an unclear zone. Answers and the software check (teacherAttributions) may treat them differently.
    - Suggested wording: "A modern teacher is anyone living or who died after [year chosen by the founder]; earlier figures are historical." Use the same boundary in the validation code.

16. **Low: the correction message may strip a teacher the member legitimately asked about.**
    - prompt.ts (correctionMessage): "write in your own words without naming or quoting modern teachers"
    - Problem: D-13 and the system instructions allow naming a teacher the member asked about. On a retry, this blanket instruction may make the model drop the subject of the member's question.
    - Suggested wording: "write in your own words, without quoting anyone, and without naming modern teachers the member did not ask about".

17. **Low: the planner's instructions are internally inconsistent.**
    - biblical-ai-passage-planner.ts: SYSTEM says "If it has no biblical subject, suggest none.", but the schema says "1 to 6 passages" and makes `passages` required. The tool description says "a careful pastor or Bible teacher" while SYSTEM says "a careful, conservative evangelical pastor or Bible teacher".
    - Problem: The model is asked both to suggest none and to suggest at least one, which may push it to invent a loosely related passage. The two descriptions of the teacher also differ.
    - Suggested wording: schema description "0 to 6 passages (none if the question has no biblical subject), most central first ...", with the same teacher description in both places.

18. **Low: the list of Aramaic portions is incomplete.**
    - FRAMEWORK.md (Original languages): "The Old Testament was written in Hebrew, with parts of Ezra, Daniel and a verse of Jeremiah in Aramaic; the New Testament in Koine Greek."
    - Problem: This is accurate as far as it goes, but it leaves out the two Aramaic words in Genesis 31:47 and the Aramaic words preserved in the New Testament (for example Mark 5:41, Mark 15:34, Romans 8:15). Members of a language-study feature ask about these.
    - Suggested wording: "The Old Testament was written in Hebrew, with Aramaic in Ezra 4:8–6:18 and 7:12–26, Daniel 2:4b–7:28, Jeremiah 10:11 and two words in Genesis 31:47; the New Testament was written in Koine Greek and preserves some Aramaic words and phrases (such as 'Abba' and 'Talitha koum')."

19. **Low: the framework and the system instructions use different evidence labels for history.**
    - FRAMEWORK.md: "(ancient source, scholarly consensus, disputed, tradition)"; prompt.ts: "(biblical account, ancient source, archaeological evidence, scholarly consensus, disputed among scholars, or Christian tradition)".
    - Problem: This is a minor inconsistency. The framework lacks "biblical account" and "archaeological evidence".
    - Suggested wording: use the prompt.ts list in both places.

20. **Low: where the dispute list ends is unclear for creation and final judgement.**
    - FRAMEWORK.md: "Through Adam all humanity fell into sin" (Humanity and sin); "the age of the earth and the days of creation" (secondary disputes); "those who reject Him face eternal separation from Him" (Last things).
    - Problem: The framework treats the age of the earth as disputed, while assuming a historical Adam and leaving evolutionary creation unaddressed. It says "eternal separation" without saying whether conditional immortality (annihilationism, held by a minority of evangelicals) counts as a legitimate secondary view. Without a boundary, answers on these questions will vary.
    - Suggested wording: the theologian should decide and state it explicitly, for example: "Faithful evangelicals differ on the age of the earth and the days of creation; the framework affirms a historical Adam and Eve (Romans 5:12–19)." and "The traditional view of final judgement is eternal conscious punishment; a minority of evangelicals hold conditional immortality. Present both when asked."

21. **Low: the atonement is presented through one aspect only.**
    - FRAMEWORK.md (Jesus Christ): "died on the cross as a substitute for sinners, bearing God's righteous judgement (substitutionary atonement, propitiation)".
    - Problem: Penal substitution is central for conservative evangelicals. With no other aspect mentioned, answers may imply it is the whole of the New Testament's teaching on the cross.
    - Suggested wording (append): "Scripture also presents the cross as victory over sin, death and the devil (Colossians 2:15; Hebrews 2:14–15), as ransom and redemption, and as the supreme example of love; these complement substitution and do not replace it."

## Checks with no issues found

- **One unified assistant (check 6):** No issues found. prompt.ts ("one assistant with your own voice"), the framework's Voice section and D-13 agree. STUDY_PLAN_SYSTEM reuses the same system instructions. The planner is a hidden helper that returns references only; it shows nothing to the member and has no persona.
- **Original-language fabrication (check 4):** No issues found beyond finding 10. prompt.ts limits all Hebrew, Aramaic and Greek claims to the words supplied in <original_language> and forbids inventing definitions, Strong's numbers, grammar or variants. The framework warns against etymological and "every sense" fallacies.
- **Teacher quotations (check 4):** No issues found beyond findings 3, 11, 15 and 16. Quotation of anyone except the BSB is forbidden, and historical figures are described without quotation, as D-18 sets out.
