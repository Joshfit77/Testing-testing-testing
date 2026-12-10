# Biblical AI: sources, licensing and approval

The database holds the inventory itself (`biblical_ai_sources`, migration 100). Administrators see it at Admin →
Biblical AI; members have no access to it. Only **approved** sources are ever used, and every status change is
audited (`biblical_ai_source_audit`).

**No teacher material is imported** (founder decision, 2026-11-29). No sermons, books, articles, transcripts,
photographs, biographies or other proprietary materials of the eleven approved Christian teachers, or of any other
teacher, are imported, stored, retrieved or shown. Biblical AI is one assistant that teaches from these sources:

- the Berean Standard Bible;
- the original-language data, lexicons and cross references below;
- the underlying AI model's general knowledge;
- the app's own original theological framework (FRAMEWORK.md, `src/lib/biblical-ai/framework.ts`).

The framework expresses the shared biblical understanding, interpretive method, apologetics, evangelism and
doctrinal foundations of historic, conservative evangelical Christianity. It names no teacher and quotes none.
Scripture is the final authority above every human teacher.

- **Licensing:** because no teacher's material is used, there is nothing of theirs to license, and teacher licensing
  is not a launch requirement. The database refuses a teacher source at all (there is no `teacher` kind).
- **The eleven names:** kept only in a server-only guardrail list (`src/lib/biblical-ai/teachers.ts`). It is never
  sent to the AI and never shown to members.
- **What the checks enforce:**
  - Any sentence naming one of the eleven, or attributing a view to another modern teacher, is removed.
  - Every quotation that isn't the BSB wording of a passage is removed.
  - A member who asks about a teacher, or asks for an answer "as" or "like" one, gets fixed server text saying that
    Biblical AI doesn't speak for, quote or imitate any pastor or teacher.
  - Church-history figures (the church fathers, councils and creeds, the Reformers, earlier preachers and
    missionaries) may be described as matters of record, labelled as history, and never quoted.
- **Guard tests:**
  - `tests/unit/biblical-ai-teachers-internal.test.ts` fails if any other source file names a teacher, or if browser
    code imports the list.
  - `tests/unit/biblical-ai-framework.test.ts` fails if the framework or instructions name a teacher.
  - An integration test confirms that the database refuses teacher sources.

## Data in use (approved)

| Source | What | Licence | Commercial use | Attribution shown | Where |
|---|---|---|---|---|---|
| Berean Standard Bible | The only English Scripture text: reader, quotations, validation | Public domain (dedicated by the publisher) | Yes | "Scripture quotations are from the Berean Standard Bible (BSB), public domain." | `public/bible/bsb`; integrity: `tests/unit/bible-dataset.test.ts` (66 books, 1,189 chapters, 31,102 verse numbers, content SHA-256) |
| STEPBible TAHOT (Tyndale House) | Hebrew and Aramaic OT words, transliteration, glosses, morphology | CC BY 4.0 | Yes, with attribution | On the word-study page | `data/original-languages` (built by `scripts/build-original-languages.mjs`; input SHA-256s in `meta.json`) |
| STEPBible TAGNT | Greek NT words, editions, variants, morphology | CC BY 4.0 as declared by STEPBible ("Include any part of STEPBible-Data in any software or publications without requesting permission") | Yes, with attribution | As above | As above |
| STEPBible TBESH and TBESG | Brief lexicons (abridged BDB; Abbott-Smith and similar) | CC BY 4.0 | Yes, with attribution | As above | As above |
| STEPBible TEHMC and TEGMC | Morphology code explanations | CC BY 4.0 | Yes, with attribution | As above | As above |
| OpenBible.info cross references | Up to 12 cross references per verse, by votes | CC BY (the file's own header: "www.openbible.info CC-BY 2024-11-04") | Yes, with attribution | Credit in this file and the source inventory; **to do:** add to the app's third-party notices before launch | `data/cross-references` (from the scrollmapper/bible_databases mirror; SHA-256 in `meta.json`) |

**Legal check recommended.** TAGNT records, for each Greek word, which printed editions contain it, including
NA27/28. The NA text is copyrighted by the German Bible Society. STEPBible publishes TAGNT under CC BY 4.0, and
the app shows words and edition sigla, not the NA apparatus. The attorney should confirm this is acceptable for
commercial use.

**Changes made, as CC BY asks:**

- converted to JSON;
- main-text selection rules (recorded in `meta.json`);
- HTML stripped from lexicon entries;
- definitions shortened to 1,200 characters.

No word, gloss or definition was altered.

## Historical and archaeological sources

None is loaded. History answers label every claim with its kind of evidence:

- biblical account;
- ancient source;
- archaeological evidence;
- scholarly consensus;
- disputed among scholars;
- Christian tradition.

They also say where evidence is limited. Church history is covered the same way.

**Adding a licensed third-party reference (optional, none planned):**

1. Obtain written permission covering commercial use, storage and retrieval.
2. Record the licence and, if the licence requires it, the credit text (`attribution_required` and `attribution`). A
   source that requires a credit can't be approved without the text.
3. Have a founder approve it (Admin → Biblical AI; `FOUNDER_USER_IDS`).
4. Load passages into `biblical_ai_source_documents`.

Such material is used only as background in the assistant's own words, never quoted. Its required credit is shown with
answers that used it. Teacher material can't be added this way.
