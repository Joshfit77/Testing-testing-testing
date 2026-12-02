import { createHmac } from "node:crypto";
import type { Page } from "@playwright/test";

const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

/** Poll the local Supabase Mailpit inbox for the latest email to `to` and return the first link matching `pattern`. */
export async function getEmailLink(to: string, pattern: RegExp, timeoutMs = 20_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
    const list = (await res.json()) as { messages: { ID: string }[] };
    if (list.messages?.length) {
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${list.messages[0]!.ID}`)).json()) as { HTML: string; Text: string };
      const body = `${msg.HTML}\n${msg.Text}`.replace(/&amp;/g, "&");
      const link = body.match(pattern)?.[0];
      if (link) return retargetAppLink(link);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email for ${to}`);
}

/**
 * Supabase builds e-mail links from its own `site_url` (http://localhost:3000 locally). When the suite runs against an
 * app on another port (E2E_BASE_URL), a link into the app is re-pointed at that server; Supabase's own /auth/v1/verify
 * links are left alone.
 */
export function retargetAppLink(link: string): string {
  const base = process.env.E2E_BASE_URL;
  if (!base) return link;
  const target = new URL(base);
  const url = new URL(link);
  if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return link;
  if (url.port === "54321") return link;
  url.protocol = target.protocol;
  url.host = target.host;
  return url.toString();
}

