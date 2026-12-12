"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ClipboardList, Copy, Download, FileDiff, KeyRound, Lock, Plus, RefreshCw, Search, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "./ui/button";
import { useVault } from "./vault-context";
import { api } from "@/lib/browser-api";
import {
  decryptJson,
  encryptJson,
  generateLinkKey,
  importLinkKey,
} from "@/lib/crypto-vault";
import { intakeFields, intakeLabels, type IntakeResponse, type IntakePrep } from "@/lib/intake-model";
import { changeRequestMarkdown, type ScopeChange } from "@/lib/scope-model";
import type { Output } from "@/lib/model";
import { time } from "@/lib/utils";

type ProjectRun = { id: string; kind: "intake_prep" | "scope_check"; status: string; error: string | null; intake_response_id: string | null; meeting_id: string | null; baseline_version_id: string | null; transcript_revision: number | null; created_at: string; result: IntakePrep | { changes: unknown[] } | null };
type ProjectDetail = {
  project: { id: string; name: string; description: string };
  links: {
    id: string;
    expires_at: string;
    revoked_at: string | null;
    created_at: string;
    encryption_version?: number;
    wrapped_link_key?: string | null;
    wrapped_link_key_iv?: string | null;
  }[];
  intakes: (IntakeResponse & { decrypted?: boolean })[]; runs: ProjectRun[]; changes: ScopeChange[];
  meetings: { id: string; title: string; transcript_revision: number; created_at: string }[];
  baselines: { id: string; meeting_id: string; created_at: string; content: Output }[]; isAdmin: boolean;
};
function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const link = (e.target as Element).closest("a");
      if (link?.getAttribute("href")?.startsWith("/") && !link.hasAttribute("download") && link.target !== "_blank" && !window.confirm("Discard unsaved review notes?")) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn); document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", click, true); };
  }, [dirty]);
}
type MemoryMatch = {
  kind: "transcript" | "brief" | "decision" | "task" | "intake";
  id: string;
  meetingId?: string;
  meetingTitle?: string;
  versionId?: string;
  segmentId?: string;
  intakeId?: string;
  timestampMs?: number;
  title: string;
  excerpt: string;
};
type MemoryAnswer = {
  answer: string;
  citations: {
    kind: string;
    sourceId: string;
    quote: string;
    label: string;
    meetingId?: string;
    segmentId?: string;
    versionId?: string;
  }[];
  unansweredGaps: string[];
};

