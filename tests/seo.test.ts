import { afterEach, describe, expect, it, vi } from "vitest";
import { getSiteConfig, publicMetadata, publicPageSchema, publicPaths } from "../src/lib/seo";
import robots from "../src/app/robots";
import sitemap from "../src/app/sitemap";
import { GET as getLlmsTxt } from "../src/app/llms.txt/route";
import { GET as getLlmsFullTxt } from "../src/app/llms-full.txt/route";
import { GET as getPricingMd } from "../src/app/pricing.md/route";

afterEach(() => vi.unstubAllEnvs());

describe("public-site indexing boundary", () => {
  it("keeps an unconfigured deployment out of search", () => {
    expect(getSiteConfig({ NODE_ENV: "production" }).indexable).toBe(false);
  });
  it("requires an explicit opt-in on a valid production origin", () => {
    expect(
      getSiteConfig({
        NODE_ENV: "production",
        SITE_URL: "https://clientbrief.example/",
        SITE_INDEXABLE: "true",
      }),
    ).toEqual({ origin: "https://clientbrief.example", indexable: true });
  });
  it("never opts a preview or local development server into indexing", () => {
    const site = {
      SITE_URL: "https://clientbrief.example",
      SITE_INDEXABLE: "true",
    };
    expect(
      getSiteConfig({ ...site, NODE_ENV: "production", VERCEL_ENV: "preview" })
        .indexable,
    ).toBe(false);
    expect(getSiteConfig({ ...site, NODE_ENV: "development" }).indexable).toBe(
      false,
    );
  });
  it.each([
    "http://example.com",
    "https://example.com/app",
    "https://example.com?token=private",
    "https://user:secret@example.com",
    "https://localhost",
    "invalid",
  ])("rejects an unsuitable production canonical: %s", (SITE_URL) => {
    expect(() =>
      getSiteConfig({
        NODE_ENV: "production",
        SITE_INDEXABLE: "true",
        SITE_URL,
      }),
    ).toThrow("HTTPS production origin");
  });
  it("only publishes public marketing URLs in a production sitemap", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SITE_URL", "https://clientbrief.example/");
    vi.stubEnv("SITE_INDEXABLE", "true");
    const entries = sitemap();
    expect(entries.map((entry) => entry.url)).toEqual(
      publicPaths.map((path) => `https://clientbrief.example${path}`),
    );
    expect(entries[0]).toMatchObject({
      url: "https://clientbrief.example/",
      changeFrequency: "weekly",
      priority: 1,
    });
    expect(robots().sitemap).toBe("https://clientbrief.example/sitemap.xml");
    expect(robots().host).toBe("https://clientbrief.example");
    expect(robots().rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userAgent: "*",
          allow: "/",
          disallow: expect.arrayContaining(["/app", "/review", "/api", "/ingest"]),
        }),
        expect.objectContaining({
          userAgent: expect.arrayContaining(["GPTBot", "ClaudeBot", "PerplexityBot"]),
          allow: expect.arrayContaining(["/", "/llms.txt", "/llms-full.txt", "/pricing.md"]),
          disallow: expect.arrayContaining(["/app", "/review", "/api", "/ingest"]),
        }),
      ]),
    );
  });

  it("defaults Vercel production to https://www.clientbrief.online and allows explicit opt-out", () => {
    expect(
      getSiteConfig({
        NODE_ENV: "production",
        VERCEL_ENV: "production",
      }),
    ).toEqual({
      origin: "https://www.clientbrief.online",
      indexable: true,
    });

    expect(
      getSiteConfig({
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        SITE_INDEXABLE: "false",
      }).indexable,
    ).toBe(false);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(sitemap().map((entry) => entry.url)).toEqual(
      publicPaths.map((path) => `https://www.clientbrief.online${path}`),
    );
    expect(robots().sitemap).toBe("https://www.clientbrief.online/sitemap.xml");
  });
  it("does not advertise a sitemap or canonical while unconfigured", () => {
    vi.stubEnv("SITE_URL", "");
    vi.stubEnv("SITE_INDEXABLE", "false");
    expect(sitemap()).toEqual([]);
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
    expect(
      publicMetadata("Example", "Description", "/").alternates,
    ).toBeUndefined();
  });
  it("describes the public product with its canonical URL, keywords and real screenshot", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SITE_URL", "https://clientbrief.example");
    vi.stubEnv("SITE_INDEXABLE", "true");
    const title = "ClientBrief";
    const description = "Meeting recordings to editable project briefs.";
    expect(publicMetadata(title, description, "/", ["meeting transcription"])).toMatchObject({
      alternates: { canonical: "https://clientbrief.example/" },
      keywords: ["meeting transcription"],
      robots: { index: true, follow: true },
    });
    expect(publicPageSchema("/", title, description)["@graph"]).toEqual(expect.arrayContaining([
      expect.objectContaining({
        "@type": "WebApplication",
        screenshot: "https://clientbrief.example/images/clientbrief-meeting-workspace.jpg",
      }),
    ]));
  });

  it("emits Organization, BreadcrumbList, HowTo, FAQPage, and pricing Offer JSON-LD", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SITE_URL", "https://clientbrief.example");
    vi.stubEnv("SITE_INDEXABLE", "true");

    const howItWorks = publicPageSchema("/how-it-works", "How it works", "Six steps", {
      breadcrumbName: "How it works",
      steps: [{ title: "Upload", text: "Upload a call" }],
    });
    expect(howItWorks["@graph"]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ "@type": "Organization", name: "ClientBrief" }),
        expect.objectContaining({ "@type": "BreadcrumbList" }),
        expect.objectContaining({ "@type": "HowTo" }),
      ]),
    );

    const pricing = publicPageSchema("/pricing", "Pricing", "US$29/mo", {
      breadcrumbName: "Pricing",
      pricingOffer: true,
      faqs: [["How much?", "US$29 per workspace per month."]],
    });
    expect(pricing["@graph"]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          "@type": "SoftwareApplication",
          offers: expect.objectContaining({ price: "29", priceCurrency: "USD" }),
        }),
        expect.objectContaining({ "@type": "FAQPage" }),
      ]),
    );
  });

  it("serves machine-readable llms.txt, llms-full.txt, and pricing.md for AI engines", async () => {
    vi.stubEnv("SITE_URL", "");
    const defaultLlmsText = await getLlmsTxt().text();
    expect(defaultLlmsText).toContain("https://www.clientbrief.online/");
    expect(defaultLlmsText).toContain("https://www.clientbrief.online/privacy");
    expect(defaultLlmsText).toContain("https://www.clientbrief.online/terms");

    vi.stubEnv("SITE_URL", "https://clientbrief.example");

    const llms = getLlmsTxt();
    expect(llms.status).toBe(200);
    expect(llms.headers.get("content-type")).toContain("text/markdown");
    const llmsText = await llms.text();
    expect(llmsText).toContain("# ClientBrief");
    expect(llmsText).toContain("https://clientbrief.example/pricing.md");

    const llmsFull = getLlmsFullTxt();
    expect(llmsFull.status).toBe(200);
    const llmsFullText = await llmsFull.text();
    expect(llmsFullText).toContain("How ClientBrief Works");
    expect(llmsFullText).toContain("## Direct Answers (AEO)");

    const pricingMd = getPricingMd();
    expect(pricingMd.status).toBe(200);
    const pricingText = await pricingMd.text();
    expect(pricingText).toContain("US$29 per workspace per month");
    expect(pricingText).toContain("14-day free trial");
  });
});
