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
  const dir = mkdtempSync(path.join(tmpdir(), "front-door-"));
  writeFileSync(path.join(dir, "status.json"), JSON.stringify({ step: "Opening the app", detail: "ready", ready: true, failed: false }));
  app = http
    .createServer((req, res) => {
      seen.push(req.headers);
      if (req.url === "/home") res.writeHead(307, { location: `https://127.0.0.1:${APP_PORT}/login?next=%2Fhome` });
      else if (req.url === "/elsewhere") res.writeHead(307, { location: "https://example.com/away" });
      else res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    })
    .listen(APP_PORT, "127.0.0.1");
  door = spawn(process.execPath, ["scripts/preview/front-door.mjs"], {
    env: { ...process.env, PREVIEW_PORT: String(PORT), PREVIEW_APP_PORT: String(APP_PORT), PREVIEW_PUBLIC_ORIGIN: PUBLIC, PREVIEW_STATUS_FILE: path.join(dir, "status.json") },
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
