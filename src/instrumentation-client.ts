import { initPostHog } from "./lib/posthog-client";

try {
  initPostHog();
} catch {
  // Never block client hydration if analytics initialization fails.
}
