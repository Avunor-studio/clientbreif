import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { checked, context, HttpError, isMissingSchemaError, readJsonObject } from "./server";
import { adminDb } from "./admin-db";
import { idSchema, type Output, type Segment } from "./model";
import {
  encryptedIntakeSubmissionSchema,
  intakeSubmissionSchema,
  type IntakeResponse,
} from "./intake-model";
import { changeReviewSchema, type ScopeChange } from "./scope-model";
import { env, generationApiKeyName } from "./config";
import { generateProject } from "@/workflows/project";
import { failProject } from "./project-processing";
import type { WorkspaceBranding } from "./branding-model";
import { validateCustomAnswers, type IntakeQuestionDef } from "./template-model";
import { askProjectMemory, searchProjectMemory } from "./project-search";
import { renderChangeOrderPdf } from "./pdf-export";
import { captureServerEvent } from "./posthog-server";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);

async function loadPublicBranding(organizationId: string | undefined): Promise<WorkspaceBranding | null> {
  if (!organizationId) return null;
  const result = await adminDb()
    .from("workspace_branding")
    .select("display_name,logo_url,accent_color,footer_note")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (result.error) {
    if (isMissingSchemaError(result.error)) return null;
    throw new Error(result.error.message);
  }
  return (result.data as WorkspaceBranding | null) ?? null;
}

async function loadTemplateQuestions(templateId: string | null | undefined): Promise<IntakeQuestionDef[]> {
  if (!templateId) return [];
  const result = await adminDb()
    .from("workspace_templates")
    .select("intake_questions")
    .eq("id", templateId)
    .maybeSingle();
  if (result.error) {
    if (isMissingSchemaError(result.error)) return [];
    throw new Error(result.error.message);
  }
  return ((result.data as { intake_questions?: IntakeQuestionDef[] } | null)?.intake_questions) || [];
}

const vaultStateUnavailable = () =>
  new HttpError(503, "The workspace encryption state is unavailable. Try again shortly.");

async function hasWorkspaceVault(
  db: Awaited<ReturnType<typeof context>>["db"],
  organizationId: string,
): Promise<boolean> {
  // Unknown is not "no vault": refuse the request instead of allowing plaintext.
  let res: { data: unknown; error: { code?: string; message?: string } | null };
  try {
    res = await db
      .from("workspace_vaults")
      .select("organization_id")
      .eq("organization_id", organizationId)
      .maybeSingle();
  } catch {
    throw vaultStateUnavailable();
  }
  if (res.error) {
    if (isMissingSchemaError(res.error)) return false;
    throw vaultStateUnavailable();
  }
  return Boolean(res.data);
}