export function ProjectWorkspace({ id }: { id: string }) {
  const { isConfigured: vaultConfigured, dek, openUnlockModal } = useVault();
  const [data, setData] = useState<ProjectDetail | null>(null);
  const [tab, setTab] = useState<"intake" | "scope" | "memory">("intake");
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState(""); const [intakeId, setIntakeId] = useState("");
  const [baselineId, setBaselineId] = useState(""); const [meetingId, setMeetingId] = useState(""); const [runId, setRunId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<MemoryMatch[] | null>(null);
  const [askQuestion, setAskQuestion] = useState("");
  const [askResult, setAskResult] = useState<MemoryAnswer | null>(null);
  const dirtyReviews = useRef(new Set<string>());
  const lastLoadedAt = useRef(0);
  const [hasDirtyReviews, setHasDirtyReviews] = useState(false);
  const trackDirty = useCallback((changeId: string, dirty: boolean) => {
    if (dirty) dirtyReviews.current.add(changeId); else dirtyReviews.current.delete(changeId);
    setHasDirtyReviews(dirtyReviews.current.size > 0);
  }, []);
  useUnsaved(hasDirtyReviews);
  function canChangeComparison() {
    return !dirtyReviews.current.size || window.confirm("Discard unsaved review notes before changing comparisons?");
  }
  const load = useCallback(async () => {
    const next = await api<ProjectDetail>(`projects/${id}`);
    const linkMap = new Map(next.links.map((l) => [l.id, l]));
    const hydratedIntakes = dek
      ? await Promise.all(
          next.intakes.map(async (item) => {
            if (item.encryption_version === 1 && item.encrypted_payload && item.iv) {
              const linkMeta = linkMap.get(item.link_id);
              if (!linkMeta?.wrapped_link_key || !linkMeta.wrapped_link_key_iv) {
                return { ...item, decrypted: false };
              }
              try {
                const unwrapped = await decryptJson<{ k: string }>(dek, {
                  ciphertext: linkMeta.wrapped_link_key,
                  iv: linkMeta.wrapped_link_key_iv,
                });
                const linkKey = await importLinkKey(unwrapped.k);
                const plain = await decryptJson<{
                  answers: IntakeResponse["answers"];
                  custom_answers?: Record<string, string>;
                }>(linkKey, {
                  ciphertext: item.encrypted_payload,
                  iv: item.iv,
                });
                return {
                  ...item,
                  answers: plain.answers,
                  custom_answers: plain.custom_answers || {},
                  decrypted: true,
                };
              } catch {
                return { ...item, decrypted: false };
              }
            }
            return { ...item, decrypted: true };
          }),
        )
      : next.intakes.map((item) => ({
          ...item,
          decrypted: item.encryption_version !== 1,
        }));
    // Background refresh must not replace another open, unsaved review form.
    setData((previous) => ({
      ...next,
      intakes: hydratedIntakes,
      changes: next.changes.map((change) =>
        dirtyReviews.current.has(change.id)
          ? previous?.changes.find((c) => c.id === change.id) || change
          : change,
      ),
    }));
    setIntakeId((value) => value || next.intakes[0]?.id || "");
    setBaselineId((value) => value || next.baselines[0]?.id || "");
    lastLoadedAt.current = Date.now();
  }, [id, dek]);
  useEffect(() => { void load().catch((e) => setError(e.message)); }, [load]);
  const active = data?.runs.some((r) => r.status === "active");
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void load().catch((e) => setError(e.message)), 4000);
    return () => clearInterval(timer);
  }, [active, load]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastLoadedAt.current < 20_000) return;
      void load().catch((e) => setError(e.message));
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [load]);
  async function action(fn: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  if (!data) return <div className="stack"><h1>Project workspace</h1>{error ? <><p className="notice error" role="alert">{error}</p><Button onClick={() => void action(load)}>Try again</Button></> : <p role="status">Loading project…</p>}</div>;
  const intake = data.intakes.find((i) => i.id === intakeId);
  const prepRun = data.runs.find((r) => r.kind === "intake_prep" && r.intake_response_id === intakeId);
  const prep = prepRun?.status === "completed" ? prepRun.result as IntakePrep : null;
  const baseline = data.baselines.find((v) => v.id === baselineId);
  const scopeRuns = data.runs.filter((r) => r.kind === "scope_check");
  const currentRun = scopeRuns.find((r) => r.id === runId) || scopeRuns[0];
  const changes = data.changes.filter((c) => c.run_id === currentRun?.id);
  const sourceMeeting = data.meetings.find((m) => m.id === currentRun?.meeting_id);
  const stale = currentRun && sourceMeeting?.transcript_revision !== currentRun.transcript_revision;
  const confirmed = changes.filter((c) => c.status === "confirmed");
  async function startComparison() {
    if (!canChangeComparison()) return;
    const result = await api<{ runId: string }>(`projects/${id}/scope-check`, "POST", { baselineId, meetingId });
    setRunId(result.runId); await load();
  }
  return <div className="stack project-workspace">
    <Link className="row muted small" href="/app/projects" prefetch={false}><ArrowLeft size={14} /> Clients & projects</Link>
    <div className="page-title"><span className="eyebrow">PROJECT WORKSPACE</span><h1>{data.project.name}</h1><p className="muted">{data.project.description || "From the first enquiry to the next scope decision."}</p></div>
    <div className="project-feature-nav">
      <Button variant="ghost" aria-pressed={tab === "intake"} onClick={() => setTab("intake")}><ClipboardList size={17} /> Client intake</Button>
      <Button variant="ghost" aria-pressed={tab === "scope"} onClick={() => setTab("scope")}><FileDiff size={17} /> Scope changes</Button>
      <Button variant="ghost" aria-pressed={tab === "memory"} onClick={() => setTab("memory")}><Search size={17} /> Memory &amp; search</Button>
      <Button variant="ghost" disabled={busy} onClick={() => void action(load)}><RefreshCw size={15} /> Refresh</Button>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}
    {/* Keep forms mounted across tab switches so unsaved agency notes are preserved. */}
    <div hidden={tab !== "intake"} className="stack">
      <section className="card stack"><div className="row between"><div><span className="eyebrow">01 / COLLECT CONTEXT</span><h2>A better first conversation.</h2></div>{data.isAdmin && <Button disabled={busy} onClick={() => void action(async () => {
        if (vaultConfigured) {
          if (!dek) {
            openUnlockModal();
            throw new Error("Unlock your Zero-Knowledge Vault to create an encrypted intake link.");
          }
          const { keyParam } = await generateLinkKey();
          const wrapped = await encryptJson(dek, { k: keyParam });
          const result = await api<{ url: string }>(`projects/${id}/intake-links`, "POST", {
            wrappedLinkKey: wrapped.ciphertext,
            wrappedLinkKeyIv: wrapped.iv,
          });
          setShareUrl(`${result.url}&k=${keyParam}`);
          setNotice("Zero-knowledge intake link created. Client answers will be AES-256-GCM encrypted in their browser.");
        } else {
          const result = await api<{ url: string }>(`projects/${id}/intake-links`, "POST", {});
          setShareUrl(result.url);
        }
        await load();
      })}><Plus size={15} /> Create intake link</Button>}</div>
        <p className="muted">Ask about goals, audience, deliverables, budget, timeline, references, and the decision maker. Each link accepts one response and expires after seven days.</p>
        {!data.isAdmin && <p className="small muted">An agency admin can create or revoke client links.</p>}
        {shareUrl && <div className="link-share"><label className="label">New intake link<input className="input" readOnly value={shareUrl} onFocus={(e) => e.target.select()} /></label><div className="row"><Button variant="outline" onClick={() => void action(async () => { await navigator.clipboard.writeText(shareUrl); setNotice("Intake link copied. Send it to your client."); })}><Copy size={14} /> Copy link</Button><a className="btn btn-outline" href={shareUrl} target="_blank" rel="noreferrer">Open form <ArrowUpRight size={14} /></a></div><p className="small muted">Copy this link now. The full link is not stored and cannot be recovered later.</p></div>}
        {data.links.length > 0 && <details><summary>Manage intake links ({data.links.length})</summary><div className="stack">{data.links.map((link) => { const submitted = data.intakes.some((i) => i.link_id === link.id); const activeLink = !link.revoked_at && Date.parse(link.expires_at) > Date.now(); return <div className="list-item row between" key={link.id}><div><strong>{submitted ? "Submitted" : link.revoked_at ? "Revoked" : activeLink ? "Awaiting answers" : "Expired"}</strong><p className="muted small">Created {new Date(link.created_at).toLocaleString()} · Expires {new Date(link.expires_at).toLocaleDateString()}</p></div>{data.isAdmin && activeLink && <Button variant="ghost" disabled={busy} onClick={() => void action(async () => { await api(`projects/${id}/intake-links/${link.id}`, "DELETE"); setShareUrl(""); await load(); })}>Revoke link</Button>}</div>; })}</div></details>}
      </section>
      {!intake ? <section className="card empty"><ClipboardList size={30} /><h2>Client context starts here.</h2><p className="muted">Create a link, send it to your client, then refresh to see their answers.</p></section>
      : <div className="project-feature-grid"><section className="card stack ph-no-capture"><div className="row between"><span className="eyebrow">02 / CLIENT ANSWERS</span>{intake.encryption_version === 1 && <span className="vault-pill unlocked"><ShieldCheck size={11} aria-hidden="true" /> End-to-End Encrypted</span>}</div><label className="label">Submission<select value={intakeId} onChange={(e) => setIntakeId(e.target.value)}>{data.intakes.map((i) => <option key={i.id} value={i.id}>{i.name} · {new Date(i.created_at).toLocaleString()}</option>)}</select></label><p className="small muted">{intake.name} · {intake.email}<br />Self-reported details. Client requests are not approved commitments.</p>{intake.encryption_version === 1 && !intake.decrypted ? <div className="notice stack" style={{ gap: 10 }}><p className="small row" style={{ gap: 6 }}><Lock size={14} aria-hidden="true" /> This client intake submission is end-to-end encrypted. Unlock your workspace vault locally to read it.</p><div><Button type="button" size="sm" onClick={openUnlockModal}><KeyRound size={14} /> Unlock encrypted workspace</Button></div></div> : <dl className="intake-answers">{intakeFields.map((field) => <div key={field}><dt>{intakeLabels[field]}</dt><dd>{intake.answers?.[field] || <span className="muted">Not provided</span>}</dd></div>)}{Object.entries(intake.custom_answers || {}).map(([key, value]) => <div key={`custom:${key}`}><dt>{key.replaceAll("_", " ")}</dt><dd>{value || <span className="muted">Not provided</span>}</dd></div>)}</dl>}<p className="notice small">To include these answers in a brief, open a project meeting and choose this submission under “Intake context”. Source labels will distinguish intake answers from the recording.</p></section>
        <section className="card stack"><span className="eyebrow">03 / PREPARE THE CALL</span><h2>Go in with better questions.</h2><p className="muted small">Draft an agenda and questions from this submission. Review them before the call.</p>{intake.encryption_version === 1 ? <p className="notice small">Background server agenda prep is disabled for end-to-end encrypted intake submissions because ClientBrief cannot decrypt them. You can still attach this decrypted intake when generating an ephemeral brief inside a meeting.</p> : <Button disabled={busy || prepRun?.status === "active" || !!prep} onClick={() => void action(async () => { await api(`projects/${id}/prepare`, "POST", { intakeId }); await load(); })}>{prepRun?.status === "active" ? "Preparing agenda…" : prep ? "Agenda ready" : prepRun?.status === "failed" ? "Retry agenda" : "Draft discovery agenda"}</Button>}{prepRun?.error && <p className="notice error">{prepRun.error}</p>}
          {prep && <><ol className="prep-agenda">{prep.agenda.map((item, index) => <li key={index}><h3>{item.topic}</h3><p>{item.purpose}</p><span className="small muted">Intake: {item.fields.map((f) => intakeLabels[f]).join(" · ")}</span></li>)}</ol><h3>Questions to clarify</h3><ul className="prep-questions">{prep.questions.map((q, i) => <li key={i}>{q.question}<span className="small muted"> — {intakeLabels[q.field]}</span></li>)}</ul><Button variant="outline" onClick={() => void action(async () => { await navigator.clipboard.writeText([...prep.agenda.map((a, i) => `${i + 1}. ${a.topic}\n${a.purpose}`), "Questions", ...prep.questions.map((q) => `- ${q.question}`)].join("\n\n")); setNotice("Discovery agenda copied."); })}><Copy size={14} /> Copy agenda</Button></>}
        </section></div>}
    </div>
    <div hidden={tab !== "scope"} className="stack">
      <section className="card stack"><span className="eyebrow">01 / COMPARE WITH WHAT WAS APPROVED</span><h2>Spot a change before it becomes extra work.</h2><p className="muted">Compare a later meeting with an exact approved brief. Suggestions need your review. Fees and schedule impacts are left for your team to assess.</p>
        {!data.baselines.length ? <p className="notice">Share a saved brief and receive client approval first. That approved version becomes the comparison baseline.</p> : <><div className="grid2"><label className="label">Approved brief<select value={baselineId} onChange={(e) => { setBaselineId(e.target.value); setMeetingId(""); }}>{data.baselines.map((v) => <option value={v.id} key={v.id}>{data.meetings.find((m) => m.id === v.meeting_id)?.title} · {new Date(v.created_at).toLocaleString()} · {v.id.slice(0, 8)}</option>)}</select></label><label className="label">Meeting to compare<select value={meetingId} onChange={(e) => setMeetingId(e.target.value)}><option value="">Choose a meeting with a saved transcript</option>{data.meetings.filter((m) => m.transcript_revision > 0 && m.id !== baseline?.meeting_id).map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select></label></div><div className="row"><Button disabled={busy || !meetingId || !baselineId} onClick={() => void action(startComparison)}><FileDiff size={15} /> Check for scope changes</Button><span className="small muted">Saved transcript only · repeated checks reuse the same result</span></div>{baseline && <details><summary>View selected approved scope</summary>{baseline.content?.brief ? <><p>{baseline.content.brief.overview}</p>{(["scope", "deliverables", "requirements"] as const).map((field) => <section key={field}><h3>{field}</h3><ul>{baseline.content.brief[field].map((item, i) => <li key={i}>{item.text}</li>)}</ul></section>)}</> : <p className="small muted">This approved baseline is end-to-end encrypted. Open the meeting workspace with your unlocked vault to inspect its decrypted scope.</p>}<Link className="text-link" href={`/app/meetings/${baseline.meeting_id}?version=${baseline.id}`} prefetch={false}>Open approved version ↗</Link></details>}</>}
      </section>
      {scopeRuns.length > 0 && <section className="stack"><div className="card stack"><label className="label">Comparison history<select value={currentRun?.id || ""} onChange={(e) => { if (canChangeComparison()) setRunId(e.target.value); }}>{scopeRuns.map((r) => <option key={r.id} value={r.id}>{data.meetings.find((m) => m.id === r.meeting_id)?.title || "Meeting"} · {new Date(r.created_at).toLocaleString()} · {r.status}</option>)}</select></label>{currentRun?.status === "active" && <p role="status">Comparing the saved transcript with the approved brief… You can leave this page while it runs.</p>}{currentRun?.error && <p className="notice error" role="alert">{currentRun.error}</p>}{["failed", "cancelled"].includes(currentRun?.status || "") && <Button variant="outline" disabled={busy} onClick={() => void action(async () => { const result = await api<{ runId: string }>(`projects/${id}/scope-check`, "POST", { baselineId: currentRun?.baseline_version_id, meetingId: currentRun?.meeting_id }); setRunId(result.runId); await load(); })}>Retry comparison using current transcript</Button>}{stale && <p className="notice">The transcript has changed since this comparison. Evidence below is a saved snapshot. Run a new comparison before acting on these suggestions.</p>}{currentRun?.status === "completed" && !changes.length && <p className="notice">No scope changes were identified. Review the meeting if you expected a change; AI can miss details.</p>}{confirmed.length > 0 && currentRun && <div className="row between"><p className="small muted">{confirmed.length} confirmed by your agency · draft uses saved reviews · client approval still required</p><div className="row"><a className="btn btn-outline" download href={`/api/projects/${id}/change-order-pdf?runId=${currentRun.id}`}><Download size={14} /> Change Order PDF</a><Button variant="outline" disabled={stale || busy} onClick={() => void action(async () => { await navigator.clipboard.writeText(changeRequestMarkdown(data.project.name, changes)); setNotice("Change-request draft copied. Review and send it manually."); })}><Copy size={14} /> Copy change-request draft</Button></div></div>}</div>
        {changes.map((change) => <ScopeReview key={`${change.id}:${change.revision}`} change={change} projectId={id} stale={Boolean(stale)} onSaved={load} onDirty={trackDirty} />)}
      </section>}
    </div>
    <div hidden={tab !== "memory"} className="stack">
      <div className="project-feature-grid">
        <section className="card stack">
          <div>
            <span className="eyebrow">01 / SEARCH ACROSS MEETINGS</span>
            <h2>Find any decision, task, or quote.</h2>
          </div>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void action(async () => {
                const res = await api<{ matches: MemoryMatch[] }>(
                  `projects/${id}/search?q=${encodeURIComponent(searchQuery)}`,
                );
                setSearchResults(res.matches);
              });
            }}
          >
            <input
              className="input"
              style={{ flex: 1 }}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search CMS, launch date, budget, speaker…"
              aria-label="Search project memory"
            />
            <Button disabled={busy || !searchQuery.trim()}>
              <Search size={14} /> Search
            </Button>
          </form>
          {searchResults && (
            <div className="memory-results stack">
              {!searchResults.length ? (
                <p className="notice">No matching transcripts, briefs, tasks, or intakes found.</p>
              ) : (
                searchResults.map((hit) => (
                  <div className="list-item stack" style={{ gap: 6 }} key={hit.id}>
                    <div className="row between">
                      <span className="badge">{hit.kind}</span>
                      {hit.meetingId ? (
                        <Link
                          className="small text-link"
                          prefetch={false}
                          href={
                            hit.segmentId
                              ? `/app/meetings/${hit.meetingId}?segment=${hit.segmentId}`
                              : `/app/meetings/${hit.meetingId}?version=${hit.versionId || ""}`
                          }
                        >
                          Open in meeting ↗
                        </Link>
                      ) : hit.intakeId ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setIntakeId(hit.intakeId!);
                            setTab("intake");
                          }}
                        >
                          View intake ↗
                        </button>
                      ) : null}
                    </div>
                    <strong>{hit.title}</strong>
                    <p className="small muted">{hit.excerpt}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
        <section className="card stack">
          <div>
            <span className="eyebrow">02 / ASK PROJECT MEMORY</span>
            <h2>Cited answers from project history.</h2>
          </div>
          <p className="muted small">
            Ask a question across all transcripts, briefs, decisions, tasks, and intake answers in this project.
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void action(async () => {
                const res = await api<MemoryAnswer>(`projects/${id}/ask`, "POST", {
                  question: askQuestion,
                });
                setAskResult(res);
              });
            }}
          >
            <textarea
              className="textarea"
              rows={3}
              minLength={3}
              maxLength={500}
              required
              value={askQuestion}
              onChange={(e) => setAskQuestion(e.target.value)}
              placeholder="e.g. What CMS or launch date did we agree on?"
              aria-label="Ask project memory"
            />
            <Button disabled={busy || askQuestion.trim().length < 3}>
              <Sparkles size={14} /> Ask project memory
            </Button>
          </form>
          {askResult && (
            <div className="memory-answer stack">
              <p style={{ whiteSpace: "pre-wrap" }}>{askResult.answer}</p>
              {askResult.citations.length > 0 && (
                <div className="stack" style={{ gap: 8 }}>
                  <span className="eyebrow">VERIFIED SOURCES</span>
                  {askResult.citations.map((c, idx) => (
                    <blockquote key={idx} className="memory-citation">
                      <div className="row between">
                        <strong>{c.label}</strong>
                        {c.meetingId && (
                          <Link
                            className="small text-link"
                            prefetch={false}
                            href={
                              c.segmentId
                                ? `/app/meetings/${c.meetingId}?segment=${c.segmentId}`
                                : `/app/meetings/${c.meetingId}?version=${c.versionId || ""}`
                            }
                          >
                            Open ↗
                          </Link>
                        )}
                      </div>
                      <p className="small muted">“{c.quote}”</p>
                    </blockquote>
                  ))}
                </div>
              )}
              {askResult.unansweredGaps.length > 0 && (
                <div className="notice small">
                  <strong>Missing from records:</strong>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {askResult.unansweredGaps.map((gap, idx) => (
                      <li key={idx}>{gap}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  </div>;
}

function ScopeReview({ change, projectId, stale, onSaved, onDirty }: { change: ScopeChange; projectId: string; stale: boolean; onSaved: () => Promise<void>; onDirty: (id: string, dirty: boolean) => void }) {
  const [status, setStatus] = useState(change.status); const [note, setNote] = useState(change.review_note);
  const [budget, setBudget] = useState(change.budget_impact); const [timeline, setTimeline] = useState(change.timeline_impact);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const dirty = status !== change.status || note !== change.review_note || budget !== change.budget_impact || timeline !== change.timeline_impact;
  useEffect(() => { onDirty(change.id, dirty); return () => onDirty(change.id, false); }, [change.id, dirty, onDirty]);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await api(`projects/${projectId}/changes/${change.id}`, "PATCH", { revision: change.revision, status, review_note: note, budget_impact: budget, timeline_impact: timeline }); onDirty(change.id, false); await onSaved(); }
    catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  return <article className="card stack scope-change"><div className="row between"><span className="eyebrow">{change.suggestion.category}</span><span className={`badge ${change.status}`}>{change.status.replaceAll("_", " ")}</span></div><h2>{change.suggestion.title}</h2><p>{change.suggestion.description}</p><p className="muted small">{change.suggestion.reason}</p>
    <div className="scope-evidence-grid"><section><h3>Approved brief</h3>{change.baseline_items.length ? change.baseline_items.map((item) => <blockquote key={item.id}>{item.text}</blockquote>) : <p className="muted small">No matching item identified in the approved scope. Check the baseline before confirming.</p>}<p className="small muted">Version {change.baseline_version_id.slice(0, 8)}</p></section><section><h3>Meeting evidence</h3>{change.source_segments.map((s) => <blockquote key={s.id}><Link className="timestamp" href={`/app/meetings/${change.meeting_id}?segment=${s.id}`} prefetch={false}>{time(s.start_ms)} · {s.speaker} ↗</Link><p>{s.text}</p></blockquote>)}</section></div>
    <form className="stack" onSubmit={save}><label className="label">Agency review<select value={status} onChange={(e) => setStatus(e.target.value as ScopeChange["status"])}><option value="pending">Pending review</option><option value="confirmed">Confirm as a scope change</option><option value="needs_clarification">Needs clarification</option><option value="dismissed">Dismiss suggestion</option></select></label><div className="grid2"><label className="label">Budget impact <span className="small muted">Optional agency estimate</span><input className="input" value={budget} onChange={(e) => setBudget(e.target.value)} maxLength={1000} placeholder="Not assessed" /></label><label className="label">Timeline impact <span className="small muted">Optional agency estimate</span><input className="input" value={timeline} onChange={(e) => setTimeline(e.target.value)} maxLength={1000} placeholder="Not assessed" /></label></div><label className="label">Review notes<textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} /></label>{error && <p className="notice error" role="alert">{error}</p>}<div className="row between"><span className="small muted">{dirty ? "Unsaved review changes" : "Review saved"} · Does not change the approved brief</span><Button disabled={busy || !dirty || stale}>{busy ? "Saving…" : "Save review"}</Button></div></form>
  </article>;
}
