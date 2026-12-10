import Link from "next/link";
import { MarketingLayout } from "@/components/marketing";
import { publicMetadata } from "@/lib/seo";

const title = "Refund & Cancellation Policy — ClientBrief";
const description =
  "Refund and subscription cancellation policy for ClientBrief by Avunor Studio, with orders processed by Paddle.com as Merchant of Record.";

export const metadata = publicMetadata(title, description, "/refund-policy", [
  "ClientBrief refund policy",
  "ClientBrief cancellation policy",
  "Avunor Studio refund terms",
]);

export default function RefundPolicyPage() {
  return (
    <MarketingLayout
      path="/refund-policy"
      title={title}
      description={description}
      schemaOptions={{ breadcrumbName: "Refund Policy" }}
    >
      <section className="subpage-hero site-width">
        <span className="eyebrow">Legal</span>
        <h1>Refund &amp; Cancellation Policy</h1>
        <p>
          Clear, fair refund and cancellation terms for ClientBrief, operated by
          Avunor Studio.
        </p>
        <div>
          <span className="subpage-meta">Effective December 2026</span>
        </div>
      </section>

      <article className="legal-body site-width">
        <section>
          <h2>1. Merchant of Record (Paddle.com)</h2>
          <p>
            Our order process is conducted by our online reseller{" "}
            <strong>Paddle.com</strong>. Paddle.com is the Merchant of Record
            for all ClientBrief orders. Paddle manages payment processing,
            invoicing, sales tax/VAT/GST, billing support, and refunds in
            accordance with{" "}
            <a
              className="text-link"
              href="https://www.paddle.com/legal/invoiced-consumer-terms"
              target="_blank"
              rel="noopener noreferrer"
            >
              Paddle&rsquo;s Buyer Terms
            </a>
            .
          </p>
        </section>

        <section>
          <h2>2. 14-Day Free Trial Before You Pay</h2>
          <p>
            Every new agency workspace includes a one-time{" "}
            <strong>14-day free trial</strong> with 60 shared recording minutes
            and full feature access—no credit card is required to start. We
            encourage teams to test transcription, cited briefs, client review
            portals, and zero-knowledge encryption during the trial before
            upgrading to a paid plan.
          </p>
        </section>

        <section>
          <h2>3. 14-Day Refund Policy</h2>
          <p>
            If you upgrade to a paid Agency Workspace subscription (US$29 per
            workspace per month) and are not satisfied, you may request a{" "}
            <strong>full refund within 14 calendar days</strong> of your initial
            purchase or monthly renewal date.
          </p>
          <p>
            Where mandatory local consumer protection laws (such as EU/UK
            statutory withdrawal rights) grant broader refund rights, those
            rights always apply in full. Refunds are issued by Paddle back to
            your original payment method and typically appear within{" "}
            <strong>5 to 10 business days</strong>, depending on your bank or
            card issuer.
          </p>
        </section>

        <section>
          <h2>4. How to Cancel Your Subscription</h2>
          <p>
            You can cancel your monthly Agency Workspace subscription at any
            time without penalty:
          </p>
          <ul>
            <li>
              Open{" "}
              <strong>
                Settings &rarr; Workspace plan &amp; billing &rarr; Manage
                subscription
              </strong>{" "}
              inside ClientBrief to open your Paddle Customer Portal and cancel
              in one click.
            </li>
            <li>
              Or use the subscription management link included in your Paddle
              receipt email, or email{" "}
              <a className="text-link" href="mailto:avunorstudio@gmail.com">
                avunorstudio@gmail.com
              </a>{" "}
              for assistance.
            </li>
          </ul>
          <p>
            When you cancel, auto-renewal stops immediately and your workspace
            keeps full access until the end of the current paid billing period.
            After the period ends, all existing saved transcripts, briefs,
            exports (PDF, Markdown, CSV, TXT), and active review links remain
            accessible; only uploading new recordings requires an active plan.
          </p>
        </section>

        <section>
          <h2>5. How to Request a Refund</h2>
          <p>
            To request a refund within 14 days of a charge, you can either:
          </p>
          <ul>
            <li>
              Use the support link on your Paddle receipt email or visit{" "}
              <a
                className="text-link"
                href="https://paddle.net"
                target="_blank"
                rel="noopener noreferrer"
              >
                paddle.net
              </a>{" "}
              with your order number; or
            </li>
            <li>
              Email Avunor Studio at{" "}
              <a className="text-link" href="mailto:avunorstudio@gmail.com">
                avunorstudio@gmail.com
              </a>{" "}
              with your agency workspace name, billing email address, and Paddle
              transaction or receipt ID.
            </li>
          </ul>
          <p>
            We respond to refund requests within 2 business days and coordinate
            processing directly through Paddle.
          </p>
        </section>

        <section>
          <h2>6. Exceptions &amp; Fair Use</h2>
          <p>
            Refunds are handled in line with Paddle&rsquo;s Buyer Terms. We
            reserve the right, together with Paddle, to decline refund requests
            made more than 14 days after the charge date (unless required by
            law) or in cases of suspected fraud, chargeback abuse, or violation
            of our{" "}
            <Link className="text-link" href="/terms">
              Terms of Service
            </Link>
            .
          </p>
        </section>

        <section>
          <h2>7. Contact</h2>
          <p>
            ClientBrief is operated by <strong>Avunor Studio</strong>. For any
            billing, cancellation, or refund questions, email{" "}
            <a className="text-link" href="mailto:avunorstudio@gmail.com">
              avunorstudio@gmail.com
            </a>{" "}
            or review our{" "}
            <Link className="text-link" href="/terms">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link className="text-link" href="/privacy">
              Privacy Policy
            </Link>
            .
          </p>
        </section>
      </article>
    </MarketingLayout>
  );
}
