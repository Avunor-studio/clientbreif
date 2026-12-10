import type { Metadata } from "next";

export const PRODUCTION_SITE_URL = "https://www.clientbrief.online";

export const publicPaths = [
  "/",
  "/how-it-works",
  "/for-agencies",
  "/pricing",
  "/privacy",
  "/terms",
  "/refund-policy",
] as const;
export const SITE_LAST_UPDATED = "2026-12-10";
const workspaceImage = "/images/clientbrief-meeting-workspace.jpg";
export const privatePaths = [
  "/app",
  "/api",
  "/review",
  "/intake",
  "/onboarding",
  "/sign-in",
  "/sign-up",
  "/ingest",
];

export type PublicSchemaOptions = {
  breadcrumbName?: string;
  faqs?: readonly (readonly [string, string])[];
  steps?: readonly { title: string; text: string }[];
  pricingOffer?: boolean;
};

export function getSiteConfig(
  env: Record<string, string | undefined> = process.env,
) {
  let origin: string | undefined;
  const rawSiteUrl = env.SITE_URL?.trim();
  if (rawSiteUrl) {
    try {
      const url = new URL(rawSiteUrl);
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
        url.pathname === "/" &&
        !url.search &&
        !url.hash
      )
        origin = url.origin;
    } catch {
      /* An unconfigured preview remains usable and unindexable. */
    }
  } else if (env.SITE_URL === undefined && env.VERCEL_ENV === "production") {
    origin = PRODUCTION_SITE_URL;
  }
  const production =
    env.NODE_ENV === "production" &&
    (!env.VERCEL_ENV || env.VERCEL_ENV === "production");
  const requested =
    env.SITE_INDEXABLE === "false"
      ? false
      : env.SITE_INDEXABLE === "true" || env.VERCEL_ENV === "production";
  if (production && requested && !origin)
    throw new Error(
      "SITE_INDEXABLE=true requires SITE_URL to be an HTTPS production origin without a path, query, or fragment.",
    );
  return { origin, indexable: production && requested && Boolean(origin) };
}

export const privateMetadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
};

export function publicMetadata(
  title: string,
  description: string,
  path: string,
  keywords: readonly string[] = [],
): Metadata {
  const { origin, indexable } = getSiteConfig();
  return {
    title: { absolute: title },
    description,
    ...(keywords.length ? { keywords: [...keywords] } : {}),
    ...(origin
      ? {
          alternates: {
            canonical: new URL(path, origin).href,
            types: {
              "text/markdown": new URL("/llms.txt", origin).href,
            },
          },
        }
      : {}),
    robots: {
      index: indexable,
      follow: indexable,
      ...(indexable
        ? {
            googleBot: {
              index: true,
              follow: true,
              "max-snippet": -1,
              "max-image-preview": "large",
              "max-video-preview": -1,
            },
          }
        : {}),
    },
    openGraph: {
      title,
      description,
      type: "website",
      siteName: "ClientBrief",
      locale: "en_US",
      ...(origin ? { url: new URL(path, origin).href } : {}),
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "ClientBrief — Turn client meetings into project briefs",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/opengraph-image"],
    },
  };
}

export function publicPageSchema(
  path: string,
  title: string,
  description: string,
  options: PublicSchemaOptions = {},
) {
  const { origin } = getSiteConfig();
  const pageUrl = origin ? new URL(path, origin).href : undefined;
  const appOffer = {
    "@type": "Offer",
    name: "Agency Workspace",
    price: "29",
    priceCurrency: "USD",
    availability: "https://schema.org/InStock",
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: "29",
      priceCurrency: "USD",
      unitText: "MONTH",
    },
    description:
      "Monthly agency workspace plan including a 14-day, 60-minute free trial.",
  };

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: "ClientBrief",
        alternateName: "Avunor Studio",
        email: "mailto:avunorstudio@gmail.com",
        contactPoint: {
          "@type": "ContactPoint",
          email: "avunorstudio@gmail.com",
          contactType: "customer support",
        },
        logo: origin
          ? new URL("/images/clientbrief-icon.png", origin).href
          : "/images/clientbrief-icon.png",
        ...(origin ? { "@id": `${origin}/#organization`, url: origin } : {}),
      },
      {
        "@type": "WebSite",
        name: "ClientBrief",
        description:
          "Turn client meeting recordings into source-cited project briefs, version diffs, and white-labeled client sign-offs.",
        inLanguage: "en",
        ...(origin
          ? {
              "@id": `${origin}/#website`,
              url: origin,
              publisher: { "@id": `${origin}/#organization` },
            }
          : {}),
      },
      {
        "@type": "WebPage",
        name: title,
        description,
        inLanguage: "en",
        dateModified: SITE_LAST_UPDATED,
        ...(pageUrl
          ? {
              url: pageUrl,
              isPartOf: { "@id": `${origin}/#website` },
            }
          : {}),
      },
      ...(path !== "/" && options.breadcrumbName
        ? [
            {
              "@type": "BreadcrumbList",
              itemListElement: [
                {
                  "@type": "ListItem",
                  position: 1,
                  name: "Home",
                  item: origin ? new URL("/", origin).href : "/",
                },
                {
                  "@type": "ListItem",
                  position: 2,
                  name: options.breadcrumbName,
                  item: pageUrl || path,
                },
              ],
            },
          ]
        : []),
      ...(path === "/" || options.pricingOffer
        ? [
            {
              "@type": path === "/" ? "WebApplication" : "SoftwareApplication",
              name: "ClientBrief",
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
              description,
              screenshot: origin
                ? new URL(workspaceImage, origin).href
                : workspaceImage,
              offers: appOffer,
              featureList: [
                "Multi-language and English meeting transcription with speaker labels and timestamps",
                "Source-cited project briefs, decisions, action items, and follow-up drafts",
                "Version diffing and cross-meeting project memory search",
                "Custom agency brief and intake templates",
                "White-label client portals, section-level comments, and branded PDF exports",
                "Scope-change detection against approved brief baselines",
              ],
              ...(origin
                ? {
                    "@id": `${origin}/#app`,
                    url: origin,
                    provider: { "@id": `${origin}/#organization` },
                  }
                : {}),
            },
          ]
        : []),
      ...(options.steps?.length
        ? [
            {
              "@type": "HowTo",
              name: title,
              description,
              step: options.steps.map((step, index) => ({
                "@type": "HowToStep",
                position: index + 1,
                name: step.title,
                text: step.text,
              })),
            },
          ]
        : []),
      ...(options.faqs?.length
        ? [
            {
              "@type": "FAQPage",
              mainEntity: options.faqs.map(([question, answer]) => ({
                "@type": "Question",
                name: question,
                acceptedAnswer: {
                  "@type": "Answer",
                  text: answer,
                },
              })),
            },
          ]
        : []),
    ],
  };
}
