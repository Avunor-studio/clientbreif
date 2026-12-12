"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CreditCard,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "./ui/button";
import {
  PaywallModal,
  type PaywallTrigger,
  type WorkspaceAllowance,
} from "./paywall-modal";
import { api } from "@/lib/browser-api";
import { getClientBillingSummary } from "@/lib/revenuecat-client";
import type { BillingPublicConfig } from "@/lib/revenuecat-config";

const planFeatures = [
  "600 shared recording minutes per month across your entire agency",
  "Zero-knowledge AES-256-GCM vault & encrypted review/intake portals",
  "Multi-language transcription, custom templates & branded PDF exports",
  "Version diffing, project memory search & scope-change tracking",
];

export function BillingPaywallCard({
  orgId,
  isAdmin,
  allowance,
  billing,
  meetingsCount,
  refresh,
}: {
  orgId: string;
  isAdmin: boolean;
  allowance: WorkspaceAllowance;
  billing?: BillingPublicConfig;
  meetingsCount: number;
  refresh: () => Promise<void>;
}) {
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [managementUrl, setManagementUrl] = useState<string | null>(
    allowance.managementUrl || null,
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setManagementUrl(allowance.managementUrl || null);
  }, [allowance.managementUrl]);

  useEffect(() => {
    if (!billing?.webSdkEnabled || allowance.plan !== "pro" || managementUrl) return;
    let cancelled = false;
    void getClientBillingSummary(orgId)
      .then((summary) => {
        if (!cancelled && summary.managementUrl) {
          setManagementUrl(summary.managementUrl);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [billing?.webSdkEnabled, allowance.plan, managementUrl, orgId]);

  const end = new Date(allowance.endsAt);
  const expired = end.getTime() <= Date.now();
  const isProPlan = allowance.plan === "pro";
  const isPilotPlan = allowance.plan === "pilot";
  const isPro = isProPlan && !expired;
  const isPilot = isPilotPlan && !expired;
  const isPaidActive = isPro || isPilot;
  const status = allowance.subscriptionStatus || "none";
  const usedMinutes = Math.floor(allowance.usedSeconds / 60);
  const totalMinutes = Math.round(allowance.limitSeconds / 60);
  const remainingMinutes = expired ? 0 : Math.floor(allowance.remainingSeconds / 60);

  const trigger: PaywallTrigger = expired
    ? "trial_expired"
    : allowance.remainingSeconds === 0
      ? "limit_reached"
      : "settings_upgrade";

  async function handleSync() {
    setSyncing(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{
        allowance: WorkspaceAllowance;
        subscription: { active: boolean; status: string };
      }>("billing/sync", "POST", {});
      await refresh();
      setNotice(
        res.subscription.active
          ? "Subscription verified with RevenueCat."
          : "Billing status refreshed from RevenueCat.",
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <section className="card stack" aria-labelledby="workspace-plan">
        <div className="row between" style={{ flexWrap: "wrap", gap: 10 }}>
          <div>
            <h2 id="workspace-plan" className="row" style={{ gap: 8 }}>
              <CreditCard size={18} aria-hidden="true" /> Workspace plan &amp; billing
            </h2>
            <p className="muted small">
              Flat workspace pricing via RevenueCat Web Billing — your entire Clerk
              organization shares one plan.
            </p>
          </div>
          <span
            className={`vault-pill ${
              isPaidActive ? "unlocked" : expired ? "locked" : ""
            }`}
          >
            {isPro
              ? status === "cancelled"
                ? "Pro · Cancels at period end"
                : status === "billing_issue"
                  ? "Pro · Payment attention needed"
                  : "Agency Workspace Pro"
              : isProPlan && expired
                ? status === "billing_issue"
                  ? "Pro · Payment failed"
                  : "Pro · Subscription Ended"
                : isPilot
                  ? "Monthly Pilot Active"
                  : isPilotPlan && expired
                    ? "Pilot Term Ended"
                    : expired
                      ? "Trial Ended"
                      : "14-Day Free Trial"}
          </span>
        </div>

        {status === "billing_issue" && (
          <p className="notice error row" style={{ gap: 8 }} role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              Your last renewal payment failed. Update your payment method in the
              RevenueCat Customer Portal to avoid interrupting uploads.
            </span>
          </p>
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

        <div className="billing-plan-grid">
          <div className="vault-stat">
            <span className="small muted">Current plan</span>
            <strong>
              {isProPlan
                ? "Agency Pro · US$29/mo"
                : isPilotPlan
                  ? "Monthly Pilot"
                  : "14-Day Free Trial · US$0"}
            </strong>
          </div>
          <div className="vault-stat">
            <span className="small muted">Recording allowance</span>
            <strong>
              {usedMinutes} / {totalMinutes} min used ({remainingMinutes} min left)
            </strong>
          </div>
          <div className="vault-stat">
            <span className="small muted">
              {isPro && status === "active"
                ? "Renews on"
                : expired
                  ? "Ended on"
                  : "Ends on"}
            </span>
            <strong>{end.toLocaleDateString()}</strong>
          </div>
        </div>

        <progress
          aria-label="Recording allowance used or reserved"
          max={allowance.limitSeconds}
          value={Math.min(
            allowance.limitSeconds,
            allowance.usedSeconds + allowance.reservedSeconds,
          )}
        />

        {!isPaidActive && (
          <ul className="workspace-plan-features" style={{ margin: "4px 0" }}>
            {planFeatures.map((feature) => (
              <li key={feature} className="small">
                <Check size={15} aria-hidden="true" />
                {feature}
              </li>
            ))}
          </ul>
        )}

        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          {!isPaidActive && isAdmin && (
            <Button type="button" onClick={() => setPaywallOpen(true)}>
              <Sparkles size={15} /> Upgrade to Agency Pro — US$29/mo
            </Button>
          )}
          {!isPaidActive && !isAdmin && (
            <span className="small muted">
              Ask a workspace admin to upgrade to Agency Pro (US$29/workspace/mo).
            </span>
          )}
          {isProPlan && managementUrl && (
            <a
              className="btn btn-outline"
              href={managementUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Manage subscription <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          )}
          {isAdmin && (billing?.webSdkEnabled || billing?.purchaseLinkUrl) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={syncing}
              onClick={() => void handleSync()}
            >
              <RefreshCw size={14} /> {syncing ? "Syncing…" : "Sync billing status"}
            </Button>
          )}
        </div>
      </section>

      <PaywallModal
        open={paywallOpen}
        trigger={trigger}
        orgId={orgId}
        isAdmin={isAdmin}
        allowance={allowance}
        billing={billing}
        meetingsCount={meetingsCount}
        onClose={() => setPaywallOpen(false)}
        onUpgraded={refresh}
      />
    </>
  );
}

export function TrialUpgradeBanner({
  orgId,
  isAdmin,
  allowance,
  billing,
  meetingsCount,
  refresh,
}: {
  orgId: string;
  isAdmin: boolean;
  allowance: WorkspaceAllowance;
  billing?: BillingPublicConfig;
  meetingsCount: number;
  refresh: () => Promise<void>;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);

  const storageKey = `cb_paywall_banner_dismissed_${orgId}`;

  useEffect(() => {
    try {
      if (sessionStorage.getItem(storageKey) === "1") setDismissed(true);
    } catch {
      // Ignore storage errors in private browsing.
    }
  }, [storageKey]);

  const msLeft = Date.parse(allowance.endsAt) - Date.now();
  const daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));
  const expired = msLeft <= 0;
  const usageRatio =
    allowance.limitSeconds > 0
      ? (allowance.usedSeconds + allowance.reservedSeconds) / allowance.limitSeconds
      : 0;

  // Value-first timing: only prompt when on trial/expired and genuinely near or at a limit.
  const shouldShow =
    allowance.plan === "trial" &&
    (expired || allowance.remainingSeconds === 0 || daysLeft <= 3 || usageRatio >= 0.8);

  if (!shouldShow || (dismissed && !expired && allowance.remainingSeconds > 0)) {
    return null;
  }

  const trigger: PaywallTrigger = expired
    ? "trial_expired"
    : allowance.remainingSeconds === 0
      ? "limit_reached"
      : "trial_ending";

  return (
    <>
      <div className="paywall-banner card row between" role="region" aria-label="Workspace plan notice">
        <div className="stack" style={{ gap: 4 }}>
          <strong className="small">
            {expired
              ? "Your 14-day free trial has ended"
              : allowance.remainingSeconds === 0
                ? "You’ve used all 60 trial recording minutes"
                : daysLeft <= 3
                  ? `Your free trial ends in ${Math.max(1, daysLeft)} ${daysLeft === 1 ? "day" : "days"}`
                  : `${Math.floor(allowance.remainingSeconds / 60)} trial recording minutes left`}
          </strong>
          <p className="small muted">
            {expired || allowance.remainingSeconds === 0
              ? "Existing briefs, exports, and review links stay accessible. Upgrade to Agency Pro (US$29/workspace/mo) for 600 monthly minutes."
              : "Upgrade anytime to unlock 600 shared monthly recording minutes for your whole team."}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Button type="button" size="sm" onClick={() => setPaywallOpen(true)}>
            <Sparkles size={14} /> Upgrade to Pro
          </Button>
          {!expired && allowance.remainingSeconds > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Dismiss upgrade reminder"
              onClick={() => {
                setDismissed(true);
                try {
                  sessionStorage.setItem(storageKey, "1");
                } catch {}
              }}
            >
              <X size={14} />
            </Button>
          )}
        </div>
      </div>

      <PaywallModal
        open={paywallOpen}
        trigger={trigger}
        orgId={orgId}
        isAdmin={isAdmin}
        allowance={allowance}
        billing={billing}
        meetingsCount={meetingsCount}
        onClose={() => setPaywallOpen(false)}
        onUpgraded={refresh}
      />
    </>
  );
}
