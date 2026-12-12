import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  buildRevenueCatPurchaseLink,
  getRevenueCatEntitlementId,
  getRevenueCatOfferingId,
  getRevenueCatWebApiKey,
  isValidRevenueCatPurchaseLink,
  sanitizeHttpsUrl,
  type BillingPublicConfig,
} from "./revenuecat-config";

export type SubscriptionStatus =
  | "none"
  | "active"
  | "cancelled"
  | "billing_issue"
  | "expired";

export type VerifiedSubscriptionState = {
  active: boolean;
  status: SubscriptionStatus;
  termStart: string | null;
  termEnd: string | null;
  entitlementId: string | null;
  productId: string | null;
  managementUrl: string | null;
};

const webhookEventSchema = z.object({
  id: z.string().trim().min(1).max(200),
  type: z.string().trim().min(1).max(80),
  app_user_id: z.string().trim().min(1).max(200).optional(),
  original_app_user_id: z.string().trim().min(1).max(200).optional(),
  aliases: z.array(z.string()).optional(),
  environment: z.enum(["PRODUCTION", "SANDBOX"]).optional(),
  entitlement_id: z.string().nullable().optional(),
  entitlement_ids: z.array(z.string()).nullable().optional(),
  product_id: z.string().nullable().optional(),
  purchased_at_ms: z.number().finite().nullable().optional(),
  expiration_at_ms: z.number().finite().nullable().optional(),
  store: z.string().nullable().optional(),
});

const webhookBodySchema = z.object({
  api_version: z.string().optional(),
  event: webhookEventSchema,
});

export type ParsedWebhookAction =
  | { kind: "ignore"; reason: string; eventId: string; eventType: string }
  | {
      kind: "sync";
      orgId: string;
      eventId: string;
      eventType: string;
      state: VerifiedSubscriptionState;
    };

function sha256Digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function verifyRevenueCatWebhookAuth(authHeader: string | null): boolean {
  const secret = process.env.REVENUECAT_WEBHOOK_SECRET?.trim();
  if (!secret || !authHeader) return false;
  const candidate = authHeader.trim();
  const bare = candidate.toLowerCase().startsWith("bearer ")
    ? candidate.slice(7).trim()
    : candidate;
  return (
    timingSafeEqual(sha256Digest(candidate), sha256Digest(secret)) ||
    timingSafeEqual(sha256Digest(bare), sha256Digest(secret))
  );
}

export function getBillingPublicConfig(orgId: string): BillingPublicConfig {
  return {
    webSdkEnabled: Boolean(getRevenueCatWebApiKey()),
    purchaseLinkUrl: buildRevenueCatPurchaseLink(
      process.env.REVENUECAT_PURCHASE_LINK,
      orgId,
    ),
    entitlementId: getRevenueCatEntitlementId(),
    offeringId: getRevenueCatOfferingId(),
  };
}

export function isRevenueCatServerSyncConfigured(): boolean {
  return Boolean(
    process.env.REVENUECAT_API_KEY?.trim() &&
      process.env.REVENUECAT_PROJECT_ID?.trim(),
  );
}

export function isRevenueCatCheckoutAvailable(): boolean {
  const webSdk = Boolean(getRevenueCatWebApiKey());
  const purchaseLink = Boolean(
    isRevenueCatServerSyncConfigured() &&
      isValidRevenueCatPurchaseLink(process.env.REVENUECAT_PURCHASE_LINK),
  );
  return webSdk || purchaseLink;
}

function isoFromMs(ms: number | null | undefined): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms).toISOString();
}

