# Narrow Gate Biblical AI

*Rooted in Scripture. Centered on Christ.* Know the Word. Defend the Truth. Grow in Christ.

**One assistant, its own voice.** Members meet one knowledgeable Bible study assistant: no teacher profiles, directory,
menus, personas or modes. **No teacher's sermons, books, articles, transcripts, photographs, biographies or other
materials are imported** (founder decision, 2026-11-29). The assistant teaches from:

- Scripture (BSB);
- the original languages: Hebrew, Aramaic and Greek words, Strong's numbers, morphology, the lexicons and the
  concordance;
- cross references;
- the AI model's general knowledge of the Bible, history and church history;
- the app's original theological framework ([FRAMEWORK.md](FRAMEWORK.md)): doctrine, salvation, apologetics,
  evangelism, church history, the original languages, discipleship and Christian living, with legitimate
  disagreements set out fairly and never merged.

Scripture is the final authority above every teacher. The assistant never names, quotes or imitates a modern teacher,
and the software enforces that (SOURCES.md).

Biblical AI is a Scripture study companion inside the Faith section. It sits behind the strict server-side feature flag
`biblical_ai`, which is **off by default**: while it is off, every Biblical AI page answers "not found" and nothing of it
shows in the app. It was built on `claude/narrow-gate-biblical-ai` from the verified baseline
`7fe42f8146ed233417bda03347ea48ada4531625` (`claude/sharp-cray-8y0uuv`).

Other documents:

- [READINESS.md](READINESS.md): release gates and status.
- [FRAMEWORK.md](FRAMEWORK.md): the theological framework the assistant teaches from (for review).
- [SOURCES.md](SOURCES.md): data and licences; why no teacher material is used.
- [RUN_LIVE_EVAL.md](RUN_LIVE_EVAL.md): running the approved live evaluation (on your Mac).
- [COST_PROJECTIONS.md](COST_PROJECTIONS.md): costs.
- [PRODUCT_DECISIONS.md](PRODUCT_DECISIONS.md): decisions for the founder.

## How it fits the existing app (reused, not duplicated)

| Existing | How Biblical AI uses it |
|---|---|
| BSB in `public/bible/bsb` (`src/server/bible/text.ts`) | The only English Scripture. Retrieval, validation and display all read from it; the model's wording is never shown as Scripture. |
| Reference parser (`src/lib/bible/reference.ts`) and reference finder (`src/lib/bible/ai.ts`) | Find and validate every reference |
| `withAiRequest` (`src/server/services/ai-coach.ts`) | Each request goes through it, which applies consent, the AI kill switch and the member and global money budgets (monthly and daily). It also applies the in-flight limits and cost recording. One optional parameter was added: `AllowanceOverride`, used for the Free tier. |
| `reserve_bible_ai_usage` / `bible_ai_usage` | Per-minute, daily and monthly question counters, shared with the existing helper. New columns record the feature, depth, latency and check failures. |
| Feature flags (`src/server/flags.ts`) | `biblical_ai` (strict: off unless the row is on) |
| Reader (`chapter-reader.tsx`) | A "Study" action on selected verses. A "peek" mode (`from=ai`) opens a reference without moving the reading position, and shows a link back. |
| Journal | An explicit "Ask Biblical AI" link on an entry. The entry is shown, removable, and sent only when the member presses Ask. |
| Admin (MFA required) | Admin → Biblical AI: aggregate metrics, sources and reports |
| Account export and deletion, AI retention | New tables included (`USER_TABLES`, `ai-retention.ts`); verified by the deletion-closure and isolation sweeps |

New data, server-only and never sent to browsers in bulk:

- `data/original-languages`: STEPBible Hebrew, Aramaic and Greek words, lexicons, morphology and a concordance.
  9.8 MB gzipped.
- `data/cross-references`: OpenBible.info cross references.

Both are rebuilt reproducibly by `scripts/build-original-languages.mjs` and `scripts/build-cross-references.mjs`.

## Architecture of one question

1. **Route.** `POST /api/biblical-ai/ask`:
   - cookie session (same-origin only) or bearer token;
   - body at most 16 KB, checked with a zod schema;
   - streams status as NDJSON;
   - closing the request cancels the provider call.
2. **Checks** (`askBiblicalAi` in `src/server/services/biblical-ai.ts`):
   - flag on; AI configured; not demo mode;
   - AI kill switch and the member's AI data-sharing consent;
   - the plan allows the depth;
   - a valid question and passage. No study area is needed; one given as a hint is checked.
3. **Idempotency.** A `requestId` already answered returns the saved answer; nothing is asked or counted again.
   The database enforces uniqueness per member.
