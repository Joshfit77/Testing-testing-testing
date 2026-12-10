# Scripture beside the ranks and achievements: review and corrections

Phase 2, founder approval D. Date: 2 December 2026.

This is an engineering review of the text against the Berean Standard Bible (BSB). **It is not a theological
review.** The points that need a founder or a theological reviewer are listed at the end and are not marked done.

## What was checked

- All 27 rank passages and captions (`src/lib/domain/ranks.ts`).
- The 20 achievements (`src/lib/domain/achievements.ts`). They carry no Scripture: no reference, no quotation and
  no statement about God or the member's standing. Nothing needed changing. A test now keeps it that way.
- The rank artwork (`public/badges/*.webp`). None of the 27 images has any lettering, so no artwork was touched.

## The rules now enforced by a test

`tests/unit/rank-scripture.test.tsx` fails the build if any of these stops being true.

1. Every passage is the BSB text for its reference, word for word, checked against the whole bundled Bible.
2. A caption is one of two things, and each rank says which:
   - **Quotation**: the exact BSB words of that rank's own passage. Shown in quotation marks.
   - **Our own words**: a line written by the app from the passage. Shown without quotation marks. It may not be
     the passage's wording, so the two cannot be confused.
3. Under the passage, the rank screen says which it is: "The line under the name is quoted from this passage (BSB)."
   or "The line under the name is our own, written from this passage. It is not a quotation."
4. No verse is used by two ranks.
5. Each passage ends where a sentence ends, and closes the quotation marks it opens (one stated exception, John 15:1).
6. No caption uses words about standing before God or earning (righteous, saved, holy, favor, worthy, reward, earn).
7. No Fitness or Food rank sits beside a promise of eternal reward.

## What changed

Sixteen ranks changed; for four of them (Mighty, Conqueror, Torch, Forge) the only change is that the caption is now labelled and shown as a quotation. Thresholds, names and artwork did not change.

| Rank | Before | Now | Why |
|---|---|---|---|
| Fitness 3, Endurance | James 1:12, "Persevere through trials." | Hebrews 12:1–2, “Run with endurance” (quotation) | James 1:12 promises "the crown of life". Beside a count of 25 workouts that could be read as a reward for exercise. Hebrews 12 uses Scripture's own picture of a race and points to Jesus. |
| Fitness 7, Overcomer | Romans 8:37, "Victory through Christ." | 1 Corinthians 15:57, same caption (our own words) | Romans 8:37 was also on Conqueror. The caption now comes from its own passage, which says the victory is given by God. |
| Fitness 8, Mighty | "Strong in the Lord." | Same words, now labelled a quotation | These are the exact BSB words of Ephesians 6:10. |
| Fitness 9, Conqueror | "More than conquerors." | Same words, now labelled a quotation | Exact BSB words of Romans 8:37, which this rank alone now uses. |
| Food 1, Spark | Proverbs 23:20–21, "A small beginning." | 1 Corinthians 10:31, “To the glory of God” (quotation) | The proverb warns that "the drunkard and the glutton will come to poverty". It had no link to the caption, and on a first day of logging food it reads as a rebuke. The app handles eating-disorder risk with care everywhere else. |
| Food 4, Torch | "Fan into flame." | Same words, now labelled a quotation | Exact BSB words of 2 Timothy 1:6. |
| Food 6, Furnace | Daniel 3:17 | Daniel 3:16–18, same caption (our own words) | Verse 17 alone is half the answer. "Faithful in any circumstance" is verse 18, "But even if He does not". Verse 16 names the speakers and opens the quotation that verse 18 closes. |
| Food 7, Forge | "Iron sharpens iron." | Same words, now labelled a quotation | Exact BSB words of Proverbs 27:17. |
| Food 8, Inferno | "A fire in my bones." | “A fire burning in my heart” (quotation) | The old line read as a quotation but is not the BSB wording of Jeremiah 20:9. |
| Faith 1, Seed | Mark 4:26 | Mark 4:26–29, same caption (our own words) | Verse 26 alone stops in the middle of the parable with the quotation left open. The whole parable also says the growth is not the sower's doing. |
| Faith 2, Sprout | 1 Peter 2:2, "Desire the pure milk." | 1 Peter 2:2–3, “Crave pure spiritual milk” (quotation) | The old caption was the wording of another translation. Verse 2 alone ends on a comma. |
| Faith 3, Sapling | Psalm 1:3 | Psalm 1:1–3, same caption, now labelled a quotation | Verse 3 alone begins "He is like a tree" with nobody named and ends "prospers in all he does". With verses 1–2 it is plain who is described: the one who delights in God's law. |
| Faith 4, Root | Colossians 2:7 | Colossians 2:6–7, same caption (our own words) | Verse 7 alone starts in the middle of a sentence. |
| Faith 6, Vine | "Remain and grow." | “I am the true vine” (quotation) | The old caption was not drawn from John 15:1. Quoting the verse makes it plain that the vine is Christ. |
| Faith 7, Fruit | "Bearing fruit in every good work." | “The fruit of the Spirit” (quotation) | The old caption is the wording of Colossians 1:10, a different passage from the one cited (Galatians 5:22–23). |
| Faith 9, Cedar | Psalm 92:12, "The righteous grow like a cedar in Lebanon." | Psalm 92:12–15, "Planted, and still growing." (our own words) | The old line joined two halves of the verse and dropped a word, so it was not an accurate quotation. As the caption of a rank earned by activity, "the righteous" could be read as a statement about the member. The new caption speaks only of growth, and the passage ends by pointing to the Lord. |