export async function publicIntake(req: NextRequest, action: string) {
  const body = await readJsonObject(req);
  const token = tokenSchema.parse(body.token);
  const db = adminDb();
  let linkQuery = await db
    .from("intake_links")
    .select("id,project_id,expires_at,revoked_at,organization_id,template_id,encryption_version")
    .eq("token_hash", hash(token))
    .maybeSingle();
  if (linkQuery.error && isMissingSchemaError(linkQuery.error)) {
    linkQuery = (await db
      .from("intake_links")
      .select("id,project_id,expires_at,revoked_at,organization_id,template_id")
      .eq("token_hash", hash(token))
      .maybeSingle()) as typeof linkQuery;
  }
  const link = checked(linkQuery) as {
    id: string;
    project_id: string;
    expires_at: string;
    revoked_at: string | null;
    organization_id?: string;
    template_id?: string | null;
    encryption_version?: number;
  } | null;
  if (!link || link.revoked_at || Date.parse(link.expires_at) <= Date.now()) {
    throw new HttpError(410, "This intake link has expired or been revoked. Ask the agency for a new link.");
  }
  const linkIsEncrypted = link.encryption_version === 1;
  if (action === "read") {
    const [projectRes, responseRes, branding, customQuestions] = await Promise.all([
      db.from("projects").select("name").eq("id", link.project_id).single(),
      db.from("intake_responses").select("id").eq("link_id", link.id).maybeSingle(),
      loadPublicBranding(link.organization_id),
      loadTemplateQuestions(link.template_id),
    ]);
    const project = checked(projectRes);
    const response = checked(responseRes);
    // No prior answers, contact details, internal description, or other project data is exposed.
    return {
      projectName: project.name,
      expiresAt: link.expires_at,
      submitted: Boolean(response),
      ...(linkIsEncrypted ? { encrypted: true } : {}),
      ...(branding ? { branding } : {}),
      ...(customQuestions.length ? { customQuestions } : {}),
    };
  }
  if (action === "submit") {
    const isEncrypted = Boolean(body.encryptedPayload || body.iv);
    if (linkIsEncrypted && !isEncrypted) {
      throw new HttpError(400, "Encrypted intake links require an encrypted response payload.");
    }
    if (!linkIsEncrypted && isEncrypted) {
      throw new HttpError(400, "Standard intake links do not accept encrypted payloads.");
    }
    if (linkIsEncrypted) {
      const input = encryptedIntakeSubmissionSchema.parse(body);
      checked(
        await db.rpc("submit_intake", {
          p_hash: hash(token),
          p_name: input.name,
          p_email: input.email,
          p_answers: {},
          p_custom_answers: {},
          p_encrypted_payload: input.encryptedPayload,
          p_iv: input.iv,
        }),
      );
    } else {
      const input = intakeSubmissionSchema.parse(body);
      const questions = await loadTemplateQuestions(link.template_id);
      const rawCustom = body.customAnswers;
      if (rawCustom !== undefined && (typeof rawCustom !== "object" || rawCustom === null || Array.isArray(rawCustom))) {
        throw new HttpError(400, "Custom answers must be a JSON object.");
      }
      let customAnswers: Record<string, string> = {};
      try {
        customAnswers = validateCustomAnswers(rawCustom as Record<string, unknown> | undefined, questions);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : "Invalid custom answers.");
      }
      checked(
        await db.rpc("submit_intake", {
          p_hash: hash(token),
          p_name: input.name,
          p_email: input.email,
          p_answers: input.answers,
          ...(Object.keys(customAnswers).length ? { p_custom_answers: customAnswers } : {}),
        }),
      );
    }
    captureServerEvent({
      distinctId: `intake_link_${link.id}`,
      event: "client_intake_submitted",
      organizationId: link.organization_id,
      properties: {
        project_id: link.project_id,
        encrypted: linkIsEncrypted,
      },
    });
    return { submitted: true };
  }
  throw new HttpError(404, "Endpoint not found.");
}

