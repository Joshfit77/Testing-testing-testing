/**
 * Runs once when the server starts. On the Node.js runtime, every aborted AbortController formats its reason's stack
 * straight away, so a finished server render no longer keeps the requests that overlapped it in memory
 * (src/lib/abort-reason-stacks.ts explains how they were kept).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { releaseAbortReasonStacks } = await import("@/lib/abort-reason-stacks");
    releaseAbortReasonStacks();
  } catch (error) {
    // A frozen AbortController prototype (e.g. --frozen-intrinsics) can't take the wrapper. The server must still start:
    // it then runs as before this change, with the memory growth under sustained load.
    console.error(`[instrumentation] abort reason stacks not installed: ${error instanceof Error ? error.name : "unknown error"}`);
  }
}

/**
 * Server-side error monitoring (Next.js instrumentation). Every error thrown while rendering a page, running a server
 * action or handling a route is written to the server log as one redacted line: the route pattern, the kind of route,
 * the error's name, digest and scrubbed message. Never the request body, cookies, headers, query or member data
 * (docs/ERROR_MONITORING.md). Writing to the log is free; forwarding it to an alerting service is the host's job.
 */
export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routePath: string; routeType: string },
): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { redactMessage, redactPath } = await import("@/lib/error-redact");
  const e = error as { name?: string; digest?: string };
  console.error(
    JSON.stringify({
      level: "error",
      scope: "server.request",
      name: typeof e?.name === "string" ? e.name : "Error",
      digest: typeof e?.digest === "string" ? e.digest : null,
      message: redactMessage(error),
      route: context.routePath || redactPath(request.path),
      routeType: context.routeType,
      method: request.method,
      at: new Date().toISOString(),
    }),
  );
}
