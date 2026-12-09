// The private preview's front door (scripts/preview/start.sh). One address serves everything:
//   /_sb/...   the local test database's API (so nothing but this address is ever exposed);
//   the rest   the app, told its public address so links, redirects and sign-in cookies are right;
//   until the app is ready, a waiting page that reloads itself.
// No dependencies. Not used by the real app or any deployment.
import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";

const PORT = Number(process.env.PREVIEW_PORT ?? 3000);
const APP = { host: "127.0.0.1", port: Number(process.env.PREVIEW_APP_PORT ?? 3001) };
const DB = { host: "127.0.0.1", port: Number(process.env.PREVIEW_DB_PORT ?? 54321) };
const PUBLIC = new URL(process.env.PREVIEW_PUBLIC_ORIGIN ?? `http://localhost:${PORT}`);
const STATUS_FILE = process.env.PREVIEW_STATUS_FILE ?? ".preview/status.json";
const AUTO_ENTER = process.env.PREVIEW_AUTO_ENTER !== "off";
const VERSION = process.env.PREVIEW_VERSION ?? "";

const status = () => {
  try {
    return JSON.parse(readFileSync(STATUS_FILE, "utf8"));
  } catch {
    return { step: "Starting", detail: "", ready: false, failed: false };
  }
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---- What went wrong, in words that can be sent on ----------------------------------------------------------------
// The owner can't be asked to open a terminal, so the waiting page shows the end of the start-up logs itself when a
// start fails, and /_preview/report gives the same as plain text at any time. Keys, tokens and passwords are removed
// first (the logs are local test logs, but the report is meant to be pasted into a message).
const DIR = path.dirname(STATUS_FILE);
// /tmp/dockerd.log is Docker's own log inside a codespace (written by its docker-in-docker starter).
const LOGS = ["update.log", "docker.log", "/tmp/dockerd.log", "install.log", "database.log", "seed.log", "build.log", "app.log", "watchdog.log"];
const redact = (line) =>
  line
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[removed]")
    .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, "[removed]")
    // An AI provider key (the preview's own, PREVIEW_ANTHROPIC_API_KEY), wherever it might appear.
    .replace(/\bsk-ant-[A-Za-z0-9_-]+/g, "[removed]")
    .replace(/((?:key|secret|token|password|passwd|authorization)["']?\s*[:=]\s*)\S+/gi, "$1[removed]")
    .replace(/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+@/g, "$1[removed]@");
function tail(file, lines) {
  try {
    return readFileSync(path.isAbsolute(file) ? file : path.join(DIR, file), "utf8").split("\n").filter((l) => l.trim()).slice(-lines).map((l) => redact(l).slice(0, 300));
  } catch {
    return [];
  }
}
function report(lines = 12) {
  const s = status();
  const out = [`Narrow Gate Fitness preview: ${s.failed ? "COULD NOT START" : s.ready ? "running" : "starting"}`, `Version: ${VERSION || "unknown"}`, `Address: ${PUBLIC.origin}`, `Step: ${s.step}${s.detail ? ` (${s.detail})` : ""}`, `Time: ${new Date().toISOString()}`];
  // Whether AI replies are live for the founder's own account or simulated (scripts/preview/lib.sh, preview_live_ai).
  const liveAi = tail("live-ai", 1)[0];
  if (liveAi) out.push(`Live AI: ${liveAi}`);
  const problem = tail("update-problem", 1)[0];
  if (problem) out.push(`Update: ${problem}`);
  for (const log of LOGS) {
    const t = tail(log, lines);
    if (t.length) out.push("", `--- end of ${log} ---`, ...t);
  }
  return out.join("\n");
}

function waitingPage() {
  const s = status();
  const steps = ["Starting the test database", "Loading the sample member", "Building the app", "Opening the app"];
  const at = Math.max(0, steps.indexOf(s.step));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="${s.failed ? 90 : 5}"><title>Narrow Gate Fitness preview</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0c0a;color:#efe9dc;font:16px/1.5 -apple-system,system-ui,sans-serif}
main{max-width:30rem;padding:2rem}h1{font-size:1.4rem;margin:0 0 .5rem;color:#d9b45a}li{margin:.35rem 0;color:#8f887a}li.done{color:#efe9dc}li.now{color:#d9b45a;font-weight:600}
p{color:#b9b2a3}.err{color:#f0a08c}small{color:#8f887a}pre{white-space:pre-wrap;word-break:break-word;font:12px/1.45 ui-monospace,Menlo,monospace;color:#cfc8b8;background:#171511;border:1px solid #2b2822;border-radius:8px;padding:.75rem;max-height:60vh;overflow:auto;user-select:all;-webkit-user-select:all}</style></head><body><main>
<h1>Narrow Gate Fitness: private preview</h1>
${s.failed ? `<p class="err">The preview couldn't start: ${esc(s.detail || s.step)}.</p><p>It tried three times. Nothing is lost. Open github.com/codespaces, stop this codespace and start it again. If this page comes back, select everything in the box below and send it to Claude: it says exactly what failed.</p><pre>${esc(report())}</pre>` : `<p>Getting the real app ready with its own test database and sample data. The first start takes about 10 to 15 minutes; later starts take about 2. This page moves on by itself.</p>
<ol>${steps.map((t, i) => `<li class="${i < at ? "done" : i === at ? "now" : ""}">${esc(t)}${i === at && s.detail ? `: ${esc(s.detail)}` : ""}</li>`).join("")}</ol>`}
<small>Test data only. Purchases are off. AI replies are simulated and say so.${VERSION ? `<br>Preparing version ${esc(VERSION)}` : ""}</small></main></body></html>`;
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

// ---- Straight to the sample member's Home -----------------------------------------------------------------------
// The owner must never be left at a sign-in or Create account screen they didn't ask for. So a page load is sent to
// the app's demo entry (/demo/enter: signs in as the sample member, then Home) when:
//   - it is the preview's bare address;
//   - it is the sign-in, Create account or onboarding screen (a saved address or a restored tab); or
//   - the app answers it by sending the visitor to one of those screens (not signed in, or signed in to a
//     half-made account left over from an earlier visit).
// The one exception is on purpose: after You > Sign out the app sets FLOWS, and until the preview's bare address
// is opened again those screens are shown, so "Start as a new member" and Create account can be tested.
const FLOWS = "ngf_preview_flows";
// Set while an entry is under way and cleared when it lands: if the entry itself fails, the sign-in screen is shown
// instead of going round in a circle.
const ENTERING = "ngf_preview_entering";
const SIGNED_OUT_SCREENS = new Set(["/login", "/signup", "/onboarding"]);
const hasCookie = (req, name) => new RegExp(`(?:^|;\\s*)${name}=1(?:;|$)`).test(req.headers.cookie ?? "");
const hasSession = (req) => /(?:^|;\s*)sb-[^=;]*-auth-token(?:\.\d+)?=/.test(req.headers.cookie ?? "");
// A page load asks for HTML and, where the browser says (Fetch Metadata), is a navigation. One that the app's service
// worker passes on (every visit after the first) keeps the "navigate" mode but loses the "document" destination, so
// either one counts, as in the app's own middleware (isLaunch). The app's background requests are neither.
const isPageLoad = (req) => {
  if (req.method !== "GET" || req.headers.rsc || !(req.headers.accept ?? "").includes("text/html")) return false;
  const dest = req.headers["sec-fetch-dest"];
  return !dest || dest === "document" || req.headers["sec-fetch-mode"] === "navigate";
};
const entryCookie = (on) => `${ENTERING}=${on ? "1; Max-Age=20" : "; Max-Age=0"}; Path=/; SameSite=Lax`;
const entryAddress = (next) => `${PUBLIC.origin}/demo/enter${next && /^\/[a-z0-9][a-z0-9/_-]*$/i.test(next) && !SIGNED_OUT_SCREENS.has(next) ? `?next=${encodeURIComponent(next)}` : ""}`;

function wantsEntry(req, path) {
  if (!AUTO_ENTER || !isPageLoad(req) || hasCookie(req, ENTERING)) return false;
  const testingFlows = hasCookie(req, FLOWS);
  // The bare address always goes back to the sample member, except for someone who is signed in to an account they
  // made on purpose in this visit.
  if (path === "/") return !(testingFlows && hasSession(req));
  return SIGNED_OUT_SCREENS.has(path) && !testingFlows;
}

function sendToEntry(res, next) {
  res.writeHead(302, { location: entryAddress(next), "cache-control": "no-store", "set-cookie": entryCookie(true) });
  res.end();
}

// The app's own answer to a page load: "go and sign in" (or "finish making this account") becomes "enter as the
// sample member and come back here"; and a finished entry clears its marker.
function enterInstead(req, r) {
  if (!AUTO_ENTER || !isPageLoad(req) || !r.headers.location || (r.statusCode ?? 0) < 300 || (r.statusCode ?? 0) > 399) return;
  const path = (req.url ?? "/").split("?")[0];
  let to;
  try {
    to = new URL(r.headers.location, PUBLIC.origin);
  } catch {
    return;
  }
  const toSignedOutScreen = to.origin === PUBLIC.origin && SIGNED_OUT_SCREENS.has(to.pathname);
  const cookies = [r.headers["set-cookie"] ?? []].flat();
  if (path === "/demo/enter") {
    if (!toSignedOutScreen) r.headers["set-cookie"] = [...cookies, entryCookie(false)];
    return;
  }
  if (!toSignedOutScreen || hasCookie(req, FLOWS) || hasCookie(req, ENTERING)) return;
  r.headers.location = entryAddress(path);
  r.headers["set-cookie"] = [...cookies, entryCookie(true)];
  r.headers["cache-control"] = "no-store";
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
    if (target === APP) enterInstead(req, r);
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
    if (url.split("?")[0] === "/_preview/report") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      return res.end(report(25));
    }
    if (!status().ready) {
      if (req.method === "GET" && (req.headers.accept ?? "").includes("text/html")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        return res.end(waitingPage());
      }
      res.writeHead(503, { "content-type": "text/plain", "retry-after": "5", "cache-control": "no-store" });
      return res.end("The preview is starting. Try again in a moment.");
    }
    // The preview opens on the sample member's Home, whichever of its addresses is opened and whatever an earlier
    // visit left behind in the browser (see wantsEntry).
    if (wantsEntry(req, url.split("?")[0])) return sendToEntry(res);
    // The app is told the address the person's browser uses, whatever the forwarding in between put in these headers.
    note(req);
    const origin = publicOrigin(req.headers);
    forward(req, res, APP, url, { ...req.headers, ...(origin ? { origin } : {}), host: PUBLIC.host, "x-forwarded-host": PUBLIC.host, "x-forwarded-proto": PUBLIC.protocol.replace(":", ""), "x-forwarded-port": PUBLIC.port || (PUBLIC.protocol === "https:" ? "443" : "80") });
  })
  .listen(PORT, "0.0.0.0", () => console.log(`preview front door on :${PORT} for ${PUBLIC.origin}`));
