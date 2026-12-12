import { z } from "zod";
import { intakeFields } from "./intake-model";
import { idSchema } from "./model";

export const VAULT_KDF_ITERATIONS = 600_000;
export const ENCRYPTED_VERSION = 1;

export type MeetingVisibility = "workspace" | "private";

export type WorkspaceVaultMeta = {
  organization_id: string;
  kdf_salt: string;
  kdf_iterations: number;
  wrapped_dek: string;
  wrapped_dek_iv: string;
  recovery_wrapped_dek: string;
  recovery_wrapped_dek_iv: string;
  auto_delete_audio: boolean;
  key_version: number;
  created_at: string;
  updated_at?: string;
};

export type SecurityAuditLog = {
  id: string;
  actor_user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

export const meetingVisibilitySchema = z.enum(["workspace", "private"]);

export const vaultInitSchema = z.object({
  kdf_salt: z.string().min(16).max(128),
  kdf_iterations: z.number().int().min(100_000).max(2_000_000).default(VAULT_KDF_ITERATIONS),
  wrapped_dek: z.string().min(16).max(4096),
  wrapped_dek_iv: z.string().min(8).max(128),
  recovery_wrapped_dek: z.string().min(16).max(4096),
  recovery_wrapped_dek_iv: z.string().min(8).max(128),
  auto_delete_audio: z.boolean().default(true),
});

export const vaultUpdateSchema = z
  .object({
    auto_delete_audio: z.boolean().optional(),
    kdf_salt: z.string().min(16).max(128).optional(),
    kdf_iterations: z.number().int().min(100_000).max(2_000_000).optional(),
    wrapped_dek: z.string().min(16).max(4096).optional(),
    wrapped_dek_iv: z.string().min(8).max(128).optional(),
    recovery_wrapped_dek: z.string().min(16).max(4096).optional(),
    recovery_wrapped_dek_iv: z.string().min(8).max(128).optional(),
  })
  .refine((v) => {
    const rotationFields = [
      v.kdf_salt,
      v.kdf_iterations,
      v.wrapped_dek,
      v.wrapped_dek_iv,
      v.recovery_wrapped_dek,
      v.recovery_wrapped_dek_iv,
    ];
    const provided = rotationFields.filter((field) => field !== undefined).length;
    if (provided > 0 && provided < rotationFields.length) return false;
    return v.auto_delete_audio !== undefined || provided === rotationFields.length;
  }, "Provide a vault setting or all six rotated key fields (salt, iterations, wrapped DEK, and recovery wrapped DEK).");

export const encryptedSegmentSchema = z
  .object({
    id: idSchema,
    start_ms: z.number().int().min(0),
    end_ms: z.number().int().min(0),
    encrypted_payload: z.string().min(16).max(50_000),
    iv: z.string().min(8).max(128),
  })
  .refine((s) => s.end_ms >= s.start_ms, "Segment end_ms must be >= start_ms.");

export const encryptedTranscriptRequestSchema = z.object({
  revision: z.number().int().min(0),
  segments: z.array(encryptedSegmentSchema).min(1).max(10_000),
});

export const encryptedVersionRequestSchema = z.object({
  transcript_revision: z.number().int().min(0),
  encrypted_payload: z.string().min(16).max(2_000_000),
  iv: z.string().min(8).max(128),
  created_by: z.enum(["ai", "user"]).default("user"),
});

export const ephemeralGenerateRequestSchema = z.object({
  segments: z
    .array(
      z
        .object({
          id: idSchema,
          speaker: z.string().trim().min(1).max(150),
          start_ms: z.number().int().min(0),
          end_ms: z.number().int().min(0),
          text: z.string().max(15_000),
        })
        .refine((s) => s.end_ms >= s.start_ms, "Segment end_ms must be >= start_ms."),
    )
    .min(1)
    .max(10_000),
  intakeId: idSchema.nullable().optional(),
  decryptedIntake: z
    .object({
      id: idSchema,
      answers: z.record(z.enum(intakeFields), z.string().max(4000)),
      custom_answers: z.record(z.string().max(64), z.string().max(4000)).optional(),
    })
    .nullable()
    .optional(),
  templateId: idSchema.nullable().optional(),
});
