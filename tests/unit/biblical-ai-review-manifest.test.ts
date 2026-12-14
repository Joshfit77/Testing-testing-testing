import { readFileSync } from "node:fs";
import { THEOLOGICAL_FRAMEWORK, frameworkText } from "@/lib/biblical-ai/framework";
import { MANIFEST_PATH, REVIEW_ITEMS, type Manifest, type ReviewItem } from "@/lib/biblical-ai/review-manifest";
import { TOPIC_INDEX_STATUS } from "@/lib/biblical-ai/topic-index";
import { recordProblems, statusFor, type Approval } from "@/lib/review/approval";
import { sha256 } from "../../scripts/review/source-scan";
import { liveItems, manifestProblems, readManifest, sourceReader } from "../../scripts/review/theology-manifest";

/**
 * A theologian's approval is bound to the exact text approved. Every reviewed text (framework, system
 * prompt, study and planner instructions, topic index, teacher rules, suffering and crisis guidance, repair rules) has
 * its fingerprint recorded in docs/biblical-ai/REVIEW-MANIFEST.json; a change to any of them fails here until the new
 * fingerprint is recorded, and an approved item then needs review again (scripts/review/theology-packet.ts refresh).
 */
const live = liveItems();
const manifest = readManifest();

describe("Biblical AI theological review manifest", () => {
  it("records every reviewed text with its current fingerprint and a status that follows from its approval", () => {
    expect(manifestProblems(manifest, live)).toEqual([]);
  });

  it("covers the framework, the prompts, the planner, the topic index, the teacher rules, the care texts and the repair rules", () => {
    expect(REVIEW_ITEMS.map((i) => i.id).sort()).toEqual(
      ["care-and-crisis", "framework", "planner-instructions", "repair-rules", "study-guidance", "suffering-guidance", "system-prompt", "teacher-rules", "topic-index"].sort(),
    );
    const text = (id: string) => live.find((l) => l.item.id === id)!.text;
    expect(text("framework")).toBe(frameworkText());
    expect(text("system-prompt")).toContain(frameworkText());
    expect(text("teacher-rules")).toMatch(/Bonhoeffer/);
    expect(text("repair-rules")).toMatch(/Other wording replaced with the BSB's words/);
    expect(text("repair-rules")).toMatch(/Quotation marks taken off words not offered as Scripture/);
  });

  it("detects a one-character change to the framework (the drift guard)", () => {
    const edited = structuredClone(THEOLOGICAL_FRAMEWORK);
    edited[0]!.points[0] = `${edited[0]!.points[0]}.`;
    const changed: ReviewItem = {
      ...REVIEW_ITEMS.find((i) => i.id === "framework")!,
      text: () => edited.map((s) => `${s.title.toUpperCase()}\n${s.points.map((p) => `- ${p}`).join("\n")}`).join("\n\n"),
    };
    const [edit] = liveItems([changed], sourceReader);
    const recorded = manifest.items.find((r) => r.id === "framework")!;
    expect(edit!.fingerprint).not.toBe(recorded.fingerprint);
    expect(manifestProblems({ ...manifest, items: manifest.items }, live.map((l) => (l.item.id === "framework" ? edit! : l)))).toEqual([
      expect.stringMatching(/^framework: the reviewed text or rule changed/),
    ]);
  });

  it("turns an approval of earlier wording into 'needs-re-review', and refuses a record that still says approved", () => {
    const current = live.find((l) => l.item.id === "framework")!.fingerprint;
    const approval: Approval = { date: "2027-01-15", reviewerRole: "ordained pastor, MDiv", record: "docs/biblical-ai/PRODUCT_DECISIONS.md, G-13 review", fingerprint: current };
    expect(statusFor(current, approval)).toBe("approved");
    expect(recordProblems("framework", { fingerprint: current, status: "approved", approval }, current)).toEqual([]);

    const afterEdit = sha256(`${frameworkText()}.`);
    expect(statusFor(afterEdit, approval)).toBe("needs-re-review");
    // The edit is made and the fingerprint updated, but the record still claims approval: refused.
    expect(recordProblems("framework", { fingerprint: afterEdit, status: "approved", approval }, afterEdit)).toEqual([
      'framework: status is "approved" but its approval makes it "needs-re-review".',
    ]);
    // The edit is made and the old fingerprint left in place: refused, and told to re-review.
    expect(recordProblems("framework", { fingerprint: current, status: "approved", approval }, afterEdit)[0]).toMatch(/needs-re-review/);
    // Recorded honestly: accepted, and the item reads as needing review again.
    expect(recordProblems("framework", { fingerprint: afterEdit, status: "needs-re-review", approval }, afterEdit)).toEqual([]);
  });

  it("refuses an approval that names the reviewer or holds contact details (the repository is public)", () => {
    const fp = live[0]!.fingerprint;
    const named: Approval = { date: "2027-01-15", reviewerRole: "Dr. Smith, theologian", record: "signed review", fingerprint: fp };
    expect(recordProblems("x", { fingerprint: fp, status: "approved", approval: named }, fp).join(" ")).toMatch(/must not name the reviewer/);
    const email: Approval = { date: "2027-01-15", reviewerRole: "theologian", record: "emailed from someone@example.org", fingerprint: fp };
    expect(recordProblems("x", { fingerprint: fp, status: "approved", approval: email }, fp).join(" ")).toMatch(/must not name the reviewer/);
  });

  it("has no approval recorded yet: nothing has been reviewed by a qualified theologian", () => {
    // When a real approval is recorded, change this test in the same commit, citing the signed review.
    const m = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as Manifest;
    expect(m.items.every((r) => r.status === "pending-review" && r.approval === null)).toBe(true);
    expect(TOPIC_INDEX_STATUS.approvedBy).toBeNull();
  });
});
