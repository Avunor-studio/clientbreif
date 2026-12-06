"use client";
import type { Output } from "@/lib/model";
import { diffVersions, type WordSpan } from "@/lib/version-diff";

function WordDiff({ spans }: { spans: WordSpan[] }) {
  if (!spans.length) return <p className="muted small">Empty</p>;
  return (
    <p className="diff-prose">
      {spans.map((span, index) => (
        <span
          key={index}
          className={
            span.type === "added"
              ? "diff-word-added"
              : span.type === "removed"
                ? "diff-word-removed"
                : undefined
          }
        >
          {index > 0 ? " " : ""}
          {span.text}
        </span>
      ))}
    </p>
  );
}

export function VersionDiffView({
  older,
  newer,
  olderLabel,
  newerLabel,
}: {
  older: Output;
  newer: Output;
  olderLabel: string;
  newerLabel: string;
}) {
  const diff = diffVersions(older, newer);

  return (
    <section className="diff-panel stack" aria-label="Version comparison">
      <div className="row between">
        <div>
          <span className="eyebrow">VERSION COMPARISON</span>
          <p className="small muted">
            Comparing {olderLabel} -&gt; {newerLabel}
          </p>
        </div>
        <div className="row">
          <span className="badge diff-badge-added">+{diff.summary.added} added</span>
          <span className="badge diff-badge-removed">-{diff.summary.removed} removed</span>
          <span className="badge diff-badge-modified">~{diff.summary.modified} modified</span>
        </div>
      </div>

      {diff.summary.totalChanges === 0 ? (
        <p className="notice">These two versions have identical brief, decision, task, and follow-up text.</p>
      ) : (
        <div className="stack">
          {diff.overviewChanged && (
            <div className="diff-block">
              <h3>Overview</h3>
              <WordDiff spans={diff.overview} />
            </div>
          )}

          {diff.sections.map((section) => {
            const changed = section.items.filter((i) => i.status !== "unchanged");
            if (!changed.length) return null;
            return (
              <div className="diff-block" key={section.key}>
                <h3>{section.label}</h3>
                <ul className="diff-list">
                  {section.items.map((item, idx) => (
                    <li key={idx} className={`diff-item diff-${item.status}`}>
                      <span className="diff-marker" aria-hidden="true">
                        {item.status === "added" ? "+" : item.status === "removed" ? "-" : "="}
                      </span>
                      <span>{item.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}

          {diff.openQuestions.some((q) => q.status !== "unchanged") && (
            <div className="diff-block">
              <h3>Open questions</h3>
              <ul className="diff-list">
                {diff.openQuestions.map((item, idx) => (
                  <li key={idx} className={`diff-item diff-${item.status}`}>
                    <span className="diff-marker" aria-hidden="true">
                      {item.status === "added" ? "+" : item.status === "removed" ? "-" : "="}
                    </span>
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {diff.decisions.some((d) => d.status !== "unchanged") && (
            <div className="diff-block">
              <h3>Decisions</h3>
              <ul className="diff-list">
                {diff.decisions.map((item, idx) => (
                  <li key={idx} className={`diff-item diff-${item.status}`}>
                    <span className="diff-marker" aria-hidden="true">
                      {item.status === "added" ? "+" : item.status === "removed" ? "-" : "="}
                    </span>
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {diff.tasks.some((t) => t.status !== "unchanged") && (
            <div className="diff-block">
              <h3>Tasks</h3>
              <ul className="diff-list">
                {diff.tasks
                  .filter((t) => t.status !== "unchanged")
                  .map((task, idx) => (
                    <li key={idx} className={`diff-item diff-${task.status}`}>
                      <span className="diff-marker" aria-hidden="true">
                        {task.status === "added" ? "+" : task.status === "removed" ? "-" : "~"}
                      </span>
                      <div>
                        <div>{task.text}</div>
                        <div className="small muted">{task.changes.join(" · ")}</div>
                      </div>
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {diff.followUpChanged && (
            <div className="diff-block">
              <h3>Follow-up draft</h3>
              <WordDiff spans={diff.followUp} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
