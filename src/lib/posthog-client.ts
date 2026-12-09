"use client";

import posthog from "posthog-js";
import { getPostHogUiHost, sanitizeAnalyticsUrl } from "./posthog-config";

let initialized = false;

export function initPostHog() {
  if (typeof window === "undefined") return null;
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
  if (!key) return null;
  if (initialized) return posthog;

  posthog.init(key, {
    api_host: "/ingest",
    ui_host: getPostHogUiHost(process.env.NEXT_PUBLIC_POSTHOG_HOST),
    capture_pageview: "history_change",
    capture_pageleave: true,
    person_profiles: "identified_only",
    disable_session_recording: true,
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: "*",
    },
    before_send: (event) => {
      if (!event) return null;
      const props = event.properties;
      if (props) {
        if (typeof props.$current_url === "string") {
          props.$current_url = sanitizeAnalyticsUrl(props.$current_url);
        }
        if (typeof props.$referrer === "string") {
          props.$referrer = sanitizeAnalyticsUrl(props.$referrer);
        }
        if (typeof props.$initial_referrer === "string") {
          props.$initial_referrer = sanitizeAnalyticsUrl(props.$initial_referrer);
        }
      }
      return event;
    },
  });

  initialized = true;
  return posthog;
}

export function getPostHogClient() {
  return initialized ? posthog : initPostHog();
}

export function captureClientEvent(
  event: string,
  properties?: Record<string, unknown>,
) {
  const client = getPostHogClient();
  if (!client) return;
  client.capture(event, properties);
}
