import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { brandingInputSchema } from "../src/lib/branding-model";
import { startsProcessing } from "../src/lib/rate-limit";
import { encryptedSegmentSchema, vaultUpdateSchema } from "../src/lib/vault-model";
import { searchProjectMemory } from "../src/lib/project-search";
import { sanitizeAnalyticsUrl } from "../src/lib/posthog-config";
import { projectFeature, publicIntake } from "../src/lib/project-api";
import type { context as serverContext } from "../src/lib/server";
import {
  createVaultBundle,
  decryptJson,
  encryptJson,
  generateLinkKey,
  importLinkKey,
} from "../src/lib/crypto-vault";

const serverMocks = vi.hoisted(() => ({
  context: vi.fn(),
  scopedMeeting: vi.fn(),
  adminDb: vi.fn(),
}));

vi.mock("@/lib/server", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server")>("@/lib/server");
  return {
    ...actual,
    context: serverMocks.context,
    scopedMeeting: serverMocks.scopedMeeting,
  };
});
vi.mock("@/lib/admin-db", () => ({
  adminDb: serverMocks.adminDb,
}));
vi.mock("@/lib/config", async () => {
  const actual = await vi.importActual<typeof import("@/lib/config")>("@/lib/config");
  return { ...actual, missingConfig: () => [] };
});
vi.mock("@/lib/rate-limit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/rate-limit")>("@/lib/rate-limit");
  return { ...actual, limitAccount: vi.fn(), limitVisitor: vi.fn() };
});
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn().mockResolvedValue({ userId: null }),
}));

import { GET, POST, PATCH } from "../src/app/api/[...path]/route";

const meetingId = "11111111-1111-4111-8111-111111111111";
const versionId = "22222222-2222-4222-8222-222222222222";

