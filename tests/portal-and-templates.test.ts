import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  scopedMeeting: vi.fn(),
  adminFrom: vi.fn(),
  adminRpc: vi.fn(),
  generate: vi.fn(),
  start: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/lib/server")>(),
  context: mocks.context,
  scopedMeeting: mocks.scopedMeeting,
}));
vi.mock("../src/lib/admin-db", () => ({
  adminDb: () => ({
    from: mocks.adminFrom,
    rpc: mocks.adminRpc,
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://storage.test/audio.mp3" }, error: null }) }) },
  }),
}));
vi.mock("../src/lib/config", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/lib/config")>(),
  missingConfig: () => [],
}));
vi.mock("ai", () => ({
  generateText: mocks.generate,
  Output: { object: vi.fn() },
}));
vi.mock("../src/workflows/meeting", () => ({
  transcribeMeeting: vi.fn(),
  generateMeeting: vi.fn(),
  deleteMeeting: vi.fn(),
}));
vi.mock("../src/workflows/project", () => ({ generateProject: vi.fn() }));
vi.mock("workflow/api", () => ({ start: mocks.start }));

import { accentForeground, brandingInputSchema } from "../src/lib/branding-model";
import { templateInputSchema, validateCustomAnswers } from "../src/lib/template-model";
import { sectionCommentsSchema } from "../src/lib/review-model";
import { buildGenerationSchema, outputSchema, validateReferences, type Output, type Segment } from "../src/lib/model";
import { renderBriefPdf, renderChangeOrderPdf } from "../src/lib/pdf-export";
import { searchProjectMemory } from "../src/lib/project-search";
import { generateOutputs, submitTranscription } from "../src/lib/processing";
import { startsProcessing } from "../src/lib/rate-limit";
import { PATCH, POST } from "../src/app/api/[...path]/route";
import { HttpError } from "../src/lib/server";

const sid = "11111111-1111-4111-8111-111111111111";
const tid = "22222222-2222-4222-8222-222222222222";
const orgId = "org_portal";
const token = "b".repeat(64);
const url = "https://example.test/api/";

function queued(...values: unknown[]) {
  return () => {
    const q: Record<string, unknown> = {};
    for (const name of ["select", "eq", "is", "in", "order", "insert", "update", "upsert", "delete", "neq"]) {
      q[name] = () => q;
    }
    q.single = q.maybeSingle = () => Promise.resolve({ data: values.shift(), error: null });
    q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: values.shift(), error: null }).then(resolve);
    return q;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ASSEMBLYAI_API_KEY", "test-only");
  vi.stubEnv("AI_PROVIDER", "google");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-only");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret");
  vi.stubGlobal("fetch", vi.fn());
  mocks.context.mockResolvedValue({ db: {}, orgId, userId: "user_1", isAdmin: true });
  mocks.adminRpc.mockResolvedValue({ data: 0, error: null });
});

describe("branding & templates models", () => {
  it("validates branding URLs, hex colors, and accessible foreground contrast", () => {
    expect(
      brandingInputSchema.parse({
        display_name: "Northstar Studio",
        logo_url: "https://cdn.example.test/logo.png",
        accent_color: "#6F2737",
        footer_note: "Prepared for review",
      }),
    ).toBeTruthy();
    expect(brandingInputSchema.safeParse({ logo_url: "javascript:alert(1)" }).success).toBe(false);
    expect(brandingInputSchema.safeParse({ logo_url: "http://insecure.test/logo.png" }).success).toBe(false);
    expect(brandingInputSchema.safeParse({ accent_color: "burgundy" }).success).toBe(false);
    expect(accentForeground("#111111")).toBe("#ffffff");
    expect(accentForeground("#f5ecd4")).toBe("#111111");
  });

  it("enforces unique template keys and validates custom intake answers", () => {
    expect(
      templateInputSchema.safeParse({
        name: "Brand",
        brief_sections: [
          { key: "tone", label: "Tone", guidance: "" },
          { key: "tone", label: "Duplicate", guidance: "" },
        ],
      }).success,
    ).toBe(false);

    const questions = [
      { key: "stack", label: "Current stack", hint: "", required: true },
      { key: "notes", label: "Notes", hint: "", required: false },
    ];
    expect(validateCustomAnswers({ stack: " WordPress ", notes: "" }, questions)).toEqual({
      stack: "WordPress",
    });
    expect(() => validateCustomAnswers({ stack: "   " }, questions)).toThrow("required");
    expect(() => validateCustomAnswers({ stack: "WP", rogue: "bad" }, questions)).toThrow("Unknown");
  });

  it("validates custom brief sections and their transcript citations", () => {
    const schema = buildGenerationSchema([{ key: "stack", label: "Stack", guidance: "" }]);
    expect(schema.shape.brief.shape).toHaveProperty("customSections");
    const seg: Segment = { id: sid, speaker: "Client", start_ms: 1000, end_ms: 2000, text: "Use Next.js" };
    const output: Output = {
      brief: {
        overview: "Web build",
        scope: [{ text: "Marketing site", segmentIds: [sid] }],
        deliverables: [],
        requirements: [],
        customSections: [
          { key: "stack", label: "Stack", items: [{ text: "Next.js", segmentIds: [sid] }] },
        ],
        openQuestions: [],
      },
      decisions: [],
      tasks: [],
      followUp: "Thanks",
    };
    expect(validateReferences(outputSchema.parse(output), [seg])).toBeTruthy();
    output.brief.customSections![0].items[0].segmentIds = [tid];
    expect(() => validateReferences(output, [seg])).toThrow("unknown transcript segment");
  });

  it("validates section-level client comments", () => {
    expect(
      sectionCommentsSchema.parse([
        { section: "scope", sectionLabel: "Scope", itemIndex: 0, itemExcerpt: "Five pages", comment: "Make it seven pages." },
      ]),
    ).toHaveLength(1);
    expect(
      sectionCommentsSchema.safeParse([
        { section: "scope", sectionLabel: "Scope", itemIndex: 0, comment: "   " },
      ]).success,
    ).toBe(false);
  });
});

