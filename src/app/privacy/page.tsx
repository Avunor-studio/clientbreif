import Link from "next/link";
import { MarketingLayout } from "@/components/marketing";
import { publicMetadata } from "@/lib/seo";

const title = "Privacy Policy — ClientBrief";
const description =
  "How ClientBrief by Avunor Studio collects, uses, stores, and protects your account information, meeting recordings, transcripts, and client briefs.";

export const metadata = publicMetadata(title, description, "/privacy", [
  "ClientBrief privacy policy",
  "meeting transcription privacy",
]);

export default function PrivacyPage() {
  return (
    <MarketingLayout
      path="/privacy"
      title={title}
      description={description}
      schemaOptions={{ breadcrumbName: "Privacy Policy" }}
    >
      <section className="subpage-hero site-width">
        <span className="eyebrow">Legal</span>
        <h1>Privacy Policy</h1>
        <p>
          How ClientBrief (operated by Avunor Studio) handles your account data,
          meeting recordings, transcripts, and shared client briefs.
        </p>
        <div>
          <span className="subpage-meta">Effective December 2026</span>
        </div>
      </section>

      <article className="legal-body site-width">
        <section>
          <h2>1. Information We Collect</h2>
          <ul>
            <li>
              <strong>Account &amp; authentication data:</strong> Name, email
              address, profile image, and organization membership provided when
              you sign up or sign in (including via Google OAuth through Clerk).
            </li>
            <li>
              <strong>Workspace &amp; project content:</strong> Audio and video
              meeting recordings you upload, generated transcripts, speaker
              edits, project briefs, version history, intake form responses,
              custom templates, and agency branding assets.
            </li>
            <li>
              <strong>Client review activity:</strong> Comments, approval
              decisions, and reviewer details submitted through revocable client
              review links.
            </li>
            <li>
              <strong>Billing &amp; usage metadata:</strong> Subscription status
              and workspace usage metrics (such as recording minutes consumed).
              Payment card details are processed by our payment provider and are
              never stored on our servers.
            </li>
            <li>
              <strong>Technical &amp; analytics data:</strong> Standard request
              logs, device/browser metadata, and product analytics used to keep
              the service reliable and improve workflows.
            </li>
          </ul>
        </section>

        <section>
          <h2>2. How We Use Your Information</h2>
          <ul>
            <li>
              Authenticate users, manage agency organizations, and enforce
              workspace access controls.
            </li>
            <li>
              Transcribe uploaded meeting recordings and generate source-cited
              project briefs, scope items, decisions, and follow-up drafts.
            </li>
            <li>
              Host white-labeled client intake forms and revocable brief review
              portals requested by your workspace administrators.
            </li>
            <li>
              Process workspace trials, subscriptions, and usage limits.
            </li>
            <li>
              Maintain security, prevent abuse, troubleshoot issues, and provide
              customer support.
            </li>
          </ul>
          <p>
            We do not sell your personal information or use your uploaded
            recordings, transcripts, or project briefs for advertising.
          </p>
        </section>

        <section>
          <h2>3. Google Sign-In Data</h2>
          <p>
            When you sign in with Google, ClientBrief requests only basic
            profile information (your name, email address, and profile picture)
            to create and authenticate your account. We do not access your
            Google Drive, Gmail, Calendar, or other Google Workspace data.
          </p>
        </section>

        <section>
          <h2>4. Service Providers &amp; Sub-processors</h2>
          <p>
            We rely on trusted infrastructure providers to operate ClientBrief,
            each bound by confidentiality and data-processing obligations:
          </p>
          <ul>
            <li>
              <strong>Clerk:</strong> Authentication, Google OAuth, and agency
              organization management.
            </li>
            <li>
              <strong>Supabase:</strong> Database storage, row-level access
              control, and media storage.
            </li>
            <li>
              <strong>AssemblyAI:</strong> Speech-to-text transcription and
              language detection for uploaded recordings.
            </li>
            <li>
              <strong>Google AI (Gemini):</strong> Generating structured,
              source-cited project briefs and answering project memory queries.
            </li>
            <li>
              <strong>Vercel:</strong> Application hosting and background
              workflow execution.
            </li>
            <li>
              <strong>Paddle.com:</strong> Merchant of Record, checkout
              processing, invoicing, and global tax compliance.
            </li>
            <li>
              <strong>RevenueCat:</strong> Subscription and entitlement
              synchronization.
            </li>
            <li>
              <strong>PostHog:</strong> Privacy-conscious product analytics.
            </li>
          </ul>
        </section>

        <section>
          <h2>5. Access Controls, Retention &amp; Deletion</h2>
          <p>
            Workspace data is scoped to your organization. Recordings,
            transcripts, and internal tasks remain inside your agency workspace
            and are never exposed on client review links. Administrators can
            revoke client review links at any time and delete recordings,
            meetings, or projects from the workspace.
          </p>
          <p>
            We retain your data for as long as your account or workspace remains
            active, or as needed to comply with legal obligations and resolve
            disputes. When you delete content or close your account, we remove
            associated records from active systems within a reasonable period.
          </p>
        </section>

        <section>
          <h2>6. Security</h2>
          <p>
            We use encrypted connections (HTTPS/TLS), tenant-isolated database
            access policies, scoped authentication tokens, and an optional
            client-side Zero-Knowledge Vault (AES-256-GCM + PBKDF2-SHA256) to
            protect your transcripts, briefs, and client portals. No online
            service can guarantee absolute security, so please keep your account
            credentials, recovery key, and share links protected.
          </p>
        </section>

        <section>
          <h2>7. Your Rights &amp; Contact</h2>
          <p>
            Depending on your jurisdiction, you may have the right to access,
            correct, export, or delete your personal information. You can export
            your transcripts, briefs, and tasks directly inside ClientBrief, or
            contact Avunor Studio for privacy and deletion requests.
          </p>
          <p>
            For questions about this Privacy Policy, review our{" "}
            <Link className="text-link" href="/terms">
              Terms of Service
            </Link>{" "}
            or reach out via your workspace support contact at Avunor Studio.
          </p>
        </section>
      </article>
    </MarketingLayout>
  );
}