describe("security audit regression suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("APP_URL", "https://www.clientbrief.online");
    vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("counts generate-ephemeral against the strict processing rate-limit bucket", () => {
    expect(startsProcessing("POST", ["meetings", meetingId, "generate-ephemeral"])).toBe(true);
    expect(startsProcessing("POST", ["meetings", meetingId, "generate"])).toBe(true);
    expect(startsProcessing("POST", ["meetings", meetingId, "process"])).toBe(true);
    expect(startsProcessing("GET", ["meetings", meetingId, "generate-ephemeral"])).toBe(false);
  });

  it("strictly validates agency logo_url and rejects localhost, credentials, and non-HTTPS URLs", () => {
    expect(brandingInputSchema.safeParse({ logo_url: "" }).success).toBe(true);
    expect(brandingInputSchema.safeParse({ logo_url: "https://cdn.agency.com/logo.png" }).success).toBe(true);
    expect(brandingInputSchema.safeParse({ logo_url: "http://cdn.agency.com/logo.png" }).success).toBe(false);
    expect(brandingInputSchema.safeParse({ logo_url: "https://localhost/logo.png" }).success).toBe(false);
    expect(brandingInputSchema.safeParse({ logo_url: "https://127.0.0.1/logo.png" }).success).toBe(false);
    expect(brandingInputSchema.safeParse({ logo_url: "https://user:pass@cdn.agency.com/logo.png" }).success).toBe(false);
    expect(brandingInputSchema.safeParse({ logo_url: "https://[::1]/logo.png" }).success).toBe(false);
  });

  it("rejects encrypted transcript segments where end_ms < start_ms", () => {
    expect(
      encryptedSegmentSchema.safeParse({
        id: meetingId,
        start_ms: 5000,
        end_ms: 4000,
        encrypted_payload: "aaaaaaaaaaaaaaaaaaaa",
        iv: "bbbbbbbbbbbb",
      }).success,
    ).toBe(false);
  });

  it("skips encrypted meetings in server-side project memory search without crashing", () => {
    const matches = searchProjectMemory("website", {
      meetings: [{ id: meetingId, title: "Encrypted Call", created_at: "2026-12-09T00:00:00Z" }],
      segments: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          meeting_id: meetingId,
          speaker: "Encrypted",
          start_ms: 0,
          end_ms: 1000,
          text: "",
          encryption_version: 1,
        },
      ],
      versions: [
        {
          id: versionId,
          meeting_id: meetingId,
          content: {} as never,
          created_at: "2026-12-09T00:00:00Z",
        },
      ],
      intakes: [],
    });
    expect(matches).toEqual([]);
  });

  it("wraps review link key with Workspace DEK so agency can decrypt client review comments zero-knowledge", async () => {
    const vault = await createVaultBundle("agency-passphrase-2026", 100_000);
    const { key: linkKey, keyParam } = await generateLinkKey();

    // Agency wraps the ephemeral link key with its Workspace DEK.
    const wrappedLink = await encryptJson(vault.dek, { k: keyParam });

    // External client encrypts review comments with linkKey (derived from #k URL fragment).
    const clientCommentPayload = {
      comments: "Looks great, please update timeline.",
      section_comments: [
        {
          section: "scope",
          sectionLabel: "Scope",
          itemIndex: 0,
          itemExcerpt: "Five-page website",
          comment: "Add pricing calculator page.",
        },
      ],
    };
    const encryptedResponse = await encryptJson(linkKey, clientCommentPayload);

    // Later, agency unwraps linkKey using Workspace DEK and reads client comments locally.
    const unwrapped = await decryptJson<{ k: string }>(vault.dek, wrappedLink);
    const restoredLinkKey = await importLinkKey(unwrapped.k);
    const decryptedResponse = await decryptJson(restoredLinkKey, encryptedResponse);
    expect(decryptedResponse).toEqual(clientCommentPayload);
  });

  it("blocks cross-site Sec-Fetch-Site and Origin: null CSRF requests with 403", async () => {
    const reqCrossSite = new NextRequest("https://www.clientbrief.online/api/vault", {
      method: "POST",
      headers: {
        "sec-fetch-site": "cross-site",
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    const res1 = await POST(reqCrossSite, { params: Promise.resolve({ path: ["vault"] }) });
    expect(res1.status).toBe(403);

    const reqNullOrigin = new NextRequest("https://www.clientbrief.online/api/vault", {
      method: "POST",
      headers: {
        origin: "null",
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    const res2 = await POST(reqNullOrigin, { params: Promise.resolve({ path: ["vault"] }) });
    expect(res2.status).toBe(403);
  });

  it("prevents plaintext downgrade and server-side export on encrypted meetings (409)", async () => {
    serverMocks.context.mockResolvedValue({
      db: {},
      orgId: "org_1",
      userId: "user_1",
      isAdmin: true,
    });
    serverMocks.scopedMeeting.mockResolvedValue({
      id: meetingId,
      organization_id: "org_1",
      project_id: "44444444-4444-4444-8444-444444444444",
      title: "Secret Call",
      encryption_version: 1,
      transcript_revision: 2,
    });

    const patchRes = await PATCH(
      new NextRequest(`https://www.clientbrief.online/api/meetings/${meetingId}/transcript`, {
        method: "PATCH",
        headers: { origin: "https://www.clientbrief.online", "content-type": "application/json" },
        body: JSON.stringify({ revision: 2, segments: [] }),
      }),
      { params: Promise.resolve({ path: ["meetings", meetingId, "transcript"] }) },
    );
    expect(patchRes.status).toBe(409);

    const genRes = await POST(
      new NextRequest(`https://www.clientbrief.online/api/meetings/${meetingId}/generate`, {
        method: "POST",
        headers: { origin: "https://www.clientbrief.online", "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ path: ["meetings", meetingId, "generate"] }) },
    );
    expect(genRes.status).toBe(409);

    const exportRes = await GET(
      new NextRequest(
        `https://www.clientbrief.online/api/meetings/${meetingId}/export?format=pdf&version=${versionId}`,
      ),
      { params: Promise.resolve({ path: ["meetings", meetingId, "export"] }) },
    );
    expect(exportRes.status).toBe(409);
  });

  it("rejects partial vault key rotations that would brick the recovery key", () => {
    expect(vaultUpdateSchema.safeParse({ auto_delete_audio: false }).success).toBe(true);
    // Partial rotation (missing recovery_wrapped_dek / kdf_iterations) must fail.
    expect(
      vaultUpdateSchema.safeParse({
        kdf_salt: "aaaaaaaaaaaaaaaa",
        wrapped_dek: "bbbbbbbbbbbbbbbb",
        wrapped_dek_iv: "cccccccc",
      }).success,
    ).toBe(false);
    // Setting auto_delete_audio alongside partial key fields must also fail.
    expect(
      vaultUpdateSchema.safeParse({
        auto_delete_audio: true,
        kdf_salt: "aaaaaaaaaaaaaaaa",
      }).success,
    ).toBe(false);
    // Complete 6-field rotation succeeds.
    expect(
      vaultUpdateSchema.safeParse({
        kdf_salt: "aaaaaaaaaaaaaaaa",
        kdf_iterations: 600_000,
        wrapped_dek: "bbbbbbbbbbbbbbbb",
        wrapped_dek_iv: "cccccccc",
        recovery_wrapped_dek: "dddddddddddddddd",
        recovery_wrapped_dek_iv: "eeeeeeee",
      }).success,
    ).toBe(true);
  });

  it("rejects non-JSON Content-Type bodies with 415 Unsupported Media Type", async () => {
    serverMocks.context.mockResolvedValue({
      db: {},
      orgId: "org_1",
      userId: "user_1",
      isAdmin: true,
    });
    const res = await POST(
      new NextRequest("https://www.clientbrief.online/api/clients", {
        method: "POST",
        headers: {
          origin: "https://www.clientbrief.online",
          "content-type": "text/plain",
        },
        body: JSON.stringify({ name: "Acme" }),
      }),
      { params: Promise.resolve({ path: ["clients"] }) },
    );
    expect(res.status).toBe(415);
  });

  it("enforces vault-enabled workspace plaintext blocks even before a meeting is sealed", async () => {
    const vaultDb = {
      from: (table: string) => {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: async () => ({
            data: table === "workspace_vaults" ? { organization_id: "org_1" } : null,
            error: null,
          }),
          single: async () => ({ data: { id: versionId, encryption_version: 0 }, error: null }),
        };
        return q;
      },
    };
    serverMocks.context.mockResolvedValue({
      db: vaultDb,
      orgId: "org_1",
      userId: "user_1",
      isAdmin: true,
    });
    serverMocks.scopedMeeting.mockResolvedValue({
      id: meetingId,
      organization_id: "org_1",
      project_id: "44444444-4444-4444-8444-444444444444",
      title: "New Call",
      encryption_version: 0,
      transcript_revision: 1,
    });

    const patchRes = await PATCH(
      new NextRequest(`https://www.clientbrief.online/api/meetings/${meetingId}/transcript`, {
        method: "PATCH",
        headers: { origin: "https://www.clientbrief.online", "content-type": "application/json" },
        body: JSON.stringify({ revision: 1, segments: [] }),
      }),
      { params: Promise.resolve({ path: ["meetings", meetingId, "transcript"] }) },
    );
    expect(patchRes.status).toBe(409);

    const shareUnencryptedRes = await POST(
      new NextRequest(`https://www.clientbrief.online/api/meetings/${meetingId}/share`, {
        method: "POST",
        headers: { origin: "https://www.clientbrief.online", "content-type": "application/json" },
        body: JSON.stringify({ versionId }),
      }),
      { params: Promise.resolve({ path: ["meetings", meetingId, "share"] }) },
    );
    expect(shareUnencryptedRes.status).toBe(400);

    const shareWithoutWrappedKeyRes = await POST(
      new NextRequest(`https://www.clientbrief.online/api/meetings/${meetingId}/share`, {
        method: "POST",
        headers: { origin: "https://www.clientbrief.online", "content-type": "application/json" },
        body: JSON.stringify({
          versionId,
          encryptedBriefPayload: "aaaaaaaaaaaaaaaaaaaa",
          encryptedBriefIv: "bbbbbbbbbbbb",
        }),
      }),
      { params: Promise.resolve({ path: ["meetings", meetingId, "share"] }) },
    );
    expect(shareWithoutWrappedKeyRes.status).toBe(400);
  });

  it("blocks plaintext downgrade on encrypted review and intake links and enforces scope-check RLS", async () => {
    const token = "a".repeat(64);
    const makeQueuedAdmin = (values: unknown[]) => {
      const queue = [...values];
      return {
        from: () => {
          const q: Record<string, unknown> = {};
          for (const k of ["select", "eq", "is", "in", "order"]) q[k] = () => q;
          q.single = q.maybeSingle = async () => ({ data: queue.shift(), error: null });
          return q;
        },
        rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
      };
    };

    // Encrypted review link must reject plaintext respond payload (400).
    const adminForReview = makeQueuedAdmin([
      {
        id: "link_1",
        organization_id: "org_1",
        version_id: versionId,
        expires_at: "2099-01-01T00:00:00Z",
        revoked_at: null,
        encryption_version: 1,
        encrypted_brief_payload: "aaaaaaaaaaaaaaaaaaaa",
        encrypted_brief_iv: "bbbbbbbbbbbb",
      },
      { content: {}, meeting_id: meetingId, created_at: "2026-12-09T00:00:00Z" },
      { title: "Secret", deleted_at: null },
      null,
      null,
    ]);
    serverMocks.adminDb.mockReturnValue(adminForReview);

    const plaintextReviewRes = await POST(
      new NextRequest("https://www.clientbrief.online/api/review/respond", {
        method: "POST",
        headers: { origin: "https://www.clientbrief.online", "content-type": "application/json" },
        body: JSON.stringify({
          token,
          name: "Client",
          email: "client@example.com",
          decision: "approved",
          comments: "Plaintext downgrade attempt",
        }),
      }),
      { params: Promise.resolve({ path: ["review", "respond"] }) },
    );
    expect(plaintextReviewRes.status).toBe(400);
    expect(adminForReview.rpc).not.toHaveBeenCalled();

    // Encrypted intake link must reject plaintext intake submission (400).
    const adminForIntake = makeQueuedAdmin([
      {
        id: "ilink_1",
        project_id: meetingId,
        expires_at: "2099-01-01T00:00:00Z",
        revoked_at: null,
        organization_id: "org_1",
        template_id: null,
        encryption_version: 1,
      },
    ]);
    serverMocks.adminDb.mockReturnValue(adminForIntake);
    await expect(
      publicIntake(
        new NextRequest("https://www.clientbrief.online/api/intake/submit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            token,
            name: "Client",
            email: "client@example.com",
            consent: true,
            answers: {
              goals: "Launch",
              audience: "",
              deliverables: "Site",
              budget: "",
              timeline: "",
              references: "",
              decisionMaker: "",
            },
          }),
        }),
        "submit",
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(adminForIntake.rpc).not.toHaveBeenCalled();

    // scope-check must verify caller visibility via ctx.db before calling adminDb().rpc("claim_project_run").
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
    const adminForScope = makeQueuedAdmin([]);
    serverMocks.adminDb.mockReturnValue(adminForScope);
    const projectId = "55555555-5555-4555-8555-555555555555";
    const scopedDb = {
      from: (table: string) => {
        const q: Record<string, unknown> = {};
        for (const k of ["select", "eq", "is"]) q[k] = () => q;
        q.maybeSingle = async () => ({
          data: table === "projects" ? { id: projectId, name: "P", description: "" } : null,
          error: null,
        });
        return q;
      },
    };
    await expect(
      projectFeature(
        new NextRequest(`https://www.clientbrief.online/api/projects/${projectId}/scope-check`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ meetingId, baselineId: versionId }),
        }),
        ["projects", projectId, "scope-check"],
        {
          db: scopedDb,
          orgId: "org_1",
          userId: "user_member",
          isAdmin: false,
        } as unknown as Awaited<ReturnType<typeof serverContext>>,
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(adminForScope.rpc).not.toHaveBeenCalled();
  });

  it("strips #k decryption keys from PostHog analytics URLs", () => {
    expect(
      sanitizeAnalyticsUrl("https://www.clientbrief.online/review#token=abc&k=secretkey123"),
    ).toBe("https://www.clientbrief.online/review");
    expect(
      sanitizeAnalyticsUrl("https://www.clientbrief.online/app#k=secretkey123"),
    ).toBe("https://www.clientbrief.online/app");
    expect(
      sanitizeAnalyticsUrl("https://www.clientbrief.online/intake?k=secretkey123"),
    ).toBe("https://www.clientbrief.online/intake");
  });
});