describe("PDF export & project memory search", () => {
  it("renders valid branded PDFs for briefs and change orders", async () => {
    const briefBytes = await renderBriefPdf({
      title: "Discovery — Q1 Redesign",
      projectName: "Northstar",
      versionId: tid,
      versionDate: "2026-12-01T10:00:00.000Z",
      brief: {
        overview: "Rebuild marketing site with “clean” editorial typography…",
        scope: [{ text: "Five core pages", segmentIds: [sid] }],
        deliverables: [{ text: "Figma design system", segmentIds: [sid] }],
        requirements: [],
        customSections: [{ key: "stack", label: "Technical stack", items: [{ text: "Next.js & Supabase", segmentIds: [sid] }] }],
        openQuestions: ["Confirm launch date"],
      },
      branding: {
        display_name: "Avunor Studio",
        logo_url: "https://example.test/logo.png",
        accent_color: "#6f2737",
        footer_note: "Confidential — Avunor Studio",
      },
      approval: {
        decision: "changes_requested",
        name: "Client Lead",
        created_at: "2026-12-02T12:00:00.000Z",
        comments: "Please clarify hosting.",
        section_comments: [
          { section: "scope", sectionLabel: "Scope", itemIndex: 0, itemExcerpt: "Five core pages", comment: "Expand to seven pages." },
        ],
      },
    });
    expect(Buffer.from(briefBytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
    expect(briefBytes.length).toBeGreaterThan(1000);

    const changePdf = await renderChangeOrderPdf({
      projectName: "Northstar",
      changes: [
        {
          id: tid,
          run_id: tid,
          project_id: tid,
          meeting_id: tid,
          baseline_version_id: tid,
          suggestion: {
            title: "Booking portal",
            description: "Add client appointment booking.",
            reason: "Requested on follow-up call.",
            category: "addition",
            segmentIds: [sid],
            baselineRefs: [],
          },
          source_segments: [{ id: sid, speaker: "Client", start_ms: 5000, end_ms: 8000, text: "Can we add booking?" }],
          baseline_items: [],
          status: "confirmed",
          review_note: "Add 1 sprint.",
          budget_impact: "$4,500",
          timeline_impact: "+2 weeks",
          revision: 1,
          reviewed_by: "user_1",
          updated_at: "2026-12-02T00:00:00Z",
          created_at: "2026-12-02T00:00:00Z",
        },
      ],
      branding: null,
    });
    expect(Buffer.from(changePdf.slice(0, 5)).toString("ascii")).toBe("%PDF-");
  });

  it("ranks cross-meeting project memory matches across transcripts, briefs, tasks, and intakes", () => {
    const matches = searchProjectMemory("Sanity CMS", {
      meetings: [{ id: "m1", title: "Architecture Call", created_at: "2026-12-01T00:00:00Z" }],
      segments: [{ id: sid, meeting_id: "m1", speaker: "Maya", start_ms: 12000, end_ms: 15000, text: "We decided to use Sanity CMS for editorial content." }],
      versions: [
        {
          id: tid,
          meeting_id: "m1",
          created_at: "2026-12-01T01:00:00Z",
          content: {
            brief: { overview: "CMS migration", scope: [], deliverables: [], requirements: [], openQuestions: [] },
            decisions: [{ text: "Use Sanity CMS", segmentIds: [sid] }],
            tasks: [{ id: tid, text: "Provision Sanity CMS workspace", segmentIds: [sid], owner: "Maya", deadline: null, completed: false }],
            followUp: "Sent",
          },
        },
      ],
      intakes: [
        {
          id: "i1",
          project_id: "p1",
          link_id: "l1",
          name: "Client",
          email: "c@example.test",
          answers: { goals: "Faster publishing", audience: "", deliverables: "CMS setup", budget: "", timeline: "", references: "", decisionMaker: "" },
          custom_answers: { cms_preference: "Sanity CMS" },
          created_at: "2026-11-30T00:00:00Z",
        },
      ],
    });
    expect(matches.map((m) => m.kind)).toEqual(
      expect.arrayContaining(["transcript", "decision", "task", "intake"]),
    );
  });
});

describe("multi-language transcription & generation", () => {
  it("uses language_detection for auto language mode and preserves en for English mode", async () => {
    mocks.adminFrom.mockImplementation(
      queued(
        { id: "r1", meeting_id: "m1", status: "active", kind: "transcribe", organization_id: orgId, transcript_revision: 0 },
        { id: "m1", deleted_at: null, recording_deleted: false, recording_path: "org/m1/call.mp3", provider_id: null, language_mode: "auto" },
        {},
        { recording_deleted: false, deleted_at: null },
      ),
    );
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ id: "job-auto" })));
    await submitTranscription("r1");
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body.language_detection).toBe(true);
    expect(body.language_code).toBeUndefined();
  });

  it("instructs generation in detected source language when output_language is source", async () => {
    const seg: Segment = { id: sid, speaker: "Speaker A", start_ms: 1000, end_ms: 2000, text: "Necesitamos cinco paginas." };
    mocks.adminFrom.mockImplementation(
      queued(
        { id: "r1", meeting_id: "m1", status: "active", kind: "generate", organization_id: orgId, transcript_revision: 1, intake_response_id: null, template_id: null },
        { id: "m1", project_id: "p1", title: "Llamada", deleted_at: null, recording_deleted: false, detected_language: "es", output_language: "source" },
        [seg],
        { id: "r1", meeting_id: "m1", status: "active", kind: "generate", organization_id: orgId, transcript_revision: 1 },
        { id: "m1", project_id: "p1", title: "Llamada", deleted_at: null, recording_deleted: false },
      ),
    );
    mocks.generate.mockResolvedValue({
      output: {
        brief: { overview: "Sitio web", scope: [{ text: "Cinco paginas", segmentIds: [sid] }], deliverables: [], requirements: [], openQuestions: [] },
        decisions: [],
        tasks: [],
        followUp: "Gracias.",
      },
      usage: { inputTokens: 10, outputTokens: 20 },
    });
    await generateOutputs("r1");
    expect(mocks.generate.mock.calls[0][0].system).toContain("Produce Spanish only");
    expect(mocks.adminRpc).toHaveBeenCalledWith("save_output", expect.objectContaining({ p_meeting: "m1" }));
  });
});