Also changed on the screen:

- The note "Faith ranks celebrate showing up. They don't measure your faith, your holiness or your worth to God,
  and nothing here earns His favor." was shown only in a Faith rank's detail. It is now also shown at the moment a
  Faith rank is earned.

## The 27 ranks as they now stand

| Rank | Passage (BSB) | Caption | Caption is |
|---|---|---|---|
| Fitness 1, Foundation | Matthew 7:24–25 | Build on the rock. | Our own words |
| Fitness 2, Faithful | Luke 16:10 | Faithful in small things. | Our own words |
| Fitness 3, Endurance | Hebrews 12:1–2 | “Run with endurance” | Quotation |
| Fitness 4, Disciplined | 1 Corinthians 9:25–27 | Train with purpose. | Our own words |
| Fitness 5, Refined | 1 Peter 1:6–7 | Refined through challenges. | Our own words |
| Fitness 6, Steadfast | 1 Corinthians 15:58 | Remain immovable. | Our own words |
| Fitness 7, Overcomer | 1 Corinthians 15:57 | Victory through Christ. | Our own words |
| Fitness 8, Mighty | Ephesians 6:10 | “Strong in the Lord” | Quotation |
| Fitness 9, Conqueror | Romans 8:37 | “More than conquerors” | Quotation |
| Food 1, Spark | 1 Corinthians 10:31 | “To the glory of God” | Quotation |
| Food 2, Ember | Ecclesiastes 10:18 | Consistency matters. | Our own words |
| Food 3, Flame | Romans 12:11 | Keep the fire burning. | Our own words |
| Food 4, Torch | 2 Timothy 1:6 | “Fan into flame” | Quotation |
| Food 5, Blaze | Leviticus 6:12 | A continual fire. | Our own words |
| Food 6, Furnace | Daniel 3:16–18 | Faithful in any circumstance. | Our own words |
| Food 7, Forge | Proverbs 27:17 | “Iron sharpens iron” | Quotation |
| Food 8, Inferno | Jeremiah 20:9 | “A fire burning in my heart” | Quotation |
| Food 9, Phoenix | Isaiah 40:31 | Renewed strength. | Our own words |
| Faith 1, Seed | Mark 4:26–29 | The beginning of growth. | Our own words |
| Faith 2, Sprout | 1 Peter 2:2–3 | “Crave pure spiritual milk” | Quotation |
| Faith 3, Sapling | Psalm 1:1–3 | “Planted by streams” | Quotation |
| Faith 4, Root | Colossians 2:6–7 | Being rooted in Him. | Our own words |
| Faith 5, Branch | John 15:5 | Abide in the vine. | Our own words |
| Faith 6, Vine | John 15:1 | “I am the true vine” | Quotation |
| Faith 7, Fruit | Galatians 5:22–23 | “The fruit of the Spirit” | Quotation |
| Faith 8, Olive | Psalm 52:8 | Flourish like an olive tree. | Our own words |
| Faith 9, Cedar | Psalm 92:12–15 | Planted, and still growing. | Our own words |

## Where the new passages came from

The sandbox cannot reach bereanbible.com, so the official text file could not be downloaded again. The eight new
passages were taken from the Bible bundled with the app (`public/bible/bsb`), which was built from the same official
file: both record SHA-256 `2ac3af1d…5ca96`. `scripts/extract-bsb-from-bundle.mjs` does this and refuses to run if the
two fingerprints differ. Before any reference was changed it reproduced all 68 existing passages word for word.

## Left for the founders and a theological reviewer

These were kept as designed. Each is quoted accurately; the open question is whether it is the right passage for
the rank. Changing any of them is one line in `src/lib/domain/ranks.ts`, and the test will check the result.

1. **The three replacements above** (Hebrews 12:1–2 for Endurance, 1 Corinthians 15:57 for Overcomer,
   1 Corinthians 10:31 for Spark) and **the new Cedar caption** were chosen by engineering. Please confirm or
   replace them.
2. **Food 2, Ember, Ecclesiastes 10:18** ("Through laziness the roof caves in"). An accurate use for "Consistency
   matters", but it is a caution, and on a locked badge it may read as a rebuke. Galatians 6:9 is a gentler option.
3. **Food 3, 4, 5 and 8** (Romans 12:11, 2 Timothy 1:6, Leviticus 6:12, Jeremiah 20:9). These are about zeal in
   serving the Lord, a spiritual gift, the altar fire and the prophet's message. Here they serve as pictures of
   fire for a rank earned by logging food. Whether that use fits each passage is a content decision.
4. **Fitness 5, Refined, 1 Peter 1:6–7.** The passage is about faith tested by suffering. Here it stands beside 100
   workouts.
5. **Fitness 9, Conqueror, Romans 8:37.** The passage is about suffering and God's love in Christ. Here it marks
   600 workouts.
6. **Faith 6, the rank name "Vine".** In John 15 the vine is Christ and His people are the branches. The name is
   from the approved design and was not changed; the caption now quotes Jesus so the name is not read as describing
   the member.
7. **Food 9, the rank name "Phoenix".** A bird from legend, not from Scripture. The name and artwork are from the
   approved design; the passage beside it (Isaiah 40:31) speaks of eagles.
