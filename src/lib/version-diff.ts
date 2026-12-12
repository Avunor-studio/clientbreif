import type { Output, Task } from "./model";

export type WordSpan = {
  type: "same" | "added" | "removed";
  text: string;
};

export type ListDiffItem = {
  status: "added" | "removed" | "unchanged";
  text: string;
};

export type TaskDiffItem = {
  status: "added" | "removed" | "modified" | "unchanged";
  text: string;
  previousText?: string;
  changes: string[];
};

export type SectionDiff = {
  key: string;
  label: string;
  items: ListDiffItem[];
};

export type VersionDiff = {
  overview: WordSpan[];
  overviewChanged: boolean;
  sections: SectionDiff[];
  openQuestions: ListDiffItem[];
  decisions: ListDiffItem[];
  tasks: TaskDiffItem[];
  followUp: WordSpan[];
  followUpChanged: boolean;
  summary: {
    added: number;
    removed: number;
    modified: number;
    totalChanges: number;
  };
};

export function diffWords(before: string, after: string): WordSpan[] {
  if (before === after) return before ? [{ type: "same", text: before }] : [];
  const a = before.trim().split(/\s+/).filter(Boolean);
  const b = after.trim().split(/\s+/).filter(Boolean);
  if (!a.length && !b.length) return [];
  if (!a.length) return [{ type: "added", text: after }];
  if (!b.length) return [{ type: "removed", text: before }];

  // Guard quadratic DP size on very long prose blocks.
  if (a.length * b.length > 40000) {
    return [
      { type: "removed", text: before },
      { type: "added", text: after },
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] =
        a[i] === b[j]
          ? 1 + dp[i + 1][j + 1]
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const spans: WordSpan[] = [];
  const push = (type: WordSpan["type"], word: string) => {
    const prev = spans.at(-1);
    if (prev && prev.type === type) prev.text += ` ${word}`;
    else spans.push({ type, text: word });
  };

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push("removed", a[i]);
      i++;
    } else {
      push("added", b[j]);
      j++;
    }
  }
  while (i < m) {
    push("removed", a[i++]);
  }
  while (j < n) {
    push("added", b[j++]);
  }
  return spans;
}

function diffTextLists(before: string[], after: string[]): ListDiffItem[] {
  const beforeCounts = new Map<string, number>();
  for (const item of before) {
    const k = item.trim();
    beforeCounts.set(k, (beforeCounts.get(k) || 0) + 1);
  }
  const afterCounts = new Map<string, number>();
  for (const item of after) {
    const k = item.trim();
    afterCounts.set(k, (afterCounts.get(k) || 0) + 1);
  }

  const items: ListDiffItem[] = [];
  const matchedFromBefore = new Map<string, number>();
  for (const raw of after) {
    const k = raw.trim();
    const seen = matchedFromBefore.get(k) || 0;
    if (seen < (beforeCounts.get(k) || 0)) {
      items.push({ status: "unchanged", text: raw });
      matchedFromBefore.set(k, seen + 1);
    } else {
      items.push({ status: "added", text: raw });
    }
  }

  const matchedFromAfter = new Map<string, number>();
  for (const raw of before) {
    const k = raw.trim();
    const seen = matchedFromAfter.get(k) || 0;
    if (seen < (afterCounts.get(k) || 0)) {
      matchedFromAfter.set(k, seen + 1);
    } else {
      items.push({ status: "removed", text: raw });
    }
  }
  return items;
}