describe("API routes for branding, templates, review comments, and memory", () => {
  it("meters projects/:id/ask as a processing request", () => {
    expect(startsProcessing("POST", ["projects", tid, "ask"])).toBe(true);
    expect(startsProcessing("GET", ["projects", tid, "search"])).toBe(false);
  });

  it("requires admin role for branding and template mutations", async () => {
    mocks.context.mockImplementation(async (admin = false) => {
      if (admin) throw new HttpError(403, "An agency admin is required for this action.");
      return { db: {}, orgId, userId: "user_member", isAdmin: false };
    });
    const res1 = await PATCH(
      new NextRequest(`${url}branding`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ display_name: "Acme" }),
      }),
      { params: Promise.resolve({ path: ["branding"] }) },
    );
    expect(res1.status).toBe(403);

    const res2 = await POST(
      new NextRequest(`${url}templates`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Web" }),
      }),
      { params: Promise.resolve({ path: ["templates"] }) },
    );
    expect(res2.status).toBe(403);
  });

  it("allows changes_requested with section comments alone and rejects when all comments are empty", async () => {
    const emptyRes = await POST(
      new NextRequest(`${url}review/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token,
          name: "Client",
          email: "client@example.test",
          decision: "changes_requested",
          comments: "",
          sectionComments: [],
        }),
      }),
      { params: Promise.resolve({ path: ["review", "respond"] }) },
    );
    expect(emptyRes.status).toBe(400);

    mocks.adminFrom.mockImplementation(
      queued(
        { id: "l1", organization_id: orgId, version_id: "v1", expires_at: "2099-01-01", revoked_at: null },
        { content: { brief: { overview: "O", scope: [], deliverables: [], requirements: [], openQuestions: [] } }, meeting_id: "m1", created_at: "2026-12-01" },
        { title: "Kickoff", deleted_at: null },
        null,
        null,
      ),
    );
    mocks.adminRpc
      .mockResolvedValueOnce({ data: 0, error: null })
      .mockResolvedValueOnce({
        data: {
          decision: "changes_requested",
          comments: "",
          section_comments: [{ section: "overview", sectionLabel: "Overview", itemIndex: null, itemExcerpt: "O", comment: "Clarify timeline" }],
          name: "Client",
          created_at: "2026-12-02",
        },
        error: null,
      });

    const okRes = await POST(
      new NextRequest(`${url}review/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token,
          name: "Client",
          email: "client@example.test",
          decision: "changes_requested",
          comments: "",
          sectionComments: [
            { section: "overview", sectionLabel: "Overview", itemIndex: null, itemExcerpt: "O", comment: "Clarify timeline" },
          ],
        }),
      }),
      { params: Promise.resolve({ path: ["review", "respond"] }) },
    );
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.section_comments).toHaveLength(1);
  });
});