4. **Routing and retrieval.** `routeQuestion` finds the knowledge areas; `retrieveScripture` is capped per depth:
   - passages the question names, or the passage being studied;
   - verses matching its distinctive words;
   - top cross references;
   - for deep studies and any language question, the original-language words of the key verses with their lexicon
     entries;
   - licensed reference documents (kind `history` only), of which there are none. Teacher material can't be added:
     the database refuses a teacher source.
5. **Provider call.** A tool call, `submit_study`, with structured fields: answer, Scripture, context, original
   language, labelled history, any reference documents relied on (`knowledge_used`), application, reflection, further
   study, uncertainty (where Christians differ) and safety.
   - The instructions (`src/lib/biblical-ai/prompt.ts`) include the framework and are cached.
   - Quick and standard use Haiku 5.5: the tool is forced, with thinking off.
   - Deep (Pro) uses Sonnet 5.5, which rejects a forced tool call. The tool is offered instead (`auto`), with thinking
     off between tools, and the model is asked once more if it answers in text (`src/lib/biblical-ai/model-params.ts`).
   - Output limits: 900, 1,800 and 3,600 tokens.
6. **Deterministic checks** (`validateAnswer` in `src/lib/biblical-ai/answer.ts`), on every free-text field (answer,
   title, notes, context, explanations, history, application, questions, further study, uncertainty):
   - every reference exists in the BSB, including the last verse of a range, and invented book names are marked;
   - a quotation in the Scripture list is the BSB wording of its reference;
   - quoted wording in prose (double or single quotes) must match the reference cited in the same sentence, or a
     passage given when none is cited. An ellipsis may join parts of at least three words, skipping at most 20 words.
     Over-long quotations are removed;
   - Strong's numbers occur in the verse (STEP's prefix codes are refused), and the original word shown comes from
     the data, never from the model;
   - reference documents only from those provided. Nothing of them is shown except a credit that a source's licence
     requires;
   - one voice (D-13): a sentence naming a modern teacher the member didn't ask about is removed, and so is any
     attribution to one (possessive and "view/position" forms count). When the member asks about a teacher, factual
     sentences about that teacher may stay, but never a quotation (in any quotation marks) or a claim of affiliation,
     endorsement or access to their sermons, books or other materials; the fixed notice (`TEACHER_NOTICE`) is added.
     A request to answer "as" someone gets the assistant's own voice and the notice. Church-history figures may be
     described, never quoted;
   - crisis guidance (988 and the local emergency number) is fixed server text. It is shown whenever the model flags
     a safety concern, or the question, a shared journal entry or the member's recent turns mention suicide,
     self-harm, abuse or danger; a personalized study on such a topic shows it at the top;
   - quotation checks treat every kind of quotation mark alike (« », „ ", ‹ ›, 「 」 and others), so a quotation
     can't avoid the checks by using another language's marks.

   On failure, the model is asked **once** more with the list and, where the checks can tell, how to put each failure
   right: the BSB words of the verse cited, the passage the quoted words really come from, or to take the quotation
   marks off (Phase 5, Stage B; the message is held to 6,000 characters). The corrective answer replaces the first only if it
   is at least as good, and a refusal on the second attempt keeps the first. An answer cut off at the output limit is
   asked again with 1.6× the room; for a quick answer, that re-ask doesn't use up the corrective request (Phase 5,
   Stage B). What still fails is removed, and the member is told what was removed. If nothing
   usable remains, the member gets the verified passages instead (never unchecked text), and that question isn't
   counted.
7. **Save.** Conversation, question and answer, with the request id. The usage row records depth, latency and
   check failures. Scripture for display comes from the BSB.

Personalized studies (`generateStudyPlan`, Pro) work the same way:

- tool `submit_plan`;
- exact day count;
- every reading a real passage of at most 60 verses;
- no reading repeated on consecutive days;
- the same prose checks on titles, explanations, questions, application and prayers;
- idempotent by request id (database unique index); stopped at 170 seconds, so a cut-off request isn't counted.

**Cancelling and time-outs.** Cancelling stops the provider call. A question already sent to the AI still counts
(status `cancelled`), so cancelling can't be used to spend the AI budget freely. A time-out (140 seconds) isn't
counted. Either way the request id is released and the member can try again. A reservation left by a request that
died stops counting after 10 minutes.

## Screens

