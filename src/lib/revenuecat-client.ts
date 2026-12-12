"use client";

import type {
  BrandingAppearance,
  CustomerInfo,
  Package,
  Purchases,
} from "@revenuecat/purchases-js";
import {
  getRevenueCatEntitlementId,
  getRevenueCatOfferingId,
  getRevenueCatWebApiKey,
} from "./revenuecat-config";

const clientBriefCheckoutBranding: Partial<BrandingAppearance> = {
  color_buttons_primary: "#111111",
  color_buttons_primary_text: "#ffffff",
  color_accent: "#111111",
  color_error: "#a0382f",
  color_product_info_bg: "#f7f7f8",
  color_form_bg: "#ffffff",
  color_page_bg: "#ffffff",
  shapes: "default",
  show_product_description: true,
};

let activeAppUserId: string | null = null;
let instanceQueue: Promise<Purchases> | null = null;

export type PaywallLaunchResult =
  | { status: "purchased"; customerInfo: CustomerInfo }
  | { status: "cancelled" }
  | { status: "fallback_packages"; packages: Package[] };

export function getRevenueCatInstance(orgId: string): Promise<Purchases> {
  const next = (instanceQueue ?? Promise.resolve(null as unknown as Purchases))
    .catch(() => null as unknown as Purchases)
    .then(async () => {
      const apiKey = getRevenueCatWebApiKey();
      if (!apiKey) {
        throw new Error(
          "RevenueCat Web Billing is not configured yet (missing NEXT_PUBLIC_REVENUECAT_WEB_API_KEY).",
        );
      }
      const { Purchases: RcPurchases } = await import("@revenuecat/purchases-js");
      if (!RcPurchases.isConfigured()) {
        const instance = RcPurchases.configure({
          apiKey,
          appUserId: orgId,
        });
        activeAppUserId = orgId;
        return instance;
      }
      const shared = RcPurchases.getSharedInstance();
      if (activeAppUserId !== orgId) {
        await shared.changeUser(orgId);
        activeAppUserId = orgId;
      }
      return shared;
    });
  instanceQueue = next;
  return next;
}

export async function launchRevenueCatPaywall({
  orgId,
  htmlTarget,
  customerEmail,
  offeringId,
  discountCode,
}: {
  orgId: string;
  htmlTarget?: HTMLElement;
  customerEmail?: string;
  offeringId?: string | null;
  discountCode?: string;
}): Promise<PaywallLaunchResult> {
  const { ErrorCode, PurchasesError } = await import("@revenuecat/purchases-js");
  const purchases = await getRevenueCatInstance(orgId);

  const offerings = await purchases.getOfferings();
  const targetOfferingId = offeringId || getRevenueCatOfferingId();
  const selectedOffering =
    (targetOfferingId ? offerings.all[targetOfferingId] : null) ||
    offerings.current;

  if (!selectedOffering) {
    throw new Error(
      "No active RevenueCat offering was found. Configure a Current Offering with a Web Billing product in your RevenueCat dashboard.",
    );
  }

  const normalizedDiscountCode = discountCode?.trim() || undefined;

  try {
    const result = await purchases.presentPaywall({
      offering: selectedOffering,
      ...(htmlTarget ? { htmlTarget } : {}),
      ...(customerEmail ? { customerEmail } : {}),
      ...(normalizedDiscountCode ? { discountCode: normalizedDiscountCode } : {}),
      brandingAppearanceOverride: clientBriefCheckoutBranding,
      showDiscountCodeField: true,
      metadata: {
        organization_id: orgId,
      },
      onBack: (closePaywall) => closePaywall(),
    });
    return { status: "purchased", customerInfo: result.customerInfo };
  } catch (error) {
    if (
      error instanceof PurchasesError &&
      error.errorCode === ErrorCode.UserCancelledError
    ) {
      return { status: "cancelled" };
    }
    const isMissingPaywallTemplate =
      (error instanceof PurchasesError &&
        error.errorCode === ErrorCode.UnsupportedError) ||
      (error instanceof Error &&
        /no paywall|paywall.*not.*found|offering.*paywall/i.test(error.message));
    // Only fall back to direct package checkout when the offering has no remote Paywall template attached.
    if (isMissingPaywallTemplate && selectedOffering.availablePackages.length > 0) {
      return {
        status: "fallback_packages",
        packages: selectedOffering.availablePackages,
      };
    }
    throw error;
  }
}

export async function purchaseRevenueCatPackage({
  orgId,
  rcPackage,
  customerEmail,
  discountCode,
}: {
  orgId: string;
  rcPackage: Package;
  customerEmail?: string;
  discountCode?: string;
}): Promise<{ status: "purchased"; customerInfo: CustomerInfo } | { status: "cancelled" }> {
  const { ErrorCode, PurchasesError } = await import("@revenuecat/purchases-js");
  const purchases = await getRevenueCatInstance(orgId);
  const normalizedDiscountCode = discountCode?.trim() || undefined;
  try {
    const result = await purchases.purchase({
      rcPackage,
      ...(customerEmail ? { customerEmail } : {}),
      ...(normalizedDiscountCode ? { discountCode: normalizedDiscountCode } : {}),
      brandingAppearanceOverride: clientBriefCheckoutBranding,
      showDiscountCodeField: true,
      metadata: {
        organization_id: orgId,
      },
    });
    return { status: "purchased", customerInfo: result.customerInfo };
  } catch (error) {
    if (
      error instanceof PurchasesError &&
      error.errorCode === ErrorCode.UserCancelledError
    ) {
      return { status: "cancelled" };
    }
    throw error;
  }
}

export async function getClientBillingSummary(orgId: string): Promise<{
  hasEntitlement: boolean;
  managementUrl: string | null;
}> {
  const purchases = await getRevenueCatInstance(orgId);
  const info = await purchases.getCustomerInfo();
  const target = getRevenueCatEntitlementId();
  const hasEntitlement =
    target === "*"
      ? Object.keys(info.entitlements.active).length > 0
      : target in info.entitlements.active;
  return {
    hasEntitlement,
    managementUrl: info.managementURL || null,
  };
}
