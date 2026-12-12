"use client";
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  AudioLines,
  Copy,
  Download,
  FileCheck2,
  FileDiff,
  Globe,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Button } from "./ui/button";
import { Status, type ReviewLink } from "./workspace";
import { VersionDiffView } from "./version-diff-view";
import { useVault } from "./vault-context";
import { api } from "@/lib/browser-api";
import { time } from "@/lib/utils";
import {
  briefMarkdown,
  csvCell,
  type Meeting,
  type Output,
  type Segment,
  type Version,
} from "@/lib/model";
import type { WorkspaceBranding } from "@/lib/branding-model";
import {
  decryptJson,
  encryptJson,
  generateLinkKey,
  importLinkKey,
} from "@/lib/crypto-vault";
import { renderBriefPdf } from "@/lib/pdf-renderer";
import { intakeLabels, type IntakeRef, type IntakeResponse } from "@/lib/intake-model";
import { languageLabel } from "@/lib/language-model";
import type { SectionComment } from "@/lib/review-model";
import type { WorkspaceTemplate } from "@/lib/template-model";

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
type IntakeLinkKeyMeta = {
  id: string;
  encryption_version?: number;
  wrapped_link_key?: string | null;
  wrapped_link_key_iv?: string | null;
};
type Detail = {
  meeting: Meeting;
  segments: Segment[];
  versions: Version[];
  links: ReviewLink[];
  recordingUrl: string | null;
  isAdmin: boolean;
  intakes: (IntakeResponse & { decrypted?: boolean })[];
  intakeLinks?: IntakeLinkKeyMeta[];
  projectTemplateId?: string | null;
};
type Tab = "brief" | "decisions" | "tasks" | "followUp";
type Evidence = { text: string; segmentIds: string[]; intakeRefs?: IntakeRef[] };
export function MeetingEditor({
  id,
  templates = [],
  branding = null,
  refreshWorkspace,
}: {
  id: string;
  templates?: WorkspaceTemplate[];
  branding?: WorkspaceBranding | null;
  refreshWorkspace?: () => Promise<void>;
}) {
  const router = useRouter();
  const { isConfigured: vaultConfigured, isUnlocked: vaultUnlocked, dek, openUnlockModal } = useVault();
  const [data, setData] = useState<Detail | null>(null);
  const [vaultLocked, setVaultLocked] = useState(false);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [content, setContent] = useState<Output | null>(null);
  const [versionId, setVersionId] = useState("");
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<Tab>("brief");
  const [query, setQuery] = useState("");
  const [dirty, setDirty] = useState(false);
  const [transcriptDirty, setTranscriptDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [intakeId, setIntakeId] = useState("");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [activeSegmentId, setActiveSegmentId] = useState("");
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareVersionId, setCompareVersionId] = useState("");
  const [deleteKind, setDeleteKind] = useState<"recording" | "meeting" | null>(
    null,
  );
  const media = useRef<HTMLMediaElement>(null);
  const signedSource = useRef<{ url: string; at: number } | null>(null);
  const playbackPosition = useRef(0);
  const autoSealedRev = useRef<number | null>(null);
  const sealingInFlight = useRef(false);
  const handledSegmentQuery = useRef<string | null>(null);
  const knownVersionIds = useRef<Set<string> | null>(null);
  const load = useCallback(
    async (opts: boolean | { reset?: boolean; selectLatest?: boolean; forceSegments?: boolean } = false) => {
      const reset = typeof opts === "boolean" ? opts : Boolean(opts.reset);
      const selectLatest = typeof opts === "boolean" ? false : Boolean(opts.selectLatest);
      const forceSegments = typeof opts === "boolean" ? false : Boolean(opts.forceSegments);
      try {
        const result = await api<Detail>(`meetings/${id}`);
        if (result.recordingUrl) {
          if (
            signedSource.current &&
            Date.now() - signedSource.current.at < 240000
          )
            result.recordingUrl = signedSource.current.url;
          else
            signedSource.current = { url: result.recordingUrl, at: Date.now() };
        } else signedSource.current = null;

        const hasEncryptedRows =
          result.meeting.encryption_version === 1 ||
          result.segments.some((s) => s.encryption_version === 1) ||
          result.versions.some((v) => v.encryption_version === 1) ||
          result.intakes.some((i) => i.encryption_version === 1);

        if ((hasEncryptedRows || vaultConfigured) && !dek) {
          setData(result);
          setVaultLocked(true);
          setSegments([]);
          setContent(null);
          setDirty(false);
          setTranscriptDirty(false);
          return;
        }
        setVaultLocked(false);

        let decryptIssues = 0;
        const decryptedSegments: Segment[] = dek
          ? await Promise.all(
              result.segments.map(async (s) => {
                if (s.encryption_version === 1 && s.encrypted_payload && s.iv) {
                  try {
                    const plain = await decryptJson<{ speaker: string; text: string }>(dek, {
                      ciphertext: s.encrypted_payload,
                      iv: s.iv,
                    });
                    return { ...s, speaker: plain.speaker, text: plain.text };
                  } catch {
                    decryptIssues++;
                    return { ...s, speaker: "Encrypted", text: "[Unable to decrypt segment]" };
                  }
                }
                return s;
              }),
            )
          : result.segments;

        const decryptedVersions: Version[] = dek
          ? await Promise.all(
              result.versions.map(async (v) => {
                if (v.encryption_version === 1 && v.encrypted_payload && v.iv) {
                  try {
                    const plain = await decryptJson<Output>(dek, {
                      ciphertext: v.encrypted_payload,
                      iv: v.iv,
                    });
                    return { ...v, content: plain };
                  } catch {
                    decryptIssues++;
                    return { ...v, content: null as unknown as Output };
                  }
                }
                return v;
              }),
            )
          : result.versions;

        const decryptedLinks: ReviewLink[] = dek
          ? await Promise.all(
              result.links.map(async (link) => {
                if (
                  !link.wrapped_link_key ||
                  !link.wrapped_link_key_iv ||
                  !link.review_responses.some((r) => r.encryption_version === 1)
                ) {
                  return link;
                }
                try {
                  const unwrapped = await decryptJson<{ k: string }>(dek, {
                    ciphertext: link.wrapped_link_key,
                    iv: link.wrapped_link_key_iv,
                  });
                  const linkKey = await importLinkKey(unwrapped.k);
                  const decryptedResponses = await Promise.all(
                    link.review_responses.map(async (r) => {
                      if (r.encryption_version === 1 && r.encrypted_payload && r.iv) {
                        const plain = await decryptJson<{
                          comments: string;
                          section_comments: SectionComment[];
                        }>(linkKey, {
                          ciphertext: r.encrypted_payload,
                          iv: r.iv,
                        });
                        return {
                          ...r,
                          comments: plain.comments || "",
                          section_comments: plain.section_comments || [],
                        };
                      }
                      return r;
                    }),
                  );
                  return { ...link, review_responses: decryptedResponses };
                } catch {
                  return link;
                }
              }),
            )
          : result.links;

        const intakeLinkMap = new Map(
          (result.intakeLinks || []).map((l) => [l.id, l]),
        );
        const decryptedIntakes: (IntakeResponse & { decrypted?: boolean })[] = dek
          ? await Promise.all(
              result.intakes.map(async (intake) => {
                if (
                  intake.encryption_version === 1 &&
                  intake.encrypted_payload &&
                  intake.iv
                ) {
                  const linkMeta = intakeLinkMap.get(intake.link_id);
                  if (!linkMeta?.wrapped_link_key || !linkMeta.wrapped_link_key_iv) {
                    return { ...intake, decrypted: false };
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
                      ciphertext: intake.encrypted_payload,
                      iv: intake.iv,
                    });
                    return {
                      ...intake,
                      answers: plain.answers,
                      custom_answers: plain.custom_answers || {},
                      decrypted: true,
                    };
                  } catch {
                    return { ...intake, decrypted: false };
                  }
                }
                return { ...intake, decrypted: true };
              }),
            )
          : result.intakes;

        if (decryptIssues > 0) {
          setError(
            `${decryptIssues} encrypted item${decryptIssues === 1 ? "" : "s"} could not be decrypted with your current vault key.`,
          );
        }

        const hydrated: Detail = {
          ...result,
          segments: decryptedSegments,
          versions: decryptedVersions,
          links: decryptedLinks,
          intakes: decryptedIntakes,
        };
        setData(hydrated);
        setTemplateId((current) =>
          current === null ? hydrated.projectTemplateId || "" : current,
        );
        if (reset || forceSegments) {
          setSegments(hydrated.segments);
          setRevision(hydrated.meeting.transcript_revision);
        } else {
          setSegments((s) => (s.length ? s : hydrated.segments));
          setRevision((r) => r || hydrated.meeting.transcript_revision);
        }
        const readableVersions = hydrated.versions.filter((item) => Boolean(item.content?.brief));
        const latestVersion = readableVersions[0];
        const prevIds = knownVersionIds.current;
        const hasNewLatest = Boolean(latestVersion && prevIds && !prevIds.has(latestVersion.id));
        knownVersionIds.current = new Set(hydrated.versions.map((item) => item.id));
        const preferred = selectLatest
          ? null
          : new URLSearchParams(window.location.search).get("version");
        const v =
          (preferred ? readableVersions.find((item) => item.id === preferred) : null) ||
          latestVersion;
        if (reset || selectLatest || hasNewLatest) {
          setContent(v?.content ?? null);
          setVersionId(v?.id ?? "");
        } else if (v) {
          setContent((c) => c ?? v.content);
          setVersionId((x) => x || v.id);
        }
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [id, dek, vaultConfigured],
  );
  useEffect(() => {
    void load(true);
  }, [load]);
  // Automatically seal newly transcribed plaintext segments when Zero-Knowledge Vault is active & unlocked.
  useEffect(() => {
    if (!vaultConfigured || !dek || !data || transcriptDirty || dirty) return;
    if (["uploading", "transcribing", "generating"].includes(data.meeting.status)) return;
    const hasPlaintextSegments =
      data.segments.length > 0 && data.segments.some((s) => s.encryption_version !== 1);
    if (!hasPlaintextSegments) return;
    const targetRev = data.meeting.transcript_revision;
    if (autoSealedRev.current === targetRev || sealingInFlight.current) return;
    sealingInFlight.current = true;
    void (async () => {
      try {
        const encryptedSegments = await Promise.all(
          data.segments.map(async (s) => {
            const enc = await encryptJson(dek, { speaker: s.speaker, text: s.text });
            return {
              id: s.id,
              start_ms: s.start_ms,
              end_ms: s.end_ms,
              encrypted_payload: enc.ciphertext,
              iv: enc.iv,
            };
          }),
        );
        await api(`meetings/${id}/encrypted-transcript`, "POST", {
          revision: targetRev,
          segments: encryptedSegments,
        });
        autoSealedRev.current = targetRev;
        await load(true);
        setNotice("Transcript automatically sealed with your Zero-Knowledge Vault (AES-256-GCM).");
      } catch {
        // User can manually save/encrypt if a concurrent revision occurred.
      } finally {
        sealingInFlight.current = false;
      }
    })();
  }, [vaultConfigured, dek, data, id, transcriptDirty, dirty, load]);
  useEffect(() => {
    const segmentId = new URLSearchParams(window.location.search).get("segment");
    if (!segmentId || handledSegmentQuery.current === segmentId) return;
    const segment = segments.find((s) => s.id === segmentId);
    if (segment) {
      handledSegmentQuery.current = segmentId;
      setActiveSegmentId(segment.id);
      playbackPosition.current = segment.start_ms / 1000;
      document.getElementById(`segment-${segment.id}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [segments]);
  const needsPolling = Boolean(
    data &&
      (["uploading", "transcribing", "generating"].includes(data.meeting.status) ||
        data.meeting.cleanup_status === "pending"),
  );
  useEffect(() => {
    if (!needsPolling) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [needsPolling, load]);
  useEffect(() => {
    if (!dirty && !transcriptDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const anchor = (e.target as Element)?.closest("a");
      if (
        anchor?.getAttribute("href")?.startsWith("/") &&
        !anchor.hasAttribute("download") &&
        !window.confirm("Discard unsaved changes?")
      )
        e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, transcriptDirty]);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function edit(fn: (next: Output) => void) {
    if (!content) return;
    const next = structuredClone(content);
    fn(next);
    setContent(next);
    setDirty(true);
  }
  function seek(segmentId: string) {
    const s = segments.find((s) => s.id === segmentId);
    if (!s) return;
    setActiveSegmentId(s.id);
    if (
      query &&
      !`${s.text} ${s.speaker}`.toLowerCase().includes(query.toLowerCase())
    ) {
      setQuery("");
    }
    requestAnimationFrame(() => {
      document
        .getElementById(`segment-${s.id}`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    if (media.current && data?.recordingUrl) {
      media.current.currentTime = s.start_ms / 1000;
      void media.current.play().catch(() => {});
    }
  }
  function citations(ids: string[], intakeRefs: IntakeRef[] = []) {
    return (
      <div className="citations">
        {ids.map((sid) => {
          const s = segments.find((s) => s.id === sid);
          return (
            <button
              className={`timestamp ${activeSegmentId === sid ? "active" : ""}`}
              type="button"
              key={sid}
              disabled={!s}
              onClick={() => seek(sid)}
              title={data?.recordingUrl ? "Play recording and jump to transcript" : "Jump to transcript segment"}
              aria-label={`Jump to ${s?.speaker || "source"} at ${time(s?.start_ms || 0)}`}
            >
              <Play size={10} style={{ display: "inline" }} />{" "}
              {s?.speaker ? `${s.speaker} · ` : ""}
              {time(s?.start_ms || 0)}
            </button>
          );
        })}
        {intakeRefs.map((ref) => {
          const intake = data?.intakes.find((i) => i.id === ref.responseId);
          const isBuiltIn = ref.field in intakeLabels;
          const customKey = ref.field.startsWith("custom:") ? ref.field.slice(7) : ref.field;
          const label = isBuiltIn
            ? intakeLabels[ref.field as keyof typeof intakeLabels]
            : customKey;
          const value = isBuiltIn
            ? intake?.answers[ref.field as keyof typeof intakeLabels]
            : intake?.custom_answers?.[customKey];
          return <details className="intake-citation" key={`${ref.responseId}:${ref.field}`}><summary>Intake · {label}</summary><blockquote>{value || "Source unavailable"}</blockquote><p className="small muted">Client-submitted {intake ? new Date(intake.created_at).toLocaleString() : ""}. This is not a recording timestamp.</p></details>;
        })}
      </div>
    );
  }
  function evidence(
    items: Evidence[],
    update: (index: number, text: string) => void,
  ) {
    return items.length ? (
      items.map((item, i) => (
        <div className="evidence" key={i}>
          <textarea
            aria-label={`Item ${i + 1}`}
            className="textarea"
            style={{ minHeight: 65 }}
            value={item.text}
            onChange={(e) => update(i, e.target.value)}
          />
          {citations(item.segmentIds, item.intakeRefs)}
        </div>
      ))
    ) : (
      <p className="muted small">
        Nothing explicitly stated in this recording.
      </p>
    );
  }
  if (!data)
    return (
      <div className="stack">
        <p className="muted loading">Loading meeting…</p>
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
      </div>
    );
  const m = data.meeting;
  if (vaultLocked) {
    return (
      <div className="stack">
        <div className="row between meeting-navigation">
          <Link href="/app/meetings" prefetch={false} className="row muted small">
            <ArrowLeft size={14} /> All meetings
          </Link>
        </div>
        <section className="card vault-locked-card stack">
          <Lock size={28} aria-hidden="true" />
          <h1>{m.title}</h1>
          <p className="muted" style={{ maxWidth: 460 }}>
            This meeting is end-to-end encrypted with your workspace Zero-Knowledge Vault (AES-256-GCM). Unlock the vault locally in your browser to read or edit the transcript and brief.
          </p>
          <div>
            <Button onClick={openUnlockModal}>
              <KeyRound size={15} /> Unlock encrypted workspace
            </Button>
          </div>
        </section>
      </div>
    );
  }
  const isEncryptedMeeting =
    m.encryption_version === 1 ||
    segments.some((s) => s.encryption_version === 1) ||
    data.versions.some((v) => v.encryption_version === 1);
  const useZeroKnowledge = Boolean(dek && (vaultConfigured || isEncryptedMeeting));
  const Player = m.mime_type.startsWith("audio/") ? "audio" : "video";
  const processing = ["transcribing", "generating"].includes(m.status);
  const readableVersions = data.versions.filter((v) => Boolean(v.content?.brief));
  const selected = readableVersions.find((v) => v.id === versionId);
  const selectedLinks = data.links.filter((l) => l.version_id === versionId);
  const stale =
    selected && selected.transcript_revision !== m.transcript_revision;
  const otherVersions = readableVersions.filter((v) => v.id !== versionId);
  const effectiveCompareId =
    otherVersions.find((v) => v.id === compareVersionId)?.id ||
    otherVersions[0]?.id ||
    "";
  const compareTarget = readableVersions.find((v) => v.id === effectiveCompareId);
  const selectedIndex = data.versions.findIndex((v) => v.id === versionId);
  const compareIndex = data.versions.findIndex((v) => v.id === effectiveCompareId);
  const templateSelector = templates.length > 0 && (
    <label className="label">
      Brief template
      <select
        value={templateId ?? ""}
        disabled={processing || busy}
        onChange={(e) => setTemplateId(e.target.value)}
      >
        <option value="">Standard ClientBrief structure</option>
        {templates.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
            {t.is_default ? " (Default)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
  const intakeSelector = data.intakes?.length > 0 && (
    <label className="label">
      Intake for the next draft
      <select
        value={intakeId}
        disabled={processing || busy}
        onChange={(e) => setIntakeId(e.target.value)}
      >
        <option value="">Use the transcript only</option>
        {data.intakes.map((intake) => (
          <option key={intake.id} value={intake.id}>
            {intake.name} · {new Date(intake.created_at).toLocaleString()}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="stack">
      <div className="row between meeting-navigation">
        <Link href="/app/meetings" prefetch={false} className="row muted small">
          <ArrowLeft size={14} /> All meetings
        </Link>
        <Link className="small text-link" href={`/app/projects/${m.project_id}`} prefetch={false}>
          Project intake &amp; scope changes ↗
        </Link>
      </div>
      <div className="row between">
        <div>
          <h1>{m.title}</h1>
          <div className="row" style={{ marginTop: 10 }}>
            <Status value={m.status} />
            <span className="small muted">
              Added {new Date(m.created_at).toLocaleDateString()} ·{" "}
              {m.duration_seconds
                ? `${Math.ceil(m.duration_seconds / 60)} min`
                : "Upload incomplete"}
            </span>
            {(m.language_mode === "auto" || m.detected_language) && (
              <span className="badge">
                <Globe size={11} aria-hidden="true" />{" "}
                {m.detected_language
                  ? languageLabel(m.detected_language)
                  : "Auto-detect"}
                {m.output_language === "source" ? " -> Source brief" : " -> English brief"}
              </span>
            )}
            {isEncryptedMeeting && (
              <span className="vault-pill unlocked">
                <ShieldCheck size={11} aria-hidden="true" /> End-to-End Encrypted
              </span>
            )}
            <span className="badge">
              {m.visibility === "private" ? "Private (only uploader & admins)" : "Workspace"}
            </span>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              void action(async () => {
                const next = m.visibility === "private" ? "workspace" : "private";
                await api(`meetings/${id}/visibility`, "PATCH", { visibility: next });
                await load();
                setNotice(
                  next === "private"
                    ? "Meeting restricted to uploader and workspace admins."
                    : "Meeting visible to all workspace members.",
                );
              })
            }
          >
            <Lock size={13} /> {m.visibility === "private" ? "Make workspace" : "Make private"}
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              void load({
                forceSegments: !transcriptDirty,
                selectLatest: !dirty,
              })
            }
          >
            <RefreshCw size={14} /> Refresh
          </Button>
        </div>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice success" role="status">
          {notice}
        </p>
      )}
      {m.error && (
        <p className="notice error" role="alert">
          {m.error.includes("AI Gateway requires a valid credit card")
            ? "AI generation needs billing setup. Add a payment card in Vercel AI Gateway, then select Generate outputs again. Your saved transcript is ready; transcription will not be repeated."
            : m.error}
        </p>
      )}
      {processing && (
        <p className="notice" role="status">
          {m.status === "transcribing"
            ? "Transcribing your recording. You can leave this page and return later."
            : "Drafting outputs from the saved transcript. Existing versions remain available."}
        </p>
      )}
      {m.status === "uploading" && (
        <p className="notice">
          This recording has not started processing. Resume the upload on its
          original upload screen, or delete this meeting and upload again.
        </p>
      )}
      <div className="meeting-grid ph-no-capture">
        <section className="card stack">
          <div className="row between">
            <h2 className="meeting-panel-heading"><AudioLines size={17} aria-hidden="true" /> Recording &amp; transcript</h2>
            {segments.length > 0 &&
              (isEncryptedMeeting ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const txt = segments
                      .map((s) => `[${Math.floor(s.start_ms / 1000)}s] ${s.speaker}: ${s.text}`)
                      .join("\n\n");
                    triggerBrowserDownload(
                      new Blob([txt], { type: "text/plain;charset=utf-8" }),
                      "transcript.txt",
                    );
                  }}
                >
                  <Download size={14} /> TXT
                </Button>
              ) : (
                <a
                  className="btn btn-ghost btn-sm"
                  download
                  href={`/api/meetings/${id}/export?format=transcript`}
                >
                  <Download size={14} /> TXT
                </a>
              ))}
          </div>
          {data.recordingUrl ? (
            <Player
              className="player"
              onTimeUpdate={(e: SyntheticEvent<HTMLMediaElement>) => {
                const seconds = e.currentTarget.currentTime;
                playbackPosition.current = seconds;
                const ms = seconds * 1000;
                const current = segments.find((s) => ms >= s.start_ms && ms <= s.end_ms);
                if (current && current.id !== activeSegmentId) {
                  setActiveSegmentId(current.id);
                }
              }}
              onLoadedMetadata={(e: SyntheticEvent<HTMLMediaElement>) => {
                const sid = new URLSearchParams(window.location.search).get("segment");
                const target = segments.find((s) => s.id === sid);
                e.currentTarget.currentTime = playbackPosition.current || (target ? target.start_ms / 1000 : 0);
              }}
              ref={(node: HTMLMediaElement | null) => { media.current = node; }}
              controls
              preload="metadata"
              src={data.recordingUrl}
            />
          ) : (
            <p className="notice">
              {m.recording_deleted
                ? "Recording deleted. Saved work remains available."
                : "Recording unavailable until upload completes."}
            </p>
          )}
          {segments.length > 0 ? (
            <>
              <label className="label">
                Find in transcript
                <input
                  className="input"
                  placeholder="Search words or speakers…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <p className="small muted">
                Correct text or speaker names, then save before generating
                outputs.
              </p>
              <div className="transcript-list">
                {query &&
                  !segments.some((s) =>
                    `${s.text} ${s.speaker}`
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                  ) && (
                    <p className="notice" role="status">
                      No transcript matches. Try another word or speaker name.
                    </p>
                  )}
                {segments
                  .filter((s) =>
                    `${s.text} ${s.speaker}`
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                  )
                  .map((s) => (
                    <div
                      className={`segment ${activeSegmentId === s.id ? "highlighted" : ""}`}
                      id={`segment-${s.id}`}
                      key={s.id}
                    >
                      <div className="row between">
                        <input
                          aria-label="Speaker name"
                          className="speaker"
                          maxLength={150}
                          value={s.speaker}
                          disabled={processing}
                          onChange={(e) => {
                            setSegments((prev) =>
                              prev.map((x) =>
                                x.id === s.id
                                  ? { ...x, speaker: e.target.value }
                                  : x,
                              ),
                            );
                            setTranscriptDirty(true);
                          }}
                        />
                        <button
                          className="timestamp"
                          disabled={!data.recordingUrl}
                          onClick={() => seek(s.id)}
                        >
                          {time(s.start_ms)}
                        </button>
                      </div>
                      <textarea
                        aria-label={`Transcript at ${time(s.start_ms)}`}
                        className="textarea"
                        value={s.text}
                        disabled={processing}
                        onChange={(e) => {
                          setSegments((prev) =>
                            prev.map((x) =>
                              x.id === s.id
                                ? { ...x, text: e.target.value }
                                : x,
                            ),
                          );
                          setTranscriptDirty(true);
                        }}
                      />
                    </div>
                  ))}
              </div>
              <div className="saving-bar" data-dirty={transcriptDirty}>
                <span className="small muted">
                  {transcriptDirty
                    ? "Unsaved transcript changes"
                    : "Transcript saved"}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || processing || !transcriptDirty}
                  onClick={() =>
                    void action(async () => {
                      if ((vaultConfigured || isEncryptedMeeting) && (!vaultUnlocked || !dek)) {
                        openUnlockModal();
                        throw new Error("Unlock your Zero-Knowledge Vault to save encrypted transcript edits.");
                      }
                      if (useZeroKnowledge && dek) {
                        const encryptedSegments = await Promise.all(
                          segments.map(async (s) => {
                            const enc = await encryptJson(dek, {
                              speaker: s.speaker,
                              text: s.text,
                            });
                            return {
                              id: s.id,
                              start_ms: s.start_ms,
                              end_ms: s.end_ms,
                              encrypted_payload: enc.ciphertext,
                              iv: enc.iv,
                            };
                          }),
                        );
                        await api(`meetings/${id}/encrypted-transcript`, "POST", {
                          revision,
                          segments: encryptedSegments,
                        });
                      } else {
                        await api(`meetings/${id}/transcript`, "PATCH", {
                          revision,
                          segments: segments.map(({ id, speaker, text }) => ({
                            id,
                            speaker,
                            text,
                          })),
                        });
                      }
                      setTranscriptDirty(false);
                      await load(true);
                      setNotice(
                        useZeroKnowledge
                          ? "Encrypted transcript saved. Generate a new draft to use the corrections."
                          : "Transcript saved. Generate a new draft to use the corrections.",
                      );
                    })
                  }
                >
                  <Save size={14} /> Save transcript
                </Button>
              </div>
            </>
          ) : (
            <div className="empty">
              <p className="muted">
                Your transcript will appear here when processing finishes.
              </p>
            </div>
          )}
          {m.status === "failed" &&
            !segments.length &&
            !m.recording_deleted && (
              <Button
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await api(`meetings/${id}/process`, "POST", {});
                    await load();
                  })
                }
              >
                Retry transcription
              </Button>
            )}
        </section>
        <section className="card">
          <div className="row between">
            <h2 className="meeting-panel-heading"><FileCheck2 size={17} aria-hidden="true" /> Meeting outputs</h2>
            <Button
              size="sm"
              disabled={
                busy ||
                processing ||
                transcriptDirty ||
                dirty ||
                !segments.length
              }
              onClick={() =>
                void action(async () => {
                  if (vaultConfigured && !vaultUnlocked) {
                    openUnlockModal();
                    throw new Error("Unlock your Zero-Knowledge Vault to generate encrypted drafts.");
                  }
                  if (useZeroKnowledge && dek) {
                    const selectedIntake = intakeId
                      ? data.intakes.find((i) => i.id === intakeId)
                      : null;
                    if (selectedIntake?.encryption_version === 1 && !selectedIntake.decrypted) {
                      throw new Error(
                        "Unable to decrypt the selected intake submission. Verify your vault key or clear the intake selection.",
                      );
                    }
                    const res = await api<{ output: Output }>(
                      `meetings/${id}/generate-ephemeral`,
                      "POST",
                      {
                        segments: segments.map(({ id: sid, speaker, start_ms, end_ms, text }) => ({
                          id: sid,
                          speaker,
                          start_ms,
                          end_ms,
                          text,
                        })),
                        intakeId: intakeId || null,
                        ...(selectedIntake?.encryption_version === 1
                          ? {
                              decryptedIntake: {
                                id: selectedIntake.id,
                                answers: selectedIntake.answers,
                                custom_answers: selectedIntake.custom_answers || {},
                              },
                            }
                          : {}),
                        templateId: templateId || null,
                      },
                    );
                    const enc = await encryptJson(dek, res.output);
                    await api(`meetings/${id}/encrypted-version`, "POST", {
                      transcript_revision: m.transcript_revision,
                      encrypted_payload: enc.ciphertext,
                      iv: enc.iv,
                      created_by: "ai",
                    });
                    await load({ reset: true, selectLatest: true });
                    setNotice("New encrypted draft generated and sealed in your browser.");
                  } else {
                    await api(`meetings/${id}/generate`, "POST", {
                      intakeId: intakeId || null,
                      templateId: templateId || null,
                    });
                    await load();
                  }
                })
              }
            >
              <RefreshCw size={13} />
              {content ? "Generate new draft" : "Generate outputs"}
            </Button>
          </div>
          <div className="output-toolbar">
            {content && (
              <label className="label">
                Saved version
                <select
                  value={versionId}
                  onChange={(e) => {
                    if (dirty && !window.confirm("Discard unsaved output changes?"))
                      return;
                    const version = readableVersions.find((item) => item.id === e.target.value);
                    if (version) {
                      setVersionId(version.id);
                      setContent(version.content);
                      setDirty(false);
                      setShareUrl("");
                    }
                  }}
                >
                  {data.versions.map((version, index) => (
                    <option
                      key={version.id}
                      value={version.id}
                      disabled={!version.content?.brief}
                    >
                      {index === 0 ? "Latest · " : ""}
                      {new Date(version.created_at).toLocaleString()}
                      {!version.content?.brief ? " (Unable to decrypt)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {intakeSelector}
            {templateSelector}
            {otherVersions.length > 0 && (
              <div className="row" style={{ alignSelf: "flex-end" }}>
                <Button
                  type="button"
                  size="sm"
                  variant={compareOpen ? "default" : "outline"}
                  onClick={() => setCompareOpen((open) => !open)}
                >
                  <FileDiff size={14} /> {compareOpen ? "Hide diff" : "Compare versions"}
                </Button>
              </div>
            )}
          </div>
          {compareOpen && selected && compareTarget && (
            <div className="stack" style={{ marginBottom: 16 }}>
              <label className="label">
                Compare selected version against
                <select
                  value={effectiveCompareId}
                  onChange={(e) => setCompareVersionId(e.target.value)}
                >
                  {otherVersions.map((version) => {
                    const idx = data.versions.findIndex((v) => v.id === version.id);
                    return (
                      <option key={version.id} value={version.id}>
                        {idx === 0 ? "Latest · " : ""}
                        {new Date(version.created_at).toLocaleString()} ({version.id.slice(0, 8)})
                      </option>
                    );
                  })}
                </select>
              </label>
              <VersionDiffView
                older={compareIndex > selectedIndex ? compareTarget.content : selected.content}
                newer={compareIndex > selectedIndex ? selected.content : compareTarget.content}
                olderLabel={
                  compareIndex > selectedIndex
                    ? new Date(compareTarget.created_at).toLocaleString()
                    : new Date(selected.created_at).toLocaleString()
                }
                newerLabel={
                  compareIndex > selectedIndex
                    ? new Date(selected.created_at).toLocaleString()
                    : new Date(compareTarget.created_at).toLocaleString()
                }
              />
            </div>
          )}
          {intakeId && (
            <p className="small muted intake-source-note">
              Intake answers have separate citations. Conflicts remain open questions.
            </p>
          )}
          {!content ? (
            <div className="empty">
              <FileCheck2 size={32} />
              <h2>A useful handoff, ready to draft</h2>
              <p className="muted">
                Review and save the transcript first. Then generate your brief,
                decisions, tasks, and follow-up.
              </p>
            </div>
          ) : (
            <>
              {stale && (
                <p className="notice" style={{ marginBottom: 12 }}>
                  This version uses an earlier transcript. Generate a new draft
                  to incorporate corrections.
                </p>
              )}
              <div
                className="tabs"
                role="tablist"
                aria-label="Meeting outputs"
                onKeyDown={(event) => {
                  if (event.altKey || event.ctrlKey || event.metaKey) return;
                  const tabs: Tab[] = [
                    "brief",
                    "decisions",
                    "tasks",
                    "followUp",
                  ];
                  let next = tabs.indexOf(tab);
                  if (event.key === "ArrowRight")
                    next = (next + 1) % tabs.length;
                  else if (event.key === "ArrowLeft")
                    next = (next + tabs.length - 1) % tabs.length;
                  else if (event.key === "Home") next = 0;
                  else if (event.key === "End") next = tabs.length - 1;
                  else return;
                  event.preventDefault();
                  setTab(tabs[next]);
                  event.currentTarget
                    .querySelectorAll<HTMLButtonElement>("[role=tab]")
                    [next].focus();
                }}
              >
                {(["brief", "decisions", "tasks", "followUp"] as Tab[]).map(
                  (t) => (
                    <button
                      className={`btn btn-ghost btn-sm ${tab === t ? "active" : ""}`}
                      key={t}
                      role="tab"
                      id={`tab-${t}`}
                      aria-controls="output-panel"
                      aria-selected={tab === t}
                      tabIndex={tab === t ? 0 : -1}
                      onClick={() => setTab(t)}
                    >
                      {t === "followUp"
                        ? "Follow-up"
                        : t[0].toUpperCase() + t.slice(1)}
                    </button>
                  ),
                )}
              </div>
              <div
                role="tabpanel"
                id="output-panel"
                aria-labelledby={`tab-${tab}`}
              >
                {tab === "brief" ? (
                  <>
                    <label className="label">
                      Overview
                      <textarea
                        className="textarea"
                        value={content.brief.overview}
                        onChange={(e) =>
                          edit((n) => {
                            n.brief.overview = e.target.value;
                          })
                        }
                      />
                    </label>
                    {(["scope", "deliverables", "requirements"] as const).map(
                      (k) => (
                        <section key={k}>
                          <h3 className="editor-label">
                            {k[0].toUpperCase() + k.slice(1)}
                          </h3>
                          {evidence(content.brief[k], (i, text) =>
                            edit((n) => {
                              n.brief[k][i].text = text;
                            }),
                          )}
                        </section>
                      ),
                    )}
                    {(content.brief.customSections || []).map((section, sIndex) => (
                      <section key={section.key}>
                        <h3 className="editor-label">{section.label}</h3>
                        {evidence(section.items, (i, text) =>
                          edit((n) => {
                            if (n.brief.customSections?.[sIndex]?.items[i]) {
                              n.brief.customSections[sIndex].items[i].text = text;
                            }
                          }),
                        )}
                      </section>
                    ))}
                    <h3 className="editor-label">Open questions</h3>
                    {content.brief.openQuestions.length ? (
                      content.brief.openQuestions.map((q, i) => (
                        <textarea
                          key={i}
                          aria-label={`Open question ${i + 1}`}
                          className="textarea"
                          style={{ minHeight: 60, marginBottom: 8 }}
                          value={q}
                          onChange={(e) =>
                            edit((n) => {
                              n.brief.openQuestions[i] = e.target.value;
                            })
                          }
                        />
                      ))
                    ) : (
                      <p className="muted small">
                        No open questions extracted.
                      </p>
                    )}
                  </>
                ) : tab === "decisions" ? (
                  evidence(content.decisions, (i, text) =>
                    edit((n) => {
                      n.decisions[i].text = text;
                    }),
                  )
                ) : tab === "tasks" ? (
                  <>
                    {content.tasks.length ? (
                      content.tasks.map((t, i) => (
                        <div className="evidence" key={t.id}>
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={t.completed}
                              onChange={(e) =>
                                edit((n) => {
                                  n.tasks[i].completed = e.target.checked;
                                })
                              }
                            />
                            Completed
                          </label>
                          <label className="label" style={{ marginTop: 8 }}>
                            Task
                            <textarea
                              className="textarea"
                              style={{ minHeight: 65 }}
                              value={t.text}
                              onChange={(e) =>
                                edit((n) => {
                                  n.tasks[i].text = e.target.value;
                                })
                              }
                            />
                          </label>
                          <div className="task-fields">
                            <label className="label">
                              Owner
                              <input
                                className="input"
                                placeholder="Not specified"
                                value={t.owner ?? ""}
                                onChange={(e) =>
                                  edit((n) => {
                                    n.tasks[i].owner = e.target.value || null;
                                  })
                                }
                              />
                            </label>
                            <label className="label">
                              Deadline
                              <input
                                className="input"
                                type="date"
                                value={t.deadline ?? ""}
                                onChange={(e) =>
                                  edit((n) => {
                                    n.tasks[i].deadline =
                                      e.target.value || null;
                                  })
                                }
                              />
                            </label>
                          </div>
                          {citations(t.segmentIds, t.intakeRefs)}
                        </div>
                      ))
                    ) : (
                      <p className="muted small">
                        No explicit action items found.
                      </p>
                    )}
                  </>
                ) : (
                  <label className="label">
                    Follow-up email draft
                    <textarea
                      className="textarea"
                      style={{ minHeight: 330 }}
                      value={content.followUp}
                      onChange={(e) =>
                        edit((n) => {
                          n.followUp = e.target.value;
                        })
                      }
                    />
                  </label>
                )}
              </div>
              <div className="saving-bar" data-dirty={dirty}>
                <span className="small muted">
                  {dirty
                    ? "Unsaved changes · save as a new version"
                    : "All changes saved"}
                </span>
                <Button
                  size="sm"
                  disabled={
                    busy || !dirty || transcriptDirty || processing || !!stale
                  }
                  onClick={() =>
                    void action(async () => {
                      if ((vaultConfigured || isEncryptedMeeting) && (!vaultUnlocked || !dek)) {
                        openUnlockModal();
                        throw new Error("Unlock your Zero-Knowledge Vault to save encrypted brief versions.");
                      }
                      if (useZeroKnowledge && dek) {
                        const enc = await encryptJson(dek, content);
                        await api(`meetings/${id}/encrypted-version`, "POST", {
                          transcript_revision: m.transcript_revision,
                          encrypted_payload: enc.ciphertext,
                          iv: enc.iv,
                          created_by: "user",
                        });
                      } else {
                        await api(`meetings/${id}/outputs`, "POST", {
                          revision: m.transcript_revision,
                          content,
                        });
                      }
                      setDirty(false);
                      await load({ reset: true, selectLatest: true });
                      setNotice(
                        useZeroKnowledge
                          ? "Encrypted version saved (AES-256-GCM). Earlier versions and approvals are unchanged."
                          : "Saved as a new version. Earlier versions and approvals are unchanged.",
                      );
                    })
                  }
                >
                  <Save size={14} /> Save version
                </Button>
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                {isEncryptedMeeting || selected?.encryption_version === 1 ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          const responses = selectedLinks.flatMap((l) => l.review_responses || []);
                          const approvedResp =
                            responses.find((r) => r.decision === "approved") || responses[0] || null;
                          const pdfBytes = await renderBriefPdf({
                            title: m.title,
                            versionId: selected?.id || versionId,
                            versionDate: selected?.created_at || m.created_at,
                            brief: content.brief,
                            branding,
                            approval: approvedResp
                              ? {
                                  decision: approvedResp.decision,
                                  name: approvedResp.name || "Client",
                                  comments: approvedResp.comments || "",
                                  section_comments: approvedResp.section_comments,
                                  created_at: approvedResp.created_at,
                                }
                              : null,
                          });
                          triggerBrowserDownload(
                            new Blob([new Uint8Array(pdfBytes)], { type: "application/pdf" }),
                            "brief.pdf",
                          );
                        })
                      }
                    >
                      <Download size={13} /> Brief PDF
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        triggerBrowserDownload(
                          new Blob([briefMarkdown(content.brief)], {
                            type: "text/markdown;charset=utf-8",
                          }),
                          "brief.md",
                        )
                      }
                    >
                      <Download size={13} /> Brief MD
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const csv = [
                          ["Task", "Owner", "Deadline", "Completed", "Source segment IDs", "Intake sources"]
                            .map(csvCell)
                            .join(","),
                          ...content.tasks.map((t) =>
                            [
                              t.text,
                              t.owner,
                              t.deadline,
                              t.completed,
                              t.segmentIds.join(" "),
                              (t.intakeRefs || []).map((r) => `${r.responseId}:${r.field}`).join(" "),
                            ]
                              .map(csvCell)
                              .join(","),
                          ),
                        ].join("\r\n");
                        triggerBrowserDownload(
                          new Blob([csv], { type: "text/csv;charset=utf-8" }),
                          "tasks.csv",
                        );
                      }}
                    >
                      <Download size={13} /> Tasks CSV
                    </Button>
                  </>
                ) : (
                  <>
                    <a
                      download
                      className="btn btn-outline btn-sm"
                      href={`/api/meetings/${id}/export?format=pdf&version=${versionId}`}
                    >
                      <Download size={13} /> Brief PDF
                    </a>
                    <a
                      download
                      className="btn btn-outline btn-sm"
                      href={`/api/meetings/${id}/export?format=brief&version=${versionId}`}
                    >
                      <Download size={13} /> Brief MD
                    </a>
                    <a
                      download
                      className="btn btn-outline btn-sm"
                      href={`/api/meetings/${id}/export?format=tasks&version=${versionId}`}
                    >
                      <Download size={13} /> Tasks CSV
                    </a>
                  </>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void action(async () => {
                      await navigator.clipboard.writeText(content.followUp);
                      setNotice(
                        "Follow-up draft copied. Review it before sending.",
                      );
                    })
                  }
                >
                  <Copy size={13} /> Follow-up
                </Button>
              </div>
              <p className="small muted" style={{ marginTop: 7 }}>
                Downloads use the selected saved version.
              </p>
              <section
                style={{
                  marginTop: 28,
                  borderTop: "1px solid var(--border)",
                  paddingTop: 20,
                }}
              >
                <div className="row between">
                  <h2>Client review</h2>
                  {data.isAdmin && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || dirty || transcriptDirty}
                      onClick={() =>
                        void action(async () => {
                          if (vaultConfigured || isEncryptedMeeting || selected?.encryption_version === 1) {
                            if (!dek) {
                              openUnlockModal();
                              throw new Error("Unlock your Zero-Knowledge Vault to create an encrypted review link.");
                            }
                            const { key, keyParam } = await generateLinkKey();
                            const snapshot = {
                              title: m.title,
                              brief: {
                                overview: content.brief.overview,
                                scope: content.brief.scope.map(({ text }) => ({ text })),
                                deliverables: content.brief.deliverables.map(({ text }) => ({ text })),
                                requirements: content.brief.requirements.map(({ text }) => ({ text })),
                                customSections: (content.brief.customSections || []).map((section) => ({
                                  key: section.key,
                                  label: section.label,
                                  items: section.items.map(({ text }) => ({ text })),
                                })),
                                openQuestions: content.brief.openQuestions,
                              },
                            };
                            const enc = await encryptJson(key, snapshot);
                            const wrappedLink = await encryptJson(dek, { k: keyParam });
                            const result = await api<{ url: string }>(
                              `meetings/${id}/share`,
                              "POST",
                              {
                                versionId,
                                encryptedBriefPayload: enc.ciphertext,
                                encryptedBriefIv: enc.iv,
                                wrappedLinkKey: wrappedLink.ciphertext,
                                wrappedLinkKeyIv: wrappedLink.iv,
                              },
                            );
                            setShareUrl(`${result.url}&k=${keyParam}`);
                            setNotice(
                              "Zero-knowledge review link created. The decryption key lives only in the URL #fragment and is never sent to ClientBrief servers.",
                            );
                          } else {
                            const result = await api<{ url: string }>(
                              `meetings/${id}/share`,
                              "POST",
                              { versionId },
                            );
                            setShareUrl(result.url);
                          }
                          await load();
                        })
                      }
                    >
                      Create review link
                    </Button>
                  )}
                </div>
                <p className="small muted" style={{ marginTop: 8 }}>
                  Only this saved brief is shared. Links expire after 7 days.
                  Anyone holding the link can respond; reviewer identity is
                  self-reported.
                </p>
                {shareUrl && (
                  <div className="stack" style={{ marginTop: 14, gap: 8 }}>
                    <label className="label">
                      New review link
                      <input
                        className="input"
                        readOnly
                        value={shareUrl}
                        onFocus={(e) => e.target.select()}
                      />
                    </label>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void action(async () => {
                          await navigator.clipboard.writeText(shareUrl);
                          setNotice("Review link copied.");
                        })
                      }
                    >
                      <Copy size={13} /> Copy link
                    </Button>
                  </div>
                )}
                {selectedLinks.map((l) => (
                  <div className="list-item" key={l.id}>
                    <div className="row between">
                      <Status
                        value={
                          l.revoked_at
                            ? "revoked"
                            : l.review_responses[0]?.decision ||
                              (Date.parse(l.expires_at) < Date.now()
                                ? "expired"
                                : "pending")
                        }
                      />
                      {data.isAdmin && !l.revoked_at && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() =>
                            void action(async () => {
                              await api(`meetings/${id}/revoke`, "POST", {
                                linkId: l.id,
                              });
                              await load();
                            })
                          }
                        >
                          Revoke link
                        </Button>
                      )}
                    </div>
                    <p className="small muted">
                      Expires {new Date(l.expires_at).toLocaleString()}
                    </p>
                    {l.review_responses.map((r, i) => (
                      <div className="stack" style={{ gap: 6, marginTop: 6 }} key={i}>
                        <p className="small">
                          {r.name} ·{" "}
                          {r.comments ||
                            (r.decision === "changes_requested"
                              ? r.section_comments?.length
                                ? "Requested changes (see section comments)"
                                : "Requested changes"
                              : "Approved without comments")}
                        </p>
                        {r.section_comments && r.section_comments.length > 0 && (
                          <ul className="section-comments-list">
                            {r.section_comments.map((sc, j) => (
                              <li key={j} className="small">
                                <strong>{sc.sectionLabel}</strong>
                                {sc.itemExcerpt ? ` ("${sc.itemExcerpt}")` : ""}: {sc.comment}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </section>
            </>
          )}
        </section>
      </div>
      {data.isAdmin && (
        <section className="card stack">
          <div>
            <h2>Recording and meeting controls</h2>
            <p className="muted small">
              Recordings remain until deleted. Deletion immediately disables
              access; background cleanup removes service artifacts.
            </p>
          </div>
          {m.cleanup_status !== "none" && (
            <p className="small">Cleanup: {m.cleanup_status}</p>
          )}
          <div className="row">
            {!m.recording_deleted && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setDeleteKind("recording")}
              >
                <Trash2 size={14} /> Delete recording only
              </Button>
            )}
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => setDeleteKind("meeting")}
            >
              <Trash2 size={14} /> Delete entire meeting
            </Button>
          </div>
          {deleteKind && (
            <div className="notice error stack">
              <p>
                {deleteKind === "meeting"
                  ? "Permanently remove the transcript, all output versions, client review links, and recording?"
                  : "Remove the recording and disable playback? The transcript and generated work will remain."}
              </p>
              <div className="row">
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() =>
                    void action(async () => {
                      await api(
                        `meetings/${id}${deleteKind === "recording" ? "/recording" : ""}`,
                        "DELETE",
                      );
                      if (deleteKind === "meeting") {
                        if (refreshWorkspace) await refreshWorkspace();
                        router.push("/app/meetings");
                      } else {
                        setDeleteKind(null);
                        await load();
                      }
                    })
                  }
                >
                  Confirm deletion
                </Button>
                <Button variant="outline" onClick={() => setDeleteKind(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
