// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * One Bible AI pipeline (E-13b: the older Bible study helper at /faith/ask was retired and consolidated into Narrow Gate
 * Biblical AI). This file enumerates every place in the app's source that can reach an AI provider with a Bible
 * question or study, and pins it:
 *
 * 1. The member-reachable surface: every API route and every server action ("use server" module) is read, and exactly
 *    two of them can produce a Bible answer: POST /api/biblical-ai/ask (askBiblicalAi) and the study action
 *    (generateStudyPlan). A new one fails here until it is added deliberately, with its protections.
 * 2. Both go through the one pipeline: crisis protections first (the fixed guidance, earlier turns, the help line), then
 *    the authorization gates (the Biblical AI flag or the founder's approved test, the AI kill switch and consent, the
 *    plan, the live-AI rule), the spending controls (withAiRequest: allowance, money budgets, holds, the per-request
 *    ceiling; the shared Bible question counter), and Scripture verification of what the model wrote (validateAnswer;
 *    a study's every field through the same prose checks). Their behaviour is tested where each is defined; this pins
 *    that no entry point goes around them.
 * 3. The old answer path is gone: its modules don't exist, nothing writes new helper messages, its one remaining action
 *    only deletes the member's own history, and every old way in (/faith/ask, with or without a question or passage)
 *    lands in Biblical AI.
 */
const ROOT = process.cwd();
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));
const SOURCE = walk("src");

/** The body of a top-level function in `source`, by name (from its declaration to its closing brace). */
function body(source: string, name: string): string {
  const start = source.search(new RegExp(`(?:^|\\n)(?:export )?(?:async )?function ${name}\\b`));
  expect(start, `function ${name}`).toBeGreaterThanOrEqual(0);
  const open = source.indexOf("{\n", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unterminated ${name}`);
}

/** What a file imports from a module, by name. */
function importsFrom(source: string, mod: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*["']${mod.replace(/[/@-]/g, "\\$&")}["']`, "g"))) {
    out.push(...m[1]!.split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!).filter(Boolean));
  }
  return out;
}

/** The service functions that send a Bible question or study to the provider. */
const ANSWERING = ["askBiblicalAi", "generateStudyPlan"];
const SERVICE = "src/server/services/biblical-ai.ts";