export function uniqueEmail(prefix = "e2e") {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

export const PASSWORD = "Gate-Strong-2026";

/**
 * The sign-up confirmation link: the app's own /auth/confirm (supabase/templates/confirmation.html, so it works in
 * any browser), or Supabase's /auth/v1/verify on a stack still using the default template.
 */
export const CONFIRMATION_LINK = /http:\/\/(?:localhost:3000\/auth\/confirm|127\.0\.0\.1:54321\/auth\/v1\/verify)[^"'\s<]+/;

/** Sign up, confirm via email, and land on onboarding. */
export async function signUpAndConfirm(page: Page, email: string, name = "Test Athlete") {
  await page.goto("/signup");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("I confirm I am 18 years of age or older.").check();
  await page.getByRole("checkbox", { name: /I agree to the/ }).check();
  await page.getByRole("checkbox", { name: /I understand that exercise and outdoor activity carry a risk of injury/ }).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Check your inbox").waitFor();
  const link = await getEmailLink(email, CONFIRMATION_LINK);
  // Supabase's site_url is http://localhost:3000; when the suite runs against another port (E2E_BASE_URL), follow the
  // app's confirmation link on that server instead (the token is verified by Supabase, not by the origin).
  await page.goto(link.replace(/^http:\/\/localhost:3000(?=\/)/, new URL(page.url()).origin));
}

export interface OnboardingAnswers {
  /** The name on the About you step (left as it is when sign-up already gave one). */
  name?: string;
  goal?: string;
  sex?: "Male" | "Female";
  age?: string;
  feet?: string;
  inches?: string;
  weightLb?: string;
  goalWeightLb?: string;
  pace?: RegExp;
  activity?: RegExp;
  /** A level's title ("Intermediate"); the labels used before Phase 2 ("1–3 years") still work. */
  experience?: string;
  /** Where the member trains ("Home gym"); matched against the start of the choice. */
  equipment?: RegExp;
  diet?: RegExp;
  /** Optional second goal (left out when not given). */
  secondGoal?: string;
  /** Display options on the review step (left alone when not given). */
  textSize?: "Default" | "Large" | "Extra large";
  reduceMotion?: boolean;
  /** Called on every screen just before its main button (layout checks at large text sizes). */
  onEachStep?: (step: string) => Promise<void>;
}

/** Experience labels from before the Phase 2 redesign, so older tests read the same. */
const EXPERIENCE_TITLES: Record<string, string> = { "Brand new to training": "New to training", "Under 1 year": "Beginner", "1–3 years": "Intermediate", "3+ years": "Advanced" };
const startsWith = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);

/**
 * Answer the first-time questionnaire and submit it. Ends on the plan summary.
 * The steps: welcome, about you, goals, experience, where you train, your week, nutrition, a look at Faith, review.
 * Defaults: strength, male, 34, 5 ft 10 in, 185 lb, intermediate, home gym, 3 days of 45 minutes, lightly active,
 * balanced diet, no goal weight.
 */
export async function answerOnboarding(page: Page, a: OnboardingAnswers = {}) {
  let step = 0;
  const next = async () => {
    await a.onEachStep?.(`step ${++step}`);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  };
  await page.waitForURL(/\/onboarding/);
  // Normally the welcome; a test that already moved past it (or a resumed questionnaire) starts at About you.
  const begin = page.getByRole("button", { name: "Begin", exact: true });
  await begin.or(page.getByTestId("onboarding-step")).first().waitFor();
  if (await begin.isVisible()) {
    await a.onEachStep?.("welcome");
    await begin.click();
  }

  // About you: name, biological sex, age, height and weight on one screen.
  const name = page.getByLabel("What should we call you?");
  if (a.name || !(await name.inputValue())) await name.fill(a.name ?? "Test Member");
  await page.getByRole("button", { name: a.sex ?? "Male", exact: true }).click();
  await page.getByLabel("Age").fill(a.age ?? "34");
  await page.getByLabel("Height (ft)").fill(a.feet ?? "5");
  await page.getByLabel("Height (in)").fill(a.inches ?? "10");
  await page.getByLabel(/Current weight/).fill(a.weightLb ?? "185");
  await next();

  await page.getByRole("group", { name: "Main goal" }).getByRole("button", { name: startsWith(a.goal ?? "Build strength") }).click();
  if (a.secondGoal) await page.getByRole("group", { name: "Second goal" }).getByRole("button", { name: startsWith(a.secondGoal) }).click();
  await next();

  const level = a.experience ?? "Intermediate";
  await page.getByRole("group", { name: "Training experience" }).getByRole("button", { name: startsWith(EXPERIENCE_TITLES[level] ?? level) }).click();
  await next();

  await page.getByRole("group", { name: "Training place" }).getByRole("button", { name: a.equipment ?? /^Home gym/ }).click();
  await next();

  await next(); // your week: 3 days of 45 minutes by default

  await page.getByRole("group", { name: "Activity outside workouts" }).getByRole("button", { name: a.activity ?? /^Lightly active/ }).click();
  if (a.goalWeightLb) {
    const add = page.getByRole("button", { name: "Add a goal weight" });
    if (await add.isVisible()) await add.click();
    await page.getByLabel(/Goal weight/).fill(a.goalWeightLb);
  }
  if (a.pace) await page.getByRole("group", { name: "Weekly pace" }).getByRole("button", { name: a.pace }).click();
  if (a.diet) {
    await page.getByTestId("diet-details").locator("summary").click();
    await page.getByRole("group", { name: "Diet style" }).getByRole("button", { name: a.diet }).click();
  }
  await next();

  await page.getByTestId("onboarding-faith").waitFor();
  await next();

  await page.getByTestId("onboarding-review").waitFor();
  if (a.textSize || a.reduceMotion) {
    await page.getByTestId("display-details").locator("summary").click();
    if (a.textSize) await page.getByRole("radio", { name: new RegExp(a.textSize + "$") }).click();
    if (a.reduceMotion) await page.getByRole("switch", { name: "Reduce motion" }).click();
  }
  // The main action must be fully on screen at phone width (three buttons in one row once pushed it off the edge).
  await a.onEachStep?.("ready");
  const build = page.getByRole("button", { name: "Build my plan" });
  const box = await build.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  if (box && width && box.x + box.width > width + 1) throw new Error(`"Build my plan" runs off the screen (${Math.round(box.x + box.width)}px > ${width}px)`);
  await build.click();
  await page.waitForURL(/\/plan/, { timeout: 60_000 });
}

/** Default onboarding (strength, male, 34, 5 ft 10 in, 185 lb, lightly active, home gym), then go Home. */
export async function completeOnboarding(page: Page) {
  await answerOnboarding(page);
  await page.getByRole("link", { name: /Go to Home/ }).click();
  await page.waitForURL(/\/home/, { timeout: 30_000 });
}

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
// The local Supabase CLI's standard demo service-role key (public, local-only). Never a real secret.
export const LOCAL_SERVICE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU";

/** Test-only: grant a plan directly in the local database (stands in for a completed Stripe checkout). */
export async function grantPlan(email: string, plan: "plus" | "pro", source: "admin" | "stripe" | "app_store" | "play_store" = "admin") {
  const headers = { apikey: LOCAL_SERVICE_KEY, Authorization: `Bearer ${LOCAL_SERVICE_KEY}`, "Content-Type": "application/json" };
  const users = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users?per_page=1000`, { headers })).json()) as { users: { id: string; email: string }[] };
  const user = users.users.find((u) => u.email === email);
  if (!user) throw new Error(`No user ${email}`);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/user_entitlements`, {
    method: "POST",
    headers: { ...headers, Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ user_id: user.id, plan, source }),
  });
  if (!res.ok) throw new Error(`grantPlan failed: ${res.status} ${await res.text()}`);
}

