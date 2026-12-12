import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/admin-db", () => ({
  adminDb: () => ({
    rpc: mocks.rpc,
    from: () => ({ insert: mocks.insert }),
  }),
}));
vi.mock("@/lib/posthog-server", () => ({
  captureServerEvent: vi.fn(),
}));

import {
  buildRevenueCatPurchaseLink,
  isValidRevenueCatPurchaseLink,
} from "../src/lib/revenuecat-config";
import {
  fetchRevenueCatSubscription,
  parseRevenueCatWebhook,
  verifyRevenueCatWebhookAuth,
} from "../src/lib/revenuecat-server";
import { POST as webhookPost } from "../src/app/api/webhooks/revenuecat/route";

describe("RevenueCat Web Billing & Paywall integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("REVENUECAT_WEBHOOK_SECRET", "rc_wh_secret_12345");
    vi.stubEnv("REVENUECAT_ENVIRONMENT", "production");
    vi.stubEnv("NEXT_PUBLIC_REVENUECAT_ENTITLEMENT_ID", "pro");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("validates hosted RevenueCat purchase links and appends org app_user_id", () => {
    expect(isValidRevenueCatPurchaseLink("https://pay.rev.cat/abc123_XYZ")).toBe(true);
    expect(isValidRevenueCatPurchaseLink("https://evil.example/abc123")).toBe(false);
    expect(
      buildRevenueCatPurchaseLink("https://pay.rev.cat/abc123", "org_agency_1"),
    ).toBe("https://pay.rev.cat/abc123?app_user_id=org_agency_1");
    expect(buildRevenueCatPurchaseLink("http://pay.rev.cat/abc123", "org_1")).toBeNull();
  });

  it("verifies webhook Authorization header with constant-time comparison and fails closed", () => {
    expect(verifyRevenueCatWebhookAuth("Bearer rc_wh_secret_12345")).toBe(true);
    expect(verifyRevenueCatWebhookAuth("rc_wh_secret_12345")).toBe(true);
    expect(verifyRevenueCatWebhookAuth("Bearer wrong_secret")).toBe(false);
    expect(verifyRevenueCatWebhookAuth(null)).toBe(false);

    vi.stubEnv("REVENUECAT_WEBHOOK_SECRET", "");
    expect(verifyRevenueCatWebhookAuth("Bearer rc_wh_secret_12345")).toBe(false);
  });

  it("parses lifecycle webhook events and ignores sandbox events in production", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    const future = now + 30 * 24 * 60 * 60 * 1000;

    // Sandbox event ignored in production.
    const sandboxAction = parseRevenueCatWebhook(
      {
        event: {
          id: "evt_sandbox",
          type: "INITIAL_PURCHASE",
          app_user_id: "org_1",
          environment: "SANDBOX",
          entitlement_ids: ["pro"],
          expiration_at_ms: future,
        },
      },
      now,
    );
    expect(sandboxAction.kind).toBe("ignore");

    // Production INITIAL_PURCHASE activates pro.
    const purchaseAction = parseRevenueCatWebhook(
      {
        event: {
          id: "evt_1",
          type: "INITIAL_PURCHASE",
          app_user_id: "org_1",
          environment: "PRODUCTION",
          entitlement_ids: ["pro"],
          product_id: "clientbrief_pro_monthly",
          purchased_at_ms: now,
          expiration_at_ms: future,
        },
      },
      now,
    );
    expect(purchaseAction).toMatchObject({
      kind: "sync",
      orgId: "org_1",
      eventId: "evt_1",
      state: {
        active: true,
        status: "active",
        entitlementId: "pro",
        productId: "clientbrief_pro_monthly",
      },
    });

    // Cancellation keeps active access until period ends.
    const cancelAction = parseRevenueCatWebhook(
      {
        event: {
          id: "evt_2",
          type: "CANCELLATION",
          app_user_id: "org_1",
          environment: "PRODUCTION",
          entitlement_ids: ["pro"],
          expiration_at_ms: future,
        },
      },
      now,
    );
    expect(cancelAction).toMatchObject({
      kind: "sync",
      state: { active: true, status: "cancelled" },
    });

    // Expiration deactivates subscription.
    const expireAction = parseRevenueCatWebhook(
      {
        event: {
          id: "evt_3",
          type: "EXPIRATION",
          app_user_id: "org_1",
          environment: "PRODUCTION",
          entitlement_ids: ["pro"],
          expiration_at_ms: now - 1000,
        },
      },
      now,
    );
    expect(expireAction).toMatchObject({
      kind: "sync",
      state: { active: false, status: "expired" },
    });
  });

  it("handles POST /api/webhooks/revenuecat auth, test events, and Supabase sync", async () => {
    const unauthorized = await webhookPost(
      new NextRequest("https://www.clientbrief.online/api/webhooks/revenuecat", {
        method: "POST",
        headers: {
          authorization: "Bearer wrong",
          "content-type": "application/json",
        },
        body: JSON.stringify({ event: { id: "e0", type: "TEST" } }),
      }),
    );
    expect(unauthorized.status).toBe(401);

    const testEvent = await webhookPost(
      new NextRequest("https://www.clientbrief.online/api/webhooks/revenuecat", {
        method: "POST",
        headers: {
          authorization: "Bearer rc_wh_secret_12345",
          "content-type": "application/json",
        },
        body: JSON.stringify({ event: { id: "e_test", type: "TEST" } }),
      }),
    );
    expect(testEvent.status).toBe(200);
    expect(mocks.rpc).not.toHaveBeenCalled();

    mocks.rpc.mockResolvedValueOnce({
      data: { plan: "pro", limitSeconds: 36000, remainingSeconds: 36000 },
      error: null,
    });
    mocks.insert.mockResolvedValueOnce({ error: null });

    const future = Date.now() + 86_400_000 * 30;
    const okRes = await webhookPost(
      new NextRequest("https://www.clientbrief.online/api/webhooks/revenuecat", {
        method: "POST",
        headers: {
          authorization: "Bearer rc_wh_secret_12345",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          event: {
            id: "evt_live_1",
            type: "INITIAL_PURCHASE",
            app_user_id: "org_abc",
            environment: "PRODUCTION",
            entitlement_ids: ["pro"],
            product_id: "cb_pro_monthly",
            purchased_at_ms: Date.now(),
            expiration_at_ms: future,
          },
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "sync_workspace_subscription",
      expect.objectContaining({
        p_org: "org_abc",
        p_active: true,
        p_status: "active",
        p_event_id: "evt_live_1",
        p_event_type: "INITIAL_PURCHASE",
      }),
    );
  });

  it("verifies active entitlements and customer portal URL via RevenueCat REST API v2", async () => {
    vi.stubEnv("REVENUECAT_API_KEY", "sk_test_key");
    vi.stubEnv("REVENUECAT_PROJECT_ID", "proj_123");
    const now = Date.parse("2026-12-10T12:00:00Z");
    const end = now + 86_400_000 * 25;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("/active_entitlements")) {
          return new Response(
            JSON.stringify({
              items: [{ entitlement_id: "entl_1", lookup_key: "pro", expires_at: end }],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            items: [
              {
                product_id: "clientbrief_pro_monthly",
                status: "active",
                auto_renewal_status: "will_not_renew",
                current_period_starts_at: now - 86_400_000 * 5,
                current_period_ends_at: end,
                management_url: "https://billing.revenuecat.com/portal/abc",
              },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    const state = await fetchRevenueCatSubscription("org_agency_1", now);
    expect(state).toMatchObject({
      active: true,
      status: "cancelled",
      entitlementId: "pro",
      productId: "clientbrief_pro_monthly",
      managementUrl: "https://billing.revenuecat.com/portal/abc",
    });
  });

  it("ignores non-org app_user_ids, isolates target entitlements, and surfaces billing_issue", async () => {
    const anonAction = parseRevenueCatWebhook({
      event: {
        id: "evt_anon",
        type: "INITIAL_PURCHASE",
        app_user_id: "$RCAnonymousID:12345",
        environment: "PRODUCTION",
        entitlement_ids: ["pro"],
      },
    });
    expect(anonAction).toMatchObject({ kind: "ignore", reason: "invalid_app_user_id" });

    vi.stubEnv("REVENUECAT_API_KEY", "sk_test_key");
    vi.stubEnv("REVENUECAT_PROJECT_ID", "proj_123");
    const now = Date.parse("2026-12-10T12:00:00Z");
    const end = now + 86_400_000 * 10;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("/active_entitlements")) {
          return new Response(
            JSON.stringify({
              items: [{ entitlement_id: "other_ent", lookup_key: "other_plan", expires_at: end }],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            items: [
              {
                product_id: "other_product",
                status: "in_billing_retry",
                current_period_starts_at: now - 86_400_000,
                current_period_ends_at: end,
              },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    const state = await fetchRevenueCatSubscription("org_agency_1", now);
    expect(state).toMatchObject({
      active: false,
      status: "billing_issue",
      entitlementId: null,
    });
  });
});
