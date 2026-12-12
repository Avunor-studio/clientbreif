import {
  VAULT_KDF_ITERATIONS,
  type WorkspaceVaultMeta,
} from "./vault-model";

export type EncryptedBlob = {
  ciphertext: string;
  iv: string;
};

export type VaultCreationBundle = {
  dek: CryptoKey;
  recoveryKey: string;
  record: {
    kdf_salt: string;
    kdf_iterations: number;
    wrapped_dek: string;
    wrapped_dek_iv: string;
    recovery_wrapped_dek: string;
    recovery_wrapped_dek_iv: string;
  };
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      "Web Crypto API is unavailable. Use HTTPS or localhost to unlock encrypted workspaces.",
    );
  }
  return subtle;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(length);
  const bytes = new Uint8Array(buf);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const trimmed = input.trim();
  if (!trimmed || !/^[A-Za-z0-9+/_-]*={0,2}$/.test(trimmed)) {
    throw new Error("Invalid base64url input.");
  }
  const unpadded = trimmed.replace(/=+$/, "");
  if (unpadded.length % 4 === 1) {
    throw new Error("Invalid base64url input.");
  }
  const clean = unpadded.replace(/-/g, "+").replace(/_/g, "/");
  const pad = clean.length % 4 ? "=".repeat(4 - (clean.length % 4)) : "";
  if (typeof Buffer !== "undefined") {
    const nodeBuf = Buffer.from(clean + pad, "base64");
    const ab = new ArrayBuffer(nodeBuf.byteLength);
    new Uint8Array(ab).set(nodeBuf);
    return new Uint8Array(ab);
  }
  const binary = atob(clean + pad);
  const ab = new ArrayBuffer(binary.length);
  const out = new Uint8Array(ab);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function normalizeRecoveryKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-F0-9]/g, "");
}

export function generateRecoveryKey(): string {
  const raw = randomBytes(32);
  let hex = "";
  for (const byte of raw) {
    hex += byte.toString(16).padStart(2, "0").toUpperCase();
  }
  const groups = hex.match(/.{1,8}/g) || [hex];
  return `CBK-${groups.join("-")}`;
}

export async function generateWorkspaceKey(extractable = true): Promise<CryptoKey> {
  return getSubtle().generateKey(
    { name: "AES-GCM", length: 256 },
    extractable,
    ["encrypt", "decrypt"],
  );
}

export async function deriveKekFromSecret(
  secret: string,
  saltB64: string,
  iterations = VAULT_KDF_ITERATIONS,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: base64UrlToBytes(saltB64),
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey", "encrypt", "decrypt"],
  );
}

async function wrapKeyWithKek(dek: CryptoKey, kek: CryptoKey): Promise<EncryptedBlob> {
  const iv = randomBytes(12);
  const wrapped = await getSubtle().wrapKey("raw", dek, kek, {
    name: "AES-GCM",
    iv,
  });
  return {
    ciphertext: bytesToBase64Url(new Uint8Array(wrapped)),
    iv: bytesToBase64Url(iv),
  };
}

async function unwrapKeyWithKek(
  wrappedB64: string,
  ivB64: string,
  kek: CryptoKey,
  extractable = false,
): Promise<CryptoKey> {
  try {
    return await getSubtle().unwrapKey(
      "raw",
      base64UrlToBytes(wrappedB64),
      kek,
      { name: "AES-GCM", iv: base64UrlToBytes(ivB64) },
      { name: "AES-GCM", length: 256 },
      extractable,
      ["encrypt", "decrypt"],
    );
  } catch {
    throw new Error("Incorrect passphrase or recovery key.");
  }
}

