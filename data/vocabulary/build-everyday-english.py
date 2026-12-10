#!/usr/bin/env python3
"""Builds everyday-english.txt (see README.md in this folder).

Usage: python3 -I build-everyday-english.py <unpacked wordlist-english package> <public/bible/bsb/books> <output file>

The list holds
- every word of SCOWL tiers 10 to 40 (the common words), and
- the words of tiers 50 to 60 (less common, but real) that are spelled within a letter or two of a word of the BSB,
  because those are the ones a spelling correction would otherwise turn into a Bible word ("lumbar" into "lumber"),
without the words the BSB itself uses, which the app already knows from the Bible text.

"Within a letter or two" follows src/server/bible/spelling.ts: the same first letter, and one changed letter (a swap
of neighbours counts as one), or two changed letters in a word of six letters or more that still sounds the same.
"""
import glob, json, re, sys, unicodedata

COMMON_TIERS = (10, 20, 35, 40)
NEAR_TIERS = (50, 55, 60)
LISTS = ("english", "american", "australian", "british", "canadian")
SOUNDS = {}
for letters, digit in (("bfpv", "1"), ("cgjkqsxz", "2"), ("dt", "3"), ("l", "4"), ("mn", "5"), ("r", "6")):
    for letter in letters:
        SOUNDS[letter] = digit


def tier_words(package, tier):
    words = set()
    for name in LISTS:
        with open(f"{package}/{name}-words-{tier}.json", encoding="utf-8") as f:
            words.update(w for w in json.load(f) if re.fullmatch(r"[a-z]+", w))
    return words


def bible_words(books):
    """The words of the BSB as the app reads them: lower case, accents folded, apostrophes kept."""
    words = set()
    for path in sorted(glob.glob(f"{books}/*.json")):
        with open(path, encoding="utf-8") as f:
            for chapter in json.load(f)["chapters"]:
                for _, text in chapter:
                    text = "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c)).lower()
                    text = re.sub(r"[‘’ʼ`]", "'", text)
                    words.update(w for w in re.sub(r"[^a-z0-9' ]+", " ", text).split() if len(w) >= 2 and re.fullmatch(r"[a-z']+", w))
    return words


def sound(word):
    """The consonants of a word in order, sound-alikes as one, repeats and a silent "gh" left out."""
    out = ""
    for letter in word[0] + word[1:].replace("gh", ""):
        digit = SOUNDS.get(letter)
        if digit and not out.endswith(digit):
            out += digit
    return out


def distance(a, b):
    """Changed letters between two words; a swap of neighbours counts as one."""
    rows = [list(range(len(b) + 1))]
    for i in range(1, len(a) + 1):
        row = [i]
        for j in range(1, len(b) + 1):
            d = min(rows[-1][j] + 1, row[j - 1] + 1, rows[-1][j - 1] + (a[i - 1] != b[j - 1]))
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                d = min(d, rows[-2][j - 2] + 1)
            row.append(d)
        rows.append(row)
    return rows[-1][-1]


def main():
    package, books, out = sys.argv[1:4]
    bible = bible_words(books)
    common = set().union(*(tier_words(package, t) for t in COMMON_TIERS))
    by_first = {}
    by_sound = {}
    for w in bible:
        if len(w) >= 4 and w.isalpha():
            by_first.setdefault((w[0], len(w)), []).append(w)
            by_sound.setdefault((w[0], sound(w)), []).append(w)
    near = set()
    for tier in NEAR_TIERS:
        for w in tier_words(package, tier) - common - bible:
            if len(w) < 5:
                continue
            one = any(distance(w, c) <= 1 for n in (len(w) - 1, len(w), len(w) + 1) for c in by_first.get((w[0], n), ()))
            two = len(w) >= 6 and any(abs(len(c) - len(w)) <= 2 and distance(w, c) <= 2 for c in by_sound.get((w[0], sound(w)), ()))
            if one or two:
                near.add(w)
    words = sorted((common | near) - bible)
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(words) + "\n")
    print(f"{len(words)} words: {len(common - bible)} common, {len(near)} near a word of the BSB; {len(common & bible)} common words left out as the BSB has them")


main()