function diffTaskLists(before: Task[], after: Task[]): TaskDiffItem[] {
  const byId = new Map(before.map((t) => [t.id, t]));
  const usedBeforeIds = new Set<string>();
  const results: TaskDiffItem[] = [];

  for (const next of after) {
    const byIdMatch = byId.get(next.id);
    let prev = byIdMatch && !usedBeforeIds.has(byIdMatch.id) ? byIdMatch : undefined;
    if (!prev) {
      prev = before.find(
        (t) =>
          !usedBeforeIds.has(t.id) &&
          t.text.trim().toLowerCase() === next.text.trim().toLowerCase(),
      );
    }
    if (!prev) {
      results.push({ status: "added", text: next.text, changes: ["New task"] });
      continue;
    }
    usedBeforeIds.add(prev.id);
    const changes: string[] = [];
    if (prev.text.trim() !== next.text.trim()) changes.push("Description edited");
    if ((prev.owner || null) !== (next.owner || null)) {
      changes.push(`Owner: ${prev.owner || "Unassigned"} -> ${next.owner || "Unassigned"}`);
    }
    if ((prev.deadline || null) !== (next.deadline || null)) {
      changes.push(`Deadline: ${prev.deadline || "None"} -> ${next.deadline || "None"}`);
    }
    if (prev.completed !== next.completed) {
      changes.push(next.completed ? "Marked completed" : "Reopened");
    }
    results.push({
      status: changes.length ? "modified" : "unchanged",
      text: next.text,
      ...(prev.text.trim() !== next.text.trim() ? { previousText: prev.text } : {}),
      changes,
    });
  }

  for (const prev of before) {
    if (!usedBeforeIds.has(prev.id)) {
      results.push({ status: "removed", text: prev.text, changes: ["Removed task"] });
    }
  }
  return results;
}

export function diffVersions(older: Output, newer: Output): VersionDiff {
  const overview = diffWords(older.brief.overview, newer.brief.overview);
  const overviewChanged =
    older.brief.overview.trim() !== newer.brief.overview.trim();
  const followUp = diffWords(older.followUp, newer.followUp);
  const followUpChanged = older.followUp.trim() !== newer.followUp.trim();

  const sections: SectionDiff[] = (
    [
      ["scope", "Scope"],
      ["deliverables", "Deliverables"],
      ["requirements", "Requirements"],
    ] as const
  ).map(([key, label]) => ({
    key,
    label,
    items: diffTextLists(
      older.brief[key].map((x) => x.text),
      newer.brief[key].map((x) => x.text),
    ),
  }));

  const olderCustom = new Map(
    (older.brief.customSections || []).map((s) => [s.key, s]),
  );
  const newerCustom = new Map(
    (newer.brief.customSections || []).map((s) => [s.key, s]),
  );
  const customKeys = Array.from(
    new Set([...olderCustom.keys(), ...newerCustom.keys()]),
  );
  for (const key of customKeys) {
    const o = olderCustom.get(key);
    const n = newerCustom.get(key);
    sections.push({
      key: `custom:${key}`,
      label: n?.label || o?.label || key,
      items: diffTextLists(
        (o?.items || []).map((x) => x.text),
        (n?.items || []).map((x) => x.text),
      ),
    });
  }

  const openQuestions = diffTextLists(
    older.brief.openQuestions,
    newer.brief.openQuestions,
  );
  const decisions = diffTextLists(
    older.decisions.map((d) => d.text),
    newer.decisions.map((d) => d.text),
  );
  const tasks = diffTaskLists(older.tasks, newer.tasks);

  let added = 0;
  let removed = 0;
  let modified = 0;
  for (const item of [...sections.flatMap((s) => s.items), ...openQuestions, ...decisions]) {
    if (item.status === "added") added++;
    else if (item.status === "removed") removed++;
  }
  for (const task of tasks) {
    if (task.status === "added") added++;
    else if (task.status === "removed") removed++;
    else if (task.status === "modified") modified++;
  }
  if (overviewChanged) modified++;
  if (followUpChanged) modified++;

  return {
    overview,
    overviewChanged,
    sections,
    openQuestions,
    decisions,
    tasks,
    followUp,
    followUpChanged,
    summary: {
      added,
      removed,
      modified,
      totalChanges: added + removed + modified,
    },
  };
}
