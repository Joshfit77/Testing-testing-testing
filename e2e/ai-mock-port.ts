import type { Server } from "node:http";

/**
 * The app under test sends every AI request to one stand-in port (E2E_ANTHROPIC_MOCK_PORT), and several spec files
 * serve it with their own replies. Files run in parallel workers, so the port can be taken by another file for a
 * while. Waiting for it (instead of failing or skipping) makes those files take turns: each holds the port only for
 * as long as it needs it and closes it afterwards.
 */
export async function listenWhenFree(server: Server, port: number, timeoutMs = 600_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const result = await new Promise<"ok" | "busy" | Error>((resolve) => {
      const onError = (err: NodeJS.ErrnoException) => {
        server.off("listening", onListening);
        resolve(err.code === "EADDRINUSE" ? "busy" : err);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve("ok");
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, "127.0.0.1");
    });
    if (result === "ok") return;
    if (result instanceof Error) throw result;
    if (Date.now() > until) throw new Error(`The AI stand-in port ${port} stayed in use for ${Math.round(timeoutMs / 1000)} s.`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
