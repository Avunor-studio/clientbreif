import Link from "next/link";
import { MarketingLayout } from "@/components/marketing";
import { publicMetadata } from "@/lib/seo";

const title = "Terms of Service — ClientBrief";
const description =
  "Terms governing use of ClientBrief by Avunor Studio, including agency workspaces, zero-knowledge vault keys, Paddle billing, refunds, and content ownership.";

export const metadata = publicMetadata(title, description, "/terms", [
  "ClientBrief terms of service",
  "Avunor Studio terms",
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
          The terms governing your use of ClientBrief (
          <code>www.clientbrief.online</code>), operated by{" "}
          <strong>Avunor Studio</strong>.
        </p>
        <div>
          <span className="subpage-meta">Effective December 2026</span>
        </div>
      </section>

      <article className="legal-body site-width">
        <section>
          <h2>1. Agreement &amp; Operator Identity</h2>
          <p>
            ClientBrief is a software-as-a-service web application operated by{" "}
            <strong>Avunor Studio</strong> (contact:{" "}
            <a className="text-link" href="mailto:avunorstudio@gmail.com">
              avunorstudio@gmail.com
            </a>
            ). By creating an account or using ClientBrief, you agree to these
            Terms of Service, our{" "}
            <Link className="text-link" href="/privacy">
              Privacy Policy
            </Link>
            , and our{" "}
            <Link className="text-link" href="/refund-policy">
              Refund Policy
            </Link>
            . If you use ClientBrief on behalf of an agency, company, or other
            organization, you represent that you have authority to bind that
            organization to these terms.
          </p>
        </section>

        <section>
          <h2>2. Accounts, Agency Workspaces &amp; Zero-Knowledge Keys</h2>
          <p>
            You are responsible for maintaining the confidentiality of your sign-in
            credentials and managing member roles, meeting privacy settings,
            client intake links, and review links within your agency workspace.
          </p>
          <p>
            If your workspace enables the optional{" "}
            <strong>Zero-Knowledge Encryption Vault (AES-256-GCM)</strong>, your
            encryption passphrase and recovery key remain solely in your control
            and are never stored on ClientBrief servers. You are solely
            responsible for safeguarding your passphrase and recovery key;
            Avunor Studio cannot reset, recover, or decrypt vault-encrypted
            transcripts, briefs, or client responses if both are lost.
          </p>
        </section>

        <section>
          <h2>3. Your Content &amp; Recording Consent</h2>
          <p>
            You retain full ownership of the recordings, transcripts, project
            briefs, templates, branding assets, and other materials you upload
            or generate in ClientBrief. You grant Avunor Studio a limited,
            revocable license to host, transcribe, process, and display that
            content solely as necessary to provide and secure the service for
            you.
          </p>
          <p>
            You are solely responsible for obtaining all legally required
            notices and consent from meeting participants before recording calls
            or uploading recordings to ClientBrief, in accordance with
            applicable local and international laws.
          </p>
        </section>

        <section>
          <h2>4. Free Trial, Subscriptions &amp; Billing (Paddle.com)</h2>
          <p>
            New workspaces include a one-time <strong>14-day free trial</strong>{" "}
            with 60 shared recording minutes (no card required). Paid Agency
            Workspace subscriptions are billed monthly per workspace at{" "}
            <strong>US$29/month</strong> (600 shared recording minutes per
            monthly billing term), as detailed on our{" "}
            <Link className="text-link" href="/pricing">
              Pricing page
            </Link>
            . Subscriptions renew automatically each month unless cancelled
            before the next billing date.
          </p>
          <p>
            Our order process is conducted by our online reseller{" "}
            <strong>Paddle.com</strong>. Paddle.com is the Merchant of Record
            for all our orders. Paddle handles payment processing, invoicing,
            applicable sales tax/VAT/GST, billing support inquiries, and returns
            in accordance with Paddle&rsquo;s Buyer Terms.
          </p>
          <p>
            You may cancel at any time from Workspace Settings or via your
            Paddle Customer Portal; cancellation takes effect at the end of the
            current billing period. Existing saved briefs, transcripts, and
            exports remain accessible after a trial or subscription ends, while
            new recording uploads require an active plan.
          </p>
        </section>

        <section>
          <h2>5. Refunds</h2>
          <p>
            Paid subscriptions and renewals are covered by our{" "}
            <strong>14-day refund policy</strong>. Full details on refund
            eligibility, statutory consumer rights, and how to submit a request
            are set out in our{" "}
            <Link className="text-link" href="/refund-policy">
              Refund &amp; Cancellation Policy
            </Link>
            .
          </p>
        </section>

        <section>
          <h2>6. Intellectual Property</h2>
          <p>
            The ClientBrief application, design, source code, trademarks, and
            documentation (excluding your uploaded content and generated
            deliverables) are owned by Avunor Studio and protected by applicable
            intellectual property laws. We grant you a limited, non-exclusive,
            non-transferable right to use the service during your active trial
            or subscription.
          </p>
        </section>

        <section>
          <h2>7. Acceptable Use &amp; Suspension</h2>
          <p>
            You agree not to misuse ClientBrief, attempt unauthorized access to
            other workspaces or infrastructure, upload unlawful, infringing, or
            malicious content, reverse engineer security controls, or bypass
            usage and rate limits. We may suspend or terminate access for
            material violations of these terms or suspected fraudulent activity.
          </p>
        </section>

        <section>
          <h2>8. AI-Generated Outputs</h2>
          <p>
            Transcripts, project briefs, action items, and scope-change
            suggestions are generated with automated AI models to assist your
            agency and require human review before sharing with clients. Client
            review link responses are self-reported approvals for project
            alignment and do not constitute legally binding electronic
            signatures unless separately agreed between you and your client.
          </p>
        </section>

        <section>
          <h2>9. Disclaimers &amp; Limitation of Liability</h2>
          <p>
            ClientBrief is provided on an &ldquo;as is&rdquo; and &ldquo;as
            available&rdquo; basis without warranties of any kind, express or
            implied. To the maximum extent permitted by law, Avunor Studio will
            not be liable for indirect, incidental, special, consequential, or
            lost-profit damages, or for aggregate liability exceeding the total
            fees paid for ClientBrief during the 12 months preceding the claim.
          </p>
        </section>

        <section>
          <h2>10. Governing Law &amp; Changes</h2>
          <p>
            These Terms of Service are governed by the laws of India, without
            regard to conflict-of-law principles, except where mandatory local
            consumer protection laws or Paddle&rsquo;s Buyer Terms apply to your
            order. We may update these terms from time to time by updating the
            effective date above.
          </p>
          <p>
            Questions about these terms? Contact <strong>Avunor Studio</strong>{" "}
            at{" "}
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
