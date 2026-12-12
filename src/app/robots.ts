import type { MetadataRoute } from "next";
import { getSiteConfig, privatePaths } from "@/lib/seo";

export const dynamic = "force-dynamic";

const aiSearchBots = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "PerplexityBot",
  "Google-Extended",
];

export default function robots(): MetadataRoute.Robots {
  const { origin, indexable } = getSiteConfig();
  if (!indexable || !origin) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    };
  }
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: privatePaths,
      },
      {
        userAgent: aiSearchBots,
        allow: ["/", "/how-it-works", "/for-agencies", "/pricing", "/llms.txt", "/llms-full.txt", "/pricing.md"],
        disallow: privatePaths,
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
