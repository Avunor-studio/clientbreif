import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Brand } from "./brand";
import { MarketingNav } from "./marketing-nav";
import { publicPageSchema, type PublicSchemaOptions } from "@/lib/seo";

export { BriefPreview } from "./brief-preview";

export function MarketingLayout({
  children,
  path,
  title,
  description,
  schemaOptions,
}: {
  children: React.ReactNode;
  path: string;
  title: string;
  description: string;
  schemaOptions?: PublicSchemaOptions;
}) {
  return (
    <div className={path === "/" ? "marketing homepage" : "marketing"}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <MarketingNav />
      <main id="main-content">{children}</main>
      <footer className="marketing-footer">
        <div className="footer-top site-width">
          <div>
            <Link href="/" aria-label="ClientBrief home">
              <Brand />
            </Link>
            <p>
              Meeting transcription, project briefs, and client approvals for
              agencies.
            </p>
          </div>
          <nav aria-label="Footer navigation">
            <Link href="/#outputs">The product</Link>
            <Link href="/how-it-works">How it works</Link>
            <Link href="/for-agencies">For agencies</Link>
            <Link href="/pricing">Pricing</Link>
            <Link href="/how-it-works#recordings">Recording &amp; data</Link>
            <Link href="/#faq">FAQ</Link>
            <Link href="/sign-in" prefetch={false}>Sign in</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/refund-policy">Refund policy</Link>
            <a href="/llms.txt">llms.txt</a>
            <a href="/pricing.md">pricing.md</a>
          </nav>
        </div>
        <div className="footer-bottom site-width">
          © {new Date().getFullYear()} ClientBrief · Avunor Studio
        </div>
      </footer>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            publicPageSchema(path, title, description, schemaOptions),
          ).replace(/</g, "\\u003c"),
        }}
      />
    </div>
  );
}

export function WorkspaceCta() {
  return (
    <section className="closing-cta site-width">
      <div className="closing-card">
        <h2>Give every client call a clear next step.</h2>
        <p>
          Upload a client recording and turn it into a shareable project brief.
          Includes a 14-day free trial with 60 recording minutes, no card
          required.
        </p>
        <Link href="/app" prefetch={false} className="btn btn-primary">
          Create your workspace <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
