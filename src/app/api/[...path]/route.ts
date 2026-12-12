import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { context, checked, scopedMeeting, HttpError, isMissingSchemaError, MAX_JSON_BODY_BYTES, readJsonObject } from "@/lib/server";
import { adminDb } from "@/lib/admin-db";
import { ApiBudgetError, limitAccount, limitVisitor, startsProcessing } from "@/lib/rate-limit";
import { missingConfig, env, generationApiKeyName } from "@/lib/config";
import { publicIntake, projectFeature } from "@/lib/project-api";
import type { IntakeResponse } from "@/lib/intake-model";
import { brandingInputSchema, type WorkspaceBranding } from "@/lib/branding-model";
import { templateInputSchema, type WorkspaceTemplate } from "@/lib/template-model";
import { languageModeSchema, outputLanguageSchema, languageLabel } from "@/lib/language-model";
import { sectionCommentsSchema, type SectionComment } from "@/lib/review-model";
import { renderBriefPdf } from "@/lib/pdf-export";
import { captureServerEvent } from "@/lib/posthog-server";
import {
  fetchRevenueCatSubscription,
  getBillingPublicConfig,
  isRevenueCatServerSyncConfigured,
} from "@/lib/revenuecat-server";
import { ephemeralGenerateOutputs, failRun } from "@/lib/processing";
import {
  encryptedTranscriptRequestSchema,
  encryptedVersionRequestSchema,
  ephemeralGenerateRequestSchema,
  meetingVisibilitySchema,
  vaultInitSchema,
  vaultUpdateSchema,
  type SecurityAuditLog,
  type WorkspaceVaultMeta,
} from "@/lib/vault-model";
import {
  idSchema,
  outputSchema,
  validateReferences,
  validateUpload,
  UploadValidationError,
  briefMarkdown,
  csvCell,
  type Output,
  type Segment,
} from "@/lib/model";
import {
  transcribeMeeting,
  generateMeeting,
  deleteMeeting,
} from "@/workflows/meeting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const ok = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
const clientSchema = z.object({
  name: z.string().trim().min(1).max(150),
  contact_email: z.union([z.email(), z.literal("")]).optional(),
});
const clientPatchSchema = clientSchema.partial().refine(
  (v) => v.name !== undefined || v.contact_email !== undefined,
  "Provide at least one client field to update.",
);
const projectSchema = z.object({
  name: z.string().trim().min(1).max(150),
  client_id: idSchema,
  description: z.string().max(5000).default(""),
  template_id: idSchema.nullable().optional(),
});
const projectPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    client_id: idSchema.optional(),
    description: z.string().max(5000).optional(),
    template_id: idSchema.nullable().optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.client_id !== undefined ||
      v.description !== undefined ||
      v.template_id !== undefined,
    "Provide at least one project field to update.",
  );

const vaultStateUnavailable = () =>
  new HttpError(503, "The workspace encryption state is unavailable. Try again shortly.");

// Three states: true (vault), false (no vault), and a 503 error for unknown.
// An unreadable vault state must never be treated as "no vault", because that
// would let plaintext reach a workspace that expects end-to-end encryption.
async function hasWorkspaceVault(
  db: { from?: (table: string) => unknown } | null | undefined,
  organizationId: string,
): Promise<boolean> {
  if (!db || typeof db.from !== "function") throw vaultStateUnavailable();
  try {
    const query = db.from("workspace_vaults") as {
      select?: (cols: string) => {
        eq: (col: string, val: string) => {
          maybeSingle: () => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
        };
      };
    };
    if (!query || typeof query.select !== "function") throw vaultStateUnavailable();
    const res = await query
      .select("organization_id")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (res.error) {
      if (isMissingSchemaError(res.error)) return false;
      throw vaultStateUnavailable();
    }
    return Boolean(res.data);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw vaultStateUnavailable();
  }
}

async function logSecurityAudit(
  organizationId: string,
  actorUserId: string | null,
  action: string,
  resourceType: string,
  resourceId: string | null = null,
  metadata: Record<string, unknown> = {},
) {
  try {
    const res = await adminDb().from("security_audit_logs").insert({
      organization_id: organizationId,
      actor_user_id: actorUserId,
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      metadata,
    });
    if (res.error && !isMissingSchemaError(res.error)) {
      console.warn("security_audit.failed", { action, message: res.error.message });
    }
  } catch {
    // Audit logging must not break primary workspace actions or minimal unit test mocks.
  }
}

async function reviewRead(token: string) {
  const db = adminDb();
  let linkQuery = await db
    .from("review_links")
    .select("id,organization_id,version_id,expires_at,revoked_at,encryption_version,encrypted_brief_payload,encrypted_brief_iv")
    .eq("token_hash", hash(token))
    .maybeSingle();
  if (linkQuery.error && isMissingSchemaError(linkQuery.error)) {
    linkQuery = (await db
      .from("review_links")
      .select("id,organization_id,version_id,expires_at,revoked_at")
      .eq("token_hash", hash(token))
      .maybeSingle()) as typeof linkQuery;
  }
  const link = checked(linkQuery) as {
    id: string;
    organization_id?: string;
    version_id: string;
    expires_at: string;
    revoked_at: string | null;
    encryption_version?: number;
    encrypted_brief_payload?: string | null;
    encrypted_brief_iv?: string | null;
  } | null;
  if (!link || link.revoked_at || new Date(link.expires_at) <= new Date())
    throw new HttpError(410, "This review link has expired or been revoked.");
  const v = checked(
    await db
      .from("output_versions")
      .select("content,meeting_id,created_at")
      .eq("id", link.version_id)
      .single(),
  );
  const m = checked(
    await db
      .from("meetings")
      .select("title,deleted_at")
      .eq("id", v.meeting_id)
      .single(),
  );
  if (m.deleted_at)
    throw new HttpError(410, "This brief is no longer available.");
  let responseQuery = await db
    .from("review_responses")
    .select("decision,comments,section_comments,encryption_version,encrypted_payload,iv,created_at,name")
    .eq("link_id", link.id)
    .maybeSingle();
  if (responseQuery.error && isMissingSchemaError(responseQuery.error)) {
    responseQuery = (await db
      .from("review_responses")
      .select("decision,comments,created_at,name")
      .eq("link_id", link.id)
      .maybeSingle()) as typeof responseQuery;
  }
  const response = checked(responseQuery);
  let branding: WorkspaceBranding | null = null;
  if (link.organization_id) {
    const brandingRes = await db
      .from("workspace_branding")
      .select("display_name,logo_url,accent_color,footer_note")
      .eq("organization_id", link.organization_id)
      .maybeSingle();
    if (brandingRes.error) {
      if (!isMissingSchemaError(brandingRes.error)) throw new Error(brandingRes.error.message);
    } else {
      branding = (brandingRes.data as WorkspaceBranding | null) ?? null;
    }
  }
  if (
    link.encryption_version === 1 &&
    link.encrypted_brief_payload &&
    link.encrypted_brief_iv
  ) {
    return {
      encryptionVersion: 1,
      encryptedBriefPayload: link.encrypted_brief_payload,
      encryptedBriefIv: link.encrypted_brief_iv,
      versionDate: v.created_at,
      expiresAt: link.expires_at,
      response,
      ...(branding ? { branding } : {}),
    };
  }
  const brief = (v.content as { brief?: Output["brief"] } | null)?.brief;
  if (!brief)
    throw new HttpError(410, "This brief is no longer available.");
  return {
    title: m.title,
    brief: {
      overview: brief.overview,
      scope: brief.scope.map(({ text }) => ({ text })),
      deliverables: brief.deliverables.map(({ text }) => ({ text })),
      requirements: brief.requirements.map(({ text }) => ({ text })),
      customSections: (brief.customSections || []).map((section) => ({
        key: section.key,
        label: section.label,
        items: section.items.map(({ text }) => ({ text })),
      })),
      openQuestions: brief.openQuestions,
    },
    versionDate: v.created_at,
    expiresAt: link.expires_at,
    response,
    ...(branding ? { branding } : {}),
  };
}

