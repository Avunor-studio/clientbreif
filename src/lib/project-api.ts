import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { checked, context, HttpError, isMissingSchemaError, readJsonObject } from "./server";
import { adminDb } from "./admin-db";
import { idSchema, type Output, type Segment } from "./model";
import { intakeSubmissionSchema, type IntakeResponse } from "./intake-model";
import { changeReviewSchema, type ScopeChange } from "./scope-model";
import { env, generationApiKeyName } from "./config";
import { generateProject } from "@/workflows/project";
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

export async function publicIntake(req: NextRequest, action: string) {
  const body = await readJsonObject(req);
  const token = tokenSchema.parse(body.token);
  const db = adminDb();
  const link = checked(
    await db
      .from("intake_links")
      .select("id,project_id,expires_at,revoked_at,organization_id,template_id")
      .eq("token_hash", hash(token))
      .maybeSingle(),
  ) as {
    id: string;
    project_id: string;
    expires_at: string;
    revoked_at: string | null;
    organization_id?: string;
    template_id?: string | null;
  } | null;
  if (!link || link.revoked_at || Date.parse(link.expires_at) <= Date.now()) {
    throw new HttpError(410, "This intake link has expired or been revoked. Ask the agency for a new link.");
  }
  if (action === "read") {
    const project = checked(await db.from("projects").select("name").eq("id", link.project_id).single());
    const response = checked(await db.from("intake_responses").select("id").eq("link_id", link.id).maybeSingle());
    const [branding, customQuestions] = await Promise.all([
      loadPublicBranding(link.organization_id),
      loadTemplateQuestions(link.template_id),
    ]);
    // No prior answers, contact details, internal description, or other project data is exposed.
    return {
      projectName: project.name,
      expiresAt: link.expires_at,
      submitted: Boolean(response),
      ...(branding ? { branding } : {}),
      ...(customQuestions.length ? { customQuestions } : {}),
    };
  }
  if (action === "submit") {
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
    captureServerEvent({
      distinctId: `intake_link_${link.id}`,
      event: "client_intake_submitted",
      organizationId: link.organization_id,
      properties: {
        project_id: link.project_id,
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
    const [links, intakes, runs, changes, meetings] = await Promise.all([
      db.from("intake_links").select("id,expires_at,revoked_at,created_at").eq("project_id", id).order("created_at", { ascending: false }),
      db.from("intake_responses").select("*").eq("project_id", id).order("created_at", { ascending: false }),
      db.from("project_runs").select("*").eq("project_id", id).order("created_at", { ascending: false }),
      db.from("scope_changes").select("*").eq("project_id", id).order("created_at", { ascending: false }),
      db.from("meetings").select("id,title,transcript_revision,created_at").eq("project_id", id).is("deleted_at", null).order("created_at", { ascending: false }),
    ]);
    const meetingRows = checked(meetings);
    const versions = meetingRows.length
      ? checked(await db.from("output_versions").select("id,meeting_id,created_at,content").in("meeting_id", meetingRows.map((m) => m.id)).order("created_at", { ascending: false }))
      : [];
    const approvals = versions.length
      ? checked(await db.from("review_links").select("version_id,review_responses(decision)").in("version_id", versions.map((v) => v.id)))
      : [];
    return {
      project,
      links: checked(links),
      intakes: checked(intakes),
      runs: checked(runs),
      changes: checked(changes),
      meetings: meetingRows,
      baselines: versions.filter((v) => approvals.some((a) => a.version_id === v.id && a.review_responses.some((r) => r.decision === "approved"))),
      isAdmin: ctx.isAdmin,
    };
  }
  if (path[2] === "search" && method === "GET") {
    const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 200);
    if (!q) return { matches: [] };
    const records = await loadProjectMemoryRecords(db, id);
    return { matches: searchProjectMemory(q, records) };
  }
  if (path[2] === "ask" && method === "POST") {
    env(generationApiKeyName());
    const input = z.object({ question: z.string().trim().min(3).max(500) }).parse(await readJsonObject(req));
    const records = await loadProjectMemoryRecords(db, id);
    return askProjectMemory(input.question, { projectName: project.name, ...records });
  }
  if (path[2] === "change-order-pdf" && method === "GET") {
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
  if (path[2] === "intake-links" && method === "POST") {
    if (!ctx.isAdmin) throw new HttpError(403, "An agency admin is required to share intake forms.");
    const body = req.body ? await readJsonObject(req) : {};
    const requestedTemplate = body.templateId ? idSchema.parse(body.templateId) : null;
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
      },
    });
    return { ...link, url: `${new URL(process.env.APP_URL || req.url).origin}/intake#token=${token}` };
  }
  if (path[2] === "intake-links" && method === "DELETE") {
    if (!ctx.isAdmin) throw new HttpError(403, "An agency admin is required to revoke intake forms.");
    const result = checked(await adminDb().from("intake_links").update({ revoked_at: new Date().toISOString() }).eq("id", idSchema.parse(path[3])).eq("organization_id", ctx.orgId).eq("project_id", id).select("id").maybeSingle());
    if (!result) throw new HttpError(404, "Intake link not found.");
    return { revoked: true };
  }
  if (path[2] === "prepare" || path[2] === "scope-check") {
    if (method !== "POST") throw new HttpError(405, "Use POST for this action.");
    env(generationApiKeyName());
    const body = await readJsonObject(req);
    const input = path[2] === "prepare"
      ? { p_intake: idSchema.parse(body.intakeId), p_meeting: null, p_baseline: null }
      : { p_intake: null, p_meeting: idSchema.parse(body.meetingId), p_baseline: idSchema.parse(body.baselineId) };
    const run = checked(await adminDb().rpc("claim_project_run", { p_org: ctx.orgId, p_project: id, p_kind: path[2] === "prepare" ? "intake_prep" : "scope_check", ...input }));
    if (run.status === "active" && !run.workflow_id) {
      let workflowId: string;
      try {
        workflowId = (await start(generateProject, [run.id], { experimental_hook: { token: `project:${run.id}`, experimental_minRetention: "7 days" } })).runId;
      } catch (error) {
        if (HookConflictError.is(error) && error.conflictingRunId) workflowId = error.conflictingRunId;
        else throw error;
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
  if (path[2] === "changes" && method === "PATCH") {
    const input = changeReviewSchema.parse(await readJsonObject(req));
    // The scoped read also excludes deleted meetings and deleted baselines.
    const change = checked(await db.from("scope_changes").select("id,revision").eq("id", idSchema.parse(path[3])).eq("project_id", id).maybeSingle());
    if (!change) throw new HttpError(404, "Scope suggestion not found.");
    const result = checked(await adminDb().rpc("review_scope_change", { p_org: ctx.orgId, p_project: id, p_change: change.id, p_revision: input.revision, p_status: input.status, p_note: input.review_note, p_budget: input.budget_impact, p_timeline: input.timeline_impact, p_user: ctx.userId }));
    return result;
  }
  throw new HttpError(404, "Endpoint not found.");
}
