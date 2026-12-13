import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import PrivacyPage from "@/app/legal/privacy/page";

/**
 * The in-app privacy page and the privacy-policy draft are drafts for counsel, but the facts in them must match the
 * code: faith is part of every account (migration 103), the database refuses recovery check-ins without wellness
 * consent (migration 089), the approved map background is OpenFreeMap (src/lib/domain/map-style.ts), sex is Male or
 * Female for new answers, and workout events are a first-party record that the iOS privacy manifest declares.
 */
const root = process.cwd();
const draft = readFileSync(join(root, "docs/legal/PRIVACY_POLICY_DRAFT.md"), "utf8");
const inventory = readFileSync(join(root, "docs/LEGAL_REQUIREMENTS.md"), "utf8");

function pageText(): string {
  const { container } = render(<PrivacyPage />);
  return (container.textContent ?? "").replace(/\s+/g, " ");
}

describe("in-app privacy page matches the code", () => {
  it("states sex as male or female and does not offer 'not specified' for new answers", () => {
    const text = pageText();
    expect(text).toMatch(/sex \(male or female/i);
    expect(text).not.toMatch(/male, female or not specified/i);
  });

  it("describes the first-party workout events instead of saying there is no analytics", () => {
    const text = pageText();
    expect(text).not.toMatch(/do not use advertising or analytics trackers/i);
    expect(text).toMatch(/no third-party analytics/i);
    expect(text).toMatch(/workout started, first set completed, completed or abandoned/i);
  });

  it("names Biblical AI, staff copies of reported answers, coaching memory and weekly reports", () => {
    const text = pageText();
    expect(text).toMatch(/Biblical AI/);
    expect(text).toMatch(/report a Biblical AI answer/i);
    expect(text).toMatch(/coaching memor/i);
    expect(text).toMatch(/weekly progress report/i);
  });

  it("says faith content is part of every account and journal sharing needs the separate permission", () => {
    const text = pageText();
    expect(text).toMatch(/faith features are part of every account/i);
    expect(text).toMatch(/separate .*journal.* permission/i);
  });

  it("names OpenFreeMap and what it receives, and covers logs and retention", () => {
    const text = pageText();
    expect(text).toMatch(/OpenFreeMap/);
    expect(text).toMatch(/IP address/);
    expect(text).toMatch(/not sent your route/i);
    expect(text).toMatch(/error logs/i);
    expect(text).toMatch(/How long we keep/i);
    expect(text).toMatch(/draft/i);
  });
});

describe("privacy-policy draft matches the code", () => {
  it("does not describe faith features as something the member turns on or off", () => {
    expect(draft).not.toMatch(/whether you turn on faith features/i);
    expect(draft).not.toMatch(/You choose to turn on faith features/i);
    expect(draft).not.toMatch(/Turning on faith features is an affirmative act/i);
    expect(draft).not.toMatch(/only while faith features and the separate journal permission are both on/i);
    expect(draft).toMatch(/part of every account/i);
  });

  it("says the database enforces wellness consent for recovery check-ins", () => {
    expect(draft).not.toMatch(/the database itself does not check it/i);
    expect(draft).toMatch(/recovery_checkins_need_consent/);
  });

  it("names the approved map provider and the setting that switches it on", () => {
    expect(draft).toMatch(/OpenFreeMap/);
    expect(draft).toMatch(/NEXT_PUBLIC_MAP_STYLE_URL/);
    expect(inventory).toMatch(/OpenFreeMap/);
    expect(inventory).not.toMatch(/is not passed to any other provider/);
  });

  it("records the store declarations and the export of records held about the member", () => {
    expect(draft).toMatch(/SensitiveInfo/);
    expect(draft).toMatch(/CrashData/);
    expect(draft).toMatch(/records_about_you/);
  });
});
