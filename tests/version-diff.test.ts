import { describe, it, expect } from "vitest";
import { diffVersions, diffWords } from "../src/lib/version-diff";
import type { Output } from "../src/lib/model";

const sid1 = "11111111-1111-4111-8111-111111111111";
const tid1 = "22222222-2222-4222-8222-222222222222";
const tid2 = "33333333-3333-4333-8333-333333333333";

function baseOutput(): Output {
  return {
    brief: {
      overview: "Build a five page marketing website.",
      scope: [{ text: "Design five core pages", segmentIds: [sid1] }],
      deliverables: [{ text: "Figma wireframes", segmentIds: [sid1] }],
      requirements: [{ text: "WCAG AA contrast", segmentIds: [sid1] }],
      customSections: [
        {
          key: "technical_stack",
          label: "Technical stack",
          items: [{ text: "Next.js on Vercel", segmentIds: [sid1] }],
        },
      ],
      openQuestions: ["Who provides final copy?"],
    },
    decisions: [{ text: "Launch target is Q2", segmentIds: [sid1] }],
    tasks: [
      {
        id: tid1,
        text: "Share brand guidelines",
        segmentIds: [sid1],
        owner: "Maya",
        deadline: "2026-12-10",
        completed: false,
      },
    ],
    followUp: "Thanks for joining today.",
  };
}

describe("version diffing", () => {
  it("reports zero changes for identical versions", () => {
    const diff = diffVersions(baseOutput(), baseOutput());
    expect(diff.summary).toEqual({ added: 0, removed: 0, modified: 0, totalChanges: 0 });
    expect(diff.overviewChanged).toBe(false);
    expect(diff.followUpChanged).toBe(false);
  });

  it("highlights word-level additions and removals", () => {
    const spans = diffWords("Build five pages quickly", "Build seven pages reliably");
    expect(spans).toEqual([
      { type: "same", text: "Build" },
      { type: "removed", text: "five" },
      { type: "added", text: "seven" },
      { type: "same", text: "pages" },
      { type: "removed", text: "quickly" },
      { type: "added", text: "reliably" },
    ]);
  });

  it("tracks added/removed brief items, custom sections, decisions, and modified tasks", () => {
    const older = baseOutput();
    const newer = baseOutput();
    newer.brief.overview = "Build a seven page marketing website.";
    newer.brief.scope = [
      { text: "Design seven core pages", segmentIds: [sid1] },
      { text: "Add blog index", segmentIds: [sid1] },
    ];
    newer.brief.customSections = [
      {
        key: "technical_stack",
        label: "Technical stack",
        items: [
          { text: "Next.js on Vercel", segmentIds: [sid1] },
          { text: "Sanity CMS", segmentIds: [sid1] },
        ],
      },
    ];
    newer.tasks = [
      {
        id: tid1,
        text: "Share brand guidelines",
        segmentIds: [sid1],
        owner: "Alex",
        deadline: "2026-12-12",
        completed: true,
      },
      {
        id: tid2,
        text: "Send CMS credentials",
        segmentIds: [sid1],
        owner: null,
        deadline: null,
        completed: false,
      },
    ];
    newer.followUp = "Thanks for joining today. Please review.";

    const diff = diffVersions(older, newer);
    expect(diff.overviewChanged).toBe(true);
    expect(diff.followUpChanged).toBe(true);
    const scopeDiff = diff.sections.find((s) => s.key === "scope")!;
    expect(scopeDiff.items.filter((i) => i.status === "added")).toHaveLength(2);
    expect(scopeDiff.items.filter((i) => i.status === "removed")).toHaveLength(1);
    const customDiff = diff.sections.find((s) => s.key === "custom:technical_stack")!;
    expect(customDiff.items.some((i) => i.status === "added" && i.text === "Sanity CMS")).toBe(true);
    expect(diff.tasks[0]).toMatchObject({ status: "modified" });
    expect(diff.tasks[0].changes).toEqual([
      "Owner: Maya -> Alex",
      "Deadline: 2026-12-10 -> 2026-12-12",
      "Marked completed",
    ]);
    expect(diff.tasks[1]).toMatchObject({ status: "added", text: "Send CMS credentials" });
    expect(diff.summary.totalChanges).toBeGreaterThan(5);
  });

  it("does not double-match a task when text fallback precedes an ID match", () => {
    const older = baseOutput();
    const newer = baseOutput();
    newer.tasks = [
      {
        id: tid2,
        text: "Share brand guidelines",
        segmentIds: [sid1],
        owner: "Maya",
        deadline: "2026-12-10",
        completed: false,
      },
      {
        id: tid1,
        text: "Share brand guidelines",
        segmentIds: [sid1],
        owner: "Maya",
        deadline: "2026-12-10",
        completed: false,
      },
    ];
    const diff = diffVersions(older, newer);
    expect(diff.tasks.filter((t) => t.status === "unchanged")).toHaveLength(1);
    expect(diff.tasks.filter((t) => t.status === "added")).toHaveLength(1);
  });
});
