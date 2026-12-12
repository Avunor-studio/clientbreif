"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { Upload as TusUpload } from "tus-js-client";
import { Upload, ArrowLeft, FileAudio, KeyRound, Pause, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "./ui/button";
import { PaywallModal } from "./paywall-modal";
import type { Bootstrap } from "./workspace";
import { useVault } from "./vault-context";
import { api, ApiError } from "@/lib/browser-api";
import { validateUpload, type Meeting } from "@/lib/model";
import { tusAuthorization } from "@/lib/upload-auth";
function duration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const media = document.createElement("video");
    const url = URL.createObjectURL(file);
    media.preload = "metadata";
    media.src = url;
    const finish = () => {
      URL.revokeObjectURL(url);
      media.removeAttribute("src");
    };
    media.onloadedmetadata = () => {
      const d = media.duration;
      finish();
      resolve(d);
    };
    media.onerror = () => {
      finish();
      reject(
        new Error(
          "This recording cannot be read by your browser. Convert it to a supported format.",
        ),
      );
    };
  });
}
export function UploadMeeting({
  data,
  refresh,
}: {
  data: Bootstrap;
  refresh?: () => Promise<void>;
}) {
  const router = useRouter();
  const { getToken } = useAuth();
  const {
    isConfigured: vaultConfigured,
    isUnlocked: vaultUnlocked,
    vault,
    openUnlockModal,
  } = useVault();
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [uploaded, setUploaded] = useState(false);
  const [languageMode, setLanguageMode] = useState<"en" | "auto">("en");
  const [outputLanguage, setOutputLanguage] = useState<"en" | "source">("en");
  const [visibility, setVisibility] = useState<"workspace" | "private">("workspace");
  const tus = useRef<TusUpload | null>(null);
  const pauseUploadRef = useRef<(() => void) | null>(null);
  const unmountedRef = useRef(false);
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      pauseUploadRef.current = null;
      void tus.current?.abort();
    };
  }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    if (!file) return;
    setError("");
    setBusy(true);
    let wasPaused = false;
    try {
      let m = meeting;
      if (!m) {
        setStage("Checking recording");
        const d = await duration(file);
        validateUpload(file.name, file.size, file.type, d);
        m = await api<Meeting>("meetings", "POST", {
          title: fields.get("title"),
          project_id: fields.get("project_id"),
          name: file.name,
          size: file.size,
          mime: file.type,
          duration: d,
          consent: fields.get("consent") === "on",
          language_mode: languageMode,
          output_language: outputLanguage,
          visibility,
        });
        if (unmountedRef.current) return;
        setMeeting(m);
      }
      if (!uploaded) {
        setStage("Uploading recording");
        const completed = await new Promise<boolean>((resolve, reject) => {
          let settled = false;
          pauseUploadRef.current = () => {
            if (settled) return;
            settled = true;
            wasPaused = true;
            resolve(false);
          };
          const upload = new TusUpload(file, {
            endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(".supabase.co", ".storage.supabase.co")}/storage/v1/upload/resumable`,
            ...tusAuthorization(getToken),
            uploadDataDuringCreation: true,
            removeFingerprintOnSuccess: true,
            chunkSize: 6 * 1024 * 1024,
            retryDelays: [0, 3000, 5000, 10000],
            metadata: {
              bucketName: "recordings",
              objectName: m!.recording_path!,
              contentType: file.type,
              cacheControl: "3600",
            },
            fingerprint: async () =>
              `clientbrief-${m!.id}-${file.size}-${file.lastModified}`,
            onError: (err) => {
              if (settled) return;
              settled = true;
              reject(err);
            },
            onProgress: (sent, total) =>
              setProgress(Math.round((sent / total) * 100)),
            onSuccess: () => {
              if (settled) return;
              settled = true;
              resolve(true);
            },
          });
          tus.current = upload;
          upload
            .findPreviousUploads()
            .then((previous) => {
              if (settled || unmountedRef.current) return;
              if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
              upload.start();
            })
            .catch((err) => {
              if (settled) return;
              settled = true;
              reject(err);
            });
        });
        pauseUploadRef.current = null;
        if (!completed || unmountedRef.current) {
          setBusy(false);
          if (wasPaused) setStage("Upload paused");
          return;
        }
        setUploaded(true);
      }
      if (unmountedRef.current) return;
      setStage("Starting transcription");
      await api(`meetings/${m.id}/process`, "POST", {});
      if (refresh) void refresh();
      if (unmountedRef.current) return;
      // Client-side navigation preserves the in-memory Vault DEK so auto-sealing runs seamlessly.
      router.push(`/app/meetings/${m.id}`);
    } catch (e) {
      pauseUploadRef.current = null;
      if (unmountedRef.current) return;
      if (e instanceof ApiError && e.status === 402) {
        setPaywallOpen(true);
      }
      setError((e as Error).message);
      setBusy(false);
      setStage(
        uploaded ? "Ready to start transcription" : "Upload paused or failed",
      );
    }
  }
  if (!data.projects.length)
    return (
      <section className="card empty">
        <FileAudio size={30} />
        <h1>First, give your meeting a home</h1>
        <p className="muted">
          Create a client and project before uploading a recording.
        </p>
        <Button asChild>
          <Link href="/app/projects" prefetch={false}>Create a project</Link>
        </Button>
      </section>
    );
  return (
    <div className="stack" style={{ maxWidth: 780, margin: "0 auto" }}>
      <Link href="/app" prefetch={false} className="muted small row">
        <ArrowLeft size={15} /> Back to overview
      </Link>
      <div className="page-title">
        <h1>Upload a meeting</h1>
        <p className="muted">
          Choose a client project and bring its audio or video recording.
        </p>
      </div>
      <div className="notice row between" style={{ gap: 10, flexWrap: "wrap" }}>
        <span>
          {data.allowance.remainingSeconds > 0
            ? `Available recording time: ${Math.floor(data.allowance.remainingSeconds / 60)} min ${data.allowance.remainingSeconds % 60} sec.`
            : "Your workspace has no recording time available right now."}{" "}
          <Link href="/app/settings" prefetch={false}>View workspace plan</Link>
        </span>
        {data.allowance.remainingSeconds === 0 && (
          <Button type="button" size="sm" onClick={() => setPaywallOpen(true)}>
            <Sparkles size={14} /> Upgrade to Pro
          </Button>
        )}
      </div>
      <form className="card stack" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          <label className="label">
            Meeting title
            <input
              className="input"
              name="title"
              placeholder="e.g. Website discovery call"
              required
              maxLength={200}
              disabled={!!meeting}
            />
          </label>
          <label className="label">
            Client project
            <select name="project_id" required disabled={!!meeting}>
              {data.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {data.clients.find((c) => c.id === p.client_id)?.name} /{" "}
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="dropzone">
          <Upload size={30} />
          <h2>Choose your meeting recording</h2>
          <p className="muted small" style={{ marginTop: 7 }}>
            MP3, WAV, M4A, MP4 or WebM · Up to 250 MB / 60 minutes
          </p>
          <label className="label" style={{ alignItems: "center" }}>
            <span className="sr-only">Recording file</span>
            <input
              type="file"
              accept=".mp3,.wav,.m4a,.mp4,.webm"
              required={!meeting}
              disabled={busy || !!meeting}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError("");
              }}
            />
          </label>
          {file && (
            <p className="small" style={{ marginTop: 10 }}>
              {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB
            </p>
          )}
        </div>
        <div className="form-grid">
          <label className="label">
            Spoken language
            <select
              name="language_mode"
              disabled={busy || !!meeting}
              value={languageMode}
              onChange={(e) => setLanguageMode(e.target.value as "en" | "auto")}
            >
              <option value="en">English (faster, fixed)</option>
              <option value="auto">Auto-detect language</option>
            </select>
          </label>
          <label className="label">
            Brief output language
            <select
              name="output_language"
              disabled={busy || !!meeting}
              value={outputLanguage}
              onChange={(e) => setOutputLanguage(e.target.value as "en" | "source")}
            >
              <option value="en">English (translate if non-English)</option>
              <option value="source">Match spoken language</option>
            </select>
          </label>
        </div>
        <label className="label">
          Meeting privacy
          <select
            name="visibility"
            disabled={busy || !!meeting}
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as "workspace" | "private")}
          >
            <option value="workspace">Workspace members (standard agency access)</option>
            <option value="private">Private (only me &amp; workspace admins)</option>
          </select>
        </label>
        {vaultConfigured && (
          <div className={`notice ${vaultUnlocked ? "success" : ""} row between`} style={{ gap: 10, flexWrap: "wrap" }}>
            <span className="row" style={{ gap: 8 }}>
              <ShieldCheck size={16} aria-hidden="true" />
              <span>
                <strong>Zero-Knowledge Vault active:</strong> AssemblyAI copy is deleted immediately after transcription
                {vault?.auto_delete_audio
                  ? ", raw audio is auto-purged from Storage,"
                  : " (raw audio retention is enabled in Settings — audio stays in private Storage until deleted),"} and transcripts/briefs are AES-256-GCM encrypted in your browser.
              </span>
            </span>
            {!vaultUnlocked && (
              <Button type="button" size="sm" variant="outline" onClick={openUnlockModal}>
                <KeyRound size={14} /> Unlock vault
              </Button>
            )}
          </div>
        )}
        <p className="notice">
          {languageMode === "auto"
            ? "AssemblyAI automatic language detection will identify the spoken language. Video processing uses spoken audio, not visual content."
            : "English transcription selected. Switch Spoken language to Auto-detect for non-English calls. Video processing uses spoken audio, not visual content."}
        </p>
        <label className="check">
          <input
            type="checkbox"
            name="consent"
            required
            disabled={!!meeting}
            defaultChecked={!!meeting}
          />
          I have permission to upload and process this recording, including
          consent from meeting participants where required.
        </label>
        <p className="muted small">
          Recordings stay private to your agency and remain until you delete
          them.
        </p>
        {(busy || meeting) && (
          <div aria-live="polite">
            <div className="row between small">
              <span>{stage}</span>
              <span>{progress}%</span>
            </div>
            <div
              className="progress-track"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Recording upload"
            >
              <div
                className="progress-fill"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        <div className="row">
          <Button disabled={busy || !file || (!meeting && data.allowance.remainingSeconds === 0)}>
            <Upload size={16} />
            {busy
              ? "Working…"
              : meeting
                ? "Resume / retry"
                : "Upload and transcribe"}
          </Button>
          {busy && stage === "Uploading recording" && (
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                await tus.current?.abort();
                pauseUploadRef.current?.();
                setBusy(false);
                setStage("Upload paused");
              }}
            >
              {" "}
              <Pause size={14} /> Pause
            </Button>
          )}
          {meeting && (
            <Button asChild variant="ghost">
              <Link href={`/app/meetings/${meeting.id}`} prefetch={false}>Open meeting</Link>
            </Button>
          )}
        </div>
      </form>
      <PaywallModal
        open={paywallOpen}
        trigger={
          Date.parse(data.allowance.endsAt) <= Date.now()
            ? "trial_expired"
            : "limit_reached"
        }
        orgId={data.orgId}
        isAdmin={data.isAdmin}
        allowance={data.allowance}
        billing={data.billing}
        meetingsCount={data.meetings.length}
        onClose={() => setPaywallOpen(false)}
        onUpgraded={async () => {
          if (refresh) await refresh();
        }}
      />
    </div>
  );
}
