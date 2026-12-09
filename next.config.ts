import { withWorkflow } from "workflow/next";
import type { NextConfig } from "next";
import { getPostHogApiHost, getPostHogAssetsHost } from "./src/lib/posthog-config";
import { getSiteConfig, privatePaths } from "./src/lib/seo";
const config: NextConfig = {
  poweredByHeader: false,
  skipTrailingSlashRedirect: true,
  experimental: { cpus: 2, turbopackFileSystemCacheForDev: false },
  serverExternalPackages: ["@supabase/supabase-js", "posthog-node"],
  async rewrites() {
    const apiHost = getPostHogApiHost(process.env.NEXT_PUBLIC_POSTHOG_HOST);
    const assetsHost = getPostHogAssetsHost(apiHost);
    return [
      {
        source: "/ingest/static/:path*",
        destination: `${assetsHost}/static/:path*`,
      },
      {
        source: "/ingest/:path*",
        destination: `${apiHost}/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
      ...(getSiteConfig().indexable
        ? privatePaths.map((path) => ({
            source: `${path}/:path*`,
            headers: [
              { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
            ],
          }))
        : [
            {
              source: "/:path*",
              headers: [
                { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
              ],
            },
          ]),
    ];
  },
};
export default withWorkflow(config);
