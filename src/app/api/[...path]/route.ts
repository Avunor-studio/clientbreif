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
import { languageModeSchema, outputLanguageSchema } from "@/lib/language-model";
import { sectionCommentsSchema, type SectionComment } from "@/lib/review-model";
import { renderBriefPdf } from "@/lib/pdf-export";
import { captureServerEvent } from "@/lib/posthog-server";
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
const projectSchema = z.object({
  name: z.string().trim().min(1).max(150),
  client_id: idSchema,
  description: z.string().max(5000).default(""),
  template_id: idSchema.nullable().optional(),
});

async function reviewRead(token: string) {
  const db = adminDb();
  const link = checked(
    await db
      .from("review_links")
      .select("id,organization_id,version_id,expires_at,revoked_at")
      .eq("token_hash", hash(token))
      .maybeSingle(),
  ) as {
    id: string;
    organization_id?: string;
    version_id: string;
    expires_at: string;
    revoked_at: string | null;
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
    .select("decision,comments,section_comments,created_at,name")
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
  const brief = v.content.brief as Output["brief"];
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

async function handle(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const path = (await params).path;
    const method = req.method;
    if (method !== "GET") {
      const origin = req.headers.get("origin");
      const allowed = new URL(process.env.APP_URL || req.url).origin;
      if (origin && origin !== allowed)
        throw new HttpError(403, "Request origin is not allowed.");
      if (Number(req.headers.get("content-length") || 0) > MAX_JSON_BODY_BYTES)
        throw new HttpError(413, "Request is too large.");
    }
    if (method === "POST" && (path[0] === "review" || path[0] === "intake")) {
      const userId = process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
        ? (await auth()).userId : null;
      if (userId) await limitAccount(userId);
      else await limitVisitor(req.headers);
    }
    if (path[0] === "review" && method === "POST") {
      const body = await readJsonObject(req);
      const token = tokenSchema.parse(body.token);
      if (path[1] === "read") return ok(await reviewRead(token));
      if (path[1] === "respond") {
        const input = z
          .object({
            name: z.string().trim().min(1).max(150),
            email: z.email().max(254),
            decision: z.enum(["approved", "changes_requested"]),
            comments: z.string().max(5000).default(""),
            sectionComments: sectionCommentsSchema.optional(),
          })
          .parse(body);
        const sectionComments = input.sectionComments || [];
        if (
          input.decision === "changes_requested" &&
          !input.comments.trim() &&
          !sectionComments.length
        )
          throw new HttpError(400, "Describe the changes you need or add a section comment.");
        await reviewRead(token);
        const response = checked(
          await adminDb().rpc("submit_review", {
            p_hash: hash(token),
            p_name: input.name,
            p_email: input.email,
            p_decision: input.decision,
            p_comments: input.comments,
            ...(sectionComments.length ? { p_section_comments: sectionComments } : {}),
          }),
        );
        const reviewMeta = response as { link_id?: string; organization_id?: string };
        captureServerEvent({
          distinctId: `review_link_${reviewMeta.link_id || "public"}`,
          event: "client_review_submitted",
          organizationId: reviewMeta.organization_id,
          properties: {
            decision: response.decision,
            section_comment_count: sectionComments.length,
            has_general_comment: Boolean(input.comments.trim()),
          },
        });
        return ok({
          decision: response.decision,
          comments: response.comments,
          section_comments: response.section_comments || [],
          name: response.name,
          created_at: response.created_at,
        });
      }
    }
    if (path[0] === "intake" && method === "POST" && path.length === 2)
      return ok(await publicIntake(req, path[1]));
    const missing = missingConfig(false);
    if (missing.length)
      throw new HttpError(
        503,
        `Setup required: configure ${missing.join(", ")}.`,
      );
    const ctx = await context(false, { processing: startsProcessing(method, path) });
    const db = ctx.db;
    const organization_id = ctx.orgId;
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
    if (path[0] === "bootstrap" && method === "GET") {
      const results = await Promise.all([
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
      ]);
      const [clients, projects, meetings, links, versions, runs, cleanup, projectRuns, allowance] =
        results.map(checked);
      const [brandingRes, templatesRes] = await Promise.all([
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
      ]);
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
      return ok({
        allowance,
        clients,
        projects,
        meetings,
        links,
        versions,
        runs: [...runs, ...projectRuns],
        cleanup,
        branding,
        templates,
        isAdmin: ctx.isAdmin,
        missing: missingConfig(),
        orgId: organization_id,
      });
    }
    if (path[0] === "branding") {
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
        await context(true);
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
        await context(true);
        const input = templateInputSchema.parse(await readJsonObject(req));
        if (input.is_default) {
          checked(
            await adminDb()
              .from("workspace_templates")
              .update({ is_default: false })
              .eq("organization_id", organization_id)
              .eq("is_default", true),
          );
        }
        const created = checked(
          await adminDb()
            .from("workspace_templates")
            .insert({
              organization_id,
              ...input,
            })
            .select("*")
            .single(),
        );
        return ok(created, 201);
      }
      if (path.length === 2 && (method === "PATCH" || method === "DELETE")) {
        await context(true);
        const templateId = idSchema.parse(path[1]);
        if (method === "PATCH") {
          const input = templateInputSchema.parse(await readJsonObject(req));
          if (input.is_default) {
            checked(
              await adminDb()
                .from("workspace_templates")
                .update({ is_default: false })
                .eq("organization_id", organization_id)
                .eq("is_default", true)
                .neq("id", templateId),
            );
          }
          const updated = checked(
            await adminDb()
              .from("workspace_templates")
              .update({
                ...input,
                updated_at: new Date().toISOString(),
              })
              .eq("id", templateId)
              .eq("organization_id", organization_id)
              .select("*")
              .maybeSingle(),
          );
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
      if (method === "POST" || method === "PATCH") {
        const rawBody = await readJsonObject(req);
        const parsed = (
          resource === "clients" ? clientSchema : projectSchema
        ).parse(rawBody);
        if (resource === "projects") {
          const p = parsed as z.infer<typeof projectSchema>;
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
                .single();
        return ok(checked(result), method === "POST" ? 201 : 200);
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
        const row = checked(
          await adminDb()
            .from("meetings")
            .insert({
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
            })
            .select()
            .single(),
        );
        return ok(row, 201);
      }
      const deleteMeetingRequest = method === "DELETE" && path.length === 2;
      const deleteRecordingRequest = method === "DELETE" && path.length === 3 && path[2] === "recording";
      if (method === "DELETE" && !deleteMeetingRequest && !deleteRecordingRequest)
        throw new HttpError(404, "Endpoint not found.");
      const id = idSchema.parse(path[1]);
      const retryCleanup = method === "POST" && path.length === 3 && path[2] === "cleanup";
      const m = await scopedMeeting(ctx, id, retryCleanup);
      if (method === "GET" && path.length === 2) {
        const [segments, versions, linksQuery, intakes, projectRes] = await Promise.all([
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
              "id,version_id,expires_at,revoked_at,review_responses(name,decision,comments,section_comments,created_at)",
            )
            .order("created_at", { ascending: false }),
          db.from("intake_responses").select("*").eq("project_id", m.project_id).order("created_at", { ascending: false }),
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
          projectTemplateId,
        });
      }
      if (
        method === "POST" &&
        (path[2] === "process" || path[2] === "generate")
      ) {
        const kind = path[2] === "generate" ? "generate" : "transcribe";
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
              else throw error;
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
      if (method === "PATCH" && path[2] === "transcript") {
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
        if (result.error) throw new Error(result.error.message);
        return ok({ saved: true });
      }
      if (method === "POST" && path[2] === "outputs") {
        const input = z
          .object({ revision: z.number().int(), content: outputSchema })
          .parse(await readJsonObject(req));
        const segments = checked(
          await db.from("transcript_segments").select("*").eq("meeting_id", id),
        ) as Segment[];
        const intakes = checked(await db.from("intake_responses").select("*").eq("project_id", m.project_id)) as IntakeResponse[];
        validateReferences(input.content, segments, intakes);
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
      if (method === "POST" && path[2] === "share") {
        await context(true);
        const input = z.object({ versionId: idSchema }).parse(await readJsonObject(req));
        const version = checked(
          await db
            .from("output_versions")
            .select("id")
            .eq("id", input.versionId)
            .eq("meeting_id", id)
            .single(),
        );
        const token = randomBytes(32).toString("hex");
        checked(
          await adminDb().rpc("create_review_link", {
            p_org: organization_id,
            p_meeting: id,
            p_version: version.id,
            p_hash: hash(token),
          }),
        );
        captureServerEvent({
          distinctId: ctx.userId,
          event: "review_link_created",
          organizationId: organization_id,
          properties: {
            meeting_id: id,
            version_id: version.id,
          },
        });
        return ok(
          {
            url: `${process.env.APP_URL || req.nextUrl.origin}/review#token=${token}`,
          },
          201,
        );
      }
      if (method === "POST" && path[2] === "revoke") {
        await context(true);
        const input = z.object({ linkId: idSchema }).parse(await readJsonObject(req));
        const versions = checked(
          await db.from("output_versions").select("id").eq("meeting_id", id),
        );
        checked(
          await adminDb()
            .from("review_links")
            .update({ revoked_at: new Date().toISOString() })
            .eq("id", input.linkId)
            .eq("organization_id", organization_id)
            .in(
              "version_id",
              versions.map((v) => v.id),
            ),
        );
        return ok({ revoked: true });
      }
      if (deleteMeetingRequest || deleteRecordingRequest || retryCleanup) {
        await context(true);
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
        }
        await start(deleteMeeting, [id]);
        return ok({ cleanup: "pending" }, 202);
      }
      if (method === "GET" && path[2] === "export") {
        const format = req.nextUrl.searchParams.get("format");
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
              .single(),
          );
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
          !/Setup required|Transcription|Generation/.test(message)
            ? "The request could not be completed. Check the server logs and service configuration."
            : message,
      },
      status,
    );
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
