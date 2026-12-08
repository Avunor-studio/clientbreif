"use client";

import { useEffect, useRef } from "react";
import { useOrganization, useUser } from "@clerk/nextjs";
import { getPostHogClient, initPostHog } from "@/lib/posthog-client";

export function PostHogIdentify() {
  const { isLoaded: userLoaded, user } = useUser();
  const { isLoaded: orgLoaded, organization } = useOrganization();
  const identifiedUserId = useRef<string | null>(null);
  const identifiedOrgId = useRef<string | null>(null);

  useEffect(() => {
    if (!userLoaded) return;
    initPostHog();
    const client = getPostHogClient();
    if (!client) return;

    if (!user) {
      if (identifiedUserId.current) {
        client.reset();
        identifiedUserId.current = null;
        identifiedOrgId.current = null;
      }
      return;
    }

    if (identifiedUserId.current !== user.id) {
      client.identify(user.id, {
        email: user.primaryEmailAddress?.emailAddress,
        name: user.fullName || undefined,
      });
      identifiedUserId.current = user.id;
    }

    if (orgLoaded && organization?.id && identifiedOrgId.current !== organization.id) {
      client.group("workspace", organization.id, {
        name: organization.name,
        slug: organization.slug || undefined,
      });
      identifiedOrgId.current = organization.id;
    }
  }, [userLoaded, user, orgLoaded, organization]);

  return null;
}
