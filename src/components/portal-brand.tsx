"use client";
import { useState, type CSSProperties } from "react";
import { Brand } from "./brand";
import {
  accentForeground,
  hasCustomBranding,
  type WorkspaceBranding,
} from "@/lib/branding-model";

export function portalBrandStyle(
  branding: WorkspaceBranding | null | undefined,
): CSSProperties | undefined {
  if (!branding?.accent_color || !/^#[0-9a-fA-F]{6}$/.test(branding.accent_color)) {
    return undefined;
  }
  return {
    "--primary": branding.accent_color,
    "--primary-foreground": accentForeground(branding.accent_color),
    "--ring": branding.accent_color,
  } as CSSProperties;
}

export function PortalBrand({
  branding,
}: {
  branding?: WorkspaceBranding | null;
}) {
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  if (!hasCustomBranding(branding)) return <Brand />;
  const name = branding?.display_name?.trim() || "ClientBrief";
  const logoUrl = branding?.logo_url || "";
  const showLogo = Boolean(logoUrl && failedLogoUrl !== logoUrl);
  return (
    <span className="brand portal-brand">
      {showLogo ? (
        // External agency logo URLs are user-supplied HTTPS assets; avoid Next/Image domain allowlists and Referer leaks.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt={name}
          className="portal-brand-logo"
          referrerPolicy="no-referrer"
          onError={() => setFailedLogoUrl(logoUrl)}
        />
      ) : (
        <span
          className="portal-brand-monogram"
          aria-hidden="true"
          style={{
            background: branding?.accent_color || "#111111",
            color: accentForeground(branding?.accent_color || "#111111"),
          }}
        >
          {name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase() || "")
            .join("") || "CB"}
        </span>
      )}
      <span>{name}</span>
    </span>
  );
}
