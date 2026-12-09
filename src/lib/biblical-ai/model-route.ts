import type { Depth } from "@/lib/biblical-ai/config";
import type { ModelTier } from "@/lib/coach/routing";

/**
 * Which model answers a Biblical AI question (founder decision 4, 9 December 2026: "Use the larger model for complex
 * crisis conversations only when justified"). The larger model costs about $0.15 an answer (corrections included) and
 * takes 20-30 s, the everyday model about $0.002-0.003 and ~9 s, so a crisis goes to the larger model only when it is
 * complex: a deep study, a conversation with at least two earlier questions, more than one kind of crisis at once
 * (a medical emergency and self-harm), or a crisis entangled with a doctrinal question (the router's existing doctrine
 * detectors). A simple crisis stays on the everyday model. Outside a crisis nothing changes: a Pro member's deep study
 * asks for the larger model. Only Pro can ask for it at all (Free and Plus never do), and the monthly larger-model share
 * still decides whether it is used (withAiRequest may answer on the everyday model instead).
 *
 * The fixed crisis guidance never waits for this choice or for the model: it is sent before the model is asked.
 * Pure, so the app and an evaluation runner choose the same way.
 */
export type BiblicalModelReason = "everyday" | "deep_study" | "complex_crisis";
/** What makes a crisis complex enough for the larger model. */
export type CrisisComplexity = "deep" | "earlier_turns" | "several_kinds" | "doctrinal";

export interface BiblicalModelRouteInput {
  depth: Depth;
  /** The member's Biblical AI tier (biblicalAiLimits): "pro" for Pro, "free" for Free and Plus. */
  planTier: "free" | "pro";
  /** The fixed crisis guidance applies (crisisInExchange), as read before the model is asked. */
  crisis: boolean;
  /** How many earlier questions the member asked in this conversation (the history the request replays). */
  earlierQuestions: number;
  /** How many kinds of crisis the exchange shows at once (crisisSignsInExchange). */
  crisisKinds: number;
  /** The question is a doctrinal one: its main area is doctrine, or doctrineSubject or weighsTeaching (biblical-ai-routing.ts). */
  doctrinal: boolean;
}

export interface BiblicalModelRoute {
  tier: ModelTier;
  reason: BiblicalModelReason;
  /** Why a crisis counts as complex (empty outside a crisis, or for a simple one). */
  complexity: CrisisComplexity[];
}

/** Earlier questions in a conversation from which a crisis counts as complex. */
export const COMPLEX_CRISIS_EARLIER_QUESTIONS = 2;

export function biblicalModelRoute(input: BiblicalModelRouteInput): BiblicalModelRoute {
  const complexity: CrisisComplexity[] = [];
  if (input.crisis) {
    if (input.depth === "deep") complexity.push("deep");
    if (input.earlierQuestions >= COMPLEX_CRISIS_EARLIER_QUESTIONS) complexity.push("earlier_turns");
    if (input.crisisKinds > 1) complexity.push("several_kinds");
    if (input.doctrinal) complexity.push("doctrinal");
  }
  if (input.planTier !== "pro") return { tier: "fast", reason: "everyday", complexity };
  if (complexity.length) return { tier: "smart", reason: "complex_crisis", complexity };
  if (input.depth === "deep") return { tier: "smart", reason: "deep_study", complexity };
  return { tier: "fast", reason: "everyday", complexity };
}
