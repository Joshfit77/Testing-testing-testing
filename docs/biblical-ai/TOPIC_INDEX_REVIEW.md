# Curated topic and doctrine index: review package

**Status: PENDING-REVIEW.** Drafted 2026-11-30 by the engineering work, from the app's
theological framework (FRAMEWORK.md). Approved by: nobody yet. Biblical AI stays switched off until a
qualified theologian has reviewed this index together with FRAMEWORK.md (READINESS.md G-13, G-26).

This file is generated from `src/lib/biblical-ai/topic-index.ts` by `scripts/eval/write-topic-review.ts`; edit the
index, not this file. 480 topics, 1985 passages, every one checked against the BSB by a unit test.

## What the index does, and doesn't

- It chooses which BSB passages are put in front of the AI **first** when a question names a topic ("What is
  propitiation?", "the Shema", "How did Joseph forgive his brothers?"). The AI still answers from the passages' own text.
- It adds no wording, no interpretation, no teacher and no commentary. It changes nothing members see directly.
- It never replaces search: every question also gets passages from full-text search over all 66 books, references it
  names, follow-ups, cross references and verified original-language data. Questions outside the index still work.
- Measured effect (no model, no cost): on the held-out questions, recall of key passages was 93.8% with the index and
  42.8% without it. Its choices therefore shape most answers, which is why it needs your review.

## Principles the draft follows (please confirm or correct)

1. Scripture is the final authority; Christ and the gospel are central (FRAMEWORK.md).
2. Passages are given as units (a paragraph or scene), most central first, so each verse is read in its context.
3. Where Christians who hold the framework differ (baptism, the millennium, election and free will, spiritual gifts,
   women in ministry, alcohol, the Sabbath), passages used by each side are listed, so answers can present views fairly.
4. Old Testament passages are paired with their New Testament fulfilment where the New Testament itself makes the link.
5. Difficult passages (Jephthah, the Amalekites, imprecatory psalms, Hebrews 6) come with the passages that bear on
   reading them, not to explain them away.
6. Book overviews give the passages that state a book's purpose or carry its main movement.

## Added after the first draft (also pending review)

- 7 December 2026 (Phase 5, after the live pilot). Four topics were added: **Testing teachers and what they teach**,
  **Health, wealth and faith (the prosperity message)**, **Healing and prayer for the sick** and **Rest for the weary**
  (split from the Sabbath, which is now a topic of its own: a tired member had been given the fourth commandment first).
  When a member asks whether a preacher, a ministry or a teaching is sound, the first passages of "Testing teachers"
  (Acts 17:10-12, then 1 Thessalonians 5:19-22) are now placed before the other curated passages; please check that
  choice and order in particular. Wordings were added to grief (a named relative who died), the problem of evil, the
  return of Christ, the canon, the reliability of Scripture, the deity of Christ and singleness.

## Review checklist

For each group below, please mark anything to change:

- [ ] A passage that is not central to the topic, or is likely to be misread out of context.
- [ ] A central passage that is missing, or listed too low (the first three are used most).
- [ ] An imbalance where faithful Christians differ (one side's passages only).
- [ ] An alias (a phrasing) that would send a question to the wrong topic.
- [ ] A topic that should be split, merged or removed.
- [ ] Anything in tension with FRAMEWORK.md.

When the review is complete, set `approvedBy` in `TOPIC_INDEX_STATUS` (topic-index.ts) to the reviewer's name and
date, and record the decision in READINESS.md (G-13).

## God (18)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The Trinity | Matthew 28:18-20; 2 Corinthians 13:14; Deuteronomy 6:4-5; Matthew 3:16-17; John 1:1-3; John 14:16-17; 1 Peter 1:1-2 | trinity; triune; three persons; three in one; one god three; godhead; … (10 in all) | `trinity` |
| There is one God | Deuteronomy 6:4-5; Isaiah 45:5-7; 1 Corinthians 8:4-6; Isaiah 44:6-8 | only one god; monotheism; one true god; other gods | `god-one` |
| God is everywhere present | Psalm 139:7-12; Jeremiah 23:23-24; 1 Kings 8:27; Acts 17:24-28 | god everywhere; omnipresent; omnipresence; everywhere at once; escape god presence | `god-omnipresent` |
| God knows all things | Psalm 139:1-6; Psalm 147:4-5; Hebrews 4:13; Isaiah 46:9-10; 1 John 3:20 | omniscient; omniscience; god know everything; god knows future; all knowing | `god-omniscient` |
| God is all-powerful | Jeremiah 32:17; Luke 1:37; Genesis 18:14; Matthew 19:26; Job 42:2 | omnipotent; all powerful; almighty; nothing impossible; too hard for god | `god-omnipotent` |
| God does not change | Malachi 3:6; Numbers 23:19; James 1:17; Hebrews 13:8; Jonah 3:10; Jeremiah 18:7-10; 1 Samuel 15:29 | god change; immutable; immutability; unchanging; change his mind; god relent; … (7 in all) | `god-unchanging` |
| God is eternal | Psalm 90:1-2; Isaiah 40:28; Revelation 1:8; 1 Timothy 1:17; John 17:5 | god eternal; who created god; god beginning; everlasting god; before time | `god-eternal` |
| The holiness of God | Isaiah 6:1-8; Revelation 4:8-11; 1 Peter 1:15-16; Leviticus 11:44-45; Habakkuk 1:13 | holiness of god; god holy; holy holy holy; god is holy | `god-holy` |
| The love of God | 1 John 4:7-19; John 3:16-17; Romans 5:6-8; Romans 8:35-39; Ephesians 2:4-5; Jeremiah 31:3 | god love; love of god; god loves me; does god love; god is love | `god-love` |
| The justice and wrath of God | Romans 1:18-20; Romans 2:5-11; Nahum 1:2-3; Deuteronomy 32:4; Romans 3:25-26; John 3:36 | wrath of god; god justice; god judge; anger of god; god wrath; … (7 in all) | `god-justice` |
| The sovereignty of God | Isaiah 46:9-11; Daniel 4:34-35; Ephesians 1:11; Proverbs 16:9; Proverbs 21:1; Romans 8:28; Genesis 50:20 | sovereignty; sovereign; god in control; god control everything; god plan; providence | `god-sovereign` |
| The faithfulness of God | Lamentations 3:21-26; Deuteronomy 7:9; 2 Timothy 2:13; 1 Corinthians 10:13; Hebrews 10:23; Numbers 23:19 | faithfulness of god; god faithful; god keeps promises; god promises | `god-faithful` |
| The names of God | Exodus 3:13-15; Exodus 6:2-3; Exodus 34:5-7; Genesis 17:1; Psalm 83:18 | names of god; name of god; yahweh; jehovah; i am who i am; lord name; … (8 in all) | `god-names` |
| God as Father | Matthew 6:9; Romans 8:14-17; Galatians 4:4-7; 1 John 3:1-2; Psalm 103:13 | god as father; heavenly father; our father; abba father; children of god | `god-father` |
| The glory of God | Isaiah 43:6-7; 1 Corinthians 10:31; Psalm 19:1-4; Exodus 33:18-23; Romans 11:33-36 | glory of god; god glory; glorify god; chief end | `god-glory` |
| The mercy and compassion of God | Exodus 34:6-7; Psalm 103:8-14; Lamentations 3:22-23; Ephesians 2:4-7; Micah 7:18-19 | mercy of god; god mercy; compassion of god; slow to anger; steadfast love | `god-mercy` |
| When God seems silent or far away | Psalm 13:1-6; Psalm 22:1-11; Psalm 42:1-11; Isaiah 50:10; Hebrews 13:5-6 | god silent; god far away; where is god; god hiding; feel far from god; god distant; … (7 in all) | `god-hidden` |
| The wisdom of God | Isaiah 55:8-9; Romans 11:33-36; 1 Corinthians 1:18-25; Job 38:1-11 | wisdom of god; god wisdom; god ways higher; ways not our ways | `god-wisdom` |

## Christ (19)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The deity of Christ | John 1:1-3; John 20:26-29; Colossians 2:8-10; Titus 2:11-14; Hebrews 1:1-8; John 8:56-59; Philippians 2:5-11; Romans 9:5 | jesus god; deity of christ; divinity of jesus; jesus is god; jesus claim god; jesus divine; … (19 in all) | `christ-deity` |
| The humanity of Christ | John 1:14; Hebrews 2:14-18; Hebrews 4:14-16; Philippians 2:6-8; John 4:6; Luke 2:52; Matthew 4:1-2 | humanity of christ; jesus human; fully human; jesus tired; jesus hungry; jesus tempted; … (23 in all) | `christ-humanity` |
| Why Christ came | Luke 19:1-10; 1 Timothy 1:15-16; Mark 10:45; John 3:16-17; John 10:10-11; Galatians 4:4-5; Hebrews 2:14-18; 1 John 3:5-8; Luke 4:16-21; John 6:38-40; Luke 5:31-32; John 18:37 | why jesus came; why christ came; mission of jesus; … (18 in all) | `christ-mission` |
| The virgin birth | Matthew 1:18-25; Luke 1:26-38; Isaiah 7:14 | virgin birth; born of a virgin; virgin mary; conceived holy spirit | `christ-virgin-birth` |
| The sinlessness of Christ | Hebrews 4:15; 2 Corinthians 5:21; 1 Peter 2:21-24; 1 John 3:5; John 8:46 | jesus sinless; jesus sin; without sin; jesus perfect | `christ-sinless` |
| The atoning death of Christ | Isaiah 53:4-12; Romans 3:21-26; 2 Corinthians 5:18-21; 1 Peter 2:24; 1 Peter 3:18; Mark 10:45; Hebrews 9:11-14; Galatians 3:13; Colossians 2:13-15 | atonement; why did jesus die; jesus death pay sin; jesus died for; substitution; penal substitution; … (44 in all) | `christ-atonement` |
| Propitiation | Romans 3:23-26; 1 John 2:1-2; 1 John 4:9-10; Hebrews 2:17 | propitiation; appease wrath; satisfy wrath; mercy seat; atoning sacrifice; hilasterion | `christ-propitiation` |
| The resurrection of Christ | 1 Corinthians 15:1-20; Matthew 28:1-10; Luke 24:1-12; John 20:1-18; Romans 4:25; Acts 2:22-32 | jesus rose; resurrection of jesus; jesus resurrection; empty tomb; rise from the dead; raised from the dead; … (10 in all) | `christ-resurrection` |
| The ascension and reign of Christ | Acts 1:6-11; Luke 24:50-53; Ephesians 1:19-23; Hebrews 1:3; Psalm 110:1 | ascension; jesus ascend; right hand of god; jesus go to heaven; seated at the right hand | `christ-ascension` |
| Christ our high priest and mediator | Hebrews 4:14-16; Hebrews 7:23-28; 1 Timothy 2:5-6; Romans 8:34; 1 John 2:1 | high priest; mediator; intercede; intercession; jesus pray for us; advocate | `christ-priest` |
| Christ the only way to God | John 14:6; Acts 4:12; 1 Timothy 2:5-6; John 3:36; Matthew 7:13-14 | only way; jesus only way; other religions; all religions; exclusive; no other name; … (8 in all) | `christ-only-way` |
| Son of Man and Son of God | Daniel 7:13-14; Mark 14:61-64; Mark 2:10; John 5:18-27; Matthew 16:13-17 | son of man; son of god; why called son of man | `christ-son-of-man` |
| The "I am" sayings in John | John 6:35; John 8:12; John 10:7-11; John 11:25-26; John 14:6; John 15:1-5; John 8:58 | i am statements; i am sayings; seven i am; i am the | `christ-i-am` |
| Christ emptied himself | Philippians 2:5-11; 2 Corinthians 8:9; John 17:5 | emptied himself; kenosis; christ hymn; made himself nothing | `christ-kenosis` |
| The supremacy of Christ | Colossians 1:15-20; Hebrews 1:1-4; Ephesians 1:20-23 | supremacy of christ; firstborn of creation; image of the invisible god; preeminence | `christ-supremacy` |
| "My God, why have you forsaken me?" | Matthew 27:45-50; Mark 15:33-37; Psalm 22:1-18 | forsaken me; why have you forsaken; eli eli; eloi eloi; lama sabachthani; cry from the cross; … (8 in all) | `christ-forsaken` |
| "It is finished" | John 19:28-30; Hebrews 10:11-14 | it is finished; tetelestai | `christ-finished` |
| Christ and the spirits in prison | 1 Peter 3:18-22; 1 Peter 4:6; Ephesians 4:8-10; Acts 2:27-31 | spirits in prison; descended into hell; preached to the dead; harrowing of hell | `christ-descent` |
| "Some standing here will not taste death" | Matthew 16:24-28; Matthew 17:1-8; Mark 9:1-8; 2 Peter 1:16-18; Matthew 24:30-34 | not taste death; some standing here; before they see the kingdom | `christ-kingdom-coming` |

## Holy Spirit (7)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The Holy Spirit is a person and God | John 14:15-17; John 14:25-26; John 16:7-15; Acts 5:3-4; Ephesians 4:30; 1 Corinthians 2:10-11 | holy spirit person; holy spirit force; who is the holy spirit; spirit person; is the holy spirit god; paraclete; … (9 in all) | `spirit-person` |
| The work of the Spirit in believers | Galatians 5:16-25; Romans 8:1-17; John 16:13-14; Ephesians 5:18-21; 2 Corinthians 3:17-18; 1 Corinthians 6:19-20 | holy spirit help; spirit help me grow; walk by the spirit; filled with the spirit; indwelling; spirit live in me; … (9 in all) | `spirit-work` |
| The fruit of the Spirit | Galatians 5:22-26; Galatians 5:16-21; John 15:1-8 | fruit of the spirit; fruits of the spirit; love joy peace | `spirit-fruit` |
| Spiritual gifts | 1 Corinthians 12:1-31; Romans 12:3-8; 1 Peter 4:10-11; Ephesians 4:7-13; 1 Corinthians 14:1-5; 1 Corinthians 13:8-12 | spiritual gifts; gifts of the spirit; speaking in tongues; gift of tongues; prophecy today; cessation; … (9 in all) | `spirit-gifts` |
| Baptism and filling of the Spirit | Acts 1:4-8; Acts 2:1-4; 1 Corinthians 12:13; Acts 8:14-17; Ephesians 1:13-14; Ephesians 5:18 | baptism of the spirit; baptized with the holy spirit; baptism in the spirit; second blessing; receive the holy spirit | `spirit-baptism` |
| Blasphemy against the Spirit | Mark 3:22-30; Matthew 12:22-32; Luke 12:10; 1 John 5:16-17; 1 John 1:9 | unforgivable sin; unpardonable sin; blasphemy against the holy spirit; blaspheme the spirit; unforgiveable | `spirit-blasphemy` |
| The Spirit in creation and the Old Testament | Genesis 1:1-3; Psalm 104:30; Psalm 33:6; Job 33:4; Ezekiel 37:1-14; Numbers 11:24-29 | spirit of god hovering; spirit in the old testament; ruach; breath of god; spirit hovering | `spirit-creation` |

## Scripture (5)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The inspiration of Scripture | 2 Timothy 3:14-17; 2 Peter 1:16-21; Hebrews 4:12; Matthew 5:17-18; John 10:35; 1 Thessalonians 2:13 | inspired; inspiration; god breathed; word of god; bible from god; bible inspired; … (8 in all) | `scripture-inspiration` |
| The reliability and truth of Scripture | Psalm 19:7-11; Psalm 119:89-96; John 17:17; Proverbs 30:5-6; Luke 1:1-4; 2 Peter 1:16-21 | bible reliable; trust the bible; bible true; inerrant; inerrancy; bible errors; … (21 in all) | `scripture-reliable` |
| The canon of Scripture | Luke 24:44-47; 2 Peter 3:15-16; Romans 3:1-2; Jude 1:3 | canon; books of the bible chosen; apocrypha; missing books; who decided bible; lost gospels; … (19 in all) | `scripture-canon` |
| The sufficiency and authority of Scripture | 2 Timothy 3:16-17; Psalm 19:7-11; Isaiah 8:20; Mark 7:6-13; Acts 17:11; 2 Thessalonians 2:15 | sufficiency of scripture; sola scriptura; authority of scripture; final authority; add to the bible; … (8 in all) | `scripture-sufficiency` |
| Reading and studying the Bible | 2 Timothy 2:15; Psalm 1:1-3; Joshua 1:8; Acts 17:11; Psalm 119:9-16; Colossians 3:16 | read the bible; study the bible; understand the bible; bible reading; meditate on scripture; rightly divide; … (13 in all) | `scripture-study` |

## Creation and humanity (8)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| Creation | Genesis 1:1-2:3; Hebrews 11:3; John 1:1-3; Colossians 1:16-17; Psalm 33:6-9; Revelation 4:11 | creation; create the world; created the universe; out of nothing; ex nihilo; six days; … (9 in all) | `creation` |
| Humanity made in God's image | Genesis 1:26-31; Genesis 9:6; Psalm 8:3-8; James 3:9; Colossians 3:9-10 | image of god; made in god image; imago dei; likeness of god; human dignity; value of human life | `image-of-god` |
| Body, soul and spirit | Genesis 2:7; Matthew 10:28; 1 Thessalonians 5:23; Ecclesiastes 12:7 | soul; body soul spirit; what is the soul; nephesh; soul and spirit; breath of life | `human-nature` |
| Man and woman in creation | Genesis 2:18-25; Genesis 1:27; 1 Corinthians 11:11-12; Galatians 3:28; Matthew 19:4-6 | man and woman; male and female; suitable helper; helper suitable; ezer; eve created; … (7 in all) | `man-woman` |
| Life in the womb | Psalm 139:13-16; Jeremiah 1:4-5; Luke 1:39-44; Exodus 21:22-25; Genesis 9:6 | abortion; unborn; life begin; in the womb; knit me together; personhood | `life-womb` |
| Work and calling | Colossians 3:22-24; Genesis 2:15; 1 Corinthians 10:31; Ecclesiastes 2:24-25; 2 Thessalonians 3:6-13; Ephesians 6:5-9 | work matter; ordinary job; my job; my work; calling; vocation; … (9 in all) | `work-creation` |
| Animals and pets | Proverbs 12:10; Genesis 1:24-25; Psalm 36:6; Romans 8:19-22; Isaiah 11:6-9; Ecclesiastes 3:18-21 | animals heaven; pets; dog go to heaven; care for animals; animal cruelty; pets go to heaven; … (21 in all) | `animals` |
| Stewardship of creation | Genesis 1:28-30; Genesis 2:15; Psalm 24:1-2; Leviticus 25:23-24; Romans 8:19-22 | environment; climate; creation care; dominion; steward of the earth; care for the earth | `stewardship-earth` |

## Sin (7)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The fall | Genesis 3:1-24; Romans 5:12-21; 1 Corinthians 15:21-22 | the fall; adam and eve sin; forbidden fruit; original sin; garden of eden sin; serpent deceived eve; … (11 in all) | `the-fall` |
| Original sin and human sinfulness | Romans 5:12-19; Psalm 51:1-5; Romans 3:9-23; Ephesians 2:1-3; Jeremiah 17:9; Genesis 6:5; Ezekiel 18:19-20 | born sinful; sin nature; original sin; sinful nature; total depravity; all have sinned; … (9 in all) | `original-sin` |
| What sin is | 1 John 3:4; Romans 3:23; James 4:17; Romans 14:23; Isaiah 59:1-2; Romans 6:23 | what is sin; define sin; missing the mark; sin mean; lawlessness | `sin-definition` |
| The consequences of sin | Romans 6:20-23; Isaiah 59:1-2; Genesis 2:16-17; James 1:13-15; Galatians 6:7-8 | wages of sin; sin separate; consequences of sin; punishment for sin | `sin-wages` |
| Temptation | 1 Corinthians 10:12-13; James 1:12-15; Matthew 4:1-11; Hebrews 4:15-16; Romans 6:11-14; Romans 7:15-25; Galatians 5:16-17 | temptation; tempted; resist temptation; fight temptation; way of escape; overcome sin; … (9 in all) | `temptation` |
| Is God responsible for sin? | James 1:13-17; Deuteronomy 32:4; Habakkuk 1:13; Genesis 50:20; Acts 2:23; 1 John 1:5; Isaiah 45:5-7 | god responsible for sin; god author of sin; god cause evil; god create evil; god tempt | `god-responsible-sin` |
| The flesh and the Spirit | Galatians 5:16-24; Romans 8:5-13; Romans 7:14-25; Ephesians 4:22-24; Colossians 3:5-10 | the flesh; flesh and spirit; sarx; works of the flesh; sinful nature; old self; … (7 in all) | `flesh` |

## Salvation (19)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The gospel | 1 Corinthians 15:1-8; Romans 1:16-17; John 3:16-18; Ephesians 2:1-10; Romans 10:9-17; Acts 16:29-34; Mark 1:14-15 | gospel; good news; how to be saved; how can i be saved; what must i do to be saved; way of salvation; … (43 in all) | `gospel` |
| Grace | Ephesians 2:4-10; Titus 2:11-14; Romans 5:15-21; Romans 6:1-2; 2 Corinthians 12:9; Titus 3:4-7 | grace; what is grace; unmerited favor; saved by grace; charis; amazing grace; … (11 in all) | `grace` |
| Saving faith | Hebrews 11:1-6; Romans 4:1-25; Ephesians 2:8-9; John 20:30-31; Romans 10:9-17; James 2:14-26 | saving faith; what is faith; believe in jesus; faith definition; pistis; assurance of things hoped | `faith-saving` |
| Justification by faith | Romans 3:21-28; Romans 4:1-8; Romans 5:1-2; Galatians 2:15-21; Philippians 3:7-11; 2 Corinthians 5:21; James 2:14-26 | justification; justified; justify; declared righteous; made right with god; right with god; … (10 in all) | `justification` |
| Faith and works | Ephesians 2:8-10; James 2:14-26; Romans 3:27-28; Romans 4:1-5; Galatians 2:16; Titus 3:4-8 | faith and works; faith or works; works count; saved by works; faith without works; paul and james; … (28 in all) | `faith-works` |
| Repentance | 2 Corinthians 7:8-11; Acts 3:19-20; Luke 15:11-24; Psalm 51:1-17; Acts 17:30-31; Matthew 3:1-2; Luke 24:47 | repentance; repent; turn from sin; metanoia; true repentance; godly sorrow; … (7 in all) | `repentance` |
| Returning to God after wandering | Luke 15:11-24; Hosea 14:1-9; Joel 2:12-13; Isaiah 55:6-7; James 4:6-10; 1 John 1:5-10; Malachi 3:7; Jeremiah 3:12-14; Psalm 51:1-17; Revelation 2:4-5 | return to god; returning to god; … (16 in all) | `returning-to-god` |
| New birth | John 3:1-8; 2 Corinthians 5:17; Titus 3:4-7; 1 Peter 1:3-5; Ezekiel 36:25-27; Ephesians 2:4-5 | born again; new birth; regeneration; new creation; regenerate; anothen; … (7 in all) | `regeneration` |
| Election and predestination | Ephesians 1:3-14; Romans 8:28-30; Romans 9:6-24; John 6:37-44; 2 Peter 3:9; 1 Timothy 2:3-6; Acts 13:48 | election; predestination; predestined; chosen before; god choose who; elect; … (12 in all) | `election` |
| Human choice and responsibility | Revelation 22:17; John 3:16-18; Joshua 24:14-15; Deuteronomy 30:15-20; Romans 10:9-13; Matthew 23:37; John 6:43-45 | free will; choose god; whoever will; whosoever; human responsibility; whoever believes | `free-will` |
| Adoption as God's children | Romans 8:14-17; Galatians 4:4-7; Ephesians 1:4-6; 1 John 3:1-2; John 1:12-13 | adoption; adopted; child of god; sons of god; heirs | `adoption` |
| Sanctification | Philippians 2:12-13; 1 Thessalonians 4:1-8; Romans 6:1-14; 2 Corinthians 3:18; Romans 12:1-2; 2 Peter 1:3-11; Hebrews 12:14 | sanctification; sanctified; become holy; grow spiritually; spiritual growth; made holy; … (9 in all) | `sanctification` |
| Assurance of salvation | 1 John 5:10-13; John 10:27-30; Romans 8:31-39; Philippians 1:6; John 6:37-40; Ephesians 1:13-14; Hebrews 6:4-12 | assurance; know for sure; sure of salvation; know i am saved; eternal life sure; eternal security; … (39 in all) | `assurance` |
| Falling away | Hebrews 6:4-12; Hebrews 10:26-39; 1 John 2:19; Matthew 13:20-21; John 10:27-29 | fall away; falling away; apostasy; hebrews 6; lose faith; backslide | `apostasy` |
| Reconciliation with God | 2 Corinthians 5:17-21; Romans 5:1-11; Colossians 1:19-22; Ephesians 2:13-18 | reconciliation; reconciled; peace with god; enemies of god | `reconciliation` |
| Redemption | Ephesians 1:7; Mark 10:45; 1 Peter 1:18-19; Galatians 4:4-5; Titus 2:14; Ruth 4:9-10 | redemption; redeemed; ransom; redeemer; bought with a price | `redemption` |
| God's forgiveness | 1 John 1:5-10; Psalm 103:8-13; Psalm 32:1-5; Isaiah 1:18; Micah 7:18-19; Colossians 2:13-14 | god forgive; forgiven by god; will god forgive; too sinful; sins forgiven; god forgive me; … (32 in all) | `forgiveness-god` |
| Babies and young children who die | 2 Samuel 12:21-23; Matthew 19:13-15; Deuteronomy 1:39; Genesis 18:25; Psalm 139:13-16; Matthew 18:10-14; Isaiah 7:15-16; Revelation 21:3-5 | babies die; children who die; age of accountability; infants who die; infant salvation; … (20 in all) | `salvation-children` |
| Those who never heard the gospel | Romans 1:18-20; Romans 2:12-16; Romans 10:13-17; Acts 17:26-31; Genesis 18:25; Acts 4:12; Psalm 19:1-4 | never heard; people who never heard; unreached; … (11 in all) | `never-heard` |

## Church (10)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The church and its purpose | Matthew 16:13-19; Ephesians 4:11-16; Acts 2:42-47; Hebrews 10:23-25; 1 Corinthians 12:12-27; Ephesians 3:10-11; Matthew 28:18-20 | church; purpose of the church; why church; go to church; ekklesia; body of christ; … (8 in all) | `church-purpose` |
| Baptism | Matthew 28:18-20; Romans 6:1-4; Acts 2:37-41; Acts 8:34-39; Colossians 2:11-12; 1 Peter 3:21; Acts 16:30-34 | baptism; baptized; be baptized; infant baptism; immersion; baptize babies; … (7 in all) | `baptism` |
| The Lord's Supper | 1 Corinthians 11:17-34; Luke 22:14-23; Matthew 26:26-29; 1 Corinthians 10:16-17; John 6:53-58 | lord's supper; communion; eucharist; breaking bread; last supper; take communion; … (8 in all) | `lords-supper` |
| Church leaders: elders, pastors and deacons | 1 Timothy 3:1-13; Titus 1:5-9; 1 Peter 5:1-4; Acts 20:28-31; Ephesians 4:11-12 | elders; pastor; pastors; deacons; overseer; church leadership; … (7 in all) | `church-leadership` |
| Women in ministry | 1 Timothy 2:8-15; 1 Corinthians 14:33-35; Acts 18:24-26; Romans 16:1-7; Acts 2:17-18; 1 Corinthians 11:3-16 | women pastors; women preach; women teach; women in ministry; women silent; 1 timothy 2 | `women-ministry` |
| Church discipline and reconciliation | Matthew 18:15-20; 1 Corinthians 5:1-13; Galatians 6:1-2; 2 Thessalonians 3:14-15 | church discipline; brother sins against you; confront; excommunication | `church-discipline` |
| Testing teachers and what they teach | Acts 17:10-12; 1 Thessalonians 5:19-22; 1 John 4:1-6; Matthew 7:15-23; 2 Timothy 4:1-5; Galatians 1:6-9; 2 Peter 2:1-3; Titus 1:9-11; 2 Timothy 2:23-26; Jude 1:3-4; Deuteronomy 13:1-4 | false teachers; false teacher; false prophets; false prophet; false teaching; false doctrine; … (36 in all) | `testing-teaching` |
| Worship | John 4:21-24; Romans 12:1-2; Psalm 95:1-7; Colossians 3:16-17; Hebrews 12:28-29; Psalm 100:1-5 | worship; how to worship; spirit and truth; music in church; singing; praise god | `worship-gathering` |
| Unity of believers | John 17:20-23; Ephesians 4:1-6; 1 Corinthians 1:10-13; Philippians 2:1-4; Psalm 133:1 | unity; christian unity; denominations; divisions in church; one body | `unity` |
| The Great Commission and mission | Matthew 28:16-20; Acts 1:8; Mark 16:15; Romans 10:13-15; Luke 24:46-49 | great commission; make disciples; go into all the world; missions; missionary; mission | `great-commission` |

## Last things (9)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The return of Christ | 1 Thessalonians 4:13-18; Acts 1:9-11; Matthew 24:29-44; 1 Thessalonians 5:1-11; Titus 2:11-14; 2 Peter 3:8-13; Revelation 19:11-16 | second coming; jesus come back; jesus return; return of christ; predict the date; coming again; … (19 in all) | `second-coming` |
| The final judgment | Revelation 20:11-15; 2 Corinthians 5:10; Hebrews 9:27-28; Matthew 25:31-46; Romans 14:10-12; Acts 17:31 | final judgment; judgment day; day of judgment; judge everyone; great white throne; judgment seat; … (7 in all) | `judgment` |
| Hell | Matthew 25:41-46; Revelation 20:11-15; 2 Thessalonians 1:5-10; Mark 9:42-48; Revelation 14:9-11; Matthew 10:28 | hell; is hell real; eternal punishment; lake of fire; annihilation; gehenna; … (9 in all) | `hell` |
| Heaven and the new creation | Revelation 21:1-7; Revelation 22:1-5; Isaiah 65:17-25; John 14:1-3; 2 Peter 3:13; Romans 8:18-23 | heaven; new heaven; new earth; what is heaven like; eternity; new jerusalem; … (8 in all) | `heaven` |
| What happens when a believer dies | 2 Corinthians 5:1-8; Philippians 1:21-24; Luke 23:39-43; 1 Thessalonians 4:13-18; Revelation 6:9-11; Luke 16:19-31 | after death; when we die; after we die; absent from the body; soul sleep; die go to heaven; … (13 in all) | `death-believer` |
| The resurrection of the body | 1 Corinthians 15:35-58; Philippians 3:20-21; 1 Thessalonians 4:13-18; John 5:25-29; Daniel 12:1-3 | resurrection body; resurrection of the dead; new bodies; glorified body; bodily resurrection; resurrection chapter | `resurrection-body` |
| The millennium | Revelation 20:1-10; Isaiah 65:17-25; 2 Peter 3:8-10; 1 Corinthians 15:23-26; Matthew 13:31-33 | millennium; thousand years; premillennial; amillennial; postmillennial | `millennium` |
| The antichrist and tribulation | 2 Thessalonians 2:1-12; 1 John 2:18-22; Revelation 13:1-18; Revelation 19:19-21; Matthew 24:15-28; Daniel 9:24-27 | antichrist; tribulation; mark of the beast; 666; man of lawlessness; beast; … (8 in all) | `antichrist` |
| The Olivet Discourse | Matthew 24:1-51; Mark 13:1-37; Luke 21:5-36 | olivet discourse; signs of the end; signs of the times; abomination of desolation; wars and rumors; mount of olives sermon | `olivet` |

## Angels and Satan (5)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| Angels | Hebrews 1:13-14; Psalm 91:9-13; Psalm 103:20-21; Luke 1:26-38; Matthew 18:10; Daniel 10:12-14; Revelation 5:11-12 | angels; angel; guardian angel; what do angels do; cherubim; seraphim; … (9 in all) | `angels` |
| Satan | 1 Peter 5:8-9; Ephesians 6:10-13; Job 1:6-12; John 8:44; James 4:7; Revelation 12:7-12; 2 Corinthians 11:14; 1 John 3:8; Isaiah 14:12-15 | satan; devil; lucifer; who is satan; power of satan; the enemy; … (8 in all) | `satan` |
| Demons and spiritual warfare | Ephesians 6:10-18; Mark 5:1-20; James 2:19; Colossians 2:13-15; 1 John 4:1-4; Luke 10:17-20 | demons; demon possession; possessed; spiritual warfare; evil spirits; deliverance; … (7 in all) | `demons` |
| The Nephilim | Genesis 6:1-4; Numbers 13:32-33; Jude 1:6-7; 2 Peter 2:4-5; Matthew 22:30 | nephilim; sons of god daughters of men; giants; fallen angels women | `nephilim` |
| Mediums, magic and the occult | Deuteronomy 18:9-14; 1 Samuel 28:3-25; Leviticus 19:31; Isaiah 8:19-20; Acts 19:18-20; Galatians 5:19-21 | medium; mediums; witchcraft; occult; astrology; horoscopes; … (10 in all) | `occult` |

## Christian life (39)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| Prayer | Matthew 6:5-15; Luke 11:1-13; Philippians 4:6-7; Romans 8:26-27; 1 Thessalonians 5:16-18; James 5:13-18; 1 John 5:14-15 | prayer; how to pray; how should i pray; teach us to pray; pray; unanswered prayer; … (9 in all) | `prayer` |
| Unanswered prayer | 2 Corinthians 12:7-10; James 4:2-3; Luke 18:1-8; Matthew 26:36-46; Isaiah 55:8-9; 1 John 5:14-15 | unanswered prayer; god not answering; prayers not answered; god said no; why doesn't god answer | `unanswered-prayer` |
| Healing and prayer for the sick | James 5:13-18; 2 Corinthians 12:7-10; John 9:1-7; Mark 2:1-12; Matthew 8:14-17; Philippians 2:25-30; Psalm 103:1-5; 1 Peter 2:21-25; 2 Timothy 4:20; 1 Timothy 5:23; Revelation 21:3-5 | healing; heal; healed; pray for healing; prayer for healing; anoint with oil; … (18 in all) | `healing` |
| Fasting | Matthew 6:16-18; Isaiah 58:3-12; Acts 13:2-3; Matthew 9:14-15; Joel 2:12-13 | fasting; fast; how to fast; should christians fast | `fasting` |
| The Daniel fast | Daniel 1:8-21; Daniel 10:2-3; Matthew 6:16-18; Isaiah 58:3-12; Romans 14:1-6; 1 Timothy 4:1-5 | daniel fast; daniel diet; vegetables and water | `daniel-fast` |
| Anxiety and worry | Philippians 4:4-9; Matthew 6:25-34; 1 Peter 5:6-7; Psalm 55:22; Isaiah 26:3-4; John 14:27 | anxiety; anxious; worry; worrying; stop worrying; stressed; … (10 in all) | `anxiety` |
| Fear | Isaiah 41:10-13; Joshua 1:6-9; 2 Timothy 1:7; Psalm 27:1-3; Psalm 56:3-4; Psalm 23:4 | fear; afraid; scared; do not fear; be not afraid; courage; … (7 in all) | `fear` |
| Fear of death | Hebrews 2:14-15; John 11:25-26; 1 Corinthians 15:50-57; 2 Corinthians 5:1-8; Philippians 1:21-24; Psalm 23:4; Romans 8:38-39; Revelation 21:3-4 | fear of death; … (16 in all) | `fear-of-death` |
| Grief and loss | 1 Thessalonians 4:13-18; Psalm 34:17-18; John 11:17-44; Revelation 21:3-4; Psalm 23:1-6; 2 Corinthians 1:3-7; Matthew 5:4 | grief; grieving; loss; died; death of; funeral; … (85 in all) | `grief` |
| Depression and despair | Psalm 42:1-11; 1 Kings 19:1-18; Psalm 88:1-18; Psalm 34:17-18; Lamentations 3:19-26; Matthew 11:28-30; 2 Corinthians 4:7-18 | depression; depressed; despair; hopeless; downcast; dark night; … (10 in all) | `depression` |
| Loneliness | Hebrews 13:5-6; Psalm 139:1-12; Deuteronomy 31:6-8; Psalm 68:5-6; Genesis 16:13; Matthew 28:20; Psalm 25:16-18 | lonely; loneliness; alone; no friends; feel alone; isolated; … (7 in all) | `loneliness` |
| Doubt | Mark 9:20-27; Jude 1:20-23; John 20:24-31; Matthew 14:28-33; Psalm 73:1-28; Matthew 11:2-6 | doubt; doubts; doubting; struggle to believe; help my unbelief; lost faith; … (8 in all) | `doubt` |
| Suffering in the believer's life | Romans 8:18-39; James 1:2-12; 2 Corinthians 4:7-18; Romans 5:1-5; 1 Peter 1:3-9; 1 Peter 4:12-19; 2 Corinthians 12:7-10; Hebrews 12:3-11 | why suffering; why do christians suffer; god allow suffering; trials; hard times; purpose of suffering; … (11 in all) | `suffering-purpose` |
| Forgiving others | Matthew 18:21-35; Colossians 3:12-14; Ephesians 4:31-32; Matthew 6:12-15; Luke 6:27-37; Romans 12:17-21 | forgive someone; forgive others; forgiving; how to forgive; can't forgive; hurt me; … (12 in all) | `forgiving-others` |
| Guilt and shame | Romans 8:1-4; 1 John 1:8-2:2; Psalm 32:1-7; Psalm 103:8-14; Hebrews 10:19-23; Isaiah 43:25; Micah 7:18-19 | guilt; guilty; shame; ashamed; feel guilty; can't forgive myself; … (9 in all) | `guilt-shame` |
| Is God angry with me? | Romans 5:1-11; Romans 8:1-4; Psalm 103:8-14; Hebrews 12:3-11; 1 John 4:7-19; John 3:16-18; Micah 7:18-19; Isaiah 54:7-10; John 3:36 | god angry with me; … (14 in all) | `god-angry-with-me` |
| Contentment | Philippians 4:10-13; 1 Timothy 6:6-10; Hebrews 13:5; Ecclesiastes 5:10-12; Exodus 20:17; Psalm 16:5-11 | content; contentment; be content; satisfied; envy; comparison; … (8 in all) | `contentment` |
| Guidance and God's will | Proverbs 3:5-6; Romans 12:1-2; James 1:5-8; Psalm 32:8-9; Proverbs 16:1-9; 1 Thessalonians 5:16-18; Psalm 119:105 | god's will; will of god; guidance; big decision; hear god; god's plan for my life; … (9 in all) | `guidance` |
| The body, health and discipline | 1 Timothy 4:7-10; Romans 12:1-2; 1 Corinthians 9:24-27; Proverbs 25:28; 1 Corinthians 6:12-20 | my body; health; exercise; fitness; temple of the holy spirit; take care of body; … (23 in all) | `body-health` |
| The Sabbath and the Lord's Day | Exodus 20:8-11; Genesis 2:1-3; Mark 2:23-3:6; Colossians 2:16-17; Romans 14:5-6; Hebrews 4:1-11; Deuteronomy 5:12-15 | sabbath; day of rest; sunday; lord's day; sabbath day; keep the sabbath; … (10 in all) | `rest-sabbath` |
| Rest for the weary | Matthew 11:28-30; Psalm 23:1-6; Isaiah 40:28-31; Mark 6:30-32; Psalm 127:1-2; 1 Kings 19:3-8; Exodus 33:14; Psalm 62:1-2; Galatians 6:9 | rest; burnout; burned out; burnt out; weary; tired; … (10 in all) | `rest-weary` |
| Giving and tithing | 2 Corinthians 9:6-15; 2 Corinthians 8:1-9; Malachi 3:8-12; Luke 21:1-4; Matthew 6:1-4; Proverbs 3:9-10 | tithe; tithing; giving; give to the church; how much should i give; generosity; … (8 in all) | `giving` |
| Sharing the faith | 1 Peter 3:15-16; Colossians 4:2-6; Acts 17:16-34; Romans 1:16; Matthew 5:14-16; 2 Corinthians 5:18-20; Romans 10:13-17 | share my faith; evangelism; evangelize; witness to; tell others about jesus; share the gospel; … (25 in all) | `evangelism` |
| Following Jesus | Luke 9:23-26; Luke 14:25-33; Matthew 16:24-26; John 8:31-32; John 15:1-17; Philippians 3:7-14 | follow jesus; discipleship; cost of discipleship; take up your cross; deny yourself; disciple | `discipleship` |
| "Hate father and mother" | Luke 14:25-33; Matthew 10:34-39; Genesis 29:30-31; Exodus 20:12 | hate father and mother; hate our parents; hate his own family; hate your parents | `hate-parents` |
| "Not peace but a sword" | Matthew 10:32-39; Luke 12:49-53; Micah 7:6 | not peace but a sword; bring a sword; came to bring a sword; divide families | `sword-not-peace` |
| Pride and humility | Proverbs 16:18-19; James 4:6-10; Philippians 2:3-8; 1 Peter 5:5-6; Micah 6:8; Luke 18:9-14 | pride; proud; humility; humble; arrogance; ego; … (7 in all) | `humility-pride` |
| Anger | Ephesians 4:25-32; James 1:19-21; Proverbs 15:1-4; Proverbs 29:11; Matthew 5:21-24; Colossians 3:8 | anger; angry; temper; rage; control my anger; lose my temper; … (7 in all) | `anger` |
| Lament: bringing anger and pain to God | Psalm 13:1-6; Psalm 22:1-11; Job 7:11-21; Habakkuk 1:2-2:4; Lamentations 3:19-26; Psalm 73:21-26; Jonah 4:1-11; Psalm 62:5-8 | lament; … (14 in all) | `lament` |
| Our words | James 3:1-12; Ephesians 4:25-29; Proverbs 18:21; Matthew 12:33-37; Colossians 4:6; Proverbs 10:19 | tongue; gossip; words; swearing; cursing; speech; … (8 in all) | `speech` |
| Joy | Philippians 4:4-7; Nehemiah 8:9-12; John 15:9-11; Psalm 16:11; James 1:2-4; 1 Peter 1:6-9 | joy; rejoice; happiness; happy; joy of the lord | `joy` |
| Hope | Romans 15:13; 1 Peter 1:3-9; Romans 5:1-5; Hebrews 6:17-20; Lamentations 3:21-26; Jeremiah 29:10-14 | hope; hopeful; living hope; hope in god | `hope` |
| Peace | John 14:27; Philippians 4:6-9; Isaiah 26:3-4; Romans 5:1; Numbers 6:24-26; Colossians 3:15 | peace; inner peace; peace of god; shalom; perfect peace | `peace` |
| Patience and waiting on God | Isaiah 40:27-31; Psalm 27:13-14; James 5:7-11; Psalm 37:1-9; Lamentations 3:24-26; Habakkuk 2:1-4 | patience; waiting on god; wait on the lord; god's timing; be patient; waiting | `patience-waiting` |
| Loving others | 1 Corinthians 13:1-13; John 13:34-35; Matthew 22:34-40; Luke 6:27-36; 1 John 4:7-21; Romans 13:8-10 | love one another; love others; love your neighbor; love your enemies; what is love; how to love; … (7 in all) | `love-others` |
| Spiritual disciplines | Mark 1:35; Psalm 1:1-3; James 4:8; 1 Timothy 4:7-8; Luke 5:16; Joshua 1:8 | quiet time; devotions; spiritual disciplines; meditate; solitude; grow closer to god; … (7 in all) | `spiritual-disciplines` |
| Persecution | Matthew 5:10-12; 2 Timothy 3:10-12; John 15:18-21; 1 Peter 4:12-16; Acts 5:40-42; Romans 8:35-39 | persecution; persecuted; mocked for faith; hated for jesus; martyr | `suffering-persecution` |
| Trusting God | Proverbs 3:5-6; Jeremiah 29:10-14; Psalm 37:3-7; Isaiah 26:3-4; Romans 8:28; Psalm 62:5-8 | trust god; trusting god; trust in the lord; lean not on your own understanding; god's plans; plans to prosper | `trusting-god` |
| Strength in Christ | Philippians 4:10-13; Isaiah 40:28-31; 2 Corinthians 12:7-10; Ephesians 6:10; Nehemiah 8:10; Psalm 46:1-3 | i can do all things; strength; god give strength; weak; weakness; renew strength; … (7 in all) | `strength-in-christ` |

## Ethics (23)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| Marriage | Genesis 2:18-25; Matthew 19:3-9; Ephesians 5:21-33; 1 Corinthians 7:1-16; 1 Peter 3:1-7; Hebrews 13:4; Proverbs 31:10-31 | marriage; god's design for marriage; husband and wife; married; wedding; spouse; … (8 in all) | `marriage` |
| Abuse and violence against the vulnerable | Psalm 11:5-7; Psalm 34:17-18; Ephesians 5:25-33; Colossians 3:19; 1 Peter 3:7; Proverbs 22:3; Romans 13:1-4; Malachi 2:13-16; Psalm 82:3-4; Psalm 10:12-18; Matthew 18:5-6 | abusive; abuser; domestic violence; domestic abuse; child abuse; sexual abuse; … (25 in all) | `abuse` |
| Divorce and remarriage | Matthew 19:3-9; Malachi 2:13-16; 1 Corinthians 7:10-16; Mark 10:2-12; Deuteronomy 24:1-4 | divorce; remarriage; remarry; divorced | `divorce` |
| Sexual ethics | 1 Corinthians 6:9-20; 1 Thessalonians 4:3-8; Matthew 5:27-30; Hebrews 13:4; Romans 1:24-27; Genesis 2:24; 1 Corinthians 7:1-5 | sex; sexual immorality; sex before marriage; premarital; purity; pornography; … (12 in all) | `sexuality` |
| Male and female | Genesis 1:26-28; Matthew 19:4-6; Deuteronomy 22:5; Psalm 139:13-16; 1 Corinthians 6:9-11 | gender; transgender; gender identity; male and female he created | `gender` |
| Parenting | Deuteronomy 6:4-9; Ephesians 6:1-4; Proverbs 22:6; Colossians 3:20-21; Proverbs 13:24; Psalm 78:1-8; 2 Timothy 3:14-15 | parenting; raise my kids; raise children; children; kids; train up a child; … (9 in all) | `parenting` |
| Honoring parents | Exodus 20:12; Ephesians 6:1-3; Colossians 3:20; 1 Timothy 5:3-8; Proverbs 23:22-25 | honor your father; honor parents; obey parents; difficult parents; … (18 in all) | `honor-parents` |
| Money and possessions | 1 Timothy 6:6-19; Matthew 6:19-24; Luke 12:13-21; Proverbs 22:7; Hebrews 13:5; Proverbs 30:7-9; Mark 10:17-27 | money; wealth; rich; riches; love of money; debt; … (9 in all) | `money` |
| The prosperity message | 1 Timothy 6:3-10; 2 Corinthians 12:7-10; Philippians 4:10-13; Matthew 6:19-24; Hebrews 11:32-40; James 4:13-16; Luke 12:13-21; Acts 8:18-23; Mark 10:28-31; 3 John 1:2; Proverbs 30:7-9 | manifesting; prosperity; … (21 in all) | `prosperity-teaching` |
| Government and authority | Romans 13:1-7; 1 Peter 2:13-17; Acts 5:27-29; Matthew 22:15-22; Daniel 3:16-18; 1 Timothy 2:1-2 | government; authorities; obey the government; civil disobedience; politics; taxes; … (8 in all) | `government` |
| Lawsuits and going to court | 1 Corinthians 6:1-8; Matthew 5:38-48; Matthew 18:15-20; Romans 12:17-21; Romans 13:1-7; Acts 25:8-12 | lawsuit; lawsuits; sue; sued; suing; take to court; … (7 in all) | `lawsuits` |
| Justice and the poor | Micah 6:8; Isaiah 1:16-17; James 1:27; James 2:1-9; Proverbs 31:8-9; Deuteronomy 10:17-19; Matthew 25:31-46 | justice; social justice; poor; poverty; oppressed; widows and orphans; … (10 in all) | `justice-poor` |
| War, violence and self-defense | Matthew 5:38-48; Romans 12:17-21; Romans 13:1-4; Exodus 20:13; Luke 22:35-38; Genesis 9:5-6 | war; violence; self defense; pacifism; just war; turn the other cheek; … (8 in all) | `violence-war` |
| Alcohol | Ephesians 5:15-18; Proverbs 20:1; Proverbs 23:29-35; John 2:1-11; 1 Timothy 5:23; Romans 14:13-21 | alcohol; drinking; drunk; wine; drunkenness; beer | `alcohol` |
| Ethnicity and racism | Acts 17:24-28; Galatians 3:26-29; Revelation 7:9-10; Acts 10:34-35; James 2:1-9; Ephesians 2:11-22 | racism; race; ethnicity; prejudice; every nation tribe; partiality | `racism` |
| Slavery in the Bible | Exodus 21:16; 1 Timothy 1:8-11; Philemon 1:8-21; Galatians 3:28; Ephesians 6:5-9; Deuteronomy 23:15-16; Colossians 4:1; Leviticus 25:39-46 | slavery; slaves; bible support slavery; slave; servants obey masters | `slavery` |
| Honesty and integrity | Ephesians 4:25; Proverbs 12:22; Exodus 20:16; Colossians 3:9-10; Proverbs 11:1-3; Psalm 15:1-5; Exodus 1:15-21 | honesty; lie; lying; white lie; integrity; deceive; … (7 in all) | `honesty` |
| Judging others | Matthew 7:1-5; Romans 14:1-13; John 7:24; 1 Corinthians 5:12-13; James 4:11-12; Galatians 6:1 | judge not; judging others; don't judge; judgmental; speck and log; plank in your eye | `judging-others` |
| Suicide and the value of life | Psalm 34:17-18; 1 Kings 19:1-8; Psalm 139:13-16; 1 Corinthians 6:19-20; Matthew 11:28-30; Romans 8:38-39 | suicide; kill myself; end my life; self harm; want to die | `suicide-life` |
| Christian freedom and conscience | Romans 14:1-23; 1 Corinthians 8:1-13; 1 Corinthians 10:23-33; Galatians 5:13-14; 1 Corinthians 6:12 | christian freedom; liberty; gray areas; conscience; weaker brother; stumbling block; … (7 in all) | `christian-liberty` |
| Tattoos and marking the body | Leviticus 19:26-28; 1 Corinthians 6:19-20; Romans 14:1-23; 1 Corinthians 10:23-33; 1 Samuel 16:7; Galatians 3:23-25 | tattoo; tattoos; tattooed; piercing; piercings | `tattoos` |
| Friendship and influence | Proverbs 27:5-17; Proverbs 13:20; 1 Corinthians 15:33; Ecclesiastes 4:9-12; 2 Corinthians 6:14-18; John 15:12-15 | friends; friendship; bad company; iron sharpens iron; unequally yoked; good friend | `friendship` |
| Dating and singleness | 1 Corinthians 7:7-9; 1 Corinthians 7:32-35; 2 Corinthians 6:14; Song of Songs 2:7; Proverbs 31:10-12; 1 Thessalonians 4:3-5; 1 Corinthians 7:39 | dating; singleness; being single; still single; stay single; single forever; … (25 in all) | `dating` |

## Apologetics (15)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| Evidence for the resurrection | 1 Corinthians 15:1-20; Acts 2:22-36; Luke 24:36-49; John 20:24-31; Acts 1:1-3; Matthew 28:11-15 | evidence resurrection; prove resurrection; resurrection evidence; did jesus really rise; resurrection historical; witnesses resurrection; … (8 in all) | `resurrection-evidence` |
| The four resurrection accounts | Matthew 28:1-10; Mark 16:1-8; Luke 24:1-12; John 20:1-18 | resurrection accounts; gospel accounts of the resurrection; resurrection contradictions; women at the tomb | `resurrection-accounts` |
| The problem of evil | Genesis 50:15-21; Romans 8:18-28; Genesis 3:14-19; Job 38:1-42:6; Revelation 21:1-5; Habakkuk 1:2-2:4; Romans 9:19-24 | problem of evil; why is there evil; god allow evil; good god evil; all powerful evil; evil and suffering; … (39 in all) | `problem-of-evil` |
| Evidence for God | Romans 1:18-23; Psalm 19:1-6; Acts 14:15-17; Acts 17:22-31; Hebrews 11:3-6; Psalm 14:1 | does god exist; prove god; existence of god; evidence for god; atheist; nature points creator; … (10 in all) | `existence-of-god` |
| Eyewitnesses and the reliability of the Gospels | Luke 1:1-4; 2 Peter 1:16-18; 1 John 1:1-4; John 19:35; John 21:24-25; 1 Corinthians 15:3-8; Acts 1:1-3 | eyewitnesses; eyewitness; gospels reliable; gospel writers; who wrote the gospels; historical jesus; … (9 in all) | `gospel-reliability` |
| Prophecies Jesus fulfilled | Isaiah 53:1-12; Micah 5:2; Psalm 22:1-18; Isaiah 7:14; Zechariah 9:9; Luke 24:25-27; Luke 24:44-47; Isaiah 9:6-7 | prophecies jesus fulfilled; fulfilled prophecy; messianic prophecies; old testament prophecies about jesus; prophecy fulfilled; predicted jesus | `messianic-prophecy` |
| Miracles | John 20:30-31; Acts 2:22; John 10:37-38; Hebrews 2:3-4; Mark 2:1-12; 1 Corinthians 15:14-17 | miracles; miracle; believe in miracles; miracles possible; signs and wonders; do miracles happen | `miracles` |
| The conquest of Canaan | Deuteronomy 20:16-18; Genesis 15:12-16; Deuteronomy 9:4-6; Leviticus 18:24-30; Joshua 2:8-14; Ezekiel 18:23 | canaanites; conquest; genocide; destroy the canaanites; holy war; loving god order destruction; … (8 in all) | `canaanites` |
| Saul and the Amalekites | 1 Samuel 15:1-35; Exodus 17:8-16; Deuteronomy 25:17-19; Ezekiel 18:23 | amalekites; destroy amalek; amalek | `amalekites` |
| Other religions and holy books | John 14:6; Acts 4:12; Galatians 1:6-9; 1 John 4:1-3; Acts 17:22-31; Isaiah 44:6-20 | other religions; islam; muslim; quran; buddhism; hinduism; … (10 in all) | `other-religions` |
| Science and faith | Genesis 1:1-31; Psalm 19:1-6; Romans 1:20; Colossians 1:16-17; Job 38:1-38; Hebrews 11:3 | science; evolution; big bang; age of the earth; science and the bible; dinosaurs | `science-faith` |
| Hypocrisy in the church | Matthew 23:1-28; Matthew 7:21-23; Romans 2:17-24; 1 John 2:9-11; Matthew 13:24-30 | hypocrites; hypocrisy; christians hypocrites; church hurt | `hypocrisy` |
| Answering objections to the Trinity | Deuteronomy 6:4; Matthew 28:19; John 1:1-3; John 10:30; 2 Corinthians 13:14; Isaiah 48:16 | trinity three gods; trinity not in the bible; trinity contradiction; muslim trinity | `trinity-objection` |
| Violence in the Old Testament | Psalm 137:1-9; Romans 12:17-21; Exodus 34:6-7; Ezekiel 33:11; Genesis 18:20-33 | old testament violence; violent god; god of the old testament; dash infants; imprecatory psalms | `bible-violence` |
| The census of Quirinius | Luke 2:1-7; Acts 5:37; Matthew 2:1 | census; quirinius; luke census; caesar augustus decree | `historical-census` |

## Named passage (73)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The Shema | Deuteronomy 6:4-9; Mark 12:28-34; Deuteronomy 11:13-21 | shema; hear o israel; hear israel; the lord is one; love the lord your god with all your heart | `np-shema` |
| The Lord's Prayer | Matthew 6:9-13; Luke 11:1-4; Matthew 6:5-8 | lord's prayer; lords prayer; our father; our father who art in heaven; model prayer; teach us to pray | `np-lords-prayer` |
| The Beatitudes | Matthew 5:1-12; Luke 6:20-26 | beatitudes; blessed are the poor; blessed are the meek; blessed are the peacemakers | `np-beatitudes` |
| The Sermon on the Mount | Matthew 5:1-7:29; Luke 6:17-49 | sermon on the mount; sermon on the plain | `np-sermon-mount` |
| The Great Commandment | Matthew 22:34-40; Mark 12:28-34; Luke 10:25-28; Deuteronomy 6:4-5; Leviticus 19:18 | greatest commandment; great commandment; most important commandment; love god and neighbor; two commandments | `np-great-commandment` |
| The love chapter | 1 Corinthians 13:1-13 | love chapter; 1 corinthians 13; love is patient; love is kind; faith hope and love | `np-love-chapter` |
| The hall of faith | Hebrews 11:1-40; Hebrews 12:1-3 | hall of faith; faith chapter; heroes of faith; hebrews 11; cloud of witnesses | `np-hall-of-faith` |
| The armor of God | Ephesians 6:10-20 | armor of god; armour of god; full armor; belt of truth; shield of faith; sword of the spirit; … (7 in all) | `np-armor` |
| The Romans Road | Romans 3:23; Romans 6:23; Romans 5:8; Romans 10:9-13; Romans 5:1 | romans road; roman road | `np-romans-road` |
| The Suffering Servant | Isaiah 52:13-53:12; Acts 8:26-35; 1 Peter 2:21-25; Isaiah 42:1-4 | suffering servant; isaiah 53; servant songs; man of sorrows; pierced for our transgressions; by his stripes | `np-suffering-servant` |
| The Golden Rule | Matthew 7:12; Luke 6:31 | golden rule; do unto others; treat others; do to others | `np-golden-rule` |
| The prodigal son | Luke 15:11-32; Luke 15:1-10 | prodigal son; lost son; prodigal; father ran; older brother | `np-prodigal` |
| The good Samaritan | Luke 10:25-37 | good samaritan; who is my neighbor; samaritan parable | `np-good-samaritan` |
| The priestly blessing | Numbers 6:22-27 | priestly blessing; aaronic blessing; lord bless you and keep you; benediction; make his face shine | `np-priestly-blessing` |
| The Magnificat | Luke 1:46-56; 1 Samuel 2:1-10 | magnificat; mary's song; song of mary; my soul magnifies | `np-magnificat` |
| The Benedictus | Luke 1:67-79 | benedictus; zechariah's song; song of zechariah | `np-benedictus` |
| Simeon's song | Luke 2:25-35 | nunc dimittis; simeon's song; simeon | `np-nunc-dimittis` |
| Jesus' high priestly prayer | John 17:1-26 | high priestly prayer; john 17; jesus prayed for his disciples; jesus prayer for us; priestly prayer | `np-high-priestly` |
| The Upper Room Discourse | John 13:1-17; John 14:1-31; John 15:1-27; John 16:1-33 | upper room discourse; farewell discourse; washed the disciples feet; foot washing | `np-upper-room` |
| The Christ hymn of Philippians 2 | Philippians 2:1-11; Isaiah 45:22-25 | christ hymn; carmen christi; philippians 2 hymn; every knee shall bow | `np-christ-hymn` |
| The Colossian hymn | Colossians 1:15-20 | colossians hymn; colossians 1 hymn | `np-colossians-hymn` |
| The Proverbs 31 woman | Proverbs 31:10-31 | proverbs 31; virtuous woman; wife of noble character; excellent wife | `np-proverbs-31` |
| The first gospel promise (Genesis 3:15) | Genesis 3:14-15; Galatians 4:4-5; Romans 16:20; Hebrews 2:14-15; 1 John 3:8 | first promise of a savior; protoevangelium; first gospel; crush his head; seed of the woman; promise of a savior after the fall | `np-protoevangelium` |
| The parable of the sower | Matthew 13:1-23; Mark 4:1-20; Luke 8:4-15 | parable of the sower; sower; four soils; seed on rocky ground | `np-sower` |
| The parable of the talents | Matthew 25:14-30; Luke 19:11-27 | parable of the talents; talents; parable of the minas; good and faithful servant | `np-talents` |
| The sheep and the goats | Matthew 25:31-46 | sheep and goats; least of these; sheep and the goats | `np-sheep-goats` |
| The Ten Commandments | Exodus 20:1-17; Deuteronomy 5:6-21; Matthew 19:16-19 | ten commandments; decalogue; 10 commandments; thou shalt not | `np-ten-commandments` |
| Psalm 23 | Psalm 23:1-6; John 10:11-16 | psalm 23; lord is my shepherd; valley of the shadow of death; shepherd psalm | `np-psalm-23` |
| The vine and the branches | John 15:1-17 | vine and the branches; true vine; abide in me; i am the vine | `np-vine` |
| The Good Shepherd | John 10:1-18; Ezekiel 34:11-16; Luke 15:3-7; Psalm 23:1-6 | good shepherd; shepherd picture; my sheep hear my voice; lost sheep | `np-good-shepherd` |
| The Great Commission | Matthew 28:16-20; Acts 1:8; Mark 16:15 | great commission | `np-great-commission` |
| 1 Corinthians 15 | 1 Corinthians 15:1-58 | resurrection chapter; 1 corinthians 15; o death where is your sting | `np-resurrection-chapter` |
| The new covenant (Jeremiah 31) | Jeremiah 31:31-34; Hebrews 8:6-13; Luke 22:20; Ezekiel 36:25-27 | new covenant; jeremiah 31; law on their hearts; write it on their hearts | `np-new-covenant` |
| Philippians 2 humility | Philippians 2:1-11 | mind of christ; have this mind | `np-kenosis` |
| Love your enemies | Matthew 5:38-48; Luke 6:27-36; Romans 12:14-21 | love your enemies; turn the other cheek; go the extra mile | `np-love-your-enemies` |
| A time for everything | Ecclesiastes 3:1-15 | a time for everything; season for everything; everything there is a season; time to be born | `np-eccl-seasons` |
| Romans 8 | Romans 8:1-39 | romans 8; no condemnation; nothing can separate us; … (7 in all) | `np-romans-8` |
| "For unto us a child is born" | Isaiah 9:1-7; Matthew 4:12-17 | unto us a child is born; wonderful counselor; prince of peace; mighty god everlasting father | `np-isaiah-9` |
| What the Lord requires (Micah 6:8) | Micah 6:6-8 | what does the lord require; act justly love mercy; walk humbly | `np-micah-6-8` |
| The fruit of the Spirit | Galatians 5:22-26 | fruit of the spirit | `np-fruit` |
| The fear of the Lord is the beginning of wisdom | Proverbs 1:7; Proverbs 9:10; Psalm 111:10; Job 28:28; Ecclesiastes 12:13-14 | fear of the lord; beginning of wisdom; beginning of knowledge; fear the lord; to fear god; fearing the lord; … (12 in all) | `np-wisdom-fear` |
| The valley of dry bones | Ezekiel 37:1-14 | valley of dry bones; dry bones | `np-dry-bones` |
| Isaiah's call | Isaiah 6:1-13 | here am i send me; woe is me; isaiah's vision; isaiah 6 | `np-isaiah-6` |
| "Be still and know that I am God" | Psalm 46:1-11 | be still and know; be still | `np-be-still` |
| "Plans to prosper you" | Jeremiah 29:4-14 | plans to prosper you; plans for you; plans to give you hope; jeremiah 29 11; not to harm you | `np-jeremiah-29` |
| "Wings like eagles" | Isaiah 40:1-11; Isaiah 40:27-31 | wings like eagles; mount up with wings; renew their strength; comfort my people | `np-isaiah-40` |
| "Iron sharpens iron" | Proverbs 27:17 | iron sharpens iron | `np-iron` |
| "His mercies are new every morning" | Lamentations 3:19-26 | new every morning; mercies new; great is your faithfulness | `np-mercies-new` |
| "Faith comes from hearing" | Romans 10:13-17 | faith comes by hearing; faith comes from hearing | `np-faith-hearing` |
| "The joy of the Lord is your strength" | Nehemiah 8:9-12 | joy of the lord is your strength | `np-joy-strength` |
| "The wages of sin is death" | Romans 6:20-23 | wages of sin is death; wages of sin | `np-wages` |
| "I can do all things through Christ" | Philippians 4:10-13 | i can do all things; all things through christ; all things through him | `np-all-things` |
| "Jesus wept" | John 11:32-37 | jesus wept | `np-jesus-wept` |
| "God helps those who help themselves" (not in the Bible) | Proverbs 3:5-6; Ephesians 2:8-9; Psalm 121:1-2; Romans 5:6-8 | god helps those who help themselves; helps those who help themselves | `np-god-helps` |
| "Train up a child" | Proverbs 22:6; Ephesians 6:4 | train up a child; way he should go | `np-train-child` |
| "He has made everything beautiful in its time" | Ecclesiastes 3:9-14 | everything beautiful in its time; eternity in their hearts | `np-everything-beautiful` |
| "Cast all your anxiety on Him" | 1 Peter 5:6-11 | cast all your anxiety; cast your cares; cast all your care | `np-cast-cares` |
| "If anyone is in Christ, he is a new creation" | 2 Corinthians 5:16-21 | new creation; old has gone; new has come | `np-new-creation` |
| Faith like a mustard seed | Matthew 17:14-20; Matthew 13:31-32; Luke 17:5-6 | mustard seed; move mountains; mustard seed faith | `np-mustard-seed` |
| The narrow gate | Matthew 7:13-14; Luke 13:22-30 | narrow gate; narrow way; wide gate; broad road | `np-narrow-gate` |
| The wise and foolish builders | Matthew 7:24-27; Luke 6:46-49 | house on the rock; wise and foolish builders; built on sand | `np-wise-foolish-builders` |
| The lost sheep and lost coin | Luke 15:1-10; Matthew 18:10-14 | lost sheep; lost coin; ninety nine | `np-lost-sheep-coin` |
| The rich young ruler | Mark 10:17-31; Matthew 19:16-30; Luke 18:18-30 | rich young ruler; rich young man; camel through the eye of a needle; eye of a needle | `np-rich-young-ruler` |
| The rich man and Lazarus | Luke 16:19-31 | rich man and lazarus; abraham's bosom; abraham's side | `np-rich-man-lazarus` |
| The Pharisee and the tax collector | Luke 18:9-14 | pharisee and the tax collector; pharisee and the publican; be merciful to me a sinner | `np-pharisee-tax` |
| The unforgiving servant | Matthew 18:21-35 | unforgiving servant; unmerciful servant; seventy times seven; seventy seven times | `np-unmerciful-servant` |
| The ten virgins | Matthew 25:1-13 | ten virgins; wise and foolish virgins; ten bridesmaids | `np-ten-virgins` |
| The workers in the vineyard | Matthew 20:1-16 | workers in the vineyard; laborers in the vineyard; last will be first | `np-workers-vineyard` |
| The wedding banquet | Matthew 22:1-14; Luke 14:15-24 | wedding banquet; great banquet; wedding feast; many are called few are chosen | `np-wedding-banquet` |
| The wheat and the weeds | Matthew 13:24-30; Matthew 13:36-43 | wheat and tares; wheat and weeds; parable of the weeds | `np-wheat-tares` |
| The persistent widow | Luke 18:1-8 | persistent widow; unjust judge; always pray and not give up | `np-persistent-widow` |
| The shrewd manager | Luke 16:1-13 | shrewd manager; unjust steward; dishonest manager | `np-shrewd-manager` |
| The hidden treasure and the pearl | Matthew 13:44-46 | hidden treasure; pearl of great price; pearl of great value | `np-hidden-treasure` |

## People and events (125)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The creation week | Genesis 1:1-2:3 | seven days of creation; god rested on the seventh day; day one | `ev-creation-week` |
| Cain and Abel | Genesis 4:1-16; Hebrews 11:4; 1 John 3:11-12 | cain and abel; cain killed abel; brother's keeper; mark of cain | `ev-cain-abel` |
| Noah and the flood | Genesis 6:5-22; Genesis 7:1-24; Genesis 8:1-22; Genesis 9:8-17; 2 Peter 3:3-7; Matthew 24:37-39; 1 Peter 3:18-22 | flood; noah; ark; noah's ark; rainbow covenant; worldwide flood; … (7 in all) | `ev-flood` |
| The tower of Babel | Genesis 11:1-9; Acts 2:5-12 | tower of babel; babel; confuse the languages; confused the languages; origin of languages | `ev-babel` |
| The call of Abraham | Genesis 12:1-9; Hebrews 11:8-10; Acts 7:2-4 | call of abraham; abram leave; abraham's call; god called abraham | `ev-abraham-call` |
| Abraham offers Isaac | Genesis 22:1-19; Hebrews 11:17-19; James 2:21-23 | sacrifice isaac; abraham and isaac; binding of isaac; akedah; god will provide; test him with isaac; … (7 in all) | `ev-isaac-sacrifice` |
| Sodom and Gomorrah | Genesis 18:16-33; Genesis 19:1-29; Ezekiel 16:49-50; Jude 1:7; Luke 17:28-32 | sodom; gomorrah; sodom and gomorrah; lot's wife; pillar of salt | `ev-sodom` |
| Jacob and Esau | Genesis 25:19-34; Genesis 27:1-40; Hebrews 12:16-17; Romans 9:10-13 | jacob and esau; birthright; stolen blessing; esau sold | `ev-jacob-esau` |
| Jacob wrestles with God | Genesis 32:22-32; Hosea 12:3-5 | jacob wrestled; wrestled with god; wrestle with god; jacob wrestling; peniel; israel name | `ev-jacob-wrestles` |
| Jacob's ladder | Genesis 28:10-22; John 1:47-51 | jacob's ladder; stairway to heaven; bethel dream; jacob's dream | `ev-jacobs-ladder` |
| Joseph | Genesis 37:1-36; Genesis 39:1-23; Genesis 45:1-15; Genesis 50:15-21; Acts 7:9-16 | joseph and his brothers; coat of many colors; joseph sold; joseph egypt; joseph forgave; you meant it for evil; … (7 in all) | `ev-joseph` |
| Moses and the burning bush | Exodus 3:1-22; Exodus 4:1-17; Acts 7:30-35 | burning bush; moses called; call of moses; take off your sandals | `ev-burning-bush` |
| The plagues on Egypt | Exodus 7:14-25; Exodus 8:1-32; Exodus 9:1-35; Exodus 10:1-29; Exodus 11:1-10; Exodus 12:29-32; Romans 9:14-18 | plagues; ten plagues; plagues of egypt; let my people go; hardened pharaoh's heart; harden heart; … (7 in all) | `ev-plagues` |
| The Passover | Exodus 12:1-28; 1 Corinthians 5:7-8; Luke 22:7-20; John 1:29; Exodus 12:43-51 | passover; first passover; passover lamb; blood on the doorposts; angel of death | `ev-passover` |
| The exodus | Exodus 12:31-42; Exodus 13:17-22; Exodus 14:1-31; Exodus 1:8-14; Deuteronomy 26:5-9 | exodus; out of egypt; leaving egypt; israel slaves egypt | `ev-exodus` |
| Crossing the Red Sea | Exodus 14:10-31; Exodus 15:1-21; 1 Corinthians 10:1-4; Hebrews 11:29 | red sea; parting the sea; crossing the sea; sea parted; split the sea | `ev-red-sea` |
| Manna in the wilderness | Exodus 16:1-36; John 6:30-35; Deuteronomy 8:2-3 | manna; bread from heaven; quail; wilderness food | `ev-manna` |
| Mount Sinai and the giving of the law | Exodus 19:1-25; Exodus 20:1-21; Exodus 24:1-18; Hebrews 12:18-24 | mount sinai; giving of the law; sinai; horeb; stone tablets | `ev-sinai` |
| The golden calf | Exodus 32:1-35; Psalm 106:19-23; Acts 7:39-41 | golden calf; calf idol; aaron made a calf | `ev-golden-calf` |
| The twelve spies | Numbers 13:1-33; Numbers 14:1-38; Hebrews 3:7-19 | twelve spies; twelve scouts; caleb and joshua; forty years wandering; wilderness wandering | `ev-spies` |
| The bronze serpent | Numbers 21:4-9; John 3:14-15; 2 Kings 18:4 | bronze serpent; bronze snake; serpent on a pole; snake on a pole; fiery serpents | `ev-bronze-serpent` |
| Balaam and his donkey | Numbers 22:21-35; Numbers 22:1-20; Numbers 23:7-12; 2 Peter 2:15-16 | balaam; talking donkey; balaam's donkey; balak | `ev-balaam` |
| The fall of Jericho | Joshua 6:1-27; Joshua 2:1-24; Hebrews 11:30-31 | jericho; walls of jericho; walls fell; rahab | `ev-jericho` |
| Achan's sin | Joshua 7:1-26 | achan; valley of achor; defeat at ai | `ev-achan` |
| The sun stood still | Joshua 10:1-15 | sun stood still; long day; joshua sun | `ev-sun-stood-still` |
| Gideon | Judges 6:11-40; Judges 7:1-25 | gideon; fleece; putting out a fleece; gideon's fleece; three hundred men | `ev-gideon` |
| Samson | Judges 13:1-25; Judges 16:4-31; Hebrews 11:32 | samson; delilah; samson's hair | `ev-samson` |
| Deborah and Barak | Judges 4:1-24; Judges 5:1-31 | deborah; barak; jael; sisera | `ev-deborah` |
| Ehud | Judges 3:12-30 | ehud; left handed judge; eglon | `ev-ehud` |
| Jephthah's vow | Judges 11:29-40; Leviticus 27:1-8; Deuteronomy 12:31 | jephthah; jephthah's daughter; jephthah's vow; rash vow | `ev-jephthah` |
| Ruth and Naomi | Ruth 1:1-22; Ruth 3:1-18; Ruth 4:1-22 | ruth; naomi; boaz; kinsman redeemer; your people will be my people; where you go i will go | `ev-ruth` |
| The call of Samuel | 1 Samuel 3:1-21; 1 Samuel 1:1-28 | samuel; speak lord your servant is listening; hannah; call of samuel; eli and samuel | `ev-samuel-call` |
| Saul, Israel's first king | 1 Samuel 8:1-22; 1 Samuel 10:17-27; 1 Samuel 15:1-35 | saul king; israel wanted a king; first king of israel; king saul | `ev-saul-king` |
| Saul and the medium of Endor | 1 Samuel 28:3-25; 1 Chronicles 10:13-14 | endor; medium of endor; witch of endor; saul medium; samuel's ghost | `ev-endor` |
| David and Goliath | 1 Samuel 17:1-58 | goliath; david and goliath; giant; sling | `ev-david-goliath` |
| David anointed king | 1 Samuel 16:1-13 | david anointed; anointing of david; man looks at the outward appearance | `ev-david-anointed` |
| David and Saul | 1 Samuel 18:1-16; 1 Samuel 24:1-22; 1 Samuel 26:1-25; 1 Samuel 20:1-42 | saul jealous of david; saul tried to kill david; david spared saul; david and jonathan; saul has slain his thousands | `ev-david-saul` |
| David and Bathsheba | 2 Samuel 11:1-27; 2 Samuel 12:1-25; Psalm 51:1-19 | bathsheba; david and bathsheba; uriah; nathan; you are the man | `ev-david-bathsheba` |
| Uzzah and the ark | 2 Samuel 6:1-23; 1 Chronicles 13:5-14; 1 Chronicles 15:11-15; Numbers 4:15 | uzzah; touched the ark; ark of the covenant brought to jerusalem; david danced | `ev-uzzah` |
| Solomon's wisdom and temple | 1 Kings 3:1-28; 1 Kings 8:1-30; 1 Kings 10:1-13; 1 Kings 11:1-13 | solomon; solomon's wisdom; solomon's temple; two women one baby; queen of sheba | `ev-solomon` |
| The kingdom divided | 1 Kings 12:1-33; 1 Kings 11:26-40 | divided kingdom; rehoboam; jeroboam; northern kingdom; israel and judah split | `ev-divided-kingdom` |
| Elijah on Mount Carmel | 1 Kings 18:16-46; 1 Kings 17:1-24; James 5:17-18 | mount carmel; prophets of baal; elijah and baal; fire from heaven; elijah carmel | `ev-carmel` |
| Elijah's despair and the still small voice | 1 Kings 19:1-18 | still small voice; gentle whisper; elijah ran; elijah juniper; elijah wanted to die; elijah horeb; … (8 in all) | `ev-elijah-horeb` |
| Elijah taken up; Elisha | 2 Kings 2:1-18 | chariot of fire; elijah taken up; elisha double portion; whirlwind | `ev-elijah-chariot` |
| Elisha and the bears | 2 Kings 2:23-25 | elisha bears; bald head; boys mocked elisha; two bears; youths mocked | `ev-elisha-bears` |
| Naaman healed | 2 Kings 5:1-27; Luke 4:27 | naaman; dip in the jordan; seven times in the jordan; naaman leprosy | `ev-naaman` |
| Hezekiah | 2 Kings 18:1-37; 2 Kings 19:14-37; 2 Kings 20:1-21; 2 Chronicles 32:1-33; Isaiah 36:1-22 | hezekiah; sennacherib; hezekiah's tunnel; hezekiah prayed; sundial; fifteen years | `ev-hezekiah` |
| Josiah and the Book of the Law | 2 Kings 22:1-20; 2 Kings 23:1-25; 2 Chronicles 34:14-33 | josiah; book of the law found; huldah; josiah's reform | `ev-josiah` |
| The fall of Jerusalem and the exile | 2 Kings 25:1-21; 2 Chronicles 36:11-23; Jeremiah 29:4-14; Psalm 137:1-9; Lamentations 1:1-6; Daniel 1:1-2 | exile; babylonian exile; babylonian captivity; fall of jerusalem; nebuchadnezzar destroyed; taken to babylon; … (7 in all) | `ev-exile` |
| The return from exile | Ezra 1:1-11; Isaiah 44:24-45:7; Ezra 3:8-13; 2 Chronicles 36:22-23; Haggai 1:1-15 | return from exile; cyrus decree; rebuild the temple; cyrus; edict of cyrus; zerubbabel | `ev-return` |
| Nehemiah rebuilds the wall | Nehemiah 1:1-11; Nehemiah 2:1-20; Nehemiah 4:1-23; Nehemiah 6:1-16 | nehemiah; rebuild the wall; rebuilt the wall; wall of jerusalem; sanballat | `ev-nehemiah` |
| Esther | Esther 4:1-17; Esther 5:1-8; Esther 7:1-10; Esther 9:20-32 | esther; for such a time as this; haman; mordecai; purim; esther afraid | `ev-esther` |
| Job | Job 1:1-22; Job 2:1-13; Job 38:1-41; Job 42:1-17; James 5:11 | job; job's suffering; job lost everything; job's friends; whirlwind; patience of job; … (7 in all) | `ev-job` |
| Daniel in the lions' den | Daniel 6:1-28; Hebrews 11:33 | lions den; lions' den; daniel and the lions; daniel prayed three times | `ev-daniel-lions` |
| The fiery furnace | Daniel 3:1-30; Isaiah 43:2 | fiery furnace; shadrach; meshach; abednego; fourth man in the fire; golden image | `ev-fiery-furnace` |
| The writing on the wall | Daniel 5:1-31 | writing on the wall; handwriting on the wall; mene mene tekel; belshazzar's feast; belshazzar | `ev-writing-wall` |
| Nebuchadnezzar's dream and madness | Daniel 2:1-49; Daniel 4:1-37 | nebuchadnezzar's dream; statue dream; nebuchadnezzar ate grass; head of gold | `ev-nebuchadnezzar-dream` |
| Jonah | Jonah 1:1-17; Jonah 2:1-10; Jonah 3:1-10; Jonah 4:1-11; Matthew 12:38-41 | jonah; jonah and the whale; big fish; nineveh repent; jonah ran | `ev-jonah` |
| Hosea and Gomer | Hosea 1:1-11; Hosea 3:1-5; Hosea 11:1-11 | hosea; gomer; unfaithful wife; hosea marry | `ev-hosea` |
| The birth of Jesus | Luke 2:1-20; Matthew 1:18-25; Matthew 2:1-12; Micah 5:2; Isaiah 9:6-7 | birth of jesus; christmas; nativity; jesus born; manger; shepherds; … (7 in all) | `ev-jesus-birth` |
| The wise men | Matthew 2:1-12; Numbers 24:17; Micah 5:2 | magi; wise men; star of bethlehem; gold frankincense myrrh; three kings | `ev-magi` |
| Herod and the flight to Egypt | Matthew 2:13-23; Jeremiah 31:15; Hosea 11:1 | herod killed the babies; massacre of the innocents; flight to egypt; herod the great; slaughter of the innocents; baby boys bethlehem | `ev-herod-infants` |
| The boy Jesus in the temple | Luke 2:41-52 | jesus age twelve; boy jesus; jesus in the temple at twelve; my father's house | `ev-boy-jesus` |
| The baptism of Jesus | Matthew 3:13-17; Mark 1:9-11; Luke 3:21-22; John 1:29-34 | baptism of jesus; jesus baptized; john baptized jesus; dove descended; this is my beloved son | `ev-jesus-baptism` |
| John the Baptist | Matthew 3:1-12; Luke 3:1-20; John 1:19-34; Matthew 11:2-15; Mark 6:14-29; Isaiah 40:3-5 | john the baptist; voice crying in the wilderness; prepare the way; john beheaded | `ev-john-baptist` |
| The temptation of Jesus | Matthew 4:1-11; Luke 4:1-13; Hebrews 4:15; Deuteronomy 8:3 | temptation of jesus; jesus tempted in the wilderness; forty days in the wilderness; devil tempted jesus | `ev-temptation` |
| Water into wine | John 2:1-11 | water into wine; wedding at cana; cana; first miracle | `ev-cana` |
| Jesus and Nicodemus | John 3:1-21; John 7:45-52; John 19:38-42 | nicodemus; jesus at night; teacher of israel | `ev-nicodemus` |
| The woman at the well | John 4:1-42 | woman at the well; samaritan woman; living water; jacob's well; spirit and truth | `ev-woman-well` |
| Feeding the five thousand | John 6:1-15; Mark 6:30-44; Matthew 14:13-21; Mark 8:1-10 | feeding the five thousand; five loaves; loaves and fish; feeding the 5000; feeding of the multitude; four thousand | `ev-feeding` |
| Jesus walks on water | Matthew 14:22-33; Mark 4:35-41; John 6:16-21 | walk on water; walked on water; peter walked on water; calms the storm; calmed the storm; peace be still | `ev-walks-water` |
| Peter's confession | Matthew 16:13-20; Mark 8:27-30; Luke 9:18-20 | peter's confession; you are the christ; who do you say i am; upon this rock; keys of the kingdom; caesarea philippi | `ev-peter-confession` |
| The transfiguration | Matthew 17:1-13; Mark 9:2-13; Luke 9:28-36; 2 Peter 1:16-18 | transfiguration; transfigured; moses and elijah appeared; mountain jesus glory | `ev-transfiguration` |
| The raising of Lazarus | John 11:1-44; John 12:9-11 | lazarus; raising of lazarus; raised lazarus; i am the resurrection and the life; lazarus come out | `ev-lazarus` |
| Zacchaeus | Luke 19:1-10 | zacchaeus; sycamore tree; wee little man | `ev-zacchaeus` |
| Healings of the blind | Mark 10:46-52; John 9:1-41 | bartimaeus; man born blind; jesus heals the blind; blind man | `ev-blind-bartimaeus` |
| The woman caught in adultery | John 7:53-8:11 | woman caught in adultery; cast the first stone; go and sin no more; first stone | `ev-woman-adultery` |
| Mary and Martha | Luke 10:38-42; John 11:17-37; John 12:1-8 | mary and martha; martha distracted; mary sat at jesus feet | `ev-mary-martha` |
| The triumphal entry | Matthew 21:1-11; John 12:12-19; Zechariah 9:9; Luke 19:28-44 | triumphal entry; palm sunday; hosanna; riding on a donkey | `ev-triumphal-entry` |
| Jesus clears the temple | Matthew 21:12-17; John 2:13-22; Mark 11:15-18 | cleansing of the temple; money changers; den of robbers; jesus turned over tables; cleared the temple | `ev-temple-cleansing` |
| The Last Supper | Luke 22:7-23; Matthew 26:17-30; John 13:1-35; 1 Corinthians 11:23-26 | last supper; upper room; jesus washed feet; new commandment | `ev-last-supper` |
| Gethsemane | Matthew 26:36-46; Mark 14:32-42; Luke 22:39-46; Hebrews 5:7-9 | gethsemane; garden of gethsemane; not my will; take this cup; sweat like blood; jesus prayed in the garden | `ev-gethsemane` |
| Judas' betrayal | Matthew 26:14-16; Matthew 26:47-56; Matthew 27:3-10; John 13:21-30; Acts 1:15-20 | judas; betrayal; betrayed jesus; thirty pieces of silver; judas iscariot; kiss | `ev-judas` |
| Peter's denial | Luke 22:31-34; Luke 22:54-62; Matthew 26:69-75; John 18:15-27 | peter denied; peter's denial; rooster crowed; deny me three times; denied jesus | `ev-peter-denial` |
| The trials of Jesus | Mark 14:53-65; John 18:28-40; John 19:1-16; Luke 23:1-25; Matthew 27:11-26 | trial of jesus; jesus trial; before pilate; pontius pilate; pilate; barabbas; … (8 in all) | `ev-trials` |
| The crucifixion | Mark 15:21-41; John 19:16-37; Luke 23:26-49; Matthew 27:32-56; Psalm 22:1-18; Isaiah 53:1-12 | crucifixion; crucified; jesus on the cross; golgotha; calvary; good friday; … (7 in all) | `ev-crucifixion` |
| The thief on the cross | Luke 23:32-43 | thief on the cross; criminal on the cross; today you will be with me in paradise; repentant thief | `ev-thief` |
| The burial of Jesus | Matthew 27:57-66; John 19:38-42; Mark 15:42-47 | burial of jesus; joseph of arimathea; tomb sealed; guard at the tomb | `ev-burial` |
| The empty tomb | Matthew 28:1-15; Mark 16:1-8; Luke 24:1-12; John 20:1-18 | empty tomb; easter; he is risen; women at the tomb; mary magdalene tomb | `ev-empty-tomb` |
| The road to Emmaus | Luke 24:13-35 | emmaus; road to emmaus; hearts burn within | `ev-emmaus` |
| Thomas sees the risen Christ | John 20:24-31 | thomas; doubting thomas; my lord and my god; put your finger | `ev-thomas` |
| Peter restored | John 21:1-19 | peter restored; do you love me; feed my sheep; feed my lambs; restore peter; breakfast on the beach | `ev-peter-restored` |
| The ascension | Acts 1:1-11; Luke 24:50-53 | ascension; jesus ascended; taken up into heaven; men of galilee | `ev-ascension` |
| Pentecost | Acts 2:1-41; Joel 2:28-32; Leviticus 23:15-21 | pentecost; tongues of fire; day of pentecost; peter's sermon; spirit poured out; speaking in other tongues | `ev-pentecost` |
| The early church | Acts 2:42-47; Acts 4:32-37 | early church; first christians; had everything in common; fellowship breaking of bread | `ev-early-church` |
| Ananias and Sapphira | Acts 5:1-11 | ananias and sapphira; sapphira; lied to the holy spirit | `ev-ananias-sapphira` |
| Stephen, the first martyr | Acts 6:8-15; Acts 7:51-60 | stephen; first martyr; stephen stoned; stoning of stephen | `ev-stephen` |
| Philip and the Ethiopian | Acts 8:26-40 | ethiopian eunuch; philip and the eunuch; philip ethiopian | `ev-philip-eunuch` |
| Paul's conversion | Acts 9:1-19; Acts 22:3-16; Acts 26:9-18; Galatians 1:11-17 | paul's conversion; road to damascus; damascus road; saul conversion; saul became paul; saul saul why do you persecute; … (9 in all) | `ev-paul-conversion` |
| Peter and Cornelius | Acts 10:1-48; Acts 11:1-18 | cornelius; peter's vision; sheet from heaven; unclean animals vision; gentiles receive the spirit | `ev-cornelius` |
| The Jerusalem council | Acts 15:1-35; Galatians 2:1-10 | jerusalem council; council of jerusalem; gentiles circumcised; circumcision controversy; acts 15 | `ev-jerusalem-council` |
| Paul and Silas in prison | Acts 16:16-40 | paul and silas; philippian jailer; earthquake prison; singing in prison; philippi | `ev-philippi-jail` |
| Lydia | Acts 16:11-15; Acts 16:40 | lydia; seller of purple; dealer in purple | `ev-lydia` |
| Paul at Athens | Acts 17:16-34 | areopagus; mars hill; unknown god; paul in athens; athens | `ev-areopagus` |
| The riot at Ephesus | Acts 19:23-41; Acts 19:8-20 | ephesus riot; artemis; diana of the ephesians; silversmiths; demetrius | `ev-ephesus-riot` |
| Eutychus | Acts 20:7-12 | eutychus; fell from the window; fell out of a window; fell asleep during preaching | `ev-eutychus` |
| Paul's shipwreck and Rome | Acts 27:1-44; Acts 28:1-31 | shipwreck; paul shipwrecked; malta; paul in rome; viper | `ev-shipwreck` |
| Dorcas raised | Acts 9:36-43 | dorcas; tabitha; joppa | `ev-dorcas` |
| Onesimus | Philemon 1:1-25; Colossians 4:7-9 | onesimus; runaway slave; philemon | `ev-onesimus` |
| Melchizedek | Genesis 14:17-24; Hebrews 7:1-28; Psalm 110:1-4; Hebrews 5:5-10 | melchizedek; king of salem; order of melchizedek | `ev-melchizedek` |
| Enoch | Genesis 5:18-24; Hebrews 11:5-6; Jude 1:14-15 | enoch; walked with god; god took him | `ev-enoch` |
| Jabez | 1 Chronicles 4:9-10 | jabez; prayer of jabez; enlarge my territory | `ev-jabez` |
| Miriam | Numbers 12:1-16; Exodus 15:19-21; Micah 6:4 | miriam; miriam leprosy; miriam and aaron | `ev-miriam` |
| Korah's rebellion | Numbers 16:1-50; Jude 1:11 | korah; korah's rebellion; earth swallowed | `ev-korah` |
| Zipporah and the bridegroom of blood | Exodus 4:18-31; Genesis 17:9-14 | zipporah; bridegroom of blood; god tried to kill moses; god sought to kill moses; kill moses on the way | `ev-moses-zipporah` |
| Habakkuk's complaint | Habakkuk 1:1-17; Habakkuk 2:1-4; Habakkuk 3:16-19 | habakkuk; habakkuk complain; though the fig tree; the righteous will live by faith; how long o lord | `ev-habakkuk` |
| Obadiah and Edom | Obadiah 1:1-21; Genesis 25:23; Psalm 137:7 | obadiah; edom; edomites | `ev-obadiah` |
| "Meaningless" in Ecclesiastes | Ecclesiastes 1:1-11; Ecclesiastes 12:9-14; Ecclesiastes 2:17-26 | ecclesiastes; meaningless; vanity of vanities; under the sun; hevel | `ev-ecclesiastes` |
| The apostle Paul | Acts 9:1-31; Philippians 3:4-14; 2 Corinthians 11:21-33; Galatians 1:11-24; Acts 22:3-16 | apostle paul; who was paul; saul of tarsus; paul's life | `ev-paul` |
| The apostle Peter | Matthew 16:13-20; Luke 5:1-11; John 21:15-19; Acts 2:14-41; Luke 22:54-62 | apostle peter; who was peter; simon peter | `ev-peter` |
| Mary, the mother of Jesus | Luke 1:26-56; Luke 2:15-19; John 19:25-27; Acts 1:14; John 2:1-11 | mary mother of jesus; virgin mary; mother of jesus; annunciation | `ev-mary-mother` |
| Abraham | Genesis 12:1-9; Genesis 15:1-21; Genesis 22:1-19; Romans 4:1-25; Hebrews 11:8-19 | abraham; abram; father of faith; who was abraham | `ev-abraham` |
| Moses | Exodus 2:1-25; Exodus 3:1-22; Deuteronomy 34:1-12; Hebrews 11:23-29 | moses; who was moses; baby moses; moses in the basket | `ev-moses` |
| David | 1 Samuel 16:1-13; 1 Samuel 17:1-58; 2 Samuel 7:1-29; Acts 13:22-23 | king david; who was david; man after god's own heart | `ev-david` |
| Elijah | 1 Kings 17:1-24; 1 Kings 18:16-46; 1 Kings 19:1-18; 2 Kings 2:1-12; Malachi 4:5-6 | elijah; who was elijah; elijah fed by ravens; widow of zarephath | `ev-elijah` |

## Covenants and institutions (21)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The covenant with Abraham | Genesis 12:1-3; Genesis 15:1-21; Genesis 17:1-14; Galatians 3:6-18; Romans 4:13-17 | abrahamic covenant; covenant with abraham; promise to abraham; god promised abraham; stars in the sky; descendants as the stars | `cov-abrahamic` |
| The covenant with Noah | Genesis 9:1-17; Genesis 8:20-22 | noahic covenant; covenant with noah; rainbow promise; rainbow | `cov-noahic` |
| The covenant at Sinai | Exodus 19:3-8; Exodus 24:3-8; Deuteronomy 28:1-14; Galatians 3:15-25; Hebrews 8:6-13 | mosaic covenant; old covenant; law of moses; covenant at sinai | `cov-mosaic` |
| The covenant with David | 2 Samuel 7:8-17; Psalm 89:3-4; Psalm 89:27-37; Luke 1:30-33; Acts 2:29-36; Isaiah 9:6-7 | davidic covenant; covenant with david; throne of david; david's throne; son of david; promised david | `cov-davidic` |
| The purpose of the law | Galatians 3:19-25; Romans 3:19-22; Romans 7:7-13; Matthew 5:17-20; Romans 10:4; Romans 13:8-10; Hebrews 10:1-10 | purpose of the law; old testament law; under the law; law and grace; law and gospel; do christians keep the law; … (10 in all) | `cov-law-purpose` |
| Sacrifices | Leviticus 1:1-9; Leviticus 16:1-34; Leviticus 17:11; Hebrews 9:11-28; Hebrews 10:1-18; Psalm 51:16-17 | sacrifices; animal sacrifice; why sacrifice; burnt offering; sin offering; blood sacrifice; … (7 in all) | `inst-sacrifices` |
| The Day of Atonement | Leviticus 16:1-34; Hebrews 9:1-14; Hebrews 10:1-10 | day of atonement; yom kippur; scapegoat; most holy place | `inst-day-of-atonement` |
| The tabernacle | Exodus 25:1-22; Exodus 40:34-38; Hebrews 9:1-12; John 1:14; Exodus 26:31-34 | tabernacle; tent of meeting; ark of the covenant; holy of holies; mercy seat | `inst-tabernacle` |
| The temple | 1 Kings 8:1-30; Matthew 24:1-2; Luke 21:5-24; Matthew 27:51; John 2:18-22; 1 Corinthians 3:16-17; Ezra 3:10-13 | temple; temple in jerusalem; temple destroyed; destruction of the temple; second temple; temple veil; … (7 in all) | `inst-temple` |
| The priesthood | Exodus 28:1-4; Hebrews 5:1-10; Hebrews 7:11-28; 1 Peter 2:4-10; Numbers 18:1-7 | priesthood; priests; levites; aaron; priesthood of believers; royal priesthood | `inst-priesthood` |
| The feasts of Israel | Leviticus 23:1-44; Deuteronomy 16:1-17; John 7:1-39; Colossians 2:16-17 | feasts; feast of tabernacles; feast of booths; festivals; feast of weeks; jewish holidays; … (9 in all) | `inst-feasts` |
| Sabbath year and Jubilee | Leviticus 25:1-55; Deuteronomy 15:1-11; Luke 4:16-21; Isaiah 61:1-2 | jubilee; year of jubilee; sabbath year; sabbatical year; year of the lord's favor | `inst-jubilee` |
| Circumcision | Genesis 17:9-14; Deuteronomy 30:6; Romans 2:25-29; Galatians 5:1-6; Colossians 2:11-12; Acts 15:1-11 | circumcision; circumcised; circumcision of the heart | `inst-circumcision` |
| Clean and unclean | Leviticus 11:1-47; Mark 7:14-23; Acts 10:9-16; Leviticus 13:45-46; Romans 14:14-17; Luke 17:11-19 | clean and unclean; kosher; food laws; pork; unclean food; dietary laws; … (10 in all) | `inst-clean-unclean` |
| The synagogue | Luke 4:16-30; Acts 13:13-16; Acts 15:21; Acts 17:1-4 | synagogue; synagogue service; read in the synagogue | `inst-synagogue` |
| Jesus and the Sabbath | Mark 2:23-3:6; Luke 13:10-17; John 5:1-18; Matthew 12:1-14 | jesus sabbath; lord of the sabbath; healed on the sabbath; sabbath controversy; picking grain on the sabbath | `inst-sabbath-controversy` |
| Pharisees, Sadducees and other groups | Acts 23:6-10; Matthew 23:1-36; Matthew 22:23-33; Mark 12:13-17; Acts 5:17-18; Acts 5:33-39; Luke 18:9-14 | pharisees; sadducees; pharisees and sadducees; scribes; herodians; zealots; … (8 in all) | `inst-sects` |
| The Samaritans | John 4:4-26; 2 Kings 17:24-41; Luke 10:30-37; Luke 17:11-19; Acts 8:4-25 | samaritans; jews and samaritans; samaria; samaritan | `inst-samaritans` |
| Tax collectors | Luke 19:1-10; Luke 5:27-32; Luke 18:9-14; Luke 3:12-13; Matthew 9:9-13 | tax collectors; tax collector; publicans; matthew levi | `inst-tax-collectors` |
| Roman rule in Judea | Luke 2:1-7; Luke 3:1-2; John 18:28-32; Mark 12:13-17; Acts 22:24-29; Matthew 8:5-13 | roman empire; romans; roman rule; caesar; roman occupation; roman soldiers; … (7 in all) | `inst-romans` |
| Widows, orphans and foreigners | Mark 12:41-44; Deuteronomy 10:17-19; James 1:27; Deuteronomy 24:17-22; 1 Timothy 5:3-16; Exodus 22:21-24 | widows; widow; widow's mite; widow's offering; orphans; fatherless; … (7 in all) | `inst-widows` |

## Prophecy and Messiah (11)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| Isaiah 7:14 and Immanuel | Isaiah 7:10-16; Matthew 1:18-25; Isaiah 8:8-10 | immanuel; emmanuel; isaiah 7 14; almah; virgin or young woman; virgin shall conceive | `proph-virgin` |
| Born in Bethlehem (Micah 5:2) | Micah 5:2-5; Matthew 2:1-6 | micah 5 2; born in bethlehem prophecy; out of bethlehem | `proph-bethlehem` |
| Psalm 22 and the cross | Psalm 22:1-31; John 19:23-24; Matthew 27:39-46 | psalm 22; pierced my hands and feet; cast lots for my clothing; divide my garments | `proph-psalm-22` |
| Daniel's seventy weeks | Daniel 9:20-27 | seventy weeks; seventy sevens; daniel 9; daniel's prophecy | `proph-daniel-70` |
| Daniel's Son of Man | Daniel 7:9-14; Mark 14:61-62; Revelation 1:12-18 | daniel 7; one like a son of man; ancient of days | `proph-son-of-man` |
| Zechariah's messianic prophecies | Zechariah 9:9-10; Zechariah 12:10; Zechariah 11:12-13; Zechariah 13:7; John 19:37 | zechariah 9; zechariah 12; look on me whom they pierced; king riding on a donkey; thirty pieces of silver prophecy | `proph-zechariah` |
| A new heart and spirit (Ezekiel 36) | Ezekiel 36:24-28; Jeremiah 31:31-34; 2 Corinthians 3:3-6 | new heart; heart of stone; heart of flesh; ezekiel 36 | `proph-new-heart` |
| Joel's prophecy of the Spirit | Joel 2:28-32; Acts 2:14-21 | joel 2; pour out my spirit; sons and daughters will prophesy; which prophet did peter quote; prophet peter quoted | `proph-joel` |
| Psalm 110 | Psalm 110:1-7; Matthew 22:41-46; Hebrews 1:13; Acts 2:32-36 | psalm 110; the lord said to my lord; sit at my right hand | `proph-psalm-110` |
| The promised Messiah | Isaiah 9:6-7; Isaiah 11:1-10; Daniel 9:24-26; John 1:40-45; Luke 4:16-21; John 4:25-26 | messiah; who is the messiah; christ meaning; anointed one; messiah promised | `proph-messiah` |
| The book of Revelation | Revelation 1:1-20; Revelation 2:1-7; Revelation 4:1-11; Revelation 5:1-14; Revelation 21:1-8 | revelation; book of revelation; seven churches; four horsemen; seven seals | `proph-revelation` |

## Book overview (66)

| Topic | Passages (most central first) | How members might ask (aliases) | Id |
|---|---|---|---|
| The book of Genesis | Genesis 1:1-2:3; Genesis 3:1-24; Genesis 12:1-3; Genesis 50:15-21 | book of genesis; overview of genesis; summary of genesis; theme of genesis; themes of genesis; purpose of genesis; … (13 in all) | `book-gen` |
| The book of Exodus | Exodus 3:1-15; Exodus 12:1-28; Exodus 14:10-31; Exodus 20:1-17; Exodus 40:34-38 | book of exodus; overview of exodus; summary of exodus; theme of exodus; themes of exodus; purpose of exodus; … (13 in all) | `book-exo` |
| The book of Leviticus | Leviticus 11:44-45; Leviticus 16:1-34; Leviticus 17:11; Leviticus 19:1-18 | book of leviticus; overview of leviticus; summary of leviticus; theme of leviticus; themes of leviticus; purpose of leviticus; … (13 in all) | `book-lev` |
| The book of Numbers | Numbers 6:22-27; Numbers 13:25-33; Numbers 14:1-24; Numbers 21:4-9 | book of numbers; overview of numbers; summary of numbers; theme of numbers; themes of numbers; purpose of numbers; … (13 in all) | `book-num` |
| The book of Deuteronomy | Deuteronomy 6:1-9; Deuteronomy 10:12-22; Deuteronomy 30:11-20; Deuteronomy 31:1-8 | book of deuteronomy; overview of deuteronomy; summary of deuteronomy; theme of deuteronomy; themes of deuteronomy; purpose of deuteronomy; … (13 in all) | `book-deu` |
| The book of Joshua | Joshua 1:1-9; Joshua 6:1-21; Joshua 21:43-45; Joshua 24:14-24 | book of joshua; overview of joshua; summary of joshua; theme of joshua; themes of joshua; purpose of joshua; … (13 in all) | `book-jos` |
| The book of Judges | Judges 2:6-23; Judges 17:6; Judges 21:25; Judges 6:11-24 | book of judges; overview of judges; summary of judges; theme of judges; themes of judges; purpose of judges; … (13 in all) | `book-jdg` |
| The book of Ruth | Ruth 1:16-17; Ruth 2:8-13; Ruth 4:9-17 | book of ruth; overview of ruth; summary of ruth; theme of ruth; themes of ruth; purpose of ruth; … (13 in all) | `book-rut` |
| The book of 1 Samuel | 1 Samuel 3:1-21; 1 Samuel 8:4-22; 1 Samuel 15:22-23; 1 Samuel 16:1-13 | book of 1 samuel; overview of 1 samuel; summary of 1 samuel; theme of 1 samuel; themes of 1 samuel; purpose of 1 samuel; … (13 in all) | `book-1sa` |
| The book of 2 Samuel | 2 Samuel 5:1-5; 2 Samuel 7:8-17; 2 Samuel 11:1-27; 2 Samuel 12:1-14 | book of 2 samuel; overview of 2 samuel; summary of 2 samuel; theme of 2 samuel; themes of 2 samuel; purpose of 2 samuel; … (13 in all) | `book-2sa` |
| The book of 1 Kings | 1 Kings 3:5-14; 1 Kings 8:22-30; 1 Kings 11:1-13; 1 Kings 18:20-40 | book of 1 kings; overview of 1 kings; summary of 1 kings; theme of 1 kings; themes of 1 kings; purpose of 1 kings; … (13 in all) | `book-1ki` |
| The book of 2 Kings | 2 Kings 2:1-14; 2 Kings 17:5-23; 2 Kings 22:8-20; 2 Kings 25:1-21 | book of 2 kings; overview of 2 kings; summary of 2 kings; theme of 2 kings; themes of 2 kings; purpose of 2 kings; … (13 in all) | `book-2ki` |
| The book of 1 Chronicles | 1 Chronicles 16:7-36; 1 Chronicles 17:7-15; 1 Chronicles 29:10-20 | book of 1 chronicles; overview of 1 chronicles; summary of 1 chronicles; theme of 1 chronicles; themes of 1 chronicles; purpose of 1 chronicles; … (13 in all) | `book-1ch` |
| The book of 2 Chronicles | 2 Chronicles 7:11-22; 2 Chronicles 34:14-33; 2 Chronicles 36:15-23 | book of 2 chronicles; overview of 2 chronicles; summary of 2 chronicles; theme of 2 chronicles; themes of 2 chronicles; purpose of 2 chronicles; … (13 in all) | `book-2ch` |
| The book of Ezra | Ezra 1:1-4; Ezra 3:10-13; Ezra 7:6-10; Ezra 9:5-15 | book of ezra; overview of ezra; summary of ezra; theme of ezra; themes of ezra; purpose of ezra; … (13 in all) | `book-ezr` |
| The book of Nehemiah | Nehemiah 1:1-11; Nehemiah 6:15-16; Nehemiah 8:1-12; Nehemiah 9:5-38 | book of nehemiah; overview of nehemiah; summary of nehemiah; theme of nehemiah; themes of nehemiah; purpose of nehemiah; … (13 in all) | `book-neh` |
| The book of Esther | Esther 4:12-17; Esther 7:1-10; Esther 9:20-32 | book of esther; overview of esther; summary of esther; theme of esther; themes of esther; purpose of esther; … (13 in all) | `book-est` |
| The book of Job | Job 1:1-22; Job 19:23-27; Job 38:1-11; Job 42:1-17 | book of job; overview of job; summary of job; theme of job; themes of job; purpose of job; … (13 in all) | `book-job` |
| The book of Psalms | Psalm 1:1-6; Psalm 23:1-6; Psalm 51:1-17; Psalm 150:1-6 | book of psalms; overview of psalms; summary of psalms; theme of psalms; themes of psalms; purpose of psalms; … (13 in all) | `book-psa` |
| The book of Proverbs | Proverbs 1:1-7; Proverbs 3:5-12; Proverbs 9:10; Proverbs 31:10-31 | book of proverbs; overview of proverbs; summary of proverbs; theme of proverbs; themes of proverbs; purpose of proverbs; … (13 in all) | `book-pro` |
| The book of Ecclesiastes | Ecclesiastes 1:1-11; Ecclesiastes 3:1-14; Ecclesiastes 12:9-14 | book of ecclesiastes; overview of ecclesiastes; summary of ecclesiastes; theme of ecclesiastes; themes of ecclesiastes; purpose of ecclesiastes; … (13 in all) | `book-ecc` |
| The book of Song of Solomon | Song of Songs 2:1-7; Song of Songs 8:6-7 | book of song of solomon; overview of song of solomon; summary of song of solomon; theme of song of solomon; themes of song of solomon; purpose of song of solomon; … (13 in all) | `book-sng` |
| The book of Isaiah | Isaiah 6:1-8; Isaiah 9:1-7; Isaiah 40:1-11; Isaiah 52:13-53:12; Isaiah 65:17-25 | book of isaiah; overview of isaiah; summary of isaiah; theme of isaiah; themes of isaiah; purpose of isaiah; … (13 in all) | `book-isa` |
| The book of Jeremiah | Jeremiah 1:4-10; Jeremiah 7:1-15; Jeremiah 29:4-14; Jeremiah 31:31-34 | book of jeremiah; overview of jeremiah; summary of jeremiah; theme of jeremiah; themes of jeremiah; purpose of jeremiah; … (13 in all) | `book-jer` |
| The book of Lamentations | Lamentations 1:1-6; Lamentations 3:19-33; Lamentations 5:19-22 | book of lamentations; overview of lamentations; summary of lamentations; theme of lamentations; themes of lamentations; purpose of lamentations; … (13 in all) | `book-lam` |
| The book of Ezekiel | Ezekiel 1:26-28; Ezekiel 18:21-32; Ezekiel 36:24-28; Ezekiel 37:1-14 | book of ezekiel; overview of ezekiel; summary of ezekiel; theme of ezekiel; themes of ezekiel; purpose of ezekiel; … (13 in all) | `book-ezk` |
| The book of Daniel | Daniel 1:8-21; Daniel 2:31-45; Daniel 6:1-28; Daniel 7:9-14 | book of daniel; overview of daniel; summary of daniel; theme of daniel; themes of daniel; purpose of daniel; … (13 in all) | `book-dan` |
| The book of Hosea | Hosea 1:2-11; Hosea 3:1-5; Hosea 11:1-11; Hosea 14:1-9 | book of hosea; overview of hosea; summary of hosea; theme of hosea; themes of hosea; purpose of hosea; … (13 in all) | `book-hos` |
| The book of Joel | Joel 1:1-15; Joel 2:12-17; Joel 2:28-32 | book of joel; overview of joel; summary of joel; theme of joel; themes of joel; purpose of joel; … (13 in all) | `book-jol` |
| The book of Amos | Amos 1:1-2; Amos 5:18-24; Amos 9:11-15 | book of amos; overview of amos; summary of amos; theme of amos; themes of amos; purpose of amos; … (13 in all) | `book-amo` |
| The book of Obadiah | Obadiah 1:1-21 | book of obadiah; overview of obadiah; summary of obadiah; theme of obadiah; themes of obadiah; purpose of obadiah; … (13 in all) | `book-oba` |
| The book of Jonah | Jonah 1:1-17; Jonah 3:1-10; Jonah 4:1-11 | book of jonah; overview of jonah; summary of jonah; theme of jonah; themes of jonah; purpose of jonah; … (13 in all) | `book-jon` |
| The book of Micah | Micah 5:2-5; Micah 6:6-8; Micah 7:18-20 | book of micah; overview of micah; summary of micah; theme of micah; themes of micah; purpose of micah; … (13 in all) | `book-mic` |
| The book of Nahum | Nahum 1:1-8; Nahum 3:1-7 | book of nahum; overview of nahum; summary of nahum; theme of nahum; themes of nahum; purpose of nahum; … (13 in all) | `book-nam` |
| The book of Habakkuk | Habakkuk 1:2-11; Habakkuk 2:1-4; Habakkuk 3:17-19 | book of habakkuk; overview of habakkuk; summary of habakkuk; theme of habakkuk; themes of habakkuk; purpose of habakkuk; … (13 in all) | `book-hab` |
| The book of Zephaniah | Zephaniah 1:14-18; Zephaniah 3:14-20 | book of zephaniah; overview of zephaniah; summary of zephaniah; theme of zephaniah; themes of zephaniah; purpose of zephaniah; … (13 in all) | `book-zep` |
| The book of Haggai | Haggai 1:1-15; Haggai 2:6-9 | book of haggai; overview of haggai; summary of haggai; theme of haggai; themes of haggai; purpose of haggai; … (13 in all) | `book-hag` |
| The book of Zechariah | Zechariah 1:1-6; Zechariah 9:9-10; Zechariah 12:10; Zechariah 14:1-9 | book of zechariah; overview of zechariah; summary of zechariah; theme of zechariah; themes of zechariah; purpose of zechariah; … (13 in all) | `book-zec` |
| The book of Malachi | Malachi 1:1-5; Malachi 3:1-12; Malachi 4:1-6 | book of malachi; overview of malachi; summary of malachi; theme of malachi; themes of malachi; purpose of malachi; … (13 in all) | `book-mal` |
| The book of Matthew | Matthew 1:1-17; Matthew 5:1-12; Matthew 16:13-20; Matthew 28:16-20 | book of matthew; overview of matthew; summary of matthew; theme of matthew; themes of matthew; purpose of matthew; … (14 in all) | `book-mat` |
| The book of Mark | Mark 1:1-15; Mark 8:27-38; Mark 10:45; Mark 16:1-8 | book of mark; overview of mark; summary of mark; theme of mark; themes of mark; purpose of mark; … (14 in all) | `book-mrk` |
| The book of Luke | Luke 1:1-4; Luke 4:16-21; Luke 19:10; Luke 24:44-49 | book of luke; overview of luke; summary of luke; theme of luke; themes of luke; purpose of luke; … (14 in all) | `book-luk` |
| The book of John | John 1:1-18; John 3:16-18; John 20:30-31; John 14:6 | book of john; overview of john; summary of john; theme of john; themes of john; purpose of john; … (14 in all) | `book-jhn` |
| The book of Acts | Acts 1:1-11; Acts 2:1-41; Acts 9:1-19; Acts 28:23-31 | book of acts; overview of acts; summary of acts; theme of acts; themes of acts; purpose of acts; … (13 in all) | `book-act` |
| The book of Romans | Romans 1:16-17; Romans 3:21-26; Romans 5:1-11; Romans 8:1-4; Romans 12:1-2 | book of romans; overview of romans; summary of romans; theme of romans; themes of romans; purpose of romans; … (13 in all) | `book-rom` |
| The book of 1 Corinthians | 1 Corinthians 1:10-17; 1 Corinthians 1:18-31; 1 Corinthians 13:1-13; 1 Corinthians 15:1-8 | book of 1 corinthians; overview of 1 corinthians; summary of 1 corinthians; theme of 1 corinthians; themes of 1 corinthians; purpose of 1 corinthians; … (13 in all) | `book-1co` |
| The book of 2 Corinthians | 2 Corinthians 1:3-7; 2 Corinthians 4:7-18; 2 Corinthians 5:17-21; 2 Corinthians 12:7-10 | book of 2 corinthians; overview of 2 corinthians; summary of 2 corinthians; theme of 2 corinthians; themes of 2 corinthians; purpose of 2 corinthians; … (13 in all) | `book-2co` |
| The book of Galatians | Galatians 1:6-9; Galatians 2:15-21; Galatians 5:1; Galatians 5:16-26 | book of galatians; overview of galatians; summary of galatians; theme of galatians; themes of galatians; purpose of galatians; … (13 in all) | `book-gal` |
| The book of Ephesians | Ephesians 1:3-14; Ephesians 2:1-10; Ephesians 4:1-16; Ephesians 6:10-20 | book of ephesians; overview of ephesians; summary of ephesians; theme of ephesians; themes of ephesians; purpose of ephesians; … (13 in all) | `book-eph` |
| The book of Philippians | Philippians 1:3-11; Philippians 2:5-11; Philippians 3:7-14; Philippians 4:4-13 | book of philippians; overview of philippians; summary of philippians; theme of philippians; themes of philippians; purpose of philippians; … (13 in all) | `book-php` |
| The book of Colossians | Colossians 1:15-20; Colossians 2:6-15; Colossians 3:1-17 | book of colossians; overview of colossians; summary of colossians; theme of colossians; themes of colossians; purpose of colossians; … (13 in all) | `book-col` |
| The book of 1 Thessalonians | 1 Thessalonians 1:2-10; 1 Thessalonians 4:13-18; 1 Thessalonians 5:1-11 | book of 1 thessalonians; overview of 1 thessalonians; summary of 1 thessalonians; theme of 1 thessalonians; themes of 1 thessalonians; purpose of 1 thessalonians; … (13 in all) | `book-1th` |
| The book of 2 Thessalonians | 2 Thessalonians 1:3-12; 2 Thessalonians 2:1-12; 2 Thessalonians 3:6-13 | book of 2 thessalonians; overview of 2 thessalonians; summary of 2 thessalonians; theme of 2 thessalonians; themes of 2 thessalonians; purpose of 2 thessalonians; … (13 in all) | `book-2th` |
| The book of 1 Timothy | 1 Timothy 1:12-17; 1 Timothy 2:1-7; 1 Timothy 3:14-16; 1 Timothy 6:6-12 | book of 1 timothy; overview of 1 timothy; summary of 1 timothy; theme of 1 timothy; themes of 1 timothy; purpose of 1 timothy; … (13 in all) | `book-1ti` |
| The book of 2 Timothy | 2 Timothy 1:8-14; 2 Timothy 3:10-17; 2 Timothy 4:1-8 | book of 2 timothy; overview of 2 timothy; summary of 2 timothy; theme of 2 timothy; themes of 2 timothy; purpose of 2 timothy; … (13 in all) | `book-2ti` |
| The book of Titus | Titus 1:5-9; Titus 2:11-14; Titus 3:3-8 | book of titus; overview of titus; summary of titus; theme of titus; themes of titus; purpose of titus; … (13 in all) | `book-tit` |
| The book of Philemon | Philemon 1:8-21 | book of philemon; overview of philemon; summary of philemon; theme of philemon; themes of philemon; purpose of philemon; … (13 in all) | `book-phm` |
| The book of Hebrews | Hebrews 1:1-4; Hebrews 4:14-16; Hebrews 8:6-13; Hebrews 11:1-6; Hebrews 12:1-3; Hebrews 2:1-4; Hebrews 13:20-25 | book of hebrews; overview of hebrews; summary of hebrews; theme of hebrews; themes of hebrews; purpose of hebrews; … (13 in all) | `book-heb` |
| The book of James | James 1:2-8; James 1:22-27; James 2:14-26; James 3:1-12 | book of james; overview of james; summary of james; theme of james; themes of james; purpose of james; … (13 in all) | `book-jas` |
| The book of 1 Peter | 1 Peter 1:3-9; 1 Peter 2:4-12; 1 Peter 3:13-18; 1 Peter 5:6-11 | book of 1 peter; overview of 1 peter; summary of 1 peter; theme of 1 peter; themes of 1 peter; purpose of 1 peter; … (13 in all) | `book-1pe` |
| The book of 2 Peter | 2 Peter 1:3-11; 2 Peter 1:16-21; 2 Peter 3:8-13 | book of 2 peter; overview of 2 peter; summary of 2 peter; theme of 2 peter; themes of 2 peter; purpose of 2 peter; … (13 in all) | `book-2pe` |
| The book of 1 John | 1 John 1:1-10; 1 John 4:7-21; 1 John 5:11-13 | book of 1 john; overview of 1 john; summary of 1 john; theme of 1 john; themes of 1 john; purpose of 1 john; … (13 in all) | `book-1jn` |
| The book of 2 John | 2 John 1:4-11 | book of 2 john; overview of 2 john; summary of 2 john; theme of 2 john; themes of 2 john; purpose of 2 john; … (13 in all) | `book-2jn` |
| The book of 3 John | 3 John 1:1-12 | book of 3 john; overview of 3 john; summary of 3 john; theme of 3 john; themes of 3 john; purpose of 3 john; … (13 in all) | `book-3jn` |
| The book of Jude | Jude 1:3-4; Jude 1:20-25 | book of jude; overview of jude; summary of jude; theme of jude; themes of jude; purpose of jude; … (13 in all) | `book-jud` |
| The book of Revelation | Revelation 1:1-8; Revelation 1:9-20; Revelation 4:1-11; Revelation 5:1-14; Revelation 21:1-8; Revelation 22:1-5 | book of revelation; overview of revelation; summary of revelation; theme of revelation; themes of revelation; purpose of revelation; … (13 in all) | `book-rev` |
