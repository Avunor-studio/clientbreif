"use client";

import { useEffect, useRef, useState } from "react";
import { useUser } from "@clerk/nextjs";
import type { Package } from "@revenuecat/purchases-js";
import {
  ArrowUpRight,
  Check,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "./ui/button";
import { api } from "@/lib/browser-api";
import { captureClientEvent } from "@/lib/posthog-client";
import {
  launchRevenueCatPaywall,
  purchaseRevenueCatPackage,
} from "@/lib/revenuecat-client";
import type { BillingPublicConfig } from "@/lib/revenuecat-config";

export type PaywallTrigger =
  | "settings_upgrade"
  | "limit_reached"
  | "trial_expired"
  | "trial_ending";

export type WorkspaceAllowance = {
  plan: "trial" | "pilot" | "pro";
  endsAt: string;
  limitSeconds: number;
  usedSeconds: number;
  reservedSeconds: number;
  remainingSeconds: number;
  requested: boolean;
  subscriptionStatus?: "none" | "active" | "cancelled" | "billing_issue" | "expired";
  managementUrl?: string | null;
  productId?: string | null;
};

const proBenefits = [
  "600 shared recording minutes every month (10x free trial)",
  "Whole agency included — flat US$29/workspace/mo, not per seat",
  "Zero-Knowledge AES-256-GCM vault & encrypted client portals",
  "Multi-language transcription, custom templates & branded PDFs",
  "Scope-change tracking against approved brief baselines",
];

const copyByTrigger: Record<
  PaywallTrigger,
  { eyebrow: string; title: string; subtitle: string }
> = {
  limit_reached: {
    eyebrow: "RECORDING LIMIT REACHED",
    title: "Keep turning client calls into approved briefs.",
    subtitle:
      "You’ve used your workspace’s available recording minutes. Your saved transcripts, briefs, exports, and client links remain fully accessible.",
  },
  trial_expired: {
    eyebrow: "FREE TRIAL ENDED",
    title: "Continue your agency workspace with Pro.",
    subtitle:
      "Your 14-day trial has ended. Existing briefs and exports stay safe—upgrade to resume uploading and transcribing client recordings.",
  },
  trial_ending: {
    eyebrow: "TRIAL ENDING SOON",
    title: "Lock in 600 monthly minutes before your trial ends.",
    subtitle:
      "Upgrade once for your entire agency team so upcoming client calls never pause mid-week.",
  },
  settings_upgrade: {
    eyebrow: "AGENCY WORKSPACE PRO",
    title: "One flat plan for your whole delivery team.",
    subtitle:
      "Upgrade from your 14-day trial to 600 shared recording minutes per month—billed per workspace, never per seat.",
  },
};

export function PaywallModal({
  open,
  trigger,
  orgId,
  isAdmin,
  allowance,
  billing,
  meetingsCount,
  onClose,
  onUpgraded,
}: {
  open: boolean;
  trigger: PaywallTrigger;
  orgId: string;
  isAdmin: boolean;
  allowance: WorkspaceAllowance;
  billing?: BillingPublicConfig;
  meetingsCount: number;
  onClose: () => void;
  onUpgraded: () => Promise<void>;
}) {
  const { user } = useUser();
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fallbackPackages, setFallbackPackages] = useState<Package[]>([]);
  const [awaitingHostedReturn, setAwaitingHostedReturn] = useState(false);
  const [discountCode, setDiscountCode] = useState("");
  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const trackedOpen = useRef(false);

  useEffect(() => {
    if (!open) {
      trackedOpen.current = false;
      setError("");
      setNotice("");
      setFallbackPackages([]);
      setAwaitingHostedReturn(false);
      setDiscountCode("");
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
      return;
    }
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open || trackedOpen.current) return;
    trackedOpen.current = true;
    captureClientEvent("paywall_viewed", {
      trigger,
      plan: allowance.plan,
      remaining_seconds: allowance.remainingSeconds,
      meetings_count: meetingsCount,
    });
  }, [open, trigger, allowance.plan, allowance.remainingSeconds, meetingsCount]);

  if (!open) return null;

  const copy = copyByTrigger[trigger];
  const email = user?.primaryEmailAddress?.emailAddress || undefined;
  const webSdkEnabled = Boolean(billing?.webSdkEnabled);
  const purchaseLinkUrl = billing?.purchaseLinkUrl || null;

  async function syncServerSubscription() {
    setSyncing(true);
    setError("");
    try {
      const res = await api<{
        allowance: WorkspaceAllowance;
        subscription: { active: boolean; status: string };
      }>("billing/sync", "POST", {});
      await onUpgraded();
      if (res.subscription.active) {
        setNotice("Agency Workspace Pro is now active! Your 600 monthly minutes are unlocked.");
        setAwaitingHostedReturn(false);
        captureClientEvent("paywall_purchase_completed", {
          trigger,
          product_id: res.allowance.productId || "pro",
        });
      } else {
        setNotice("No active RevenueCat subscription was found yet. If you just paid, wait a moment and try refreshing again.");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSyncing(false);
    }
  }

  async function handleStartUpgrade() {
    setBusy(true);
    setError("");
    setNotice("");
    captureClientEvent("paywall_cta_clicked", {
      trigger,
      mode: webSdkEnabled ? "web_sdk" : purchaseLinkUrl ? "purchase_link" : "pilot_request",
    });
    try {
      if (webSdkEnabled) {
        const result = await launchRevenueCatPaywall({
          orgId,
          customerEmail: email,
          offeringId: billing?.offeringId,
          discountCode: discountCode.trim() || undefined,
        });
        if (result.status === "purchased") {
          await syncServerSubscription();
        } else if (result.status === "fallback_packages") {
          setFallbackPackages(result.packages);
        }
        return;
      }

      if (purchaseLinkUrl) {
        window.open(purchaseLinkUrl, "_blank", "noopener,noreferrer");
        setAwaitingHostedReturn(true);
        setNotice(
          "Checkout opened in a new tab. Once payment completes, click “Verify & unlock workspace” below.",
        );
        return;
      }

      await api("billing/request-pilot", "POST", {});
      await onUpgraded();
      setNotice(
        "Pilot access request sent! We will activate your monthly workspace term shortly.",
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectPackage(pkg: Package) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await purchaseRevenueCatPackage({
        orgId,
        rcPackage: pkg,
        customerEmail: email,
        discountCode: discountCode.trim() || undefined,
      });
      if (result.status === "purchased") {
        setFallbackPackages([]);
        await syncServerSubscription();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="vault-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="vault-modal paywall-modal card stack"
      >
        <div className="row between" style={{ alignItems: "flex-start", gap: 12 }}>
          <div className="stack" style={{ gap: 6 }}>
            <span className="eyebrow">{copy.eyebrow}</span>
            <h2 id="paywall-modal-title">{copy.title}</h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close upgrade dialog"
            onClick={onClose}
          >
            <X size={16} />
          </Button>
        </div>

        <p className="muted small">{copy.subtitle}</p>

        {meetingsCount > 0 && (
          <div className="paywall-accomplished small">
            <strong>Your workspace so far:</strong> {meetingsCount} client{" "}
            {meetingsCount === 1 ? "meeting" : "meetings"} processed ·{" "}
            {Math.ceil(allowance.usedSeconds / 60)} min used. All existing briefs and
            exports stay readable whether or not you upgrade today.
          </div>
        )}

        <div className="paywall-offer-card stack">
          <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
            <div>
              <strong>Agency Workspace Pro</strong>
              <p className="small muted">Billed per agency workspace · cancel anytime</p>
            </div>
            <div className="paywall-price">
              <strong>US$29</strong>
              <span className="small muted">/month</span>
            </div>
          </div>
          <ul className="workspace-plan-features" style={{ margin: "6px 0 0" }}>
            {proBenefits.map((item) => (
              <li key={item} className="small">
                <Check size={15} aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        {isAdmin && webSdkEnabled && (
          <label className="label" style={{ gap: 6 }}>
            <span className="small muted">Promo or discount code (optional)</span>
            <input
              className="input"
              type="text"
              maxLength={32}
              autoComplete="off"
              spellCheck={false}
              value={discountCode}
              disabled={busy || syncing}
              onChange={(e) => setDiscountCode(e.target.value.toUpperCase())}
              placeholder="Enter discount code before opening checkout"
            />
          </label>
        )}

        {fallbackPackages.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <p className="small">
              <strong>Choose a billing option:</strong>
            </p>
            {fallbackPackages.map((pkg) => (
              <div className="paywall-pkg-row row between" key={pkg.identifier}>
                <div>
                  <strong className="small">
                    {pkg.webBillingProduct.title || pkg.identifier}
                  </strong>
                  <p className="small muted">
                    {pkg.webBillingProduct.price.formattedPrice}
                    {pkg.webBillingProduct.description
                      ? ` · ${pkg.webBillingProduct.description}`
                      : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || syncing}
                  onClick={() => void handleSelectPackage(pkg)}
                >
                  <CreditCard size={14} /> Checkout
                </Button>
              </div>
            ))}
          </div>
        )}

        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="notice success" role="status">
            {notice}
          </p>
        )}

        {!isAdmin ? (
          <p className="notice small">
            Only workspace admins can manage billing. Ask an admin in your agency
            organization to upgrade this workspace.
          </p>
        ) : (
          <div className="row between" style={{ flexWrap: "wrap", gap: 10 }}>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {fallbackPackages.length === 0 && (
                <Button
                  type="button"
                  disabled={busy || syncing}
                  onClick={() => void handleStartUpgrade()}
                >
                  {webSdkEnabled ? (
                    <>
                      <Sparkles size={15} />{" "}
                      {busy ? "Opening checkout…" : "Upgrade to Pro — US$29/mo"}
                    </>
                  ) : purchaseLinkUrl ? (
                    <>
                      Open RevenueCat checkout <ArrowUpRight size={15} />
                    </>
                  ) : (
                    <>
                      {allowance.requested
                        ? "Pilot access requested"
                        : busy
                          ? "Sending request…"
                          : "Request monthly pilot access"}
                    </>
                  )}
                </Button>
              )}
              {(awaitingHostedReturn || webSdkEnabled) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || syncing}
                  onClick={() => void syncServerSubscription()}
                >
                  <RefreshCw size={14} />{" "}
                  {syncing ? "Verifying…" : "Verify & unlock workspace"}
                </Button>
              )}
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Not now
            </Button>
          </div>
        )}

        <p className="small muted row" style={{ gap: 6 }}>
          <ShieldCheck size={14} aria-hidden="true" />
          Secured by RevenueCat Web Billing · Workspace ID: {orgId.slice(0, 14)}…
        </p>
      </div>
    </div>
  );
}