export function parseRevenueCatWebhook(
  body: unknown,
  nowMs = Date.now(),
): ParsedWebhookAction {
  const parsed = webhookBodySchema.parse(body);
  const event = parsed.event;
  const eventType = event.type.toUpperCase();

  if (eventType === "TEST") {
    return {
      kind: "ignore",
      reason: "test_event",
      eventId: event.id,
      eventType,
    };
  }

  const allowedEnv = (process.env.REVENUECAT_ENVIRONMENT || "production").toLowerCase();
  if (event.environment === "SANDBOX" && allowedEnv === "production") {
    return {
      kind: "ignore",
      reason: "sandbox_event_ignored_in_production",
      eventId: event.id,
      eventType,
    };
  }

  const orgId = (event.app_user_id || event.original_app_user_id || "").trim();
  if (!orgId || !/^org_[A-Za-z0-9_-]+$/.test(orgId)) {
    return {
      kind: "ignore",
      reason: orgId ? "invalid_app_user_id" : "missing_app_user_id",
      eventId: event.id,
      eventType,
    };
  }

  const targetEntitlement = getRevenueCatEntitlementId();
  const entitlements = [
    ...(event.entitlement_ids || []),
    ...(event.entitlement_id ? [event.entitlement_id] : []),
  ];
  if (
    targetEntitlement !== "*" &&
    entitlements.length > 0 &&
    !entitlements.includes(targetEntitlement)
  ) {
    return {
      kind: "ignore",
      reason: "unrelated_entitlement",
      eventId: event.id,
      eventType,
    };
  }

  const termStart = isoFromMs(event.purchased_at_ms);
  const termEnd = isoFromMs(event.expiration_at_ms);
  const isUnexpired =
    event.expiration_at_ms == null || event.expiration_at_ms > nowMs;
  const matchedEntitlement =
    entitlements.find((e) => e === targetEntitlement) ||
    entitlements[0] ||
    targetEntitlement;

  switch (eventType) {
    case "INITIAL_PURCHASE":
    case "RENEWAL":
    case "UNCANCELLATION":
    case "NON_RENEWING_PURCHASE":
    case "PRODUCT_CHANGE":
    case "SUBSCRIPTION_EXTENDED":
      return {
        kind: "sync",
        orgId,
        eventId: event.id,
        eventType,
        state: {
          active: isUnexpired,
          status: isUnexpired ? "active" : "expired",
          termStart,
          termEnd,
          entitlementId: matchedEntitlement,
          productId: event.product_id || null,
          managementUrl: null,
        },
      };

    case "CANCELLATION":
      return {
        kind: "sync",
        orgId,
        eventId: event.id,
        eventType,
        state: {
          active: isUnexpired,
          status: isUnexpired ? "cancelled" : "expired",
          termStart,
          termEnd,
          entitlementId: matchedEntitlement,
          productId: event.product_id || null,
          managementUrl: null,
        },
      };

    case "BILLING_ISSUE":
      return {
        kind: "sync",
        orgId,
        eventId: event.id,
        eventType,
        state: {
          active: isUnexpired,
          status: isUnexpired ? "billing_issue" : "expired",
          termStart,
          termEnd,
          entitlementId: matchedEntitlement,
          productId: event.product_id || null,
          managementUrl: null,
        },
      };

    case "EXPIRATION":
    case "SUBSCRIPTION_PAUSED":
      return {
        kind: "sync",
        orgId,
        eventId: event.id,
        eventType,
        state: {
          active: false,
          status: "expired",
          termStart,
          termEnd,
          entitlementId: matchedEntitlement,
          productId: event.product_id || null,
          managementUrl: null,
        },
      };

    default:
      return {
        kind: "ignore",
        reason: "unhandled_event_type",
        eventId: event.id,
        eventType,
      };
  }
}

type RcV2EntitlementItem = {
  entitlement_id?: string;
  lookup_key?: string;
  expires_at?: number | null;
};

type RcV2SubscriptionItem = {
  product_id?: string;
  status?: string;
  auto_renewal_status?: string;
  current_period_starts_at?: number | null;
  current_period_ends_at?: number | null;
  management_url?: string | null;
};

