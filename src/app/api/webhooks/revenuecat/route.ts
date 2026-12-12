import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/lib/admin-db";
import { captureServerEvent } from "@/lib/posthog-server";
import {
  fetchRevenueCatSubscription,
  isRevenueCatServerSyncConfigured,
  parseRevenueCatWebhook,
  verifyRevenueCatWebhookAuth,
} from "@/lib/revenuecat-server";
import { checked, HttpError, readJsonObject } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ok = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  try {
    if (!process.env.REVENUECAT_WEBHOOK_SECRET?.trim()) {
      return ok(
        { error: "Setup required: configure REVENUECAT_WEBHOOK_SECRET." },
        503,
      );
    }
    if (!verifyRevenueCatWebhookAuth(req.headers.get("authorization"))) {
      return ok({ error: "Unauthorized webhook request." }, 401);
    }

    const body = await readJsonObject(req);
    const action = parseRevenueCatWebhook(body);

    if (action.kind === "ignore") {
      return ok({
        received: true,
        ignored: true,
        reason: action.reason,
        eventType: action.eventType,
      });
    }

    let state = action.state;
    // Enrich with authoritative RevenueCat REST API v2 state (including management URL) when configured.
    if (isRevenueCatServerSyncConfigured()) {
      try {
        const verified = await fetchRevenueCatSubscription(action.orgId);
        state = {
          ...verified,
          termStart: verified.termStart || state.termStart,
          termEnd: verified.termEnd || state.termEnd,
          entitlementId: verified.entitlementId || state.entitlementId,
          productId: verified.productId || state.productId,
        };
      } catch (err) {
        console.error("revenuecat.webhook.v2_enrich_failed", {
          orgId: action.orgId,
          eventId: action.eventId,
          message: err instanceof Error ? err.message : "unknown",
        });
        return ok({ error: "Unable to verify subscription state with RevenueCat." }, 503);
      }
    }

    const allowance = checked(
      await adminDb().rpc("sync_workspace_subscription", {
        p_org: action.orgId,
        p_active: state.active,
        p_status: state.status,
        p_term_start: state.termStart,
        p_term_end: state.termEnd,
        p_entitlement_id: state.entitlementId,
        p_product_id: state.productId,
        p_management_url: state.managementUrl,
        p_event_id: action.eventId,
        p_event_type: action.eventType,
      }),
    );

    try {
      await adminDb().from("security_audit_logs").insert({
        organization_id: action.orgId,
        actor_user_id: null,
        action: "subscription_synced",
        resource_type: "billing",
        resource_id: action.eventId,
        metadata: {
          source: "revenuecat_webhook",
          event_type: action.eventType,
          active: state.active,
          status: state.status,
        },
      });
    } catch {
      // Non-fatal audit log write.
    }

    captureServerEvent({
      distinctId: `org_${action.orgId}`,
      event: "workspace_subscription_updated",
      organizationId: action.orgId,
      properties: {
        source: "revenuecat_webhook",
        event_type: action.eventType,
        active: state.active,
        status: state.status,
        product_id: state.productId,
      },
    });

    return ok({ received: true, synced: true, allowance });
  } catch (error) {
    if (error instanceof HttpError) {
      return ok({ error: error.message }, error.status);
    }
    if (error instanceof z.ZodError) {
      return ok(
        {
          error: error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        400,
      );
    }
    console.error("revenuecat.webhook.error", {
      message: error instanceof Error ? error.message : "Unexpected error",
    });
    return ok({ error: "Webhook processing failed." }, 500);
  }
}
