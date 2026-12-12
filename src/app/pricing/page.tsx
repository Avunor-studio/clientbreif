import Link from "next/link";
import { ArrowUpRight, Check, ChevronDown } from "lucide-react";
import { MarketingLayout } from "@/components/marketing";
import { CheckoutComingSoon, WorkspacePlan } from "@/components/workspace-plan";
import { isRevenueCatCheckoutAvailable } from "@/lib/revenuecat-server";
import { publicMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const title = "ClientBrief Pricing — Free 14-Day Trial & US$29/mo Agency Workspace";
const description =
  "Start free for 14 days with 60 shared recording minutes. Upgrade to an Agency Workspace for US$29 per workspace per month—not per seat.";
export const metadata = publicMetadata(title, description, "/pricing", [
  "ClientBrief pricing",
  "agency brief software pricing",
  "meeting transcription flat workspace pricing",
]);

const trialFeatures = [
  "14-day free trial with 60 shared recording minutes",
  "Full team workspace via Clerk Organizations",
  "Multi-language or English transcription",
  "Version diffing, project memory search & custom templates",
  "White-label portals, section comments & branded PDF exports",
  "No credit card required to start",
];

const pricingFaqs = [
  [
    "Is ClientBrief priced per seat or per workspace?",
    "Per workspace. An Agency Workspace is US$29 per workspace per month, so your account managers, project managers, designers, and developers can collaborate inside one shared agency organization.",
  ],
  [
    "What is included in the 14-day free trial?",
    "Opening a workspace starts a one-time 14-day trial with 60 shared recording minutes and full access to transcription, cited brief generation, version diffing, custom templates, white-label portals, and branded PDF exports.",
  ],
  [
    "What happens to existing briefs after the trial ends?",
    "Existing saved transcripts, brief versions, exports (PDF, Markdown, CSV, TXT), and active client review links remain accessible. Uploading new recordings requires an active monthly workspace term.",
  ],
  [
    "What are the per-recording limits?",
    "Each uploaded MP3, WAV, M4A, MP4, or WebM recording can be up to 250 MB and 60 minutes long, with up to 2 concurrent processing jobs per agency organization.",
  ],
] as const;

export default function PricingPage() {
  const checkoutEnabled = isRevenueCatCheckoutAvailable();

  return (
    <MarketingLayout
      path="/pricing"
      title={title}
      description={description}
      schemaOptions={{
        breadcrumbName: "Pricing",
        pricingOffer: true,
        faqs: pricingFaqs,
      }}
    >
      <section className="subpage-hero site-width pricing-page">
        <span className="eyebrow">Simple workspace pricing</span>
        <h1>One workspace plan for your entire agency.</h1>
        <p>
          Start with a 14-day free trial and 60 shared recording minutes. Keep
          your whole delivery team in one workspace for US$29 per month.
        </p>

        <div className="pricing-grid">
          <section className="scenario-note pricing-card" aria-labelledby="trial-plan">
            <h2 id="trial-plan">14-day Free Trial</h2>
            <p className="workspace-plan-rate">
              <strong>US$0</strong> for 14 days
            </p>
            <ul className="workspace-plan-features">
              {trialFeatures.map((feature) => (
                <li key={feature}>
                  <Check size={16} aria-hidden="true" />
                  {feature}
                </li>
              ))}
            </ul>
            <div className="workspace-plan-actions">
              <Link className="btn btn-outline" href="/app" prefetch={false}>
                Start free workspace <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </section>

          <WorkspacePlan className="scenario-note pricing-card pricing-card-featured">
            {checkoutEnabled ? (
              <Link className="btn btn-primary" href="/app/settings" prefetch={false}>
                Open workspace billing <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <CheckoutComingSoon />
            )}
          </WorkspacePlan>
        </div>

        <p className="pricing-agent-link">
          Orders are processed by Paddle.com (Merchant of Record) with a{" "}
          <Link className="text-link" href="/refund-policy">
            14-day refund policy
          </Link>{" "}
          ·{" "}
          <Link className="text-link" href="/terms">
            Terms of Service
          </Link>{" "}
          ·{" "}
          <Link className="text-link" href="/privacy">
            Privacy Policy
          </Link>
          <br />
          Machine-readable pricing specification:{" "}
          <a className="text-link" href="/pricing.md">
            /pricing.md
          </a>{" "}
          · Updated December 2026
        </p>

        <section className="pricing-faq" aria-labelledby="pricing-faq-heading">
          <h2 id="pricing-faq-heading">Pricing questions</h2>
          <div className="faq-list" style={{ maxWidth: "100%" }}>
            {pricingFaqs.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <ChevronDown size={17} aria-hidden="true" />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </section>
    </MarketingLayout>
  );
}
