/**
 * The demo's stand-in for Biblical AI answers and studies (see simulated-ai.ts). What is real in a demo answer: the
 * app's own search of the Berean Standard Bible for the member's question (the passages in the request), the checks
 * every answer passes, the limits, the saving and the screens. What is simulated: every sentence of prose, which is a
 * fixed sample that says so. No AI model is called and nothing here is an answer to the question.
 */

export const SIMULATED_STUDY_NOTICE =
  "Simulated answer for this preview: the wording is a fixed sample written by a script, not by an AI model, and is not an answer to your question. The passages are real: the app found them in the Berean Standard Bible for what you asked.";

const REFERENCE_LINE = /^((?:[1-3] )?[A-Z][A-Za-z]+(?: of [A-Z][a-z]+| [A-Z][a-z]+)* \d{1,3}(?::\d{1,3})?(?:[–-]\d{1,3}(?::\d{1,3})?)?): /gm;

const block = (text: string, tag: string): string => text.match(new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`))?.[1] ?? "";

/** The references of the passages the app retrieved, in its order (most relevant first). */
export function retrievedReferences(userMessage: string): string[] {
  const out: string[] = [];
  for (const m of block(userMessage, "scripture").matchAll(REFERENCE_LINE)) if (!out.includes(m[1]!)) out.push(m[1]!);
  return out;
}

/** A submit_study input: sample prose, labelled, over the passages really retrieved for the question. */
export function simulatedStudy(userMessage: string): Record<string, unknown> {
  const refs = retrievedReferences(userMessage);
  const depth = userMessage.match(/^Depth: (quick|standard|deep)/m)?.[1] ?? "standard";
  const shown = refs.slice(0, depth === "quick" ? 2 : depth === "deep" ? 5 : 4);
  const list = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : (shown[0] ?? "");
  const answer = shown.length
    ? `This is a simulated answer for the preview, written by a script and not by an AI model. It shows how a Biblical AI answer is laid out; it does not answer your question.\n\nWhat is real is the search: for your question the app found these passages in the Berean Standard Bible first: ${list}. Open any of them below to read it in its context.\n\nIn the live app this is where the answer itself would be: a few plain paragraphs that say what those passages teach, with each point tied to its reference.`
    : "This is a simulated answer for the preview, written by a script and not by an AI model. The app's search of the Berean Standard Bible found no passage for this question, so there is nothing to show here. Try asking about a passage, a person, a doctrine or a theme in the Bible.";
  const study: Record<string, unknown> = {
    answer,
    scripture: shown.map((reference, i) => ({ reference, note: i === 0 ? "Found first by the app's search for your question." : "Found by the app's search for your question." })),
    history: [],
    knowledge_used: [],
    reflection_questions: depth === "quick" ? [] : ["Simulated sample question: what do these passages show about God?", "Simulated sample question: what would change this week if you took them to heart?"],
    further_study: refs.slice(shown.length, shown.length + 3),
  };
  if (depth !== "quick") {
    study.context = "Simulated sample. Here a live answer gives the setting of the passages: who wrote them, to whom, and what comes just before and after.";
    study.application = "Simulated sample. Here a live answer suggests how to respond: something to pray, to do, or to talk through with people in your church.";
  }
  if (depth === "deep") {
    // The first words of the verified original-language data the app attached (reference | language | word | Strong's …).
    const words = block(userMessage, "original_language")
      .split("\n")
      .map((line) => line.split(" | "))
      .filter((p) => p.length >= 6 && /^[GH]\d/.test(p[3] ?? ""))
      .slice(0, 2);
    study.original_language = words.map((p) => ({ reference: p[0], strong: (p[3] ?? "").split(" ")[0], explanation: "Simulated sample note. In the live app this explains the word from the verified Hebrew and Greek data the app attaches to a deep study." }));
  }
  return study;
}

const READINGS = [
  "Psalm 1", "John 1:1–14", "Psalm 23", "Matthew 5:1–12", "Proverbs 3:1–12", "Matthew 6:5–15", "Isaiah 40:27–31", "Matthew 6:25–34", "Psalm 46", "Matthew 11:25–30",
  "Isaiah 53:1–6", "Mark 4:35–41", "Psalm 121", "Luke 15:11–24", "John 3:14–21", "Romans 5:1–11", "John 10:7–18", "Romans 8:1–11", "John 15:1–11", "Romans 8:28–39",
  "Romans 12:1–8", "1 Corinthians 13:1–13", "2 Corinthians 5:14–21", "Galatians 5:16–26", "Ephesians 2:1–10", "Philippians 2:1–11", "Philippians 4:4–9", "Colossians 3:1–17", "Hebrews 12:1–11", "James 1:2–12",
  "1 Peter 1:3–9", "1 John 4:7–19",
];

/** A submit_plan input: a labelled sample study of the requested length over well-known short readings. */
export function simulatedPlan(userMessage: string): Record<string, unknown> {
  const question = block(userMessage, "question");
  const days = Number(question.match(/Create a (\d+)-day Bible study/)?.[1] ?? 7);
  return {
    title: "Simulated sample study",
    objective: "A simulated study for the preview, written by a script and not by an AI model. It shows how a personalized study is laid out; the readings are real passages, but they were not chosen for your topic.",
    days: Array.from({ length: days }, (_, i) => ({
      day: i + 1,
      title: `Day ${i + 1}: sample reading`,
      readings: [READINGS[i % READINGS.length]!],
      explanation: "Simulated sample. Here the live app explains the day's reading in its context and how it bears on the study's topic.",
      questions: ["Simulated sample question: what does this reading show about God?", "Simulated sample question: what will you do with it today?"],
      application: "Simulated sample. Here the live app suggests one practical step for the day.",
    })),
  };
}

/**
 * The reply to a Biblical AI request: a tool call when the request offers the study or plan tool, the study as JSON
 * when it asks for structured output instead (the larger model), or null when the request isn't Biblical AI.
 */
export function simulatedBiblicalAi(req: { system: string; tools: string[]; userMessage: string }): { tool: string; input: Record<string, unknown> } | { json: Record<string, unknown> } | null {
  if (!req.system.startsWith("You are Narrow Gate Biblical AI")) return null;
  if (req.tools.includes("submit_plan")) return { tool: "submit_plan", input: simulatedPlan(req.userMessage) };
  if (req.tools.includes("submit_study")) return { tool: "submit_study", input: simulatedStudy(req.userMessage) };
  return req.tools.length ? null : { json: simulatedStudy(req.userMessage) };
}
