import "server-only";
import { after } from "next/server";
import { PostHog } from "posthog-node";
import { getPostHogApiHost } from "./posthog-config";

export type ServerAnalyticsEvent = {
  distinctId: string;
  event: string;
  properties?: Record<string, unknown>;
  organizationId?: string;
};

export function captureServerEvent({
  distinctId,
  event,
  properties,
  organizationId,
}: ServerAnalyticsEvent) {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
  if (!key || process.env.NODE_ENV === "test") return;

  const flushEvent = async () => {
    const client = new PostHog(key, {
      host: getPostHogApiHost(process.env.NEXT_PUBLIC_POSTHOG_HOST),
      flushAt: 1,
      flushInterval: 0,
    });
    try {
      client.capture({
        distinctId,
        event,
        properties,
        ...(organizationId ? { groups: { workspace: organizationId } } : {}),
      });
    } finally {
      await client.shutdown().catch(() => {});
    }
  };

  try {
    after(() => flushEvent());
  } catch {
    void flushEvent().catch(() => {});
  }
}