describe("the member-reachable surface: exactly two entry points can produce a Bible answer", () => {
  const routes = SOURCE.filter((f) => f.startsWith("src/app/") && /[/\\]route\.tsx?$/.test(f));
  const actions = SOURCE.filter((f) => /^\s*["']use server["']/.test(read(f)));

  it("finds the routes and actions to check", () => {
    expect(routes.length).toBeGreaterThan(10);
    expect(actions.length).toBeGreaterThan(10);
    expect(routes).toContain("src/app/api/biblical-ai/ask/route.ts");
    expect(actions).toContain("src/server/actions/biblical-ai.ts");
  });

  it("only POST /api/biblical-ai/ask and the study action reach the answering functions", () => {
    const reaching: Record<string, string[]> = {};
    for (const f of [...routes, ...actions]) {
      const names = importsFrom(read(f), "@/server/services/biblical-ai").filter((n) => ANSWERING.includes(n));
      if (names.length) reaching[f] = names;
    }
    expect(reaching).toEqual({
      "src/app/api/biblical-ai/ask/route.ts": ["askBiblicalAi"],
      "src/server/actions/biblical-ai.ts": ["generateStudyPlan"],
    });
  });

  it("no page, route or action calls the provider for Bible content any other way", () => {
    // The Bible request kind and the Bible question counter appear only where the pipeline defines or meters them.
    const bibleKind = SOURCE.filter((f) => /"bible_study"|reserve_bible_ai_usage/.test(read(f)));
    expect(bibleKind.sort()).toEqual(["src/lib/ai/founder-test.ts", "src/lib/domain/ai-economics.ts", "src/server/services/ai-coach.ts", SERVICE].sort());
    // Biblical AI's instructions are sent only by the pipeline (and built in its prompt module). The theology
    // review manifest reads the same text only to fingerprint what reviewers approve, and can't send anything.
    const MANIFEST = "src/lib/biblical-ai/review-manifest.ts";
    const prompts = SOURCE.filter((f) => /\b(BIBLICAL_AI_SYSTEM|STUDY_PLAN_SYSTEM)\b/.test(read(f)));
    expect(prompts.sort()).toEqual(["src/lib/biblical-ai/prompt.ts", MANIFEST, SERVICE].sort());
    expect(read(MANIFEST)).not.toMatch(/withAiRequest|@anthropic-ai\/sdk|messages\.create|reserve_bible_ai_usage|reserve_ai_usage/);
    // From the server it takes only the passage planner's instruction text, never anything that sends a request.
    const serverImports = [...read(MANIFEST).matchAll(/import\s*\{([^}]*)\}\s*from\s*"@\/server\/([^"]+)"/g)].map((m) => `${m[2] ?? ""}: ${(m[1] ?? "").split(",").map((n) => n.trim()).filter(Boolean).sort().join(", ")}`);
    expect(serverImports).toEqual(["services/biblical-ai-passage-planner: PLANNER_VARIANTS, plannerSystem"]);
    expect(read(MANIFEST)).not.toMatch(/from\s*"@\/server\/(?!services\/biblical-ai-passage-planner")/);
    // Neither entry point builds its own request or reserves anything itself.
    for (const f of ["src/app/api/biblical-ai/ask/route.ts", "src/server/actions/biblical-ai.ts"]) {
      const s = read(f);
      expect(s, f).not.toMatch(/withAiRequest|@anthropic-ai\/sdk|messages\.create|reserve_bible_ai_usage|reserve_ai_usage/);
    }
  });

  it("each entry point checks who is asking, then hands the whole question to the pipeline", () => {
    const route = body(read("src/app/api/biblical-ai/ask/route.ts"), "POST");
    expect(route).toMatch(/authenticateRequest\(request\)/);
    // An auth outage still answers a crisis with the fixed guidance (failureBeforeAsking), and asks nothing.
    expect(route).toMatch(/failureBeforeAsking\(/);
    expect(route).toMatch(/askBiblicalAi\(input\)/);
    const action = body(read("src/server/actions/biblical-ai.ts"), "generateStudyAction");
    expect(action).toMatch(/requireUser\(\)/);
    expect(action).toMatch(/generateStudyPlan\(\{ userId: user\.id, plan: await getUserPlan\(user\.id\)/);
  });
});

describe("both entry points go through the same protections", () => {
  const service = read(SERVICE);

  it("a question: crisis protections first, then the gates, spending controls and Scripture verification", () => {
    const ask = body(service, "askBiblicalAi");
    // Crisis protections: the rules over the question, a shared entry and the earlier turns, read before any gate; the
    // fixed guidance (or the possible-crisis help line) on every failure.
    for (const call of ["isCrisisMessage(", "readConversation(", "crisisInExchange(", "safetyTextFor(", "answerQuestion(", "withCrisisGuidance(", "possibleCrisisHelpLine("]) expect(ask, call).toContain(call);
    const answer = body(service, "answerQuestion");
    for (const call of ["preflight(", "burstRefusal(", "withAiRequest(", "reserveQuestion(", "planAndCheckBeforeAnswer(", "validateAnswer(", "crisisInExchange("]) expect(answer, call).toContain(call);
    // The gates come before anything is claimed, retrieved or reserved.
    expect(answer.indexOf("preflight(")).toBeLessThan(answer.indexOf("claimRequest("));
    expect(answer.indexOf("claimRequest(")).toBeLessThan(answer.indexOf("withAiRequest("));
  });

  it("a study: the same crisis reading, gates, spending controls, and checks of every field of the plan", () => {
    const study = body(service, "generateStudyPlan");
    for (const call of ["studyRequestCare(", "createStudyPlan("]) expect(study, call).toContain(call);
    const create = body(service, "createStudyPlan");
    for (const call of ["preflight(", "withAiRequest(", "reserveQuestion(", "runSafetyModelCheck(", "validatePlan(", "checkPlanProse("]) expect(create, call).toContain(call);
    expect(body(service, "checkPlanProse")).toContain("checkText(");
  });

  it("the gates: the flag or the founder's approved test, the kill switch and consent, the plan, and the live-AI rule", () => {
    const pre = body(service, "preflight");
    for (const call of ["founderRoute(", "biblicalAiEnabled(", "bibleAiBlocked(", "biblicalAiLimits(", "liveAiAllowed("]) expect(pre, call).toContain(call);
    // The kill switch and consent come from the gate moved out of the retired helper, unchanged.
    expect(service).toMatch(/import \{ bibleAiBlocked \} from "@\/server\/services\/biblical-ai-gate";/);
  });
});

describe("the retired older Bible helper has no answer path left", () => {
  it("its answering modules are gone, and nothing in the app refers to them", () => {
    for (const f of ["src/server/services/bible-ai.ts", "src/lib/bible/ai.ts", "src/server/actions/bible-ai.ts", "src/components/faith/bible-ask.tsx"]) expect(existsSync(path.join(ROOT, f)), f).toBe(false);
    const refs = SOURCE.filter((f) => /@\/server\/services\/bible-ai["']|@\/lib\/bible\/ai["']|@\/server\/actions\/bible-ai["']|\baskBible(Action)?\b|\banswerBible\b|\bBIBLE_AI_SYSTEM\b|\bbuildBibleAiMessage\b|\bBibleAsk\b/.test(read(f)));
    expect(refs).toEqual([]);
  });

  it("nothing writes new helper messages; its history is only read (by its owner) and deleted (by its owner, retention or account deletion)", () => {
    const writers = SOURCE.filter((f) => /from\(\s*["']bible_ai_messages["']\s*\)\s*\.(insert|upsert|update)\(/.test(read(f)));
    expect(writers).toEqual([]);
  });

  it("the history action module has one action, which only deletes the member's own rows", async () => {
    vi.resetModules();
    const deleted: { table: string; filters: [string, unknown][] }[] = [];
    vi.doMock("@/server/auth", () => ({ requireUser: async () => ({ id: "member-1" }) }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServerSupabase: async () => ({
        from: (table: string) => ({
          delete: () => {
            const entry = { table, filters: [] as [string, unknown][] };
            deleted.push(entry);
            const q = { eq: (c: string, v: unknown) => (entry.filters.push([c, v]), q) };
            return q;
          },
        }),
      }),
    }));
    const mod = await import("@/server/actions/bible-helper-history");
    expect(Object.keys(mod)).toEqual(["clearBibleAiHistoryAction"]);
    await mod.clearBibleAiHistoryAction();
    expect(deleted).toEqual([{ table: "bible_ai_messages", filters: [["user_id", "member-1"]] }]);
    vi.doUnmock("@/server/auth");
    vi.doUnmock("@/lib/supabase/server");
  });

  it("no screen offers /faith/ask as a way to ask: only the Faith hub links it, as the member's history", () => {
    const linking = SOURCE.filter((f) => /["'`]\/faith\/ask\b/.test(read(f)));
    expect(linking).toEqual(["src/app/(app)/faith/page.tsx"]);
    expect(read("src/app/(app)/faith/page.tsx")).toMatch(/\{ href: "\/faith\/ask", label: "Bible helper history"/);
  });
});

describe("every old way in to the helper lands in Biblical AI, with its question or passage", () => {
  const state = { pagesOpen: true, rows: [] as Record<string, unknown>[] };
  beforeEach(() => {
    vi.resetModules();
    Object.assign(state, { pagesOpen: true, rows: [] });
    vi.doMock("next/navigation", () => ({
      redirect: (to: string) => {
        throw new Error(`NEXT_REDIRECT:${to}`);
      },
      useRouter: () => ({ refresh: () => {} }),
    }));
    vi.doMock("@/server/auth", () => ({ requireOnboardedUser: async () => ({ user: { id: "member-1" }, profile: { timezone: "UTC" } }), requireUser: async () => ({ id: "member-1" }) }));
    vi.doMock("@/server/biblical-ai-access", () => ({ biblicalAiPagesOpen: async () => state.pagesOpen }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServerSupabase: async () => ({
        from: () => {
          const q: Record<string, unknown> = {};
          for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
          q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: state.rows, error: null }).then(resolve);
          return q;
        },
      }),
    }));
  });
  const page = async (sp: Record<string, string | string[]>) => {
    const { default: AskPage } = await import("@/app/(app)/faith/ask/page");
    return AskPage({ searchParams: Promise.resolve(sp) });
  };
  const HISTORY = [{ thread_id: "t1", role: "user", content: "What does John 3:16 mean?", citations: [], created_at: "2026-11-20T10:00:00Z" }];

  it("the bare address, the Faith tile and old notifications (no history to show): straight on to Biblical AI", async () => {
    await expect(page({})).rejects.toThrow("NEXT_REDIRECT:/faith/biblical-ai");
  });

  it("a deep link with a question or a passage carries it on, even for a member with history", async () => {
    state.rows = HISTORY;
    await expect(page({ q: "What does Romans 8:28 mean?" })).rejects.toThrow(`NEXT_REDIRECT:/faith/biblical-ai?q=${encodeURIComponent("What does Romans 8:28 mean?").replace(/%20/g, "+")}`);
    await expect(page({ passage: "John 3:16" })).rejects.toThrow("NEXT_REDIRECT:/faith/biblical-ai?passage=John+3%3A16");
    await expect(page({ passage: "jn 3:16", q: "Explain this" })).rejects.toThrow("NEXT_REDIRECT:/faith/biblical-ai?passage=John+3%3A16&q=Explain+this");
    // Something that isn't a passage is not carried; a long question is cut to Biblical AI's own limit.
    await expect(page({ passage: "Hezekiah 4:2" })).resolves.toBeTruthy();
    const long = "a".repeat(900);
    await expect(page({ q: long })).rejects.toThrow(`NEXT_REDIRECT:/faith/biblical-ai?q=${"a".repeat(600)}`);
  });

  it("a member with history and no question: their history, read-only, with a way on to Biblical AI", async () => {
    state.rows = HISTORY;
    const html = renderToStaticMarkup(await page({}));
    expect(html).toContain('data-testid="bible-helper-history"');
    expect(html).toContain("What does John 3:16 mean?");
    expect(html).toContain('href="/faith/biblical-ai"');
    // Read-only: no question box, no form; the one button left deletes the member's own history.
    expect(html).not.toMatch(/<textarea|<form|<input/);
    expect(html).toContain("Delete history");
  });

  it("while Biblical AI's pages are closed nothing redirects to them (no dead link): the page says so instead", async () => {
    state.pagesOpen = false;
    for (const sp of [{}, { q: "What does Romans 8:28 mean?" }, { passage: "John 3:16" }] as Record<string, string>[]) {
      const html = renderToStaticMarkup(await page(sp));
      expect(html).toContain('data-testid="bible-helper-unavailable"');
      expect(html).not.toContain("/faith/biblical-ai");
      expect(html).not.toMatch(/<textarea|<form/);
    }
  });
});