function allowedOrigins(req: NextRequest): Set<string> {
  const origins = new Set<string>();
  const add = (value?: string | null) => {
    if (!value) return;
    try {
      const normalized = value.includes("://") ? value : `https://${value}`;
      origins.add(new URL(normalized).origin);
    } catch {
      // Ignore malformed env values
    }
  };
  add(req.url);
  add(process.env.APP_URL);
  add(process.env.NEXT_PUBLIC_SITE_URL);
  add(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  add(process.env.VERCEL_URL);
  return origins;
}

async function handle(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const path = (await params).path;
    const method = req.method;
    if (method !== "GET") {
      const origin = req.headers.get("origin");
      const fetchSite = req.headers.get("sec-fetch-site");
      const allowed = allowedOrigins(req);
      if (
        (origin && (origin === "null" || !allowed.has(origin))) ||
        fetchSite === "cross-site"
      )
        throw new HttpError(403, "Request origin is not allowed.");
      const contentType = req.headers.get("content-type")?.toLowerCase().trim();
      if (contentType && !contentType.startsWith("application/json")) {
        throw new HttpError(415, "Content-Type must be application/json.");
      }
      if (Number(req.headers.get("content-length") || 0) > MAX_JSON_BODY_BYTES)
        throw new HttpError(413, "Request is too large.");
    }
    if (path[0] === "review") {
      if (method !== "POST" || path.length !== 2 || (path[1] !== "read" && path[1] !== "respond")) {
        throw new HttpError(404, "Endpoint not found.");
      }
      const userId = process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
        ? (await auth()).userId : null;
      if (userId) await limitAccount(userId);
      else await limitVisitor(req.headers);
      const body = await readJsonObject(req);
      const token = tokenSchema.parse(body.token);
      if (path[1] === "read") return ok(await reviewRead(token));
      const input = z
        .object({
          name: z.string().trim().min(1).max(150),
          email: z.email().max(254),
          decision: z.enum(["approved", "changes_requested"]),
          comments: z.string().max(5000).default(""),
          sectionComments: sectionCommentsSchema.optional(),
          encryptedPayload: z.string().min(16).max(500_000).optional(),
          iv: z.string().min(8).max(128).optional(),
        })
        .parse(body);
      if (Boolean(input.encryptedPayload) !== Boolean(input.iv)) {
        throw new HttpError(
          400,
          "Provide both encryptedPayload and iv for encrypted review responses.",
        );
      }
      const isEncrypted = Boolean(input.encryptedPayload && input.iv);
      const sectionComments = input.sectionComments || [];
      if (
        !isEncrypted &&
        input.decision === "changes_requested" &&
        !input.comments.trim() &&
        !sectionComments.length
      )
        throw new HttpError(400, "Describe the changes you need or add a section comment.");
      const reviewData = await reviewRead(token);
      const linkIsEncrypted =
        "encryptionVersion" in reviewData && reviewData.encryptionVersion === 1;
      if (linkIsEncrypted && !isEncrypted) {
        throw new HttpError(
          400,
          "Encrypted review links require an encrypted response payload.",
        );
      }
      if (!linkIsEncrypted && isEncrypted) {
        throw new HttpError(
          400,
          "Standard review links do not accept encrypted payloads.",
        );
      }
      const response = checked(
        await adminDb().rpc("submit_review", {
          p_hash: hash(token),
          p_name: input.name,
          p_email: input.email,
          p_decision: input.decision,
          p_comments: isEncrypted ? "" : input.comments,
          ...(sectionComments.length && !isEncrypted ? { p_section_comments: sectionComments } : {}),
          ...(isEncrypted
            ? { p_encrypted_payload: input.encryptedPayload, p_iv: input.iv }
            : {}),
        }),
      );
      const reviewMeta = response as {
        link_id?: string;
        organization_id?: string;
        encryption_version?: number;
        encrypted_payload?: string | null;
        iv?: string | null;
      };
      captureServerEvent({
        distinctId: `review_link_${reviewMeta.link_id || "public"}`,
        event: "client_review_submitted",
        organizationId: reviewMeta.organization_id,
        properties: {
          decision: response.decision,
          encrypted: isEncrypted,
          section_comment_count: sectionComments.length,
          has_general_comment: Boolean(input.comments.trim()),
        },
      });
      return ok({
        decision: response.decision,
        comments: response.comments,
        section_comments: response.section_comments || [],
        ...(reviewMeta.encryption_version === 1
          ? {
              encryption_version: 1,
              encrypted_payload: reviewMeta.encrypted_payload,
              iv: reviewMeta.iv,
            }
          : {}),
        name: response.name,
        created_at: response.created_at,
      });
    }
    if (path[0] === "intake") {
      if (method !== "POST" || path.length !== 2) {
        throw new HttpError(404, "Endpoint not found.");
      }
      const userId = process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
        ? (await auth()).userId : null;
      if (userId) await limitAccount(userId);
      else await limitVisitor(req.headers);
      return ok(await publicIntake(req, path[1]));
    }
    const missing = missingConfig(false);
    if (missing.length)
      throw new HttpError(
        503,
        `Setup required: configure ${missing.join(", ")}.`,
      );
    const ctx = await context(false, { processing: startsProcessing(method, path) });
    const db = ctx.db;
    const organization_id = ctx.orgId;
    const requireAdmin = () => {
      if (!ctx.isAdmin) {
        throw new HttpError(403, "An agency admin is required for this action.");
      }
    };
    if (method === "GET" && path.join("/") === "billing/status") {
      const allowance = checked(
        await adminDb().rpc("recording_allowance", { p_org: organization_id }),
      );
      return ok({
        allowance,
        billing: getBillingPublicConfig(organization_id),
      });
    }
    if (method === "POST" && path.join("/") === "billing/sync") {
      if (!isRevenueCatServerSyncConfigured()) {
        throw new HttpError(
          503,
          "Setup required: configure REVENUECAT_API_KEY and REVENUECAT_PROJECT_ID to verify subscriptions.",
        );
      }
      const verified = await fetchRevenueCatSubscription(organization_id);
      const allowance = checked(
        await adminDb().rpc("sync_workspace_subscription", {
          p_org: organization_id,
          p_active: verified.active,
          p_status: verified.status,
          p_term_start: verified.termStart,
          p_term_end: verified.termEnd,
          p_entitlement_id: verified.entitlementId,
          p_product_id: verified.productId,
          p_management_url: verified.managementUrl,
          p_event_id: null,
          p_event_type: "manual_sync",
        }),
      );
      await logSecurityAudit(
        organization_id,
        ctx.userId,
        "subscription_synced",
        "billing",
        organization_id,
        {
          source: "client_sync",
          active: verified.active,
          status: verified.status,
        },
      );
      captureServerEvent({
        distinctId: ctx.userId,
        event: "workspace_subscription_updated",
        organizationId: organization_id,
        properties: {
          source: "client_sync",
          active: verified.active,
          status: verified.status,
          product_id: verified.productId,
        },
      });
      return ok({ allowance, subscription: verified });
    }
    if (method === "POST" && path.join("/") === "billing/request-pilot") {
      if (!ctx.isAdmin) throw new HttpError(403, "Ask a workspace admin to request pilot access.");
      checked(await adminDb().rpc("request_pilot_access", { p_org: organization_id }));
      captureServerEvent({
        distinctId: ctx.userId,
        event: "pilot_access_requested",
        organizationId: organization_id,
      });
      return ok({ requested: true });
    }
    if (path[0] === "bootstrap" && method === "GET" && path.length === 1) {
      const [
        clientsRes,
        projectsRes,
        meetingsRes,
        linksRes,
        versionsRes,
        runsRes,
        cleanupRes,
        projectRunsRes,
        allowanceRes,
        brandingRes,
        templatesRes,
        vaultRes,
      ] = await Promise.all([
        db
          .from("clients")
          .select("*")
          .order("created_at", { ascending: false }),
        db
          .from("projects")
          .select("*")
          .order("created_at", { ascending: false }),
        db
          .from("meetings")
          .select("*")
          .is("deleted_at", null)
          .order("created_at", { ascending: false }),
        db
          .from("review_links")
          .select(
            "id,version_id,expires_at,revoked_at,review_responses(decision,created_at)",
          )
          .order("created_at", { ascending: false }),
        db
          .from("output_versions")
          .select("id,meeting_id,created_at")
          .order("created_at", { ascending: false }),
        db
          .from("processing_runs")
          .select("id,meeting_id,kind,status,created_at,finished_at,error"),
        ctx.isAdmin
          ? adminDb()
              .from("meetings")
              .select("id,title,cleanup_status,cleanup_error,deleted_at")
              .eq("organization_id", organization_id)
              .in("cleanup_status", ["pending", "failed"])
          : { data: [], error: null },
        db.from("project_runs").select("id,project_id,kind,status,created_at,finished_at,error"),
        adminDb().rpc("recording_allowance", { p_org: organization_id }),
        db
          .from("workspace_branding")
          .select("display_name,logo_url,accent_color,footer_note")
          .eq("organization_id", organization_id)
          .maybeSingle(),
        db
          .from("workspace_templates")
          .select("*")
          .eq("organization_id", organization_id)
          .order("is_default", { ascending: false })
          .order("created_at", { ascending: false }),
        db
          .from("workspace_vaults")
          .select("organization_id,kdf_salt,kdf_iterations,wrapped_dek,wrapped_dek_iv,recovery_wrapped_dek,recovery_wrapped_dek_iv,auto_delete_audio,key_version,created_at,updated_at")
          .eq("organization_id", organization_id)
          .maybeSingle(),
      ]);
      const clients = checked(clientsRes);
      const projects = checked(projectsRes);
      const meetings = checked(meetingsRes);
      const links = checked(linksRes);
      const versions = checked(versionsRes);
      const runs = checked(runsRes);
      const cleanup = checked(cleanupRes);
      const projectRuns = checked(projectRunsRes);
      const allowance = checked(allowanceRes);
      const branding = brandingRes.error
        ? isMissingSchemaError(brandingRes.error)
          ? null
          : checked(brandingRes)
        : (brandingRes.data as WorkspaceBranding | null);
      const templates = templatesRes.error
        ? isMissingSchemaError(templatesRes.error)
          ? []
          : checked(templatesRes)
        : (templatesRes.data as WorkspaceTemplate[]);
      const vault = vaultRes.error
        ? isMissingSchemaError(vaultRes.error)
          ? null
          : checked(vaultRes)
        : (vaultRes.data as WorkspaceVaultMeta | null);
      return ok({
        allowance,
        billing: getBillingPublicConfig(organization_id),
        clients,
        projects,
        meetings,
        links,
        versions,
        runs: [...runs, ...projectRuns],
        cleanup,
        branding,
        templates,
        vault,
        isAdmin: ctx.isAdmin,
        missing: missingConfig(),
        orgId: organization_id,
      });
    }
    if (path[0] === "vault" && path.length === 1) {
      if (method === "GET") {
        const [vaultRes, auditRes] = await Promise.all([
          db
            .from("workspace_vaults")
            .select("organization_id,kdf_salt,kdf_iterations,wrapped_dek,wrapped_dek_iv,recovery_wrapped_dek,recovery_wrapped_dek_iv,auto_delete_audio,key_version,created_at,updated_at")
            .eq("organization_id", organization_id)
            .maybeSingle(),
          db
            .from("security_audit_logs")
            .select("id,actor_user_id,action,resource_type,resource_id,metadata,created_at")
            .eq("organization_id", organization_id)
            .order("created_at", { ascending: false })
            .limit(25),
        ]);
        const vault = vaultRes.error && isMissingSchemaError(vaultRes.error)
          ? null
          : (checked(vaultRes) as WorkspaceVaultMeta | null);
        const auditLogs = auditRes.error && isMissingSchemaError(auditRes.error)
          ? []
          : (checked(auditRes) as SecurityAuditLog[]);
        return ok({ vault, auditLogs });
      }
      if (method === "POST") {
        requireAdmin();
        const input = vaultInitSchema.parse(await readJsonObject(req));
        const existing = await adminDb()
          .from("workspace_vaults")
          .select("organization_id")
          .eq("organization_id", organization_id)
          .maybeSingle();
        if (existing.error) {
          if (isMissingSchemaError(existing.error)) {
            throw new HttpError(503, "Apply the latest Supabase vault migration first.");
          }
          throw new Error(existing.error.message);
        }
        if (existing.data) {
          throw new HttpError(409, "Zero-knowledge vault is already initialized for this workspace.");
        }
        const saved = checked(
          await adminDb()
            .from("workspace_vaults")
            .insert({
              organization_id,
              ...input,
              key_version: 1,
            })
            .select("organization_id,kdf_salt,kdf_iterations,wrapped_dek,wrapped_dek_iv,recovery_wrapped_dek,recovery_wrapped_dek_iv,auto_delete_audio,key_version,created_at,updated_at")
            .single(),
        ) as WorkspaceVaultMeta;
        await logSecurityAudit(organization_id, ctx.userId, "vault_initialized", "vault", organization_id, {
          auto_delete_audio: saved.auto_delete_audio,
          kdf_iterations: saved.kdf_iterations,
        });
        return ok({ vault: saved }, 201);
      }
      if (method === "PATCH") {
        requireAdmin();
        const input = vaultUpdateSchema.parse(await readJsonObject(req));
        const existing = checked(
          await adminDb()
            .from("workspace_vaults")
            .select("key_version")
            .eq("organization_id", organization_id)
            .maybeSingle(),
        ) as { key_version: number } | null;
        if (!existing) throw new HttpError(404, "Zero-knowledge vault has not been set up yet.");
        const rotated = Boolean(
          input.wrapped_dek &&
            input.wrapped_dek_iv &&
            input.kdf_salt &&
            input.kdf_iterations &&
            input.recovery_wrapped_dek &&
            input.recovery_wrapped_dek_iv,
        );
        const updateRes = await adminDb()
          .from("workspace_vaults")
          .update({
            ...(input.auto_delete_audio !== undefined
              ? { auto_delete_audio: input.auto_delete_audio }
              : {}),
            ...(rotated
              ? {
                  kdf_salt: input.kdf_salt,
                  kdf_iterations: input.kdf_iterations,
                  wrapped_dek: input.wrapped_dek,
                  wrapped_dek_iv: input.wrapped_dek_iv,
                  recovery_wrapped_dek: input.recovery_wrapped_dek,
                  recovery_wrapped_dek_iv: input.recovery_wrapped_dek_iv,
                  key_version: existing.key_version + 1,
                }
              : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", organization_id)
          .eq("key_version", existing.key_version)
          .select("organization_id,kdf_salt,kdf_iterations,wrapped_dek,wrapped_dek_iv,recovery_wrapped_dek,recovery_wrapped_dek_iv,auto_delete_audio,key_version,created_at,updated_at")
          .maybeSingle();
        const saved = checked(updateRes) as WorkspaceVaultMeta | null;
        if (!saved) {
          throw new HttpError(409, "Vault settings changed concurrently. Refresh and try again.");
        }
        await logSecurityAudit(
          organization_id,
          ctx.userId,
          rotated ? "vault_rotated" : "vault_settings_updated",
          "vault",
          organization_id,
          { auto_delete_audio: saved.auto_delete_audio, key_version: saved.key_version },
        );
        return ok({ vault: saved });
      }
    }
    if (path[0] === "branding" && path.length === 1) {
      if (method === "GET") {
        const res = await db
          .from("workspace_branding")
          .select("display_name,logo_url,accent_color,footer_note")
          .eq("organization_id", organization_id)
          .maybeSingle();
        if (res.error && isMissingSchemaError(res.error)) return ok(null);
        return ok(checked(res));
      }
      if (method === "PATCH") {
        requireAdmin();
        const input = brandingInputSchema.parse(await readJsonObject(req));
        const saved = checked(
          await adminDb()
            .from("workspace_branding")
            .upsert({
              organization_id,
              ...input,
              updated_at: new Date().toISOString(),
            })
            .select("display_name,logo_url,accent_color,footer_note")
            .single(),
        );
        return ok(saved);
      }
    }
    if (path[0] === "templates") {
      if (method === "GET" && path.length === 1) {
        const res = await db
          .from("workspace_templates")
          .select("*")
          .eq("organization_id", organization_id)
          .order("is_default", { ascending: false })
          .order("created_at", { ascending: false });
        if (res.error && isMissingSchemaError(res.error)) return ok([]);
        return ok(checked(res));
      }
      if (method === "POST" && path.length === 1) {
        requireAdmin();
        const input = templateInputSchema.parse(await readJsonObject(req));
        let prevDefaultId: string | null = null;
        if (input.is_default) {
          const prev = checked(
            await adminDb()
              .from("workspace_templates")
              .select("id")
              .eq("organization_id", organization_id)
              .eq("is_default", true)
              .maybeSingle(),
          ) as { id: string } | null;
          prevDefaultId = prev?.id ?? null;
          if (prevDefaultId) {
            checked(
              await adminDb()
                .from("workspace_templates")
                .update({ is_default: false })
                .eq("id", prevDefaultId)
                .eq("organization_id", organization_id),
            );
          }
        }
        const createRes = await adminDb()
          .from("workspace_templates")
          .insert({
            organization_id,
            ...input,
          })
          .select("*")
          .single();
        if (createRes.error) {
          if (prevDefaultId) {
            await adminDb()
              .from("workspace_templates")
              .update({ is_default: true })
              .eq("id", prevDefaultId)
              .eq("organization_id", organization_id);
          }
          if (createRes.error.code === "23505") {
            throw new HttpError(409, "Another default template update is in progress. Please retry.");
          }
        }
        const created = checked(createRes);
        return ok(created, 201);
      }
      if (path.length === 2 && (method === "PATCH" || method === "DELETE")) {
        requireAdmin();
        const templateId = idSchema.parse(path[1]);
        if (method === "PATCH") {
          const input = templateInputSchema.parse(await readJsonObject(req));
          const existingTpl = checked(
            await adminDb()
              .from("workspace_templates")
              .select("id")
              .eq("id", templateId)
              .eq("organization_id", organization_id)
              .maybeSingle(),
          );
          if (!existingTpl) throw new HttpError(404, "Template not found.");
          let prevDefaultId: string | null = null;
          if (input.is_default) {
            const prev = checked(
              await adminDb()
                .from("workspace_templates")
                .select("id")
                .eq("organization_id", organization_id)
                .eq("is_default", true)
                .neq("id", templateId)
                .maybeSingle(),
            ) as { id: string } | null;
            prevDefaultId = prev?.id ?? null;
            if (prevDefaultId) {
              checked(
                await adminDb()
                  .from("workspace_templates")
                  .update({ is_default: false })
                  .eq("id", prevDefaultId)
                  .eq("organization_id", organization_id),
              );
            }
          }
          const updateRes = await adminDb()
            .from("workspace_templates")
            .update({
              ...input,
              updated_at: new Date().toISOString(),
            })
            .eq("id", templateId)
            .eq("organization_id", organization_id)
            .select("*")
            .maybeSingle();
          if (updateRes.error) {
            if (prevDefaultId) {
              await adminDb()
                .from("workspace_templates")
                .update({ is_default: true })
                .eq("id", prevDefaultId)
                .eq("organization_id", organization_id);
            }
            if (updateRes.error.code === "23505") {
              throw new HttpError(409, "Another default template update is in progress. Please retry.");
            }
          }
          const updated = checked(updateRes);
          if (!updated) throw new HttpError(404, "Template not found.");
          return ok(updated);
        }
        checked(
          await adminDb()
            .from("projects")
            .update({ template_id: null })
            .eq("organization_id", organization_id)
            .eq("template_id", templateId),
        );
        const deleted = checked(
          await adminDb()
            .from("workspace_templates")
            .delete()
            .eq("id", templateId)
            .eq("organization_id", organization_id)
            .select("id")
            .maybeSingle(),
        );
        if (!deleted) throw new HttpError(404, "Template not found.");
        return ok({ deleted: true });
      }
    }
    if (path[0] === "projects" && (path.length >= 3 || (path.length === 2 && method === "GET"))) {
      const result = await projectFeature(req, path, ctx);
      return result instanceof NextResponse ? result : ok(result);
    }
    if (path[0] === "clients" || path[0] === "projects") {
      const resource = path[0];
      if ((method === "POST" && path.length === 1) || (method === "PATCH" && path.length === 2)) {
        const rawBody = await readJsonObject(req);
        const parsed = (
          resource === "clients"
            ? method === "POST"
              ? clientSchema
              : clientPatchSchema
            : method === "POST"
              ? projectSchema
              : projectPatchSchema
        ).parse(rawBody);
        if (resource === "projects") {
          const p = parsed as { client_id?: string; template_id?: string | null };
          if (p.client_id) {
            const clientRow = checked(
              await db
                .from("clients")
                .select("id")
                .eq("id", p.client_id)
                .eq("organization_id", organization_id)
                .maybeSingle(),
            );
            if (!clientRow) throw new HttpError(404, "Client not found.");
          }
          if (p.template_id) {
            const tpl = checked(
              await db
                .from("workspace_templates")
                .select("id")
                .eq("id", p.template_id)
                .eq("organization_id", organization_id)
                .maybeSingle(),
            );
            if (!tpl) throw new HttpError(404, "Template not found.");
          }
          if (p.template_id === undefined) delete (parsed as Record<string, unknown>).template_id;
        }
        const result =
          method === "POST"
            ? await db
                .from(resource)
                .insert({ ...parsed, organization_id })
                .select()
                .single()
            : await db
                .from(resource)
                .update(parsed)
                .eq("id", idSchema.parse(path[1]))
                .eq("organization_id", organization_id)
                .select()
                .maybeSingle();
        const row = checked(result);
        if (!row) {
          throw new HttpError(
            404,
            resource === "clients" ? "Client not found." : "Project not found.",
          );
        }
        return ok(row, method === "POST" ? 201 : 200);
      }
    }
    if (path[0] === "meetings") {
      if (method === "POST" && path.length === 1) {
        const b = z
          .object({
            project_id: idSchema,
            title: z.string().trim().min(1).max(200),
            name: z.string().max(255),
            size: z.number().int(),
            mime: z.string(),
            duration: z.number(),
            consent: z.literal(true),
            language_mode: languageModeSchema.default("en"),
            output_language: outputLanguageSchema.default("en"),
            visibility: meetingVisibilitySchema.default("workspace"),
          })
          .parse(await readJsonObject(req));
        const ext = validateUpload(b.name, b.size, b.mime, b.duration);
        const project = checked(
          await db
            .from("projects")
            .select("id")
            .eq("id", b.project_id)
            .maybeSingle(),
        );
        if (!project) throw new HttpError(404, "Project not found.");
        checked(await adminDb().rpc("recording_allowance", {
          p_org: organization_id, p_seconds: Math.ceil(b.duration),
        }));
        const id = randomUUID(),
          recording_path = `${organization_id}/${id}/recording.${ext}`;
        const insertPayload = {
          id,
          organization_id,
          project_id: b.project_id,
          title: b.title,
          recording_path,
          mime_type: b.mime,
          bytes: b.size,
          duration_seconds: b.duration,
          ...(b.language_mode !== "en" ? { language_mode: b.language_mode } : {}),
          ...(b.output_language !== "en" ? { output_language: b.output_language } : {}),
          ...(b.visibility !== "workspace" ? { visibility: b.visibility } : {}),
          created_by_user_id: ctx.userId,
        };
        let insertRes = await adminDb()
          .from("meetings")
          .insert(insertPayload)
          .select()
          .single();
        if (insertRes.error && isMissingSchemaError(insertRes.error)) {
          const { visibility: _v, created_by_user_id: _u, ...fallbackPayload } = insertPayload as Record<string, unknown>;
          insertRes = await adminDb()
            .from("meetings")
            .insert(fallbackPayload)
            .select()
            .single();
        }
        const row = checked(insertRes);
        return ok(row, 201);
      }
      const deleteMeetingRequest = method === "DELETE" && path.length === 2;
      const deleteRecordingRequest = method === "DELETE" && path.length === 3 && path[2] === "recording";
      if (method === "DELETE" && !deleteMeetingRequest && !deleteRecordingRequest)
        throw new HttpError(404, "Endpoint not found.");
      if (path.length < 2 || path.length > 3)
        throw new HttpError(404, "Endpoint not found.");
      const id = idSchema.parse(path[1]);
      const retryCleanup = method === "POST" && path.length === 3 && path[2] === "cleanup";
      const m = await scopedMeeting(ctx, id, retryCleanup);
      if (method === "GET" && path.length === 2) {
        const [segments, versions, linksQuery, intakes, intakeLinksQuery, projectRes] = await Promise.all([
          db
            .from("transcript_segments")
            .select("*")
            .eq("meeting_id", id)
            .order("start_ms"),
          db
            .from("output_versions")
            .select("*")
            .eq("meeting_id", id)
            .order("created_at", { ascending: false }),
          db
            .from("review_links")
            .select(
              "id,version_id,expires_at,revoked_at,encryption_version,wrapped_link_key,wrapped_link_key_iv,review_responses(name,decision,comments,section_comments,encryption_version,encrypted_payload,iv,created_at)",
            )
            .order("created_at", { ascending: false }),
          db.from("intake_responses").select("*").eq("project_id", m.project_id).order("created_at", { ascending: false }),
          db
            .from("intake_links")
            .select("id,encryption_version,wrapped_link_key,wrapped_link_key_iv")
            .eq("project_id", m.project_id),
          db.from("projects").select("template_id").eq("id", m.project_id).maybeSingle(),
        ]);
        const links = linksQuery.error && isMissingSchemaError(linksQuery.error)
          ? checked(
              await db
                .from("review_links")
                .select(
                  "id,version_id,expires_at,revoked_at,review_responses(name,decision,comments,created_at)",
                )
                .order("created_at", { ascending: false }),
            )
          : checked(linksQuery);
        const intakeLinks =
          intakeLinksQuery.error && isMissingSchemaError(intakeLinksQuery.error)
            ? []
            : checked(intakeLinksQuery);
        const projectTemplateId =
          projectRes.error && isMissingSchemaError(projectRes.error)
            ? null
            : ((checked(projectRes) as { template_id?: string | null } | null)?.template_id ?? null);
        let recordingUrl = null;
        if (
          m.recording_path &&
          !m.recording_deleted &&
          m.status !== "uploading"
        )
          recordingUrl = checked(
            await adminDb()
              .storage.from("recordings")
              .createSignedUrl(m.recording_path, 300),
          ).signedUrl;
        return ok({
          meeting: m,
          segments: checked(segments),
          versions: checked(versions),
          links: links.filter((l) =>
            checked(versions).some((v) => v.id === l.version_id),
          ),
          recordingUrl,
          isAdmin: ctx.isAdmin,
          intakes: checked(intakes),
          intakeLinks,
          projectTemplateId,
        });
      }
      if (
        method === "POST" &&
        path.length === 3 &&
        (path[2] === "process" || path[2] === "generate")
      ) {
        const kind = path[2] === "generate" ? "generate" : "transcribe";
        if (kind === "generate" && (m.encryption_version === 1 || (await hasWorkspaceVault(db, organization_id)))) {
          throw new HttpError(
            409,
            "This meeting is end-to-end encrypted. Generate drafts from an unlocked browser session.",
          );
        }
        const generationInput = kind === "generate"
          ? z.object({
              intakeId: idSchema.nullable().optional(),
              templateId: idSchema.nullable().optional(),
            }).parse(await readJsonObject(req))
          : null;
        let resolvedTemplateId: string | null = generationInput?.templateId ?? null;
        if (kind === "generate" && generationInput?.templateId === undefined) {
          const projectRes = await db
            .from("projects")
            .select("template_id")
            .eq("id", m.project_id)
            .maybeSingle();
          if (!projectRes.error) {
            resolvedTemplateId = (projectRes.data as { template_id?: string | null } | null)?.template_id ?? null;
          } else if (!isMissingSchemaError(projectRes.error)) {
            throw new Error(projectRes.error.message);
          }
        }
        env(
          kind === "generate" ? generationApiKeyName() : "ASSEMBLYAI_API_KEY",
        );
        if (kind === "transcribe") {
          if (m.recording_deleted)
            throw new HttpError(409, "Recording has been deleted.");
          const parts = m.recording_path.split("/");
          const files = checked(
            await adminDb()
              .storage.from("recordings")
              .list(parts.slice(0, -1).join("/"), { search: parts.at(-1) }),
          );
          const file = files.find((f) => f.name === parts.at(-1));
          if (!file || Number(file.metadata?.size) !== Number(m.bytes))
            throw new HttpError(
              409,
              "Upload is incomplete. Resume the recording upload first.",
            );
        }
        const run = checked(
          await adminDb().rpc(kind === "generate" ? "claim_generation" : "claim_run", {
            p_org: organization_id,
            p_meeting: id,
            ...(kind === "generate"
              ? {
                  p_intake: generationInput?.intakeId || null,
                  ...(resolvedTemplateId ? { p_template: resolvedTemplateId } : {}),
                }
              : { p_kind: kind }),
          }),
        );
        if (run.kind !== kind)
          throw new HttpError(
            409,
            "Wait for the current processing stage to finish.",
          );
        if (!run.workflow_id) {
          // The processing run ID is the idempotency boundary for durable commits.
          try {
            let workflowId: string;
            try {
              const started = await start(
                kind === "generate" ? generateMeeting : transcribeMeeting,
                [run.id],
                {
                  experimental_hook: {
                    token: `processing:${run.id}`,
                    experimental_minRetention: "7 days",
                  },
                },
              );
              workflowId = started.runId;
            } catch (error) {
              if (HookConflictError.is(error) && error.conflictingRunId)
                workflowId = error.conflictingRunId;
              else {
                try {
                  await failRun(
                    run.id,
                    error instanceof Error ? error.message : "Failed to start processing workflow.",
                  );
                } catch {
                  // Preserve original start error.
                }
                throw error;
              }
            }
            checked(
              await adminDb()
                .from("processing_runs")
                .update({ workflow_id: workflowId })
                .eq("id", run.id),
            );
          } catch (error) {
            // An uncertain enqueue may already be running. Keep the same domain run ID for a safe retry.
            throw error;
          }
        }
        captureServerEvent({
          distinctId: ctx.userId,
          event: "meeting_processing_started",
          organizationId: organization_id,
          properties: {
            kind,
            meeting_id: id,
            has_intake: Boolean(generationInput?.intakeId),
            has_template: Boolean(resolvedTemplateId),
          },
        });
        return ok({ runId: run.id, status: "processing" }, 202);
      }
      if (method === "PATCH" && path.length === 3 && path[2] === "transcript") {
        if (m.encryption_version === 1 || (await hasWorkspaceVault(db, organization_id))) {
          throw new HttpError(
            409,
            "This meeting is end-to-end encrypted. Save transcript edits using the encrypted flow.",
          );
        }
        const input = z
          .object({
            revision: z.number().int(),
            segments: z
              .array(
                z.object({
                  id: idSchema,
                  speaker: z.string().trim().min(1).max(150),
                  text: z.string().max(15000),
                }),
              )
              .min(1)
              .max(10000),
          })
          .parse(await readJsonObject(req));
        const result = await adminDb().rpc("edit_transcript", {
          p_meeting: id,
          p_org: organization_id,
          p_revision: input.revision,
          p_segments: input.segments,
        });
        if (result.error) {
          if (/Unknown transcript segment|must be a JSON array/i.test(result.error.message)) {
            throw new HttpError(400, result.error.message);
          }
          throw new Error(result.error.message);
        }
        return ok({ saved: true });
      }
      if (method === "POST" && path.length === 3 && path[2] === "outputs") {
        if (m.encryption_version === 1 || (await hasWorkspaceVault(db, organization_id))) {
          throw new HttpError(
            409,
            "This meeting is end-to-end encrypted. Save brief versions using the encrypted flow.",
          );
        }
        const input = z
          .object({ revision: z.number().int(), content: outputSchema })
          .parse(await readJsonObject(req));
        const segments = checked(
          await db.from("transcript_segments").select("*").eq("meeting_id", id),
        ) as Segment[];
        const intakes = checked(await db.from("intake_responses").select("*").eq("project_id", m.project_id)) as IntakeResponse[];
        try {
          validateReferences(input.content, segments, intakes);
        } catch (err) {
          throw new HttpError(
            400,
            err instanceof Error ? err.message : "Invalid brief references.",
          );
        }
        const versionId = checked(
          await adminDb().rpc("save_output", {
            p_meeting: id,
            p_org: organization_id,
            p_content: input.content,
            p_revision: input.revision,
            p_user: ctx.userId,
          }),
        );
        return ok({ id: versionId }, 201);
      }
      if (method === "PATCH" && path.length === 3 && path[2] === "visibility") {
        const input = z
          .object({ visibility: meetingVisibilitySchema })
          .parse(await readJsonObject(req));
        const creator = (m as { created_by_user_id?: string | null }).created_by_user_id;
        if (!ctx.isAdmin && (!creator || creator !== ctx.userId)) {
          throw new HttpError(403, "Only the meeting uploader or an agency admin can change meeting privacy.");
        }
        const updated = checked(
          await adminDb()
            .from("meetings")
            .update({
              visibility: input.visibility,
              ...(!creator && input.visibility === "private"
                ? { created_by_user_id: ctx.userId }
                : {}),
            })
            .eq("id", id)
            .eq("organization_id", organization_id)
            .select("id,visibility")
            .single(),
        );
        await logSecurityAudit(organization_id, ctx.userId, "meeting_visibility_updated", "meeting", id, {
          visibility: input.visibility,
        });
        return ok(updated);
      }
      if (method === "POST" && path.length === 3 && path[2] === "encrypted-transcript") {
        const input = encryptedTranscriptRequestSchema.parse(await readJsonObject(req));
        const encRes = await adminDb().rpc("save_encrypted_transcript", {
          p_org: organization_id,
          p_meeting: id,
          p_revision: input.revision,
          p_segments: input.segments,
        });
        if (encRes.error && /Unknown transcript segment|must be encrypted together|must be a JSON array/i.test(encRes.error.message)) {
          throw new HttpError(400, encRes.error.message);
        }
        const revision = checked(encRes);
        await logSecurityAudit(organization_id, ctx.userId, "encrypted_transcript_saved", "meeting", id, {
          segments: input.segments.length,
        });
        return ok({ revision, encrypted: true });
      }
      if (method === "POST" && path.length === 3 && path[2] === "generate-ephemeral") {
        const input = ephemeralGenerateRequestSchema.parse(await readJsonObject(req));
        env(generationApiKeyName());
        let resolvedTemplateId: string | null = input.templateId ?? null;
        if (input.templateId === undefined) {
          const projectRes = await db
            .from("projects")
            .select("template_id")
            .eq("id", m.project_id)
            .maybeSingle();
          if (!projectRes.error) {
            resolvedTemplateId =
              (projectRes.data as { template_id?: string | null } | null)?.template_id ?? null;
          } else if (!isMissingSchemaError(projectRes.error)) {
            throw new Error(projectRes.error.message);
          }
        }
        const intakes: IntakeResponse[] = [];
        if (input.intakeId) {
          const intakeRow = checked(
            await db
              .from("intake_responses")
              .select("*")
              .eq("id", input.intakeId)
              .eq("organization_id", organization_id)
              .eq("project_id", m.project_id)
              .maybeSingle(),
          ) as IntakeResponse | null;
          if (!intakeRow) throw new HttpError(404, "Intake submission not found.");
          if (intakeRow.encryption_version === 1) {
            if (!input.decryptedIntake || input.decryptedIntake.id !== intakeRow.id) {
              throw new HttpError(
                400,
                "Unlock your Zero-Knowledge Vault to include an encrypted intake submission in draft generation.",
              );
            }
            intakes.push({
              ...intakeRow,
              answers: input.decryptedIntake.answers as IntakeResponse["answers"],
              custom_answers: input.decryptedIntake.custom_answers || {},
            });
          } else {
            intakes.push(intakeRow);
          }
        }
        const template = resolvedTemplateId
          ? (checked(
              await db
                .from("workspace_templates")
                .select("name,brief_sections")
                .eq("id", resolvedTemplateId)
                .eq("organization_id", organization_id)
                .maybeSingle(),
            ) as { name: string; brief_sections: WorkspaceTemplate["brief_sections"] } | null)
          : null;
        const targetLanguage =
          m.output_language === "source" && m.detected_language && m.detected_language !== "en"
            ? languageLabel(m.detected_language)
            : "English";
        const { output } = await ephemeralGenerateOutputs({
          title: m.title,
          segments: input.segments,
          intakes,
          customSections: template?.brief_sections || [],
          targetLanguage,
        });
        captureServerEvent({
          distinctId: ctx.userId,
          event: "meeting_processing_started",
          organizationId: organization_id,
          properties: {
            kind: "generate_ephemeral",
            meeting_id: id,
            has_intake: Boolean(input.intakeId),
            has_template: Boolean(resolvedTemplateId),
          },
        });
        return ok({ output });
      }
      if (method === "POST" && path.length === 3 && path[2] === "encrypted-version") {
        const input = encryptedVersionRequestSchema.parse(await readJsonObject(req));
        const saved = checked(
          await adminDb().rpc("save_encrypted_version", {
            p_org: organization_id,
            p_meeting: id,
            p_revision: input.transcript_revision,
            p_created_by: input.created_by === "ai" ? "ai" : ctx.userId,
            p_payload: input.encrypted_payload,
            p_iv: input.iv,
          }),
        ) as { id: string };
        await logSecurityAudit(organization_id, ctx.userId, "encrypted_version_saved", "output_version", saved.id, {
          meeting_id: id,
        });
        return ok({ id: saved.id, encrypted: true }, 201);
      }
      if (method === "POST" && path.length === 3 && path[2] === "share") {
        requireAdmin();
        const input = z
          .object({
            versionId: idSchema,
            encryptedBriefPayload: z.string().min(16).max(2_000_000).optional(),
            encryptedBriefIv: z.string().min(8).max(128).optional(),
            wrappedLinkKey: z.string().min(16).max(4096).optional(),
            wrappedLinkKeyIv: z.string().min(8).max(128).optional(),
          })
          .parse(await readJsonObject(req));
        let versionQuery = await db
          .from("output_versions")
          .select("id,encryption_version")
          .eq("id", input.versionId)
          .eq("meeting_id", id)
          .single();
        if (versionQuery.error && isMissingSchemaError(versionQuery.error)) {
          versionQuery = (await db
            .from("output_versions")
            .select("id")
            .eq("id", input.versionId)
            .eq("meeting_id", id)
            .single()) as typeof versionQuery;
        }
        if (versionQuery.error?.code === "PGRST116") {
          throw new HttpError(404, "Brief version not found.");
        }
        const version = checked(versionQuery) as { id: string; encryption_version?: number };
        const token = randomBytes(32).toString("hex");
        if (Boolean(input.encryptedBriefPayload) !== Boolean(input.encryptedBriefIv)) {
          throw new HttpError(
            400,
            "Provide both encryptedBriefPayload and encryptedBriefIv for encrypted review links.",
          );
        }
        const isEncrypted = Boolean(input.encryptedBriefPayload && input.encryptedBriefIv);
        if (!isEncrypted && (input.wrappedLinkKey || input.wrappedLinkKeyIv)) {
          throw new HttpError(
            400,
            "Wrapped link keys require an encrypted brief payload.",
          );
        }
        const vaultEnabled = await hasWorkspaceVault(db, organization_id);
        if ((version.encryption_version === 1 || vaultEnabled) && !isEncrypted) {
          throw new HttpError(
            400,
            "Encrypted workspaces and brief versions must be shared with a client-encrypted review payload.",
          );
        }
        if (isEncrypted && (!input.wrappedLinkKey || !input.wrappedLinkKeyIv)) {
          throw new HttpError(
            400,
            "Encrypted review links must include a workspace-wrapped link key.",
          );
        }
        if (isEncrypted) {
          checked(
            await adminDb().rpc("create_encrypted_review_link", {
              p_org: organization_id,
              p_meeting: id,
              p_version: version.id,
              p_hash: hash(token),
              p_payload: input.encryptedBriefPayload,
              p_iv: input.encryptedBriefIv,
              p_wrapped_key: input.wrappedLinkKey,
              p_wrapped_key_iv: input.wrappedLinkKeyIv,
            }),
          );
        } else {
          checked(
            await adminDb().rpc("create_review_link", {
              p_org: organization_id,
              p_meeting: id,
              p_version: version.id,
              p_hash: hash(token),
            }),
          );
        }
        await logSecurityAudit(organization_id, ctx.userId, "review_link_created", "meeting", id, {
          version_id: version.id,
          encrypted: isEncrypted,
        });
        captureServerEvent({
          distinctId: ctx.userId,
          event: "review_link_created",
          organizationId: organization_id,
          properties: {
            meeting_id: id,
            version_id: version.id,
            encrypted: isEncrypted,
          },
        });
        return ok(
          {
            url: `${new URL(process.env.APP_URL || req.nextUrl.origin).origin}/review#token=${token}`,
            encrypted: isEncrypted,
          },
          201,
        );
      }
      if (method === "POST" && path.length === 3 && path[2] === "revoke") {
        requireAdmin();
        const input = z.object({ linkId: idSchema }).parse(await readJsonObject(req));
        const versions = checked(
          await db.from("output_versions").select("id").eq("meeting_id", id),
        );
        if (!versions.length) throw new HttpError(404, "Review link not found.");
        const revoked = checked(
          await adminDb()
            .from("review_links")
            .update({ revoked_at: new Date().toISOString() })
            .eq("id", input.linkId)
            .eq("organization_id", organization_id)
            .in(
              "version_id",
              versions.map((v) => v.id),
            )
            .select("id")
            .maybeSingle(),
        );
        if (!revoked) throw new HttpError(404, "Review link not found.");
        await logSecurityAudit(organization_id, ctx.userId, "review_link_revoked", "review_link", input.linkId, {
          meeting_id: id,
        });
        return ok({ revoked: true });
      }
      if (deleteMeetingRequest || deleteRecordingRequest || retryCleanup) {
        requireAdmin();
        if (retryCleanup) {
          const cleanup = checked(await adminDb()
            .from("meetings")
            .update({ cleanup_status: "pending", cleanup_error: null })
            .eq("id", id)
            .eq("organization_id", organization_id)
            .in("cleanup_status", ["pending", "failed"])
            .select("id")
            .maybeSingle());
          if (!cleanup)
            throw new HttpError(409, "There is no unfinished cleanup for this meeting.");
        } else {
          checked(await adminDb().rpc("begin_cleanup", {
            p_org: organization_id,
            p_meeting: id,
            p_full: deleteMeetingRequest,
          }));
          await logSecurityAudit(
            organization_id,
            ctx.userId,
            deleteMeetingRequest ? "meeting_deleted" : "recording_purged",
            "meeting",
            id,
            { trigger: "manual" },
          );
        }
        await start(deleteMeeting, [id]);
        return ok({ cleanup: "pending" }, 202);
      }
      if (method === "GET" && path.length === 3 && path[2] === "export") {
        if (m.encryption_version === 1) {
          throw new HttpError(
            409,
            "This meeting is end-to-end encrypted. Export it directly from the unlocked meeting workspace in your browser.",
          );
        }
        const format = req.nextUrl.searchParams.get("format");
        if (!format || !["transcript", "brief", "tasks", "pdf"].includes(format)) {
          throw new HttpError(400, "Unknown export format.");
        }
        let text = "";
        let mime = "text/plain";
        let filename = "transcript.txt";
        if (format === "transcript") {
          const segments = checked(
            await db
              .from("transcript_segments")
              .select("*")
              .eq("meeting_id", id)
              .order("start_ms"),
          );
          if (segments.some((s) => (s as { encryption_version?: number }).encryption_version === 1)) {
            throw new HttpError(
              409,
              "This transcript is end-to-end encrypted. Export it directly from the unlocked meeting workspace in your browser.",
            );
          }
          text = segments
            .map(
              (s) =>
                `[${Math.floor(s.start_ms / 1000)}s] ${s.speaker}: ${s.text}`,
            )
            .join("\n\n");
        } else {
          const v = checked(
            await db
              .from("output_versions")
              .select("*")
              .eq("meeting_id", id)
              .eq("id", idSchema.parse(req.nextUrl.searchParams.get("version")))
              .maybeSingle(),
          );
          if (!v) throw new HttpError(404, "Brief version not found.");
          if (v.encryption_version === 1 || !v.content?.brief) {
            throw new HttpError(
              409,
              "This brief version is end-to-end encrypted. Export it directly from the unlocked meeting workspace in your browser.",
            );
          }
          if (format === "pdf") {
            const [projectRes, brandingRes, reviewLinksRes] = await Promise.all([
              db.from("projects").select("name").eq("id", m.project_id).maybeSingle(),
              db
                .from("workspace_branding")
                .select("display_name,logo_url,accent_color,footer_note")
                .eq("organization_id", organization_id)
                .maybeSingle(),
              db
                .from("review_links")
                .select("review_responses(decision,name,comments,section_comments,created_at)")
                .eq("version_id", v.id)
                .order("created_at", { ascending: false }),
            ]);
            const projectName = (checked(projectRes) as { name?: string } | null)?.name;
            const branding = brandingRes.error
              ? isMissingSchemaError(brandingRes.error)
                ? null
                : checked(brandingRes)
              : (brandingRes.data as WorkspaceBranding | null);
            let linksData: {
              review_responses: {
                decision: string;
                name: string;
                comments: string;
                section_comments?: SectionComment[];
                created_at: string;
              }[];
            }[] = [];
            if (reviewLinksRes.error && isMissingSchemaError(reviewLinksRes.error)) {
              linksData = checked(
                await db
                  .from("review_links")
                  .select("review_responses(decision,name,comments,created_at)")
                  .eq("version_id", v.id)
                  .order("created_at", { ascending: false }),
              ) as typeof linksData;
            } else {
              linksData = checked(reviewLinksRes) as typeof linksData;
            }
            const responses = linksData.flatMap((l) => l.review_responses || []);
            const approval =
              responses.find((r) => r.decision === "approved") || responses[0] || null;
            const pdf = await renderBriefPdf({
              title: m.title,
              projectName,
              versionId: v.id,
              versionDate: v.created_at,
              brief: v.content.brief,
              branding,
              approval,
            });
            captureServerEvent({
              distinctId: ctx.userId,
              event: "brief_exported",
              organizationId: organization_id,
              properties: {
                meeting_id: id,
                format: "pdf",
              },
            });
            return new NextResponse(Buffer.from(pdf), {
              headers: {
                "Content-Type": "application/pdf",
                "Content-Disposition": 'attachment; filename="brief.pdf"',
                "Cache-Control": "no-store",
              },
            });
          } else if (format === "brief") {
            text = briefMarkdown(v.content.brief);
            filename = "brief.md";
            mime = "text/markdown";
          } else if (format === "tasks") {
            text = [
              ["Task", "Owner", "Deadline", "Completed", "Source segment IDs", "Intake sources"]
                .map(csvCell)
                .join(","),
              ...v.content.tasks.map(
                (t: {
                  text: string;
                  owner: string | null;
                  deadline: string | null;
                  completed: boolean;
                  segmentIds: string[];
                  intakeRefs?: { responseId: string; field: string }[];
                }) =>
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
            filename = "tasks.csv";
            mime = "text/csv";
          } else throw new HttpError(400, "Unknown export format.");
        }
        captureServerEvent({
          distinctId: ctx.userId,
          event: "brief_exported",
          organizationId: organization_id,
          properties: {
            meeting_id: id,
            format,
          },
        });
        return new NextResponse(text, {
          headers: {
            "Content-Type": `${mime}; charset=utf-8`,
            "Content-Disposition": `attachment; filename="${filename}"`,
            "Cache-Control": "no-store",
          },
        });
      }
    }
    throw new HttpError(404, "Endpoint not found.");
  } catch (error) {
    if (error instanceof UploadValidationError)
      return ok({ error: error.message }, 400);
    if (error instanceof ApiBudgetError)
      return NextResponse.json({ error: error.message }, {
        status: error.status,
        headers: { "Retry-After": String(error.retryAfter), "Cache-Control": "no-store" },
      });
    if (error instanceof z.ZodError)
      return ok(
        {
          error: error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        400,
      );
    const message = error instanceof Error ? error.message : "Unexpected error";
    const status =
      error instanceof HttpError
        ? error.status
        : message.startsWith("Setup required")
          ? 503
          : /expired|revoked/.test(message) ? 410
          : /changed|already processing|not ready|cancelled|unavailable|Wait for|Choose an approved/.test(
                message,
              )
            ? 409
            : 500;
    console.error("api.error", { status, message });
    return ok(
      {
        error:
          status === 500 &&
          !/Setup required|Transcription|generation/i.test(message)
            ? "The request could not be completed. Check the server logs and service configuration."
            : message,
      },
      status,
    );
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