async function rcV2Get<T>(path: string): Promise<T | null> {
  const apiKey = process.env.REVENUECAT_API_KEY?.trim();
  const projectId = process.env.REVENUECAT_PROJECT_ID?.trim();
  if (!apiKey || !projectId) {
    throw new Error(
      "Setup required: configure REVENUECAT_API_KEY and REVENUECAT_PROJECT_ID.",
    );
  }
  const res = await fetch(
    `https://api.revenuecat.com/v2/projects/${encodeURIComponent(projectId)}/${path}`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`RevenueCat API returned ${res.status}.`);
  }
  return (await res.json()) as T;
}

export async function fetchRevenueCatSubscription(
  orgId: string,
  nowMs = Date.now(),
): Promise<VerifiedSubscriptionState> {
  const encodedOrg = encodeURIComponent(orgId);
  const [entitlementsRes, subscriptionsRes] = await Promise.all([
    rcV2Get<{ items?: RcV2EntitlementItem[] }>(
      `customers/${encodedOrg}/active_entitlements`,
    ),
    rcV2Get<{ items?: RcV2SubscriptionItem[] }>(
      `customers/${encodedOrg}/subscriptions`,
    ),
  ]);

  const targetEntitlement = getRevenueCatEntitlementId();
  const activeEntitlements = (entitlementsRes?.items || []).filter((item) => {
    const expiresAt = item.expires_at;
    const validTime = expiresAt == null || expiresAt > nowMs;
    if (!validTime) return false;
    if (targetEntitlement === "*") return true;
    return (
      item.entitlement_id === targetEntitlement ||
      item.lookup_key === targetEntitlement
    );
  });

  const subscriptions = subscriptionsRes?.items || [];
  const primarySub =
    subscriptions.find((s) =>
      ["active", "trialing", "in_grace_period", "in_billing_retry"].includes(
        (s.status || "").toLowerCase(),
      ),
    ) ||
    subscriptions[0] ||
    null;

  const managementUrl = sanitizeHttpsUrl(primarySub?.management_url);
  const hasActiveEntitlement = activeEntitlements.length > 0;
  const subStatus = (primarySub?.status || "").toLowerCase();
  const hasActiveSub = Boolean(
    primarySub &&
      ["active", "trialing", "in_grace_period", "in_billing_retry"].includes(subStatus) &&
      (primarySub.current_period_ends_at == null ||
        primarySub.current_period_ends_at > nowMs),
  );

  // Only treat subscription status alone as active when wildcard entitlement ("*") is configured,
  // or when the subscription is in grace/billing retry for the workspace (Wait: require entitlement match when not wildcard!).
  const active =
    targetEntitlement === "*"
      ? hasActiveEntitlement || hasActiveSub
      : hasActiveEntitlement;
  if (!active) {
    const expiredStatus: SubscriptionStatus =
      subStatus === "in_billing_retry" || subStatus === "in_grace_period"
        ? "billing_issue"
        : subscriptions.length > 0
          ? "expired"
          : "none";
    return {
      active: false,
      status: expiredStatus,
      termStart: isoFromMs(primarySub?.current_period_starts_at),
      termEnd: isoFromMs(primarySub?.current_period_ends_at),
      entitlementId: null,
      productId: primarySub?.product_id || null,
      managementUrl,
    };
  }

  let status: SubscriptionStatus = "active";
  const autoRenew = (primarySub?.auto_renewal_status || "").toLowerCase();
  if (subStatus === "in_billing_retry" || subStatus === "in_grace_period") {
    status = "billing_issue";
  } else if (autoRenew === "will_not_renew" || subStatus === "cancelled") {
    status = "cancelled";
  }

  const matchedEnt = activeEntitlements[0];
  return {
    active: true,
    status,
    termStart: isoFromMs(primarySub?.current_period_starts_at),
    termEnd:
      isoFromMs(primarySub?.current_period_ends_at) ||
      isoFromMs(matchedEnt?.expires_at),
    entitlementId:
      matchedEnt?.lookup_key ||
      matchedEnt?.entitlement_id ||
      (targetEntitlement !== "*" ? targetEntitlement : null),
    productId: primarySub?.product_id || null,
    managementUrl,
  };
}
