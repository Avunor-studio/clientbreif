"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { KeyRound, Lock, ShieldCheck, X } from "lucide-react";
import { Button } from "./ui/button";
import {
  createVaultBundle,
  unlockVaultWithSecret,
} from "@/lib/crypto-vault";
import { api } from "@/lib/browser-api";
import type { WorkspaceVaultMeta } from "@/lib/vault-model";

type VaultContextValue = {
  vault: WorkspaceVaultMeta | null;
  isConfigured: boolean;
  isUnlocked: boolean;
  dek: CryptoKey | null;
  setActiveDek: (key: CryptoKey | null) => void;
  lockVault: () => void;
  unlockWithSecret: (secret: string, mode: "passphrase" | "recovery") => Promise<CryptoKey>;
  setupVault: (passphrase: string, autoDeleteAudio: boolean) => Promise<{ recoveryKey: string; vault: WorkspaceVaultMeta }>;
  openUnlockModal: () => void;
};

const VaultContext = createContext<VaultContextValue>({
  vault: null,
  isConfigured: false,
  isUnlocked: false,
  dek: null,
  setActiveDek: () => {},
  lockVault: () => {},
  unlockWithSecret: async () => {
    throw new Error("Vault provider is not mounted.");
  },
  setupVault: async () => {
    throw new Error("Vault provider is not mounted.");
  },
  openUnlockModal: () => {},
});

export function useVault() {
  return useContext(VaultContext);
}

export function VaultProvider({
  orgId,
  vault,
  refresh,
  children,
}: {
  orgId: string | null | undefined;
  vault: WorkspaceVaultMeta | null;
  refresh: () => Promise<void>;
  children: ReactNode;
}) {
  // Never persist DEK in localStorage, sessionStorage, or cookies — RAM only.
  const [dek, setDek] = useState<CryptoKey | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<"passphrase" | "recovery">("passphrase");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lastOrgId = useRef<string | null | undefined>(orgId);
  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!modalOpen) {
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
      return;
    }
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setModalOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [modalOpen]);

  useEffect(() => {
    if (lastOrgId.current !== orgId) {
      lastOrgId.current = orgId;
      setDek(null);
      setModalOpen(false);
      setSecret("");
      setError("");
    }
  }, [orgId]);

  const lockVault = useCallback(() => {
    setDek(null);
    setSecret("");
    setError("");
  }, []);

  const unlockWithSecret = useCallback(
    async (rawSecret: string, unlockMode: "passphrase" | "recovery") => {
      if (!vault) throw new Error("Zero-knowledge vault is not configured for this workspace.");
      const key = await unlockVaultWithSecret(vault, rawSecret, unlockMode);
      setDek(key);
      return key;
    },
    [vault],
  );

  const setupVault = useCallback(
    async (passphrase: string, autoDeleteAudio: boolean) => {
      const bundle = await createVaultBundle(passphrase);
      const res = await api<{ vault: WorkspaceVaultMeta }>("vault", "POST", {
        ...bundle.record,
        auto_delete_audio: autoDeleteAudio,
      });
      setDek(bundle.dek);
      await refresh();
      return { recoveryKey: bundle.recoveryKey, vault: res.vault };
    },
    [refresh],
  );

  async function handleModalSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await unlockWithSecret(secret, mode);
      setSecret("");
      setModalOpen(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const openUnlockModal = useCallback(() => {
    setError("");
    setModalOpen(true);
  }, []);

  const contextValue = useMemo<VaultContextValue>(
    () => ({
      vault,
      isConfigured: Boolean(vault),
      isUnlocked: Boolean(vault && dek),
      dek,
      setActiveDek: setDek,
      lockVault,
      unlockWithSecret,
      setupVault,
      openUnlockModal,
    }),
    [vault, dek, lockVault, unlockWithSecret, setupVault, openUnlockModal],
  );

  return (
    <VaultContext.Provider value={contextValue}>
      {children}
      {modalOpen && vault && (
        <div
          className="vault-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-unlock-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div ref={modalRef} tabIndex={-1} className="vault-modal card stack">
            <div className="row between">
              <h2 id="vault-unlock-title" className="row" style={{ gap: 8 }}>
                <Lock size={18} aria-hidden="true" /> Unlock encrypted workspace
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Close unlock dialog"
                onClick={() => setModalOpen(false)}
              >
                <X size={16} />
              </Button>
            </div>
            <p className="small muted">
              Decryption happens locally in your browser using AES-256-GCM. Your key stays in memory only and is never sent to ClientBrief servers.
            </p>
            <div className="tabs" role="tablist" aria-label="Unlock method">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "passphrase"}
                className={mode === "passphrase" ? "active" : ""}
                onClick={() => {
                  setMode("passphrase");
                  setSecret("");
                  setError("");
                }}
              >
                Workspace passphrase
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "recovery"}
                className={mode === "recovery" ? "active" : ""}
                onClick={() => {
                  setMode("recovery");
                  setSecret("");
                  setError("");
                }}
              >
                Recovery key
              </button>
            </div>
            {error && (
              <p className="notice error" role="alert">
                {error}
              </p>
            )}
            <form className="stack" onSubmit={(e) => void handleModalSubmit(e)}>
              <label className="label">
                {mode === "passphrase" ? "Passphrase" : "Recovery key (CBK-...)"}
                <input
                  className="input"
                  type={mode === "passphrase" ? "password" : "text"}
                  autoComplete="off"
                  required
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder={
                    mode === "passphrase"
                      ? "Enter workspace vault passphrase"
                      : "CBK-XXXXXXXX-XXXXXXXX-..."
                  }
                />
              </label>
              <div className="row between">
                <span className="small muted row" style={{ gap: 6 }}>
                  <ShieldCheck size={14} aria-hidden="true" /> Zero-knowledge key
                </span>
                <Button disabled={busy || !secret.trim()}>
                  <KeyRound size={15} /> {busy ? "Unlocking…" : "Unlock"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </VaultContext.Provider>
  );
}
