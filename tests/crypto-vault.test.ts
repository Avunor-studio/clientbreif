import { describe, it, expect } from "vitest";
import {
  createVaultBundle,
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  generateLinkKey,
  importLinkKey,
  rotateVaultPassphrase,
  unlockVaultWithSecret,
} from "../src/lib/crypto-vault";

// Use lower KDF iterations in unit tests strictly for fast deterministic execution.
const TEST_ITERATIONS = 100_000;

describe("zero-knowledge client-side crypto vault", () => {
  it("creates a vault, encrypts/decrypts JSON & audio bytes, and unlocks with both passphrase and recovery key", async () => {
    const passphrase = "agency-super-secret-passphrase-2026";
    const bundle = await createVaultBundle(passphrase, TEST_ITERATIONS);
    expect(bundle.recoveryKey).toMatch(/^CBK-[0-9A-F]{8}(-[0-9A-F]{8}){7}$/);
    expect(bundle.dek.extractable).toBe(false);

    const payload = {
      speaker: "Client CEO",
      text: "Our M&A target budget is $4.2M and launches Q3.",
    };
    const encrypted = await encryptJson(bundle.dek, payload);
    expect(encrypted.ciphertext).not.toContain("Client CEO");
    expect(encrypted.ciphertext).not.toContain("4.2M");

    const unlockedByPass = await unlockVaultWithSecret(
      bundle.record,
      passphrase,
      "passphrase",
    );
    expect(await decryptJson(unlockedByPass, encrypted)).toEqual(payload);

    // Recovery key should work even with lowercase/whitespace formatting variations.
    const unlockedByRecovery = await unlockVaultWithSecret(
      bundle.record,
      bundle.recoveryKey.toLowerCase().replaceAll("-", " "),
      "recovery",
    );
    expect(await decryptJson(unlockedByRecovery, encrypted)).toEqual(payload);

    // Binary audio round-trip.
    const audioSample = new Uint8Array([0, 1, 2, 3, 250, 251, 252, 253, 254, 255]);
    const encAudio = await encryptBytes(bundle.dek, audioSample);
    const decAudio = await decryptBytes(unlockedByPass, encAudio);
    expect(Array.from(decAudio)).toEqual(Array.from(audioSample));
  });

  it("rejects wrong passphrase, wrong recovery key, tampered ciphertext, and tampered IV", async () => {
    const bundle = await createVaultBundle("correct-passphrase-1234", TEST_ITERATIONS);
    const enc = await encryptJson(bundle.dek, { secret: "confidential scope" });

    await expect(
      unlockVaultWithSecret(bundle.record, "wrong-passphrase-1234", "passphrase"),
    ).rejects.toThrow("Incorrect passphrase or recovery key.");

    await expect(
      unlockVaultWithSecret(bundle.record, "CBK-00000000-00000000-00000000-00000000", "recovery"),
    ).rejects.toThrow("Incorrect passphrase or recovery key.");

    // Flip a character in the ciphertext and IV to verify AES-GCM integrity check.
    const tamperedCipher =
      (enc.ciphertext[0] === "A" ? "B" : "A") + enc.ciphertext.slice(1);
    await expect(
      decryptJson(bundle.dek, { ciphertext: tamperedCipher, iv: enc.iv }),
    ).rejects.toThrow("Unable to decrypt data");

    const tamperedIv = (enc.iv[0] === "A" ? "B" : "A") + enc.iv.slice(1);
    await expect(
      decryptJson(bundle.dek, { ciphertext: enc.ciphertext, iv: tamperedIv }),
    ).rejects.toThrow("Unable to decrypt data");
  });

  it("rotates passphrase without re-encrypting existing data and invalidates old passphrase", async () => {
    const bundle = await createVaultBundle("initial-passphrase-2026", TEST_ITERATIONS);
    const encryptedMeeting = await encryptJson(bundle.dek, {
      overview: "Confidential product launch brief",
    });

    const rotated = await rotateVaultPassphrase(
      bundle.record,
      "initial-passphrase-2026",
      "passphrase",
      "rotated-passphrase-2027",
    );

    await expect(
      unlockVaultWithSecret(rotated.update, "initial-passphrase-2026", "passphrase"),
    ).rejects.toThrow("Incorrect passphrase or recovery key.");

    const unlockedNew = await unlockVaultWithSecret(
      rotated.update,
      "rotated-passphrase-2027",
      "passphrase",
    );
    expect(await decryptJson(unlockedNew, encryptedMeeting)).toEqual({
      overview: "Confidential product launch brief",
    });
  });

  it("supports zero-knowledge #k link keys for client review portals", async () => {
    const { key, keyParam } = await generateLinkKey();
    expect(keyParam.length).toBeGreaterThanOrEqual(40);

    const briefSnapshot = {
      title: "Acme Rebrand Discovery",
      brief: { overview: "Deliver brand book and five-page marketing site." },
    };
    const enc = await encryptJson(key, briefSnapshot);
    const imported = await importLinkKey(keyParam);
    expect(await decryptJson(imported, enc)).toEqual(briefSnapshot);

    await expect(importLinkKey("short-bad-key")).rejects.toThrow("Invalid decryption key");
    await expect(importLinkKey("not!valid*base64url?")).rejects.toThrow("Invalid decryption key");
    const bundle = await createVaultBundle("initial-passphrase-2026", TEST_ITERATIONS);
    await expect(
      rotateVaultPassphrase(bundle.record, "", "passphrase", "new-passphrase-2027"),
    ).rejects.toThrow("Enter your workspace passphrase");
  });
});
