import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AiUnavailable } from "@/components/common/ai-unavailable";
import { CrisisHelpLink, CRISIS_HELP_PATH } from "@/components/common/crisis-help-link";
import { CRISIS_RESOURCES, NOT_AN_EMERGENCY_SERVICE } from "@/lib/safety/crisis-resources";
import { MEDICAL_EMERGENCY_TEXT, SAFETY_TEXT } from "@/lib/biblical-ai/answer";
import { PROTECTED_PREFIXES } from "@/lib/supabase/middleware";
import CrisisHelpPage from "@/app/help/crisis/page";

/**
 * A way to emergency and crisis numbers that never depends on an assistant noticing a crisis: a "Need help now?" link on
 * every assistant screen and in the shared AI-unavailable state, and the static page it opens. The page uses no AI, no
 * database and no sign-in, so it works while both assistants are off, during an outage and for someone signed out.
 */
afterEach(() => cleanup());

/** The only numbers the page may name: the ones the Biblical AI's fixed texts already name, plus Ireland and Canada. */
const ALLOWED = new Set(["911", "988", "999", "116 123", "112", "000", "13 11 14"]);
const NUMBER = /\b116 123\b|\b13 11 14\b|\b\d{3}\b/g;

describe("the Need help now? link", () => {
  it("is a focusable link to the crisis page, named for what it opens, with a 44px target", () => {
    render(<CrisisHelpLink />);
    const link = screen.getByRole("link", { name: /^Need help now\?/ });
    expect(link).toHaveAttribute("href", CRISIS_HELP_PATH);
    expect(CRISIS_HELP_PATH).toBe("/help/crisis");
    expect(link).toHaveAccessibleName("Need help now? Emergency and crisis numbers");
    expect(link.className).toMatch(/\bmin-h-11\b/);
    link.focus();
    expect(link).toHaveFocus();
  });

  it("is in the shared AI-unavailable state, so it shows while an assistant is off", () => {
    render(<AiUnavailable assistant="coach" />);
    const state = screen.getByTestId("ai-unavailable");
    expect(within(state).getByRole("link", { name: /^Need help now\?/ })).toHaveAttribute("href", "/help/crisis");
  });

  it("can be left out of the unavailable state where the screen already shows it", () => {
    render(<AiUnavailable assistant="biblical" helpLink={false} />);
    expect(screen.queryByRole("link", { name: /Need help now/ })).not.toBeInTheDocument();
  });
});

describe("the crisis page", () => {
  it("has a heading, every listed place with its numbers, and says the app is not an emergency service", () => {
    const { container } = render(<CrisisHelpPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Need help now?" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    const text = container.textContent ?? "";
    for (const place of ["United States", "United Kingdom", "Ireland", "Australia", "Canada", "European Union"]) {
      expect(screen.getByRole("heading", { level: 3, name: place })).toBeInTheDocument();
    }
    expect(text).toContain(NOT_AN_EMERGENCY_SERVICE);
    expect(NOT_AN_EMERGENCY_SERVICE).toMatch(/not an emergency service/);
    // findahelpline.com is named as plain text, not a link.
    expect(text).toContain("findahelpline.com");
    expect(container.querySelector('a[href*="findahelpline"]')).toBeNull();
  });

  it("names exactly the agreed numbers, each a tap-to-call link with a 44px target", () => {
    const { container } = render(<CrisisHelpPage />);
    // Text node by text node: textContent runs neighbouring blocks together ("911" then "988 ..." reads "911988").
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const words: string[] = [];
    while (walker.nextNode()) words.push(walker.currentNode.textContent ?? "");
    const named = new Set(words.join(" ").match(NUMBER) ?? []);
    expect([...named].sort()).toEqual([...ALLOWED].sort());
    const calls = [...container.querySelectorAll<HTMLAnchorElement>('a[href^="tel:"]')];
    expect(calls.length).toBeGreaterThanOrEqual(ALLOWED.size);
    for (const a of calls) {
      expect(a.getAttribute("href")).toBe(`tel:${(a.textContent ?? "").replace(/\s/g, "")}`);
      expect(ALLOWED).toContain(a.textContent);
      expect(a.className).toMatch(/\bmin-h-11\b/);
    }
  });

  it("lists each place's numbers as agreed", () => {
    const by = Object.fromEntries(CRISIS_RESOURCES.map((r) => [r.place, r]));
    expect(by["United States"]).toMatchObject({ emergency: ["911"], crisis: { number: "988", text: true } });
    expect(by["United Kingdom"]).toMatchObject({ emergency: ["999"], crisis: { name: "Samaritans", number: "116 123" } });
    expect(by["Ireland"]).toMatchObject({ emergency: ["112", "999"], crisis: { name: "Samaritans", number: "116 123" } });
    expect(by["Australia"]).toMatchObject({ emergency: ["000"], crisis: { name: "Lifeline", number: "13 11 14" } });
    expect(by["Canada"]).toMatchObject({ emergency: ["911"], crisis: { number: "988", text: true } });
    expect(by["European Union"]).toMatchObject({ emergency: ["112"] });
    expect(by["European Union"]?.crisis).toBeUndefined();
  });

  it("uses the same numbers the Biblical AI's fixed texts already give, where they overlap", () => {
    for (const n of ["116 123", "13 11 14", "988", "911"]) expect(SAFETY_TEXT).toContain(n);
    for (const n of ["911", "999", "000", "112"]) expect(MEDICAL_EMERGENCY_TEXT).toContain(n);
    expect(SAFETY_TEXT).toContain("Samaritans on 116 123");
    expect(SAFETY_TEXT).toContain("Lifeline on 13 11 14");
  });

  it("is static: no AI, database or sign-in in the page, and it is open to anyone signed in or out", () => {
    const source = readFileSync("src/app/help/crisis/page.tsx", "utf8");
    expect(source).not.toMatch(/@\/server\/|supabase|@\/lib\/ai\b|anthropic|requireUser|requireOnboardedUser|"use client"/);
    expect(PROTECTED_PREFIXES.some((p) => CRISIS_HELP_PATH === p || CRISIS_HELP_PATH.startsWith(`${p}/`))).toBe(false);
  });
});