/** Test-only: insert rows for a user directly in the local database (seeding state a test doesn't build by hand). */
export async function seedRows(email: string, table: string, rows: Record<string, unknown>[]) {
  const headers = { apikey: LOCAL_SERVICE_KEY, Authorization: `Bearer ${LOCAL_SERVICE_KEY}`, "Content-Type": "application/json" };
  const users = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users?per_page=1000`, { headers })).json()) as { users: { id: string; email: string }[] };
  const user = users.users.find((u) => u.email === email);
  if (!user) throw new Error(`No user ${email}`);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, { method: "POST", headers, body: JSON.stringify(rows.map((r) => ({ user_id: user.id, ...r }))) });
  if (!res.ok) throw new Error(`seedRows ${table} failed: ${res.status} ${await res.text()}`);
}

/** Test-only: the auth user id for an email (local database). */
export async function userIdFor(email: string): Promise<string> {
  const headers = { apikey: LOCAL_SERVICE_KEY, Authorization: `Bearer ${LOCAL_SERVICE_KEY}` };
  const users = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users?per_page=1000`, { headers })).json()) as { users: { id: string; email: string }[] };
  const user = users.users.find((u) => u.email === email);
  if (!user) throw new Error(`No user ${email}`);
  return user.id;
}

/** Test-only: a service-role REST call against the local database (reading or seeding state). */
export async function serviceRest<T = unknown>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: LOCAL_SERVICE_KEY,
      Authorization: `Bearer ${LOCAL_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: init.prefer ?? "return=representation",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} failed: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

/**
 * Hide what only the demo shows (the demo bar and the "Demo: …" notices), so a "first screen" check measures what a
 * production member sees. Call after each navigation.
 */
export async function hideDemoChrome(page: Page) {
  await page.addStyleTag({
    content: `[data-testid="demo-bar"], *:has(> [data-testid^="demo-note-"]), *:has(> [data-testid="demo-ai-simulated"]), *:has(> [data-testid="demo-purchases-off"]) { display: none !important; }`,
  });
}

/** RFC 6238 code (SHA-1, 30 s, 6 digits) as an authenticator app shows it, for the admin second-step tests. */
export function totpCode(secretBase32: string, at: number = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secretBase32.replace(/=+$/, "").toUpperCase()) {
    const v = alphabet.indexOf(ch);
    if (v >= 0) bits += v.toString(2).padStart(5, "0");
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  return ((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

/**
 * Meal photo is behind the strict `meal_photo` feature flag, off by default (migration 102). The flag is global, so a
 * spec that needs the feature switches it on for as long as it runs and puts back what was there; only
 * e2e/coach.spec.ts does (one file, so two tests never hold the flag at once in the same run).
 */
export async function mealPhotoFlag(): Promise<boolean> {
  const rows = await serviceRest<{ enabled: boolean }[]>("feature_flags?select=enabled&key=eq.meal_photo");
  return rows[0]?.enabled === true;
}

export async function setMealPhotoFlag(enabled: boolean): Promise<void> {
  await serviceRest("feature_flags?key=eq.meal_photo", { method: "PATCH", body: { enabled } });
}
