"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Copy,
  Download,
  KeyRound,
  Lock,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { Button } from "./ui/button";
import { useVault } from "./vault-context";
import { api } from "@/lib/browser-api";
import { rotateVaultPassphrase } from "@/lib/crypto-vault";
import type { SecurityAuditLog, WorkspaceVaultMeta } from "@/lib/vault-model";

function downloadRecoveryKeyFile(key: string) {
  const body = [
    "ClientBrief Zero-Knowledge Workspace Recovery Key",
    "=================================================",
    "",
    `Recovery Key: ${key}`,
    `Generated: ${new Date().toISOString()}`,
    "",
    "IMPORTANT:",
    "- ClientBrief uses end-to-end zero-knowledge encryption (AES-256-GCM).",
    "- Neither ClientBrief nor its database administrators can decrypt your data.",
    "- Store this key in your agency password manager (e.g. 1Password).",
    "- If you lose both your workspace passphrase and this recovery key, encrypted",
    "  meetings cannot be recovered by anyone.",
    "",
  ].join("\n");
  const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "clientbrief-recovery-key.txt";
  a.click();
  URL.revokeObjectURL(url);
}

const auditLabels: Record<string, string> = {
  vault_initialized: "Zero-knowledge vault enabled",
  vault_rotated: "Workspace passphrase rotated",
  vault_settings_updated: "Vault retention policy updated",
  recording_purged: "Raw audio recording purged",
  encrypted_transcript_saved: "Encrypted transcript saved",
  encrypted_version_saved: "Encrypted brief version saved",
  review_link_created: "Client review link created",
  review_link_revoked: "Client review link revoked",
  meeting_visibility_updated: "Meeting privacy updated",
  meeting_deleted: "Meeting deleted",
  subscription_synced: "Workspace subscription synced",
};

