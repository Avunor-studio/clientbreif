export const DEFAULT_REVENUECAT_ENTITLEMENT_ID = "workspace";

export type BillingPublicConfig = {
  webSdkEnabled: boolean;
  purchaseLinkUrl: string | null;
  entitlementId: string;
  offeringId: string | null;
};

export function getRevenueCatWebApiKey(): string {
  return process.env.NEXT_PUBLIC_REVENUECAT_WEB_API_KEY?.trim() || "";
}

export function getRevenueCatEntitlementId(): string {
  return (
    process.env.NEXT_PUBLIC_REVENUECAT_ENTITLEMENT_ID?.trim() ||
    DEFAULT_REVENUECAT_ENTITLEMENT_ID
  );
}

export function getRevenueCatOfferingId(): string | null {
  const value = process.env.NEXT_PUBLIC_REVENUECAT_OFFERING_ID?.trim();
  return value || null;
}

export function isValidRevenueCatPurchaseLink(raw: string | undefined | null): boolean {
  if (!raw) return false;
  return /^https:\/\/pay\.rev\.cat\/[A-Za-z0-9_-]+\/?$/.test(raw.trim());
}

export function buildRevenueCatPurchaseLink(
  rawBaseUrl: string | undefined | null,
  orgId: string,
): string | null {
  if (!isValidRevenueCatPurchaseLink(rawBaseUrl)) return null;
  const cleanOrg = orgId.trim();
  if (!cleanOrg) return null;
  const url = new URL(rawBaseUrl!.trim());
  url.searchParams.set("app_user_id", cleanOrg);
  return url.toString();
}

export function sanitizeHttpsUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isRevenueCatCheckoutAvailable(): boolean {
  const webSdk = Boolean(getRevenueCatWebApiKey());
  const purchaseLink = Boolean(
    process.env.REVENUECAT_PROJECT_ID &&
      process.env.REVENUECAT_API_KEY &&
      isValidRevenueCatPurchaseLink(process.env.REVENUECAT_PURCHASE_LINK),
  );
  return webSdk || purchaseLink;
}
