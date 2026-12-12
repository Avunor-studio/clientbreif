import type { MetadataRoute } from "next";
import { getSiteConfig, publicPaths, SITE_LAST_UPDATED } from "@/lib/seo";

export const dynamic = "force-dynamic";

const sitemapMeta: Record<
  (typeof publicPaths)[number],
  {
    changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
    priority: number;
  }
> = {
  "/": { changeFrequency: "weekly", priority: 1.0 },
  "/how-it-works": { changeFrequency: "monthly", priority: 0.9 },
  "/for-agencies": { changeFrequency: "monthly", priority: 0.9 },
  "/pricing": { changeFrequency: "weekly", priority: 0.9 },
  "/privacy": { changeFrequency: "yearly", priority: 0.3 },
  "/terms": { changeFrequency: "yearly", priority: 0.3 },
  "/refund-policy": { changeFrequency: "yearly", priority: 0.3 },
};

export default function sitemap(): MetadataRoute.Sitemap {
  const { origin, indexable } = getSiteConfig();
  return indexable && origin
    ? publicPaths.map((path) => ({
        url: new URL(path, origin).href,
        lastModified: SITE_LAST_UPDATED,
        changeFrequency: sitemapMeta[path].changeFrequency,
        priority: sitemapMeta[path].priority,
      }))
    : [];
}
