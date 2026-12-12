import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_POSTHOG_HOST,
  getPostHogApiHost,
  getPostHogAssetsHost,
  getPostHogUiHost,
  sanitizeAnalyticsUrl,
} from "../src/lib/posthog-config";
import { captureServerEvent } from "../src/lib/posthog-server";

describe("posthog config & URL sanitization", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("normalizes US, EU, trailing-slash, and invalid PostHog hosts", () => {
    expect(getPostHogApiHost(undefined)).toBe(DEFAULT_POSTHOG_HOST);
    expect(getPostHogApiHost("")).toBe(DEFAULT_POSTHOG_HOST);
    expect(getPostHogApiHost("http://insecure.example.com")).toBe(DEFAULT_POSTHOG_HOST);
    expect(getPostHogApiHost("not a url")).toBe(DEFAULT_POSTHOG_HOST);
    expect(getPostHogApiHost("https://us.i.posthog.com/")).toBe("https://us.i.posthog.com");
    expect(getPostHogApiHost("https://eu.i.posthog.com/")).toBe("https://eu.i.posthog.com");

    expect(getPostHogAssetsHost("https://us.i.posthog.com")).toBe(
      "https://us-assets.i.posthog.com",
    );
    expect(getPostHogAssetsHost("https://eu.i.posthog.com")).toBe(
      "https://eu-assets.i.posthog.com",
    );
    expect(getPostHogAssetsHost("https://custom.example.com")).toBe(
      "https://us-assets.i.posthog.com",
    );

    expect(getPostHogUiHost("https://us.i.posthog.com")).toBe("https://us.posthog.com");
    expect(getPostHogUiHost("https://eu.i.posthog.com")).toBe("https://eu.posthog.com");
    expect(getPostHogUiHost("https://analytics.agency.com/")).toBe(
      "https://analytics.agency.com",
    );
  });

  it("strips revocable tokens from /review, /intake, and arbitrary URLs while preserving normal URLs", () => {
    expect(
      sanitizeAnalyticsUrl(
        "https://clientbrief.app/review#token=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      ),
    ).toBe("https://clientbrief.app/review");

    expect(
      sanitizeAnalyticsUrl(
        "https://clientbrief.app/intake?step=2#token=abcdef123456",
      ),
    ).toBe("https://clientbrief.app/intake?step=2");

    expect(
      sanitizeAnalyticsUrl("https://clientbrief.app/app/projects#token=secret123"),
    ).toBe("https://clientbrief.app/app/projects");

    expect(
      sanitizeAnalyticsUrl("https://clientbrief.app/pricing?plan=agency#faq"),
    ).toBe("https://clientbrief.app/pricing?plan=agency#faq");

    expect(
      sanitizeAnalyticsUrl("https://clientbrief.app/review?foo=1&token=leak"),
    ).toBe("https://clientbrief.app/review?foo=1");

    expect(sanitizeAnalyticsUrl("/review#token=abcdef")).toBe("/review");
    expect(sanitizeAnalyticsUrl("/page?token=abc&k=secret")).toBe("/page");
    expect(sanitizeAnalyticsUrl("/page?a=1&token=abc&k=secret&b=2#k=leak")).toBe("/page?a=1&b=2");
  });

  it("no-ops cleanly in captureServerEvent when key is unset or in test mode", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");
    expect(() =>
      captureServerEvent({
        distinctId: "user_1",
        event: "review_link_created",
        organizationId: "org_1",
      }),
    ).not.toThrow();

    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key");
    expect(() =>
      captureServerEvent({
        distinctId: "user_1",
        event: "brief_exported",
        organizationId: "org_1",
        properties: { format: "pdf" },
      }),
    ).not.toThrow();
  });
});
