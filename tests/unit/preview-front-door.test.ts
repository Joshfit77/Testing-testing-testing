// @vitest-environment node
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoPassword } from "@/lib/demo/mode";

/**
 * The private preview's front door (scripts/preview/front-door.mjs), run for real against a stand-in app.
 *
 * Found in the owner's first use of the preview (2026-12-01): the forwarding in front of a codespace rewrote each
 * request's Origin to the local address, the app saw an Origin that didn't match its own address, refused every form
 * submission as cross-site ("Invalid Server Actions request") and showed "Something went wrong" after Create account.
 */
const PORT = 39_000 + Math.floor(Math.random() * 500);
const APP_PORT = PORT + 1000;
const PUBLIC = "https://owner-name-3000.app.github.dev";
let door: ChildProcess;
let app: http.Server;
let dir = "";
const seen: http.IncomingHttpHeaders[] = [];

const call = (pathname: string, headers: Record<string, string> = {}, method = "POST") =>
  new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT, path: pathname, method, headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "front-door-"));
  writeFileSync(path.join(dir, "status.json"), JSON.stringify({ step: "Opening the app", detail: "ready", ready: true, failed: false }));
  app = http
    .createServer((req, res) => {
      seen.push(req.headers);
      if (req.url === "/home") res.writeHead(307, { location: `https://127.0.0.1:${APP_PORT}/login?next=%2Fhome` });
      else if (req.url === "/half-made") res.writeHead(307, { location: "/onboarding" });
      else if (req.url === "/demo/enter" || req.url?.startsWith("/demo/enter?next=")) res.writeHead(303, { location: `https://127.0.0.1:${APP_PORT}/home`, "set-cookie": "sb-test-auth-token=abc; Path=/" });
      else if (req.url === "/demo/enter?broken") res.writeHead(303, { location: `https://127.0.0.1:${APP_PORT}/login` });
      else if (req.url === "/elsewhere") res.writeHead(307, { location: "https://example.com/away" });
      else res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    })
    .listen(APP_PORT, "127.0.0.1");
  door = spawn(process.execPath, ["scripts/preview/front-door.mjs"], {
    env: { ...process.env, PREVIEW_PORT: String(PORT), PREVIEW_APP_PORT: String(APP_PORT), PREVIEW_PUBLIC_ORIGIN: PUBLIC, PREVIEW_STATUS_FILE: path.join(dir, "status.json"), PREVIEW_VERSION: "abc1234, 1 Dec 2026 12:00 UTC" },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    try {
      await call("/ping", {}, "GET");
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("the front door did not start");
});

afterAll(() => {
  door?.kill();
  app?.close();
});

describe("the preview's front door", () => {
  it("gives the app its public address and the public Origin, whatever the forwarding wrote", async () => {
    seen.length = 0;
    // What a forwarding service can send: every address rewritten to the local one.
    await call("/signup", { host: `localhost:${PORT}`, origin: `http://localhost:${PORT}`, "x-forwarded-host": `localhost:${PORT}`, "x-forwarded-proto": "http", "sec-fetch-site": "same-origin" });
    expect(seen[0]).toMatchObject({ host: "owner-name-3000.app.github.dev", "x-forwarded-host": "owner-name-3000.app.github.dev", "x-forwarded-proto": "https", origin: PUBLIC });
    // And when the forwarding leaves the browser's Origin alone, nothing changes.
    await call("/signup", { origin: PUBLIC, "sec-fetch-site": "same-origin" });
    expect(seen[1]!.origin).toBe(PUBLIC);
    // Whatever address the forwarding wrote, a request the browser marks as same-origin gets the public Origin.
    await call("/signup", { origin: "http://10.0.0.7:3000", "sec-fetch-site": "same-origin" });
    expect(seen[2]!.origin).toBe(PUBLIC);
    // An older browser that sends no such mark: the local addresses are put right, anything else is left alone.
    await call("/signup", { origin: `http://127.0.0.1:${PORT}` });
    await call("/signup", { origin: "https://evil.example" });
    expect(seen.slice(3, 5).map((h) => h.origin)).toEqual([PUBLIC, "https://evil.example"]);
    seen.length = 2;
    // No Origin (a page load) stays without one.
    await call("/login", {}, "GET");
    expect(seen[2]!.origin).toBeUndefined();
  });

  it("leaves a cross-site request's Origin alone, so the app still refuses it", async () => {
    seen.length = 0;
    await call("/signup", { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    await call("/signup", { origin: `http://localhost:${PORT}`, "sec-fetch-site": "cross-site" });
    expect(seen.map((h) => h.origin)).toEqual(["https://evil.example", `http://localhost:${PORT}`]);
  });

  it("sends the browser to the public address when the app redirects to its internal one", async () => {
    expect((await call("/home", {}, "GET")).headers.location).toBe(`${PUBLIC}/login?next=%2Fhome`);
    expect((await call("/elsewhere", {}, "GET")).headers.location).toBe("https://example.com/away");
  });
});

/**
 * Found in the owner's second and third use (2026-12-01): the preview opened on Create account and offered no way
 * on to Home. The entry to the sample member only happened for the bare address and only with no session cookie, so
 * a saved or restored address (/signup), or a cookie left by an earlier attempt, ended on a sign-in screen.
 */
describe("the preview always opens on the sample member's Home", () => {
  const PAGE = { accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "document" };
  const ENTRY = `${PUBLIC}/demo/enter`;
  const page = (pathname: string, cookie = "") => call(pathname, cookie ? { ...PAGE, cookie } : PAGE, "GET");
  const SESSION = "sb-test-auth-token=abc";
  const LEFTOVER = "sb-test-auth-token.0=stale; sb-test-auth-token.1=stale";
  const FLOWS = "ngf_preview_flows=1";

  it("sends the bare address to the demo entry, with or without a cookie from an earlier visit", async () => {
    for (const cookie of ["", SESSION, LEFTOVER]) {
      const r = await page("/", cookie);
      expect([r.status, r.headers.location]).toEqual([302, ENTRY]);
      expect(String(r.headers["set-cookie"])).toContain("ngf_preview_entering=1");
    }
  });

  it("sends a saved or restored sign-in, Create account or onboarding address to the demo entry", async () => {
    for (const pathname of ["/signup", "/login", "/onboarding", "/signup?next=%2Fhome"]) {
      for (const cookie of ["", LEFTOVER]) expect((await page(pathname, cookie)).headers.location).toBe(ENTRY);
    }
  });

  it("turns the app's own 'go and sign in' or 'finish this account' into the demo entry, and comes back to the page asked for", async () => {
    expect((await page("/home")).headers.location).toBe(`${ENTRY}?next=%2Fhome`);
    const r = await page("/half-made", SESSION);
    expect(r.headers.location).toBe(`${ENTRY}?next=%2Fhalf-made`);
    expect(String(r.headers["set-cookie"])).toContain("ngf_preview_entering=1");
  });

  it("shows the sign-in screens to someone who signed out on purpose, until the bare address is opened again", async () => {
    for (const pathname of ["/login", "/signup", "/onboarding"]) expect((await page(pathname, FLOWS)).status).toBe(200);
    expect((await page("/home", FLOWS)).headers.location).toBe(`${PUBLIC}/login?next=%2Fhome`);
    // Signed in to an account made on purpose: the bare address stays theirs.
    expect((await page("/", `${FLOWS}; ${SESSION}`)).status).toBe(200);
    // Signed out and done with the sign-in screen: the bare address goes back to the sample member.
    expect((await page("/", FLOWS)).headers.location).toBe(ENTRY);
  });

  it("never goes round in a circle: while an entry is under way the app's answer is shown as it is", async () => {
    const entering = "ngf_preview_entering=1";
    expect((await page("/login", entering)).status).toBe(200);
    expect((await page("/", entering)).status).toBe(200);
    expect((await page("/home", entering)).headers.location).toBe(`${PUBLIC}/login?next=%2Fhome`);
    // The entry that works clears the marker and keeps the app's own cookie; the entry that fails ends on the sign-in screen.
    const ok = await page("/demo/enter", entering);
    expect(ok.headers.location).toBe(`${PUBLIC}/home`);
    expect([ok.headers["set-cookie"]].flat().join("\n")).toMatch(/sb-test-auth-token=abc[\s\S]*ngf_preview_entering=; Max-Age=0/);
    const failed = await page("/demo/enter?broken", entering);
    expect(failed.headers.location).toBe(`${PUBLIC}/login`);
    expect(String(failed.headers["set-cookie"] ?? "")).not.toContain("ngf_preview_entering");
  });

  it("leaves everything that isn't a page load alone (the app's own background requests and form posts)", async () => {
    expect((await call("/", { accept: "*/*", rsc: "1" }, "GET")).status).toBe(200);
    expect((await call("/login", { accept: "text/x-component", rsc: "1" }, "GET")).status).toBe(200);
    expect((await call("/home", { accept: "*/*", rsc: "1" }, "GET")).headers.location).toBe(`${PUBLIC}/login?next=%2Fhome`);
    expect((await call("/signup", { accept: "text/html", origin: PUBLIC, "sec-fetch-site": "same-origin" }, "POST")).status).toBe(200);
    expect((await call("/login", { accept: "text/html", "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" }, "GET")).status).toBe(200);
  });

  it("recognises a page load that the app's service worker passed on (every visit after the first)", async () => {
    // As the browser sends it then: still a navigation, but no longer marked as a document.
    const viaWorker = { accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "empty", "sec-fetch-mode": "navigate" };
    expect((await call("/onboarding", { ...viaWorker, cookie: SESSION }, "GET")).headers.location).toBe(ENTRY);
    expect((await call("/", viaWorker, "GET")).headers.location).toBe(ENTRY);
    expect((await call("/home", viaWorker, "GET")).headers.location).toBe(`${ENTRY}?next=%2Fhome`);
  });

  it("uses the same cookie name as the app's sign-out", async () => {
    const { DEMO_FLOWS_COOKIE } = await import("@/lib/demo/mode");
    expect(FLOWS).toBe(`${DEMO_FLOWS_COOKIE}=1`);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("scripts/preview/front-door.mjs", "utf8")).toContain(`const FLOWS = "${DEMO_FLOWS_COOKIE}";`);
  });
});

/**
 * The owner can't open a terminal, and nobody else can see the codespace: when a start fails, the waiting page itself
 * has to say what failed, in a form that is safe to paste into a message.
 */
describe("a start that fails says what failed, without any key or password", () => {
  const READY = JSON.stringify({ step: "Opening the app", detail: "ready", ready: true, failed: false });
  // Made-up values that only have the shape the redaction looks for: three dot-separated parts starting "eyJ", and a
  // Supabase-style "sb_secret_" prefix. They say what they are, and they are not real tokens or keys of any kind.
  const JWT = "eyJ-FAKE-TEST-ONLY.NOT-A-REAL-TOKEN.NOT-SIGNED";
  const SB_SECRET = "sb_secret_FAKE-TEST-ONLY";
  // The shape of an AI provider key's prefix, followed by words that say it is not one.
  const AI_KEY = "sk-ant-FAKE-TEST-ONLY-not-a-key";

  it("shows the failing step, the version and the end of the logs on the waiting page and at /_preview/report", async () => {
    writeFileSync(path.join(dir, "database.log"), ["pulling images", `service_role key: ${JWT}`, `SERVICE_ROLE_KEY=${SB_SECRET}`, `started with ${JWT} and ${SB_SECRET}`, `provider said: invalid x-api-key ${AI_KEY}`, "DB URL: postgresql://postgres:hunter2pass@127.0.0.1:54322/postgres", "failed to start: supabase_auth container is not ready: unhealthy"].join("\n"));
    writeFileSync(path.join(dir, "update-problem"), "This codespace could not take the latest version (see the end of the update log).\n");
    writeFileSync(path.join(dir, "live-ai"), "off (simulated replies): no PREVIEW_ANTHROPIC_API_KEY Codespaces secret in this codespace\n");
    writeFileSync(path.join(dir, "status.json"), JSON.stringify({ step: "Starting the test database", detail: "the database did not start", ready: false, failed: true }));
    try {
      const page = await call("/", { accept: "text/html" }, "GET");
      const text = await call("/_preview/report", {}, "GET");
      for (const body of [page.body, text.body]) {
        expect(body).toContain("COULD NOT START");
        expect(body).toContain("the database did not start");
        expect(body).toContain("abc1234, 1 Dec 2026 12:00 UTC");
        expect(body).toContain("supabase_auth container is not ready: unhealthy");
        expect(body).toContain("could not take the latest version");
        expect(body).toContain("Live AI: off (simulated replies): no PREVIEW_ANTHROPIC_API_KEY Codespaces secret");
        for (const secret of [JWT, SB_SECRET, "hunter2pass", AI_KEY, "FAKE-TEST-ONLY-not-a-key"]) expect(body).not.toContain(secret);
      }
      expect(text.headers["content-type"]).toContain("text/plain");
      // Everything else waits or is told to try again: nothing reaches the app while it isn't ready.
      expect((await call("/home", { accept: "*/*" }, "GET")).status).toBe(503);
    } finally {
      writeFileSync(path.join(dir, "status.json"), READY);
    }
  });

  it("is also there while the preview is running", async () => {
    const text = await call("/_preview/report", {}, "GET");
    expect(text.body).toContain("Narrow Gate Fitness preview: running");
  });
});

describe("accounts the demo creates itself", () => {
  it("always get a password inside the sign-in policy (a random string alone sometimes has no digit)", () => {
    for (const random of ["abcdefghijklmnopqrstuvwxyzABCDEF", "ABCDEFGHIJKLMNOPQRSTUVWXYZ______", "01234567890123456789012345678901", "-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_"]) {
      const p = demoPassword(random);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/\d/);
      expect(p.length).toBeGreaterThanOrEqual(12);
    }
  });
});