export async function createVaultBundle(
  passphrase: string,
  iterations = VAULT_KDF_ITERATIONS,
): Promise<VaultCreationBundle> {
  if (passphrase.trim().length < 12) {
    throw new Error("Passphrase must be at least 12 characters long.");
  }
  const salt = bytesToBase64Url(randomBytes(16));
  const recoveryKey = generateRecoveryKey();
  const extractableDek = await generateWorkspaceKey(true);
  const [passKek, recoveryKek] = await Promise.all([
    deriveKekFromSecret(passphrase, salt, iterations),
    deriveKekFromSecret(normalizeRecoveryKey(recoveryKey), salt, iterations),
  ]);
  const [passWrapped, recoveryWrapped] = await Promise.all([
    wrapKeyWithKek(extractableDek, passKek),
    wrapKeyWithKek(extractableDek, recoveryKek),
  ]);
  // Re-import as non-extractable for active in-memory workspace usage.
  const rawDek = await getSubtle().exportKey("raw", extractableDek);
  const dek = await getSubtle().importKey(
    "raw",
    rawDek,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return {
    dek,
    recoveryKey,
    record: {
      kdf_salt: salt,
      kdf_iterations: iterations,
      wrapped_dek: passWrapped.ciphertext,
      wrapped_dek_iv: passWrapped.iv,
      recovery_wrapped_dek: recoveryWrapped.ciphertext,
      recovery_wrapped_dek_iv: recoveryWrapped.iv,
    },
  };
}

export async function unlockVaultWithSecret(
  vault: Pick<
    WorkspaceVaultMeta,
    | "kdf_salt"
    | "kdf_iterations"
    | "wrapped_dek"
    | "wrapped_dek_iv"
    | "recovery_wrapped_dek"
    | "recovery_wrapped_dek_iv"
  >,
  secret: string,
  mode: "passphrase" | "recovery" = "passphrase",
): Promise<CryptoKey> {
  const cleanSecret = mode === "recovery" ? normalizeRecoveryKey(secret) : secret;
  if (!cleanSecret) {
    throw new Error(
      mode === "recovery"
        ? "Enter your recovery key."
        : "Enter your workspace passphrase.",
    );
  }
  const kek = await deriveKekFromSecret(
    cleanSecret,
    vault.kdf_salt,
    vault.kdf_iterations,
  );
  return mode === "recovery"
    ? unwrapKeyWithKek(vault.recovery_wrapped_dek, vault.recovery_wrapped_dek_iv, kek, false)
    : unwrapKeyWithKek(vault.wrapped_dek, vault.wrapped_dek_iv, kek, false);
}

export async function rotateVaultPassphrase(
  vault: Pick<
    WorkspaceVaultMeta,
    | "kdf_salt"
    | "kdf_iterations"
    | "wrapped_dek"
    | "wrapped_dek_iv"
    | "recovery_wrapped_dek"
    | "recovery_wrapped_dek_iv"
  >,
  currentSecret: string,
  currentMode: "passphrase" | "recovery",
  newPassphrase: string,
): Promise<{
  dek: CryptoKey;
  recoveryKey: string;
  update: {
    kdf_salt: string;
    kdf_iterations: number;
    wrapped_dek: string;
    wrapped_dek_iv: string;
    recovery_wrapped_dek: string;
    recovery_wrapped_dek_iv: string;
  };
}> {
  if (newPassphrase.trim().length < 12) {
    throw new Error("New passphrase must be at least 12 characters long.");
  }
  const cleanCurrent =
    currentMode === "recovery" ? normalizeRecoveryKey(currentSecret) : currentSecret;
  if (!cleanCurrent) {
    throw new Error(
      currentMode === "recovery"
        ? "Enter your recovery key."
        : "Enter your workspace passphrase.",
    );
  }
  const oldKek = await deriveKekFromSecret(
    cleanCurrent,
    vault.kdf_salt,
    vault.kdf_iterations,
  );
  const extractableDek =
    currentMode === "recovery"
      ? await unwrapKeyWithKek(
          vault.recovery_wrapped_dek,
          vault.recovery_wrapped_dek_iv,
          oldKek,
          true,
        )
      : await unwrapKeyWithKek(vault.wrapped_dek, vault.wrapped_dek_iv, oldKek, true);

  const newSalt = bytesToBase64Url(randomBytes(16));
  const newRecoveryKey = generateRecoveryKey();
  const [newPassKek, newRecoveryKek] = await Promise.all([
    deriveKekFromSecret(newPassphrase, newSalt, vault.kdf_iterations),
    deriveKekFromSecret(
      normalizeRecoveryKey(newRecoveryKey),
      newSalt,
      vault.kdf_iterations,
    ),
  ]);
  const [passWrapped, recoveryWrapped] = await Promise.all([
    wrapKeyWithKek(extractableDek, newPassKek),
    wrapKeyWithKek(extractableDek, newRecoveryKek),
  ]);
  const rawDek = await getSubtle().exportKey("raw", extractableDek);
  const dek = await getSubtle().importKey(
    "raw",
    rawDek,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return {
    dek,
    recoveryKey: newRecoveryKey,
    update: {
      kdf_salt: newSalt,
      kdf_iterations: vault.kdf_iterations,
      wrapped_dek: passWrapped.ciphertext,
      wrapped_dek_iv: passWrapped.iv,
      recovery_wrapped_dek: recoveryWrapped.ciphertext,
      recovery_wrapped_dek_iv: recoveryWrapped.iv,
    },
  };
}

export async function encryptBytes(
  key: CryptoKey,
  data: ArrayBuffer | Uint8Array,
): Promise<EncryptedBlob> {
  const iv = randomBytes(12);
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  const encrypted = await getSubtle().encrypt(
    { name: "AES-GCM", iv },
    key,
    copy,
  );
  return {
    ciphertext: bytesToBase64Url(new Uint8Array(encrypted)),
    iv: bytesToBase64Url(iv),
  };
}

export async function decryptBytes(
  key: CryptoKey,
  blob: EncryptedBlob,
): Promise<Uint8Array> {
  try {
    const plain = await getSubtle().decrypt(
      { name: "AES-GCM", iv: base64UrlToBytes(blob.iv) },
      key,
      base64UrlToBytes(blob.ciphertext),
    );
    return new Uint8Array(plain);
  } catch {
    throw new Error("Unable to decrypt data with this key. The key may be wrong or the data was altered.");
  }
}

export async function encryptJson<T>(
  key: CryptoKey,
  value: T,
): Promise<EncryptedBlob> {
  return encryptBytes(key, encoder.encode(JSON.stringify(value)));
}

export async function decryptJson<T>(
  key: CryptoKey,
  blob: EncryptedBlob,
): Promise<T> {
  const bytes = await decryptBytes(key, blob);
  return JSON.parse(decoder.decode(bytes)) as T;
}

export async function generateLinkKey(): Promise<{
  key: CryptoKey;
  keyParam: string;
}> {
  const key = await generateWorkspaceKey(true);
  const raw = await getSubtle().exportKey("raw", key);
  return {
    key,
    keyParam: bytesToBase64Url(new Uint8Array(raw)),
  };
}

export async function importLinkKey(keyParam: string): Promise<CryptoKey> {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = base64UrlToBytes(keyParam);
  } catch {
    throw new Error("Invalid decryption key in link.");
  }
  if (raw.byteLength !== 32) {
    throw new Error("Invalid decryption key in link.");
  }
  return getSubtle().importKey(
    "raw",
    raw,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
