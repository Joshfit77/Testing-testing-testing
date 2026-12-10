// For tests only (the preview check and local runs): stands in for the forwarding GitHub Codespaces puts in front of
// the preview. It listens on its own port (the "public" address in the test), passes everything to the front door,
// and rewrites the request the way a forwarding service can: Host, X-Forwarded-Host and Origin all say the local
// address. The front door has to undo that for the app to work (scripts/preview/front-door.mjs).
import http from "node:http";
const PORT = Number(process.env.TEST_FORWARDING_PORT ?? 3500);
const TARGET = Number(process.env.PREVIEW_PORT ?? 3000);
const local = `localhost:${TARGET}`;
http
  .createServer((req, res) => {
    const headers = { ...req.headers, host: local, "x-forwarded-host": local, "x-forwarded-proto": "http" };
    if (headers.origin) headers.origin = `http://${local}`;
    const out = http.request({ host: "127.0.0.1", port: TARGET, method: req.method, path: req.url, headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    out.on("error", () => {
      res.writeHead(502, { "content-type": "text/plain" });
      res.end("The preview's front door isn't answering.");
    });
    req.pipe(out);
  })
  .listen(PORT, "0.0.0.0", () => console.log(`test forwarding on :${PORT} -> :${TARGET}`));