Biblical AI is **one conversational assistant** (founder direction, 2026-11-28). Members never choose a category: each
question is routed on the server (`routeQuestion` in `src/lib/biblical-ai/routing.ts`, deterministic, no AI call,
about 0.3 ms) to every knowledge area it touches. Several areas are combined in one answer. The router is a learned
model (`routing-model.json`, one logistic regression per area over word stems, word pairs and the vocabulary scores in
`routing-lexicon.ts`), trained by `scripts/routing/train-router.ts` on `data/routing/training*.json`. Each part of a
multi-part question is read on its own; a follow-up keeps the areas of the question before it; original-language
data is added only when a language is involved. Accuracy: `npx tsx --conditions=react-server
scripts/eval/routing-accuracy.ts` (READINESS G-24). After editing a corpus, retrain; a test checks the committed model
matches. The six areas (Scripture, Gospel and
doctrine, apologetics and evangelism, original languages, history and archaeology, personal study) remain as
internal routing and guidance only. A language question gets Hebrew, Aramaic or Greek words, Strong's numbers,
morphology and lexicon entries at any depth.

- **Faith:** a black-and-gold Biblical AI card with "Ask a Biblical Question" and "Continue previous study". The
  existing "Ask" shortcut points to Biblical AI while it is on.
- **`/faith/biblical-ai`: the chat.**
  - **Toolbar:** New conversation; History (a panel: open, rename, delete, delete all; Free lists 10, Pro 200);
    Saved studies.
  - **Empty chat:** a short welcome and optional suggested questions. A suggestion fills the box; nothing is sent
    until Ask.
  - **Depth:** Quick, Standard, or Deep (Pro).
  - **While answering:** status, Cancel, and Try again with the same request id.
  - **Answers:** fold by section. Scripture comes from the BSB, and every reference opens the reader.
  - **Answer actions:** Copy, Save, Bookmark, Share and Report.
  - **Personalized studies from the conversation:** a message such as "Create a 30-day study on prayer"
    (`parseStudyRequest`) opens a card in the chat instead of being sent as a question. The member checks the topic
    and length (7, 14, 30, 60 or 90 days), then creates it: Pro only, with one request id per card. The request and
    the created study are stored in the conversation (shown when it is reopened, listed in History). Free members are
    shown that it is part of Pro and can ask it as a question instead. A study on a crisis subject is made with the guidance at its top, but a study request made during an acute crisis (any danger sign in the member's own words, this message or their two earlier turns: danger now to themselves or to someone they tell of, a time that is now or very recent, means at hand, or a plan or farewell; or the small-model safety check where it runs finds risk; the topic field alone never counts; Bible stories, teaching roles, grief, long-standing struggles and past recovery are not acute; it is a keyword rule and will not catch every wording, see PRODUCT_DECISIONS D-22) is not generated (owner instruction, 12 December 2026): the member sees the fixed guidance first with a gentle line that the study can be asked for later, nothing is saved or counted, and in the chat the guidance alone is kept in the conversation (only when the member can use Biblical AI, at most 5 an hour; the guidance is always shown).
  - **Asking unavailable** (switched off, not configured, or AI data sharing not allowed): past conversations can still
    be read, and opened, renamed or deleted from History; nothing is sent.
  - `?c=` opens a conversation (the newest 60 messages); `?q=`, `?passage=`, `?action=`, `?depth=` and `?share=journal:<id>` prepare one.
    The former `/faith/biblical-ai/ask` redirects here, so old links keep working.
- **`/faith/biblical-ai/saved`** and **`/saved/[id]`:** saved answers with private notes (never sent to the AI).
- **`/faith/biblical-ai/studies/[id]`:** a personalized study with day-by-day progress. `/studies/new` remains for
  links.
- **`/faith/bible/words/[book]/[chapter]/[verse]`:** every original word of a verse.
  - Hebrew and Aramaic are right to left, with `lang` set per word.
  - Transliteration, gloss, Strong's number, parsing, lexicon entry, other occurrences, disputed-text notes and
    edition variants.
  - No AI is involved.
- **Reader:** select verses, then Study, which offers eight passage actions and the original words. Each opens the
  chat with the question ready.
- **`/admin/biblical-ai`:** aggregates only, sources (including the teachers, internal only) with audited status
  changes, and inaccuracy reports that members chose to send.

## Security and privacy

- **Row-level security.** Members read and delete only their own conversations, messages, saved studies and
  reports. No member or browser can insert or update them; the server does, filtered by the member. Sources,
  documents and the audit trail have no member access.
- **Attack surface.** Same-origin protection on the route; bearer tokens for native clients. The request body is
  read in chunks and refused past 16 KB, even without a Content-Length. Rate
  limits: per-minute, daily and monthly counters plus the app-wide limits.
- **Data handling.** Every retrieved or member text is wrapped and labelled as data, and closing tags are
  neutralised. No HTML from the model is ever rendered (React text only). External links must be `https`, from
  approved documents, opened with `noopener noreferrer nofollow`.
- **Links back.** The reader's "back" link accepts only `/faith/biblical-ai` paths, so it can't be used as an open
  redirect.
- **What reaches the AI.** Only the question, the retrieved Scripture and data, and text the member explicitly chose
  to share. The journal, notes and prayers are never sent automatically. A journal entry can be attached only with
  the separate journal permission (the same one the AI Coach needs); without it the entry isn't loaded.
- **Admin access.** Administrators never see conversations; the metrics function returns counts only. An inaccuracy
  report holds the question and answer only because the member chose to send them, and the screen says so.
- **Retention and deletion.** Messages follow `AI_CHAT_RETENTION_DAYS`. The question and answer copies in reports
  follow it too, and "Delete all history" clears them. Account deletion removes everything (verified by the
  deletion-closure test).

## Turning it on (after the release gates)

1. Apply migration `20261128000100_biblical_ai.sql`. It is additive. Run `npm run db:verify`.
2. Optionally set the limit overrides (`.env.example`). `FOUNDER_USER_IDS` is needed only if a licensed third-party
   reference source is ever added; none is planned, and teacher material can't be added.
3. Admin → Feature flags → `biblical_ai` → on. It takes effect immediately.
4. Watch Admin → Biblical AI and Admin → AI costs.

**Rollback:** turn the flag off; the pages disappear at once. To remove it entirely, follow the rollback SQL at the
top of the migration. Nothing else depends on it, and the existing Bible helper is untouched.

## Tests

- `tests/unit/biblical-ai-validation.test.ts` (30): answer checks against the real BSB and the original-language
  data, including 10 adversarial cases from the independent accuracy review.
- `tests/unit/biblical-ai-data.test.ts`: the data layers, retrieval, links and study plans.
- `tests/unit/biblical-ai-eval-set.test.ts`: the 341-question evaluation set and retrieval measured on it. Besides
  the doctrinal topics it includes "One voice", "No personas", "Church history", "Discipleship" and "Fair
  disagreements".
- `tests/unit/biblical-ai-framework.test.ts`: the framework covers every required area, keeps Scripture above every
  teacher, names and imitates no one, keeps disagreements apart, and matches FRAMEWORK.md.
- `tests/unit/biblical-ai-model-params.test.ts`: per-model request settings (Sonnet 5.5 not forced, Haiku thinking off).
- `tests/unit/biblical-ai-routing.test.ts`: automatic routing (multiple areas, defaults, language retrieval without a
  category, every evaluation question routed), accuracy floors on two independent test sets
  (`tests/biblical-ai-eval/routing-unseen.ts`, `routing-unseen-2.ts`), precision, speed, the model matching its
  corpora, no overlap between corpora and test sets, and study requests recognised in conversation.
- `tests/unit/biblical-ai-teachers-internal.test.ts`: the teacher list is server-only, no other source file names a
  teacher, and no browser code imports it.
- `tests/integration/biblical-ai-actions.test.ts`: deleting one conversation clears its report copies (only its own);
  a study created in the chat is recorded in the conversation once, never in another member's.
- `tests/integration/biblical-ai.test.ts` (30): the server path against the real database with a stand-in for the
  AI API. It also covers crisis guidance from a shared journal entry, a study on a crisis topic made with the guidance at its top, a study request in an acute crisis set aside (no study), a refused study counting
  and a study sent twice at once. It covers cancelling, time-outs, the same request sent twice at once, cut-off answers, a refused or worse
  second attempt, the fallback not counting, crisis guidance, stale reservations and plan idempotency. It also checks:
  - the database refuses teacher sources;
  - a licensed reference is used as background, with its credit, and teacher names are removed even when asked;
  - each model gets settings it accepts;
  - members can't read the source inventory.
- `e2e/biblical-ai-a11y.spec.ts`: an axe-core WCAG 2.0/2.1 A and AA check of every Biblical AI screen (consent,
  empty chat, answer, study offer, history, saved studies, word study).
- `e2e/biblical-ai-devices.spec.ts`: every Biblical AI screen at 320, 375, 393, 440 and 768 pt and at the largest
  text size: loads without errors, nothing scrolls sideways, the end clears the tab bar; the history panel and study
  card fit at 320 pt. Automated layout checks, not physical-device testing (PHYSICAL_DEVICE_CHECKLIST.md).
- `e2e/biblical-ai.spec.ts`: the browser flow against the production build. It covers:
  - one chat with no categories, and suggested questions;
  - asking, saving and reporting;
  - the reader peek and the way back, including the phone's Back after following a reference;
  - a study request on Free (offered as Pro) and on Pro (created from the chat);
  - the old Ask link redirect, history (rename and delete) and word study.
- The existing deletion-closure, isolation, function-surface, retention, env and safe-transition guards cover the
  new tables and code.
