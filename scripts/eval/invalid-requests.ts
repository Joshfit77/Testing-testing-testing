/**
 * Phase 5: a step that sent a request the API refused as invalid fails (exit code 1), whatever else it measured.
 *
 * Stage B's first live run sent 105 requests the API refused (too many strict tools on every coach request, and two
 * Biblical corrective requests that left tool calls unanswered); the coach steps still ended as finished. A refused
 * request is a defect in the request, not a result about the model's answers. Failing the step makes the free
 * rehearsal against the stand-ins (which refuse what the live API refuses) stop the live run before anything is spent
 * (.github/workflows/phase5-live-eval.yml), and makes a live step that meets one visible as failed.
 */
export function failOnInvalidRequests(count: number, what: string): void {
  if (!count) return;
  console.error(
    `FAILED: the API refused ${count} ${what} request${count === 1 ? "" : "s"} as invalid. That is a defect in the request, not a result about the model's answers; this step fails so that a rehearsal stops the live run before anything is spent.`,
  );
  process.exitCode = 1;
}
