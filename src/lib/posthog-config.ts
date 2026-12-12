export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";
const DEFAULT_POSTHOG_ASSETS_HOST = "https://us-assets.i.posthog.com";
const DEFAULT_POSTHOG_UI_HOST = "https://us.posthog.com";

export function getPostHogApiHost(rawHost?: string): string {
  const candidate = rawHost?.trim();
  if (!candidate) return DEFAULT_POSTHOG_HOST;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return DEFAULT_POSTHOG_HOST;
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return cleanPath && cleanPath !== "/" ? `${parsed.origin}${cleanPath}` : parsed.origin;
  } catch {
    return DEFAULT_POSTHOG_HOST;
  }
}

export function getPostHogAssetsHost(rawHost?: string): string {
  const apiHost = getPostHogApiHost(rawHost);
  try {
    const parsed = new URL(apiHost);
    if (parsed.hostname === "us.i.posthog.com") return "https://us-assets.i.posthog.com";
    if (parsed.hostname === "eu.i.posthog.com") return "https://eu-assets.i.posthog.com";
    if (parsed.hostname.endsWith(".i.posthog.com")) {
      return `${parsed.protocol}//${parsed.hostname.replace(".i.posthog.com", "-assets.i.posthog.com")}`;
    }
    return DEFAULT_POSTHOG_ASSETS_HOST;
  } catch {
    return DEFAULT_POSTHOG_ASSETS_HOST;
  }
}

export function getPostHogUiHost(rawHost?: string): string {
  const apiHost = getPostHogApiHost(rawHost);
  try {
    const parsed = new URL(apiHost);
    if (parsed.hostname === "us.i.posthog.com") return "https://us.posthog.com";
    if (parsed.hostname === "eu.i.posthog.com") return "https://eu.posthog.com";
    if (parsed.hostname.endsWith(".i.posthog.com")) {
      return `${parsed.protocol}//${parsed.hostname.replace(".i.posthog.com", ".posthog.com")}`;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_POSTHOG_UI_HOST;
  }
}

function isPortalPath(pathname: string): boolean {
  return (
    pathname === "/review" ||
    pathname.startsWith("/review/") ||
    pathname === "/intake" ||
    pathname.startsWith("/intake/")
  );
}

export function sanitizeAnalyticsUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.searchParams.has("token")) {
      parsed.searchParams.delete("token");
    }
    if (parsed.searchParams.has("k")) {
      parsed.searchParams.delete("k");
    }
    const lowerHash = parsed.hash.toLowerCase();
    if (
      isPortalPath(parsed.pathname) ||
      lowerHash.includes("token=") ||
      lowerHash.includes("k=")
    ) {
      parsed.hash = "";
    }
    return parsed.toString();
  } catch {
    const hashIndex = rawUrl.indexOf("#");
    const beforeHash = hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl;
    const hash = hashIndex >= 0 ? rawUrl.slice(hashIndex) : "";
    const queryIndex = beforeHash.indexOf("?");
    const path = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;
    const query = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : "";
    const keptParams = query
      ? query
          .split("&")
          .filter((part) => part && !/^(token|k)=/i.test(part))
      : [];
    const cleanBase = keptParams.length ? `${path}?${keptParams.join("&")}` : path;
    const lowerHash = hash.toLowerCase();
    if (
      isPortalPath(path) ||
      lowerHash.includes("token=") ||
      lowerHash.includes("k=")
    ) {
      return cleanBase;
    }
    return `${cleanBase}${hash}`;
  }
}
