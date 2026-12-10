import Link from "next/link";
import { MarketingLayout } from "@/components/marketing";
import { publicMetadata } from "@/lib/seo";

const title = "Terms of Service — ClientBrief";
const description =
  "Terms governing use of ClientBrief by Avunor Studio, including agency workspaces, recording consent, subscriptions, and ownership of your content.";

export const metadata = publicMetadata(title, description, "/terms", [
  "ClientBrief terms of service",
  "agency software terms",
]);

export default function TermsPage() {
  return (
    <MarketingLayout
      path="/terms"
      title={title}
      description={description}
      schemaOptions={{ breadcrumbName: "Terms of Service" }}
    >
      <section className="subpage-hero site-width">
        <span className="eyebrow">Legal</span>
        <h1>Terms of Service</h1>
        <p>
          The terms for using ClientBrief, operated by Avunor Studio.
        </p>
        <div>
          <span className="subpage-meta">Effective December 2026</span>
        </div>
      </section>

      <article className="legal-body site-width">
        <section>
          <h2>1. Using ClientBrief</h2>
          <p>
            By creating an account or using ClientBrief, you agree to these
            Terms of Service and our{" "}
            <Link className="text-link" href="/privacy">
              Privacy Policy
            </Link>
            . If you use ClientBrief on behalf of an agency or organization, you
            confirm that you have authority to bind that organization to these
            terms.
          </p>
        </section>

        <section>
          <h2>2. Accounts &amp; Agency Workspaces</h2>
          <p>
            You are responsible for maintaining the security of your account and
            managing member roles, client review links, and permissions within
            your organization workspace.
          </p>
        </section>

        <section>
          <h2>3. Your Content &amp; Recording Consent</h2>
          <p>
            You retain full ownership of the recordings, transcripts, project
            briefs, templates, and other materials you upload or generate in
            ClientBrief. You grant Avunor Studio a limited license to host,
            transcribe, process, and display that content solely to provide the
            service to you.
          </p>
          <p>
            You are responsible for obtaining any required consent from meeting
            participants before recording calls or uploading recordings to
            ClientBrief, in accordance with applicable laws.
          </p>
        </section>

        <section>
          <h2>4. Free Trial, Subscriptions &amp; Billing</h2>
          <p>
            New workspaces include a one-time 14-day free trial with 60 shared
            recording minutes. Paid Agency Workspace plans are billed monthly
            per workspace as listed on our{" "}
            <Link className="text-link" href="/pricing">
              Pricing page
            </Link>
            . You may cancel at any time; cancellation takes effect at the end
            of the current billing period. Existing saved briefs and exports
            remain accessible after a trial or subscription ends, while new
            recording uploads require an active plan.
          </p>
          <p>
            Our order process is conducted by our online reseller{" "}
            <strong>Paddle.com</strong>. Paddle.com is the Merchant of Record
            for all our orders. Paddle handles payment processing, invoicing,
            applicable sales tax/VAT/GST, billing support inquiries, and returns
            in accordance with Paddle&rsquo;s Buyer Terms.
          </p>
        </section>

        <section>
          <h2>5. Refund Policy</h2>
          <p>
            Every workspace begins with a free 14-day trial so your team can
            evaluate ClientBrief before subscribing. If you are charged for a
            paid subscription and are not satisfied, you may request a full
            refund within <strong>14 days</strong> of the initial purchase or
            renewal date by contacting Paddle or emailing{" "}
            <a className="text-link" href="mailto:avunorstudio@gmail.com">
              avunorstudio@gmail.com
            </a>{" "}
            with your workspace details and receipt number. Refunds are
            processed by Paddle back to the original payment method.
          </p>
        </section>

        <section>
          <h2>6. Acceptable Use</h2>
          <p>
            You agree not to misuse ClientBrief, attempt unauthorized access to
            other workspaces or infrastructure, upload unlawful or malicious
            content, or bypass usage and rate limits.
          </p>
        </section>

        <section>
          <h2>7. AI-Generated Outputs</h2>
          <p>
            Transcripts and generated project briefs are designed to assist your
            team and require human review before sharing with clients. You are
            responsible for verifying the accuracy of any brief, scope item, or
            change order before relying on it.
          </p>
        </section>

        <section>
          <h2>8. Disclaimers &amp; Limitation of Liability</h2>
          <p>
            ClientBrief is provided on an &ldquo;as is&rdquo; and &ldquo;as
            available&rdquo; basis without warranties of any kind. To the
            maximum extent permitted by law, Avunor Studio will not be liable
            for indirect, incidental, or consequential damages, or for total
            liability exceeding the amount you paid for the service in the 12
            months preceding the claim.
          </p>
        </section>

        <section>
          <h2>9. Changes to These Terms &amp; Contact</h2>
          <p>
            We may update these terms from time to time and will update the
            effective date above. Continued use of ClientBrief after changes
            take effect constitutes acceptance of the revised terms. For
            questions or support, contact Avunor Studio at{" "}
            <a className="text-link" href="mailto:avunorstudio@gmail.com">
              avunorstudio@gmail.com
            </a>
            .
          </p>
        </section>
      </article>
    </MarketingLayout>
  );
}
