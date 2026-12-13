import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Searching the prayer journal never puts the search words in the page address. An address is kept in browser history
 * and in the hosting platform's request logs, and journal searches can name people, illnesses or sins. The search form
 * posts to a server action, which keeps the words in a short-lived cookie for this member and this page only, and sends
 * the member back to /faith/journal (with only the filter, if any, in the address). The page reads the words from that
 * cookie, never from ?q=.
 */

const cookieJar = new Map<string, string>();
const setCookie = vi.fn((name: string, value: string, _options?: Record<string, unknown>) => void cookieJar.set(name, value));
const deleteCookie = vi.fn((arg: string | { name: string }) => void cookieJar.delete(typeof arg === "string" ? arg : arg.name));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-proto": "https" }),
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
    set: setCookie,
    delete: deleteCookie,
  }),
}));
const redirect = vi.fn((to: string) => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { to });
});
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to), useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));

const ors: string[] = [];
function query() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "not", "in", "order", "limit"]) q[m] = () => q;
  q.or = (s: string) => {
    ors.push(s);
    return q;
  };
  q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: "e1", entry_date: "2026-12-01", kind: "daily", title: "Mum", body: "Pray for her", scripture_ref: null, answered_on: null, answered_note: null, share_with_coach: false, archived_at: null }], error: null, count: 1 }).then(resolve);
  return q;
}
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ from: () => query() }) }));
vi.mock("@/server/auth", () => ({
  requireOnboardedUser: async () => ({ user: { id: "u1" }, profile: { ai_data_consent_at: null, journal_ai_consent_at: null } }),
  requireUser: async () => ({ id: "u1" }),
  getProfile: async () => null,
}));
vi.mock("@/server/ai-release", () => ({ memberAiAvailability: async () => ({ coach: false, biblical: false }) }));
vi.mock("@/components/faith/journal-entry-card", () => ({
  JournalEntryCard: ({ entry }: { entry: { title: string } }) => <div>{entry.title}</div>,
  formatJournalDate: (d: string) => d,
}));

const { default: JournalPage } = await import("@/app/(app)/faith/journal/page");
const actions = await import("@/server/actions/faith");
const { JOURNAL_SEARCH_COOKIE } = await import("@/lib/domain/journal");

async function renderPage(sp: { q?: string; filter?: string } = {}) {
  render(await JournalPage({ searchParams: Promise.resolve(sp) }));
}

beforeEach(() => {
  cookieJar.clear();
  ors.length = 0;
  setCookie.mockClear();
  deleteCookie.mockClear();
  redirect.mockClear();
});
afterEach(() => cleanup());

describe("prayer journal search keeps the words out of the address", () => {
  it("the search form does not submit to a /faith/journal address (no GET with ?q=)", async () => {
    await renderPage();
    const form = screen.getByRole("search");
    // A function (server) action, not an address a browser would GET with the words appended.
    expect(form.getAttribute("action") ?? "").not.toMatch(/^(\/|https?:)/);
    // Still a labelled search box.
    expect(screen.getByLabelText("Search your journal")).toHaveAttribute("name", "q");
  });

  it("?q= in the address is ignored: no search runs and the box is empty", async () => {
    await renderPage({ q: "cancer mum" });
    expect(ors).toEqual([]);
    expect(screen.getByLabelText("Search your journal")).toHaveValue("");
  });

  it("the search action keeps the words in a short-lived, page-scoped, http-only cookie and redirects without them", async () => {
    const fd = new FormData();
    fd.set("q", "cancer mum");
    fd.set("filter", "request");
    await expect(actions.searchJournalAction(fd)).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/faith/journal?filter=request");
    expect(String(redirect.mock.calls[0]![0])).not.toMatch(/cancer|mum|q=/);
    const [name, , options] = setCookie.mock.calls[0]!;
    expect(name).toBe(JOURNAL_SEARCH_COOKIE);
    expect(options).toMatchObject({ httpOnly: true, path: "/faith/journal", sameSite: "lax", secure: true });
    expect(Number(options!.maxAge)).toBeGreaterThan(0);
    expect(Number(options!.maxAge)).toBeLessThanOrEqual(15 * 60);
  });

  it("the page searches with the cookie's words, shows them, and filter links never carry them", async () => {
    const fd = new FormData();
    fd.set("q", "cancer mum");
    await actions.searchJournalAction(fd).catch(() => {});
    expect(redirect).toHaveBeenCalledWith("/faith/journal");
    await renderPage();
    expect(ors).toHaveLength(1);
    expect(ors[0]).toContain("cancer mum");
    expect(screen.getByLabelText("Search your journal")).toHaveValue("cancer mum");
    // A way to clear the search that is not an address either.
    expect(screen.getByRole("button", { name: "Clear search" }).closest("form")!.getAttribute("action") ?? "").not.toMatch(/^(\/|https?:)/);
    for (const link of screen.getByRole("navigation", { name: "Filter entries" }).querySelectorAll("a")) expect(link.getAttribute("href")).not.toMatch(/q=|cancer/);
  });

  it("after Clear search the box is empty again, even after the member typed in it", async () => {
    // The form actions redirect back to this page, which re-renders in place. The box is uncontrolled, so without a
    // fresh box per search the words the member typed stayed in it after Clear search while every entry was listed.
    const view = render(await JournalPage({ searchParams: Promise.resolve({}) }));
    fireEvent.change(screen.getByLabelText("Search your journal"), { target: { value: "fever" } });
    const fd = new FormData();
    fd.set("q", "fever");
    await actions.searchJournalAction(fd).catch(() => {});
    view.rerender(await JournalPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByLabelText("Search your journal")).toHaveValue("fever");
    expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
    await actions.searchJournalAction(new FormData()).catch(() => {});
    view.rerender(await JournalPage({ searchParams: Promise.resolve({}) }));
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Search your journal")).toHaveValue("");
  });

  it("an empty search clears the cookie; another member's cookie is never used", async () => {
    const fd = new FormData();
    fd.set("q", "  ");
    await actions.searchJournalAction(fd).catch(() => {});
    expect(deleteCookie).toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
    cookieJar.set(JOURNAL_SEARCH_COOKIE, JSON.stringify({ u: "someone-else", q: "their words" }));
    await renderPage();
    expect(ors).toEqual([]);
    expect(screen.getByLabelText("Search your journal")).toHaveValue("");
  });
});
