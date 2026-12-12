/**
 * Recognises, in conversation, a request for a personalized Bible study. Kept apart from the question router so the
 * chat (client code) loads only this small parser.
 */
import { STUDY_DURATIONS, type StudyDuration } from "./config";

/** A request, in conversation, for a personalized Bible study ("Create a 30-day study on prayer"). */
export interface StudyRequest {
  /** One of the supported lengths, or null when the member didn't give one (or gave another). */
  days: StudyDuration | null;
  topic: string;
}

const STUDY_NOUN = /\b(?:bible )?(?:study|studies|study plan|reading plan|plan|devotional|course)\b/i;
const MAKE_VERB = /\b(?:create|make|build|design|generate|write|give me|put together|set up|start|plan out|i want|i'd like|can you (?:make|create|build|give me|put together))\b/i;

/**
 * Whether a message asks for a personalized study, with its length and topic. Needs a request verb and a study noun
 * (or "N-day/week/month … study"), so ordinary questions about studying ("How should I study Romans?") aren't caught.
 */
export function parseStudyRequest(text: string): StudyRequest | null {
  const t = text.trim();
  if (t.length < 8 || t.length > 400) return null;
  const length = t.match(/\b(\d{1,3}|one|two|three|four|six|eight|twelve)[- ]?(day|week|month)s?\b/i);
  const verb = MAKE_VERB.test(t);
  if (!STUDY_NOUN.test(t) || (!verb && !length)) return null;
  if (/^(?:how|why|what|when|where|who|is|are|does|do|should)\b/i.test(t) && !verb) return null;
  let days: number | null = null;
  if (length) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, six: 6, eight: 8, twelve: 12 };
    const n = Number(length[1]) || words[length[1]!.toLowerCase()] || 0;
    const unit = length[2]!.toLowerCase();
    days = unit === "week" ? n * 7 : unit === "month" ? n * 30 : n;
  }
  const topic = (t.match(/\b(?:on|about|through|for|of|covering|into)\s+(?!a\b|an\b|the\s+next\b|me\b|\d)(.{3,160}?)[.?!]*$/i)?.[1] ?? "")
    .replace(/\b(?:please|thanks|thank you)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return { days: (STUDY_DURATIONS as readonly number[]).includes(days ?? -1) ? (days as StudyDuration) : null, topic };
}

/**
 * Said under the fixed crisis guidance when a study request is set aside because the member's own words tell of an
 * acute crisis, or the small-model safety check reports risk to them (owner instruction, 12 December 2026: in an acute
 * crisis, safety guidance comes first and the study is not generated). It is true of every such request: no study is
 * made or saved, and nothing is counted against the member's studies, questions or AI allowance (a check that ran is
 * the app's cost, given back as "rerouted"). A study ABOUT a crisis subject is not set aside and never shows this line.
 */
export const STUDY_DEFERRED_LINE = "Your study can wait, and nothing has been created or counted. When you're ready, you can ask for it again.";

/** A study request set aside for an acute crisis, as the conversation stores it (no study, guidance only). */
export interface DeferredStudy {
  /** The fixed crisis guidance chosen for the member's words (safetyTextFor). */
  safety: string;
}
