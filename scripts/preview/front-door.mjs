// The private preview's front door (scripts/preview/start.sh). One address serves everything:
//   /_sb/...   the local test database's API (so nothing but this address is ever exposed);
//   the rest   the app, told its public address so links, redirects and sign-in cookies are right;
//   until the app is ready, a waiting page that reloads itself.
// No dependencies. Not used by the real app or any deployment.
import http from "node:http";
import { readFileSync } from "node:fs";

const PORT = Number(process.env.PREVIEW_PORT ?? 3000);
const APP = { host: "127.0.0.1", port: Number(process.env.PREVIEW_APP_PORT ?? 3001) };
const DB = { host: "127.0.0.1", port: Number(process.env.PREVIEW_DB_PORT ?? 54321) };
const PUBLIC = new URL(process.env.PREVIEW_PUBLIC_ORIGIN ?? `http://localhost:${PORT}`);
const STATUS_FILE = process.env.PREVIEW_STATUS_FILE ?? ".preview/status.json";
const AUTO_ENTER = process.env.PREVIEW_AUTO_ENTER !== "off";

const status = () => {
  try {
    return JSON.parse(readFileSync(STATUS_FILE, "utf8"));
  } catch {
    return { step: "Starting", detail: "", ready: false, failed: false };
  }
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function waitingPage() {
  const s = status();
  const steps = ["Starting the test database", "Loading the sample member", "Building the app", "Opening the app"];
  const at = Math.max(0, steps.indexOf(s.step));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="${s.failed ? 30 : 5}"><title>Narrow Gate Fitness preview</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0c0a;color:#efe9dc;font:16px/1.5 -apple-system,system-ui,sans-serif}
main{max-width:30rem;padding:2rem}h1{font-size:1.4rem;margin:0 0 .5rem;color:#d9b45a}li{margin:.35rem 0;color:#8f887a}li.done{color:#efe9dc}li.now{color:#d9b45a;font-weight:600}
p{color:#b9b2a3}.err{color:#f0a08c}small{color:#8f887a}</style></head><body><main>
<h1>Narrow Gate Fitness: private preview</h1>
${s.failed ? `<p class="err">The preview couldn't start: ${esc(s.detail || s.step)}.</p><p>Nothing is lost. Close this tab, open github.com/codespaces, stop this codespace and start it again. If it fails twice, send the message above to Claude.</p>` : `<p>Getting the real app ready with its own test database and sample data. The first start takes about 10 to 15 minutes; later starts take about 2. This page moves on by itself.</p>
<ol>${steps.map((t, i) => `<li class="${i < at ? "done" : i === at ? "now" : ""}">${esc(t)}${i === at && s.detail ? `: ${esc(s.detail)}` : ""}</li>`).join("")}</ol>`}
<small>Test data only. Purchases are off. AI replies are simulated and say so.</small></main></body></html>`;
}

// The app builds some redirects (a signed-out visit sent to the sign-in page) from its own internal address; the
// browser must be sent to the public one.
const INTERNAL_ORIGINS = ["http", "https"].flatMap((p) => [`${p}://127.0.0.1:${APP.port}`, `${p}://localhost:${APP.port}`]);
function publicLocation(location) {
  if (typeof location !== "string") return location;
  const from = INTERNAL_ORIGINS.find((o) => location === o || location.startsWith(`${o}/`) || location.startsWith(`${o}?`));
  return from ? `${PUBLIC.origin}${location.slice(from.length) || "/"}` : location;
}

// The forwarding in front of this (GitHub Codespaces) can rewrite a request's Origin to the local address
// ("http://localhost:3000") while the browser is on the public one. The app compares Origin with its own address on
// every form submission and API call and refuses a mismatch as a cross-site request ("Invalid Server Actions
// request", shown as "Something went wrong"). A request the browser itself marks as same-origin gets the public
// Origin back; one it marks as cross-site is left alone, so the app still refuses it.
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `localhost:${APP.port}`, `127.0.0.1:${APP.port}`, PUBLIC.host]);
function publicOrigin(headers) {
  const origin = headers.origin;
  if (typeof origin !== "string" || origin === PUBLIC.origin) return origin;
  const site = headers["sec-fetch-site"];
  // The browser's own word that the request comes from this site (a page can't set or change this header): the
  // public Origin, however the forwarding rewrote it. Its word that it comes from another site: left alone.
  if (site === "same-origin") return PUBLIC.origin;
  if (site && site !== "none") return origin;
  // An older browser that doesn't say: only the local addresses a forwarding writes are put right.
  try {
    return LOCAL_HOSTS.has(new URL(origin).host) ? PUBLIC.origin : origin;
  } catch {
    return origin;
  }
}

// The shape of the first requests (never cookies, tokens or bodies), so a problem with the forwarding can be read
// from .preview/front-door.log.
let noted = 0;
function note(req) {
  if (noted >= 12 || !(req.method !== "GET" || noted < 3)) return;
  noted++;
  const h = req.headers;
  console.log(JSON.stringify({ at: new Date().toISOString(), method: req.method, path: (req.url ?? "").split("?")[0], host: h.host, origin: h.origin ?? null, forwardedHost: h["x-forwarded-host"] ?? null, forwardedProto: h["x-forwarded-proto"] ?? null, fetchSite: h["sec-fetch-site"] ?? null, public: PUBLIC.origin }));
}

function forward(req, res, target, path, headers) {
  const out = http.request({ host: target.host, port: target.port, method: req.method, path, headers }, (r) => {
    if (target === APP && r.headers.location) r.headers.location = publicLocation(r.headers.location);
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  out.on("error", () => {
    if (res.headersSent) return res.destroy();
    // The app isn't up (first start, or restarting): a page load waits; anything else is told to try again.
    if (target === APP && req.method === "GET" && (req.headers.accept ?? "").includes("text/html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return res.end(waitingPage());
    }
    res.writeHead(503, { "content-type": "text/plain", "retry-after": "5", "cache-control": "no-store" });
    res.end("The preview is starting. Try again in a moment.");
  });
  req.pipe(out);
}

http
  .createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/_sb" || url.startsWith("/_sb/")) {
      // The database API sees its own address; the caller's address stays for its logs.
      return forward(req, res, DB, url.slice(4) || "/", { ...req.headers, host: `${DB.host}:${DB.port}` });
    }
    if (!status().ready) {
      if (req.method === "GET" && (req.headers.accept ?? "").includes("text/html")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        return res.end(waitingPage());
      }
      res.writeHead(503, { "content-type": "text/plain", "retry-after": "5", "cache-control": "no-store" });
      return res.end("The preview is starting. Try again in a moment.");
    }
    // Opening the preview's address goes straight to the sample member's Home: a page load of "/" without a session
    // is sent to the app's demo entry, which signs in and lands on Home. Signing out leads to the sign-in screen,
    // where "Start as a new member" and Create account stay available as their own flows.
    if (AUTO_ENTER && req.method === "GET" && url.split("?")[0] === "/" && (req.headers.accept ?? "").includes("text/html") && !/(?:^|;\s*)sb-[^=;]*-auth-token(?:\.\d+)?=/.test(req.headers.cookie ?? "")) {
      res.writeHead(302, { location: `${PUBLIC.origin}/demo/enter`, "cache-control": "no-store" });
      return res.end();
    }
    // The app is told the address the person's browser uses, whatever the forwarding in between put in these headers.
    note(req);
    const origin = publicOrigin(req.headers);
    forward(req, res, APP, url, { ...req.headers, ...(origin ? { origin } : {}), host: PUBLIC.host, "x-forwarded-host": PUBLIC.host, "x-forwarded-proto": PUBLIC.protocol.replace(":", ""), "x-forwarded-port": PUBLIC.port || (PUBLIC.protocol === "https:" ? "443" : "80") });
  })
  .listen(PORT, "0.0.0.0", () => console.log(`preview front door on :${PORT} for ${PUBLIC.origin}`));