async function loadProjectMemoryRecords(
  db: Awaited<ReturnType<typeof context>>["db"],
  projectId: string,
) {
  const [meetingsRes, intakesRes] = await Promise.all([
    db
      .from("meetings")
      .select("id,title,created_at")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    db
      .from("intake_responses")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
  ]);
  const meetings = checked(meetingsRes) as { id: string; title: string; created_at: string }[];
  const intakes = checked(intakesRes) as IntakeResponse[];
  const meetingIds = meetings.map((m) => m.id);
  const [segmentsRes, versionsRes] = meetingIds.length
    ? await Promise.all([
        db
          .from("transcript_segments")
          .select("*")
          .in("meeting_id", meetingIds)
          .order("start_ms"),
        db
          .from("output_versions")
          .select("id,meeting_id,content,created_at")
          .in("meeting_id", meetingIds)
          .order("created_at", { ascending: false }),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];
  return {
    meetings,
    intakes,
    segments: checked(segmentsRes) as (Segment & { meeting_id: string })[],
    versions: checked(versionsRes) as { id: string; meeting_id: string; content: Output; created_at: string }[],
  };
}

export async function projectFeature(
  req: NextRequest,
  path: string[],
  ctx: Awaited<ReturnType<typeof context>>,
) {
  const id = idSchema.parse(path[1]);
  const project = checked(
    await ctx.db
      .from("projects")
      .select("*")
      .eq("id", id)
      .eq("organization_id", ctx.orgId)
      .maybeSingle(),
  ) as { id: string; name: string; description: string; template_id?: string | null } | null;
  if (!project) throw new HttpError(404, "Project not found.");
  const db = ctx.db;
  const method = req.method;
  if (method === "GET" && path.length === 2) {
    const [linksQuery, intakes, runs, changes, meetings] = await Promise.all([
      db
        .from("intake_links")
        .select("id,expires_at,revoked_at,created_at,encryption_version,wrapped_link_key,wrapped_link_key_iv")
        .eq("project_id", id)
        .order("created_at", { ascending: false }),
      db.from("intake_responses").select("*").eq("project_id", id).order("created_at", { ascending: false }),
      db.from("project_runs").select("*").eq("project_id", id).order("created_at", { ascending: false }),
      db.from("scope_changes").select("*").eq("project_id", id).order("created_at", { ascending: false }),
      db.from("meetings").select("id,title,transcript_revision,created_at").eq("project_id", id).is("deleted_at", null).order("created_at", { ascending: false }),
    ]);
    const links =
      linksQuery.error && isMissingSchemaError(linksQuery.error)
        ? checked(
            await db
              .from("intake_links")
              .select("id,expires_at,revoked_at,created_at")
              .eq("project_id", id)
              .order("created_at", { ascending: false }),
          )
        : checked(linksQuery);
    const meetingRows = checked(meetings);
    const versions = meetingRows.length
      ? checked(await db.from("output_versions").select("id,meeting_id,created_at,content").in("meeting_id", meetingRows.map((m) => m.id)).order("created_at", { ascending: false }))
      : [];
    const approvals = versions.length
      ? checked(await db.from("review_links").select("version_id,review_responses(decision)").in("version_id", versions.map((v) => v.id)))
      : [];
    return {
      project,
      links,
      intakes: checked(intakes),
      runs: checked(runs),
      changes: checked(changes),
      meetings: meetingRows,
      baselines: versions.filter((v) => approvals.some((a) => a.version_id === v.id && a.review_responses.some((r) => r.decision === "approved"))),
      isAdmin: ctx.isAdmin,
    };
  }
  if (path[2] === "search" && method === "GET" && path.length === 3) {
    const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 200);
    if (!q) return { matches: [] };
    const records = await loadProjectMemoryRecords(db, id);
    return { matches: searchProjectMemory(q, records) };
  }
  if (path[2] === "ask" && method === "POST" && path.length === 3) {
    env(generationApiKeyName());
    const input = z.object({ question: z.string().trim().min(3).max(500) }).parse(await readJsonObject(req));
    const records = await loadProjectMemoryRecords(db, id);
    return askProjectMemory(input.question, { projectName: project.name, ...records });
  }
  if (path[2] === "change-order-pdf" && method === "GET" && path.length === 3) {
    const runId = idSchema.parse(req.nextUrl.searchParams.get("runId"));
    const [changesRes, brandingRes] = await Promise.all([
      db
        .from("scope_changes")
        .select("*")
        .eq("project_id", id)
        .eq("run_id", runId)
        .order("created_at", { ascending: true }),
      db
        .from("workspace_branding")
        .select("display_name,logo_url,accent_color,footer_note")
        .eq("organization_id", ctx.orgId)
        .maybeSingle(),
    ]);
    const changes = checked(changesRes) as ScopeChange[];
    const branding = brandingRes.error
      ? isMissingSchemaError(brandingRes.error)
        ? null
        : checked(brandingRes)
      : (brandingRes.data as WorkspaceBranding | null);
    const pdf = await renderChangeOrderPdf({
      projectName: project.name,
      changes,
      branding,
    });
    captureServerEvent({
      distinctId: ctx.userId,
      event: "change_order_exported",
      organizationId: ctx.orgId,
      properties: {
        project_id: id,
      },
    });
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="change-order.pdf"',
        "Cache-Control": "no-store",
      },
    });
  }
  if (path[2] === "intake-links" && method === "POST" && path.length === 3) {
    if (!ctx.isAdmin) throw new HttpError(403, "An agency admin is required to share intake forms.");
    const body = req.body ? await readJsonObject(req) : {};
    const parsedLinkInput = z
      .object({
        templateId: idSchema.nullable().optional(),
        wrappedLinkKey: z.string().min(16).max(4096).optional(),
        wrappedLinkKeyIv: z.string().min(8).max(128).optional(),
      })
      .parse(body);
    const hasWrappedKey = Boolean(parsedLinkInput.wrappedLinkKey && parsedLinkInput.wrappedLinkKeyIv);
    if (Boolean(parsedLinkInput.wrappedLinkKey) !== Boolean(parsedLinkInput.wrappedLinkKeyIv)) {
      throw new HttpError(400, "Provide both wrappedLinkKey and wrappedLinkKeyIv for encrypted intake links.");
    }
    const vaultEnabled = await hasWorkspaceVault(db, ctx.orgId);
    if (vaultEnabled && !hasWrappedKey) {
      throw new HttpError(
        400,
        "Zero-knowledge workspaces must create encrypted intake links from an unlocked browser session.",
      );
    }
    const requestedTemplate = parsedLinkInput.templateId ?? null;
    const templateId = requestedTemplate ?? project.template_id ?? null;
    if (templateId) {
      const tpl = checked(
        await db
          .from("workspace_templates")
          .select("id")
          .eq("id", templateId)
          .eq("organization_id", ctx.orgId)
          .maybeSingle(),
      );
      if (!tpl) throw new HttpError(404, "Template not found.");
    }
    const token = randomBytes(32).toString("hex");
    const link = checked(
      await adminDb()
        .from("intake_links")
        .insert({
          organization_id: ctx.orgId,
          project_id: id,
          token_hash: hash(token),
          ...(templateId ? { template_id: templateId } : {}),
          ...(hasWrappedKey
            ? {
                encryption_version: 1,
                wrapped_link_key: parsedLinkInput.wrappedLinkKey,
                wrapped_link_key_iv: parsedLinkInput.wrappedLinkKeyIv,
              }
            : {}),
        })
        .select("id,expires_at")
        .single(),
    );
    captureServerEvent({
      distinctId: ctx.userId,
      event: "intake_link_created",
      organizationId: ctx.orgId,
      properties: {
        project_id: id,
        encrypted: hasWrappedKey,
      },
    });
    return {
      ...link,
      ...(hasWrappedKey ? { encrypted: true } : {}),
      url: `${new URL(process.env.APP_URL || req.url).origin}/intake#token=${token}`,
    };
  }
  if (path[2] === "intake-links" && method === "DELETE" && path.length === 4) {
    if (!ctx.isAdmin) throw new HttpError(403, "An agency admin is required to revoke intake forms.");
    const result = checked(await adminDb().from("intake_links").update({ revoked_at: new Date().toISOString() }).eq("id", idSchema.parse(path[3])).eq("organization_id", ctx.orgId).eq("project_id", id).select("id").maybeSingle());
    if (!result) throw new HttpError(404, "Intake link not found.");
    return { revoked: true };
  }
  if ((path[2] === "prepare" || path[2] === "scope-check") && path.length === 3) {
    if (method !== "POST") throw new HttpError(405, "Use POST for this action.");
    env(generationApiKeyName());
    const body = await readJsonObject(req);
    const input = path[2] === "prepare"
      ? { p_intake: idSchema.parse(body.intakeId), p_meeting: null, p_baseline: null }
      : { p_intake: null, p_meeting: idSchema.parse(body.meetingId), p_baseline: idSchema.parse(body.baselineId) };
    // Verify caller visibility under RLS before invoking service-role claim_project_run.
    if (path[2] === "prepare") {
      const intakeRow = checked(
        await db
          .from("intake_responses")
          .select("id,encryption_version")
          .eq("id", input.p_intake)
          .eq("project_id", id)
          .maybeSingle(),
      ) as { id: string; encryption_version?: number } | null;
      if (!intakeRow) throw new HttpError(404, "Intake submission not found.");
      if (intakeRow.encryption_version === 1) {
        throw new HttpError(
          409,
          "End-to-end encrypted intake submissions cannot be processed by background server jobs because ClientBrief does not hold your decryption key.",
        );
      }
    } else {
      const [meetingVis, baselineVis] = await Promise.all([
        db
          .from("meetings")
          .select("id,encryption_version")
          .eq("id", input.p_meeting)
          .eq("project_id", id)
          .is("deleted_at", null)
          .maybeSingle(),
        db
          .from("output_versions")
          .select("id,encryption_version")
          .eq("id", input.p_baseline)
          .maybeSingle(),
      ]);
      const visibleMeeting = checked(meetingVis) as { id: string; encryption_version?: number } | null;
      const visibleBaseline = checked(baselineVis) as { id: string; encryption_version?: number } | null;
      if (!visibleMeeting || !visibleBaseline) {
        throw new HttpError(404, "Meeting or approved baseline not found.");
      }
      if (visibleMeeting.encryption_version === 1 || visibleBaseline.encryption_version === 1) {
        throw new HttpError(
          409,
          "Scope check is unavailable for end-to-end encrypted meetings because background server jobs cannot decrypt them.",
        );
      }
    }
    const run = checked(await adminDb().rpc("claim_project_run", { p_org: ctx.orgId, p_project: id, p_kind: path[2] === "prepare" ? "intake_prep" : "scope_check", ...input }));
    if (run.status === "active" && !run.workflow_id) {
      let workflowId: string;
      try {
        workflowId = (await start(generateProject, [run.id], { experimental_hook: { token: `project:${run.id}`, experimental_minRetention: "7 days" } })).runId;
      } catch (error) {
        if (HookConflictError.is(error) && error.conflictingRunId) workflowId = error.conflictingRunId;
        else {
          try {
            await failProject(
              run.id,
              error instanceof Error ? error.message : "Failed to start project workflow.",
            );
          } catch {
            // Preserve the original start error.
          }
          throw error;
        }
      }
      checked(await adminDb().from("project_runs").update({ workflow_id: workflowId }).eq("id", run.id));
    }
    captureServerEvent({
      distinctId: ctx.userId,
      event: "project_analysis_started",
      organizationId: ctx.orgId,
      properties: {
        project_id: id,
        kind: path[2] === "prepare" ? "intake_prep" : "scope_check",
      },
    });
    return { runId: run.id, status: run.status };
  }
  if (path[2] === "changes" && method === "PATCH" && path.length === 4) {
    const input = changeReviewSchema.parse(await readJsonObject(req));
    // The scoped read also excludes deleted meetings and deleted baselines.
    const change = checked(await db.from("scope_changes").select("id,revision").eq("id", idSchema.parse(path[3])).eq("project_id", id).maybeSingle());
    if (!change) throw new HttpError(404, "Scope suggestion not found.");
    const result = checked(await adminDb().rpc("review_scope_change", { p_org: ctx.orgId, p_project: id, p_change: change.id, p_revision: input.revision, p_status: input.status, p_note: input.review_note, p_budget: input.budget_impact, p_timeline: input.timeline_impact, p_user: ctx.userId }));
    return result;
  }
  throw new HttpError(404, "Endpoint not found.");
}
