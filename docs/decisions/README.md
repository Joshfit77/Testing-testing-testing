# The decision record

This folder is the project's memory. It holds the rules that never change without the founder, the decisions the
founder has made, the designs the founder has approved, the known limits of the app, and the approaches that were tried
and turned down. A new working session (a person or an AI assistant) should be able to read it and know what has
already been decided, so nothing is decided twice or undone by accident.

| File | What it holds |
|---|---|
| [DECISIONS.md](./DECISIONS.md) | The record itself, in six sections: standing requirements, the approved decisions log, approved designs, known limitations, rejected approaches, and phase status |
| README.md (this file) | How the record works and how to add to it |

## How the record works

- **One line per decision, with its source.** Each entry says what was decided, when, who approved it, where it is
  built in the code, and which document holds the detail. The detail stays in that document. This record points to it.
- **The founder's word is the authority.** An entry marked "Founder" was approved by the founder in writing. An entry
  marked "Engineering" was a choice engineering made that the founder may overrule. An entry marked
  **PENDING FOUNDER DECISION** is not decided, and the code follows the safest default until it is.
- **Nothing is deleted.** When a decision changes, the old entry stays and is marked "Replaced by ..." with the date.
  Git history keeps every earlier version of this file.
- **Figures are labelled.** A number is MEASURED (with where it was measured), PROJECTED (a goal or forecast) or
  ESTIMATED (worked out, not measured).

## How to add an entry

1. Find the right section in [DECISIONS.md](./DECISIONS.md).
2. Add one row: the date (YYYY-MM-DD), the decision in plain words, who approved it, where it is implemented (a file
   path in backticks), and the document with the detail.
3. If the decision is not yet made, write **PENDING FOUNDER DECISION** in the "Who approved" column and say what the
   code does in the meantime.
4. If the entry replaces an older one, mark the older row "Replaced by [date] entry" rather than removing it.
5. Commit the change on its own or together with the code it describes, with a message that says which decision it
   records.

## What never goes here

The repository is **public**. Anyone on the internet can read this folder. So it must never contain:

- details of any security weakness that is not yet fixed, or the steps to exploit one;
- the wording of test messages used to probe the assistants' safety rules;
- names, email addresses or account names of people (the founders, reviewers, testers or members);
- member data of any kind, or anyone's personal health information;
- keys, passwords, tokens or any other secret;
- the contents of confidential review reports or their internal finding numbers.

Confidential findings, including the results of independent reviews, are kept **outside the repository**, in the
founders' private files. This record may say that such a review happened and that its findings are tracked privately.
It does not repeat them.

If you are unsure whether something is safe to write here, leave it out and ask the founder.