export function SecurityVaultCard({
  isAdmin,
  refresh,
}: {
  isAdmin: boolean;
  refresh: () => Promise<void>;
}) {
  const {
    vault,
    isConfigured,
    isUnlocked,
    setupVault,
    lockVault,
    openUnlockModal,
    setActiveDek,
  } = useVault();

  const [auditLogs, setAuditLogs] = useState<SecurityAuditLog[]>([]);
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [autoDeleteAudio, setAutoDeleteAudio] = useState(
    vault?.auto_delete_audio ?? true,
  );
  const [recoveryKeyShown, setRecoveryKeyShown] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  const [rotateOpen, setRotateOpen] = useState(false);
  const [rotateMode, setRotateMode] = useState<"passphrase" | "recovery">("passphrase");
  const [currentSecret, setCurrentSecret] = useState("");
  const [newPassphrase, setNewPassphrase] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadAudit = useCallback(async () => {
    try {
      const res = await api<{
        vault: WorkspaceVaultMeta | null;
        auditLogs: SecurityAuditLog[];
      }>("vault");
      setAuditLogs(res.auditLogs || []);
      if (res.vault) setAutoDeleteAudio(res.vault.auto_delete_audio);
    } catch {
      // Non-fatal if migration hasn't run yet.
    }
  }, []);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit, vault?.updated_at]);

  async function handleEnableVault(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (passphrase.trim().length < 12) {
      setError("Use a passphrase of at least 12 characters.");
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError("Passphrases do not match.");
      return;
    }
    if (!acknowledged) {
      setError("Confirm that you understand lost passphrases and recovery keys cannot be reset by ClientBrief.");
      return;
    }
    setBusy(true);
    try {
      const result = await setupVault(passphrase, autoDeleteAudio);
      setRecoveryKeyShown(result.recoveryKey);
      setPassphrase("");
      setConfirmPassphrase("");
      setNotice("Zero-knowledge vault enabled. Save your Recovery Key below before leaving this page.");
      await loadAudit();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleAutoDelete(next: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("vault", "PATCH", { auto_delete_audio: next });
      setAutoDeleteAudio(next);
      await refresh();
      await loadAudit();
      setNotice(
        next
          ? "Raw audio recordings will be automatically purged right after transcription."
          : "Recordings will stay in private Storage until manually deleted.",
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRotatePassphrase(e: React.FormEvent) {
    e.preventDefault();
    if (!vault) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const rotated = await rotateVaultPassphrase(
        vault,
        currentSecret,
        rotateMode,
        newPassphrase,
      );
      await api("vault", "PATCH", rotated.update);
      setActiveDek(rotated.dek);
      setRecoveryKeyShown(rotated.recoveryKey);
      setCurrentSecret("");
      setNewPassphrase("");
      setRotateOpen(false);
      await refresh();
      await loadAudit();
      setNotice("Passphrase rotated and a new Recovery Key was generated. Save it now.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div className="row between" style={{ flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 className="row" style={{ gap: 8 }}>
            <ShieldCheck size={18} aria-hidden="true" /> Zero-knowledge encryption &amp; privacy
          </h2>
          <p className="muted small">
            Encrypt transcripts, briefs, tasks, and shared review links in your browser with AES-256-GCM so nobody—not even ClientBrief administrators—can read your client data in the database.
          </p>
        </div>
        {isConfigured && (
          <div className="row" style={{ gap: 8 }}>
            <span className={`vault-pill ${isUnlocked ? "unlocked" : "locked"}`}>
              {isUnlocked ? <Unlock size={12} /> : <Lock size={12} />}
              {isUnlocked ? "Vault unlocked" : "Vault locked"}
            </span>
            {isUnlocked ? (
              <Button type="button" variant="outline" size="sm" onClick={lockVault}>
                <Lock size={14} /> Lock
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={openUnlockModal}>
                <KeyRound size={14} /> Unlock
              </Button>
            )}
          </div>
        )}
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

      {recoveryKeyShown && (
        <div className="vault-recovery-box stack ph-no-capture">
          <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
            <strong>Save your Recovery Key (shown once)</strong>
            <div className="row" style={{ gap: 6 }}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void navigator.clipboard.writeText(recoveryKeyShown)}
              >
                <Copy size={13} /> Copy
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => downloadRecoveryKeyFile(recoveryKeyShown)}
              >
                <Download size={13} /> Download .txt
              </Button>
            </div>
          </div>
          <code className="vault-recovery-code">{recoveryKeyShown}</code>
          <p className="small muted">
            Store this in your agency password manager. If your team forgets the workspace passphrase and loses this key, encrypted transcripts and briefs cannot be recovered by anyone.
          </p>
        </div>
      )}

      {!isConfigured ? (
        !isAdmin ? (
          <p className="small muted">
            Zero-knowledge vault is not enabled yet. Ask an agency admin to configure a workspace encryption passphrase.
          </p>
        ) : (
          <form className="stack" onSubmit={(e) => void handleEnableVault(e)}>
            <div className="form-grid">
              <label className="label">
                Workspace encryption passphrase (12+ chars)
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  required
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Enter a strong agency passphrase"
                />
              </label>
              <label className="label">
                Confirm passphrase
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  required
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  placeholder="Re-enter passphrase"
                />
              </label>
            </div>
            <label className="row small" style={{ gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={autoDeleteAudio}
                onChange={(e) => setAutoDeleteAudio(e.target.checked)}
              />
              <span>
                <strong>Zero audio retention (recommended):</strong> automatically purge raw audio from Storage and AssemblyAI right after transcription completes.
              </span>
            </label>
            <label className="row small" style={{ gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
              />
              <span>
                I understand ClientBrief never stores my passphrase or decryption key—if we lose both our passphrase and Recovery Key, encrypted data cannot be recovered.
              </span>
            </label>
            <div className="row">
              <Button disabled={busy}>
                <ShieldCheck size={15} /> {busy ? "Generating AES-256-GCM keys…" : "Enable zero-knowledge vault"}
              </Button>
            </div>
          </form>
        )
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          <div className="vault-status-grid">
            <div className="vault-stat">
              <span className="small muted">Cipher &amp; KDF</span>
              <strong>AES-256-GCM · PBKDF2 ({(vault?.kdf_iterations || 600000).toLocaleString()} iter)</strong>
            </div>
            <div className="vault-stat">
              <span className="small muted">Key version</span>
              <strong>v{vault?.key_version || 1} · Client-held only</strong>
            </div>
            <div className="vault-stat">
              <span className="small muted">Third-party retention</span>
              <strong>AssemblyAI auto-deleted on commit</strong>
            </div>
          </div>

          <div className="row between" style={{ flexWrap: "wrap", gap: 10 }}>
            <label className="row small" style={{ gap: 8, cursor: isAdmin ? "pointer" : "default" }}>
              <input
                type="checkbox"
                disabled={!isAdmin || busy}
                checked={autoDeleteAudio}
                onChange={(e) => void toggleAutoDelete(e.target.checked)}
              />
              <span>
                <strong>Auto-delete raw audio after transcription</strong> (zero unencrypted audio stored at rest)
              </span>
            </label>
            {isAdmin && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRotateOpen((v) => !v)}
              >
                <KeyRound size={14} /> {rotateOpen ? "Cancel rotation" : "Rotate passphrase"}
              </Button>
            )}
          </div>

          {rotateOpen && isAdmin && (
            <form className="vault-rotate-box stack" onSubmit={(e) => void handleRotatePassphrase(e)}>
              <div className="row" style={{ gap: 8 }}>
                <label className="small row" style={{ gap: 6 }}>
                  <input
                    type="radio"
                    name="rotateMode"
                    checked={rotateMode === "passphrase"}
                    onChange={() => setRotateMode("passphrase")}
                  />
                  Use current passphrase
                </label>
                <label className="small row" style={{ gap: 6 }}>
                  <input
                    type="radio"
                    name="rotateMode"
                    checked={rotateMode === "recovery"}
                    onChange={() => setRotateMode("recovery")}
                  />
                  Use recovery key
                </label>
              </div>
              <div className="form-grid">
                <label className="label">
                  {rotateMode === "passphrase" ? "Current passphrase" : "Current recovery key"}
                  <input
                    className="input"
                    type={rotateMode === "passphrase" ? "password" : "text"}
                    required
                    value={currentSecret}
                    onChange={(e) => setCurrentSecret(e.target.value)}
                  />
                </label>
                <label className="label">
                  New passphrase (12+ chars)
                  <input
                    className="input"
                    type="password"
                    minLength={12}
                    required
                    value={newPassphrase}
                    onChange={(e) => setNewPassphrase(e.target.value)}
                  />
                </label>
              </div>
              <div className="row">
                <Button disabled={busy}>
                  {busy ? "Re-wrapping key…" : "Save new passphrase"}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}

      {auditLogs.length > 0 && (
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          <h3 className="small" style={{ textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted-foreground)" }}>
            Recent security audit log
          </h3>
          <div className="vault-audit-list">
            {auditLogs.slice(0, 8).map((entry) => (
              <div className="vault-audit-row row between" key={entry.id}>
                <span className="small">
                  <strong>{auditLabels[entry.action] || entry.action}</strong>
                  {entry.resource_id ? ` · ${entry.resource_id.slice(0, 8)}` : ""}
                </span>
                <span className="small muted">
                  {new Date(entry.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
