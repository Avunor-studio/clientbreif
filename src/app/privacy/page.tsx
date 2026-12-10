import Link from "next/link";
import { MarketingLayout } from "@/components/marketing";
import { publicMetadata } from "@/lib/seo";

const title = "Privacy Policy — ClientBrief";
const description =
  "How ClientBrief by Avunor Studio collects, encrypts, uses, stores, and protects your account information, meeting recordings, transcripts, and client briefs.";

export const metadata = publicMetadata(title, description, "/privacy", [
  "ClientBrief privacy policy",
  "Avunor Studio privacy",
  "zero-knowledge meeting transcription privacy",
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
          How ClientBrief (operated by <strong>Avunor Studio</strong>) handles
          and protects your account data, meeting recordings, transcripts, and
          shared client portals.
        </p>
        <div>
          <span className="subpage-meta">Effective December 2026</span>
        </div>
      </section>

      <article className="legal-body site-width">
        <section>
          <h2>1. Data Controller &amp; Information We Collect</h2>
          <p>
            ClientBrief (<code>www.clientbrief.online</code>) is operated by{" "}
            <strong>Avunor Studio</strong> (contact:{" "}
            <a className="text-link" href="mailto:avunorstudio@gmail.com">
              avunorstudio@gmail.com
            </a>
            ). We collect only the information needed to operate your workspace:
          </p>
          <ul>
            <li>
              <strong>Account &amp; authentication data:</strong> Name, email
              address, profile image, and agency organization membership
              provided when you sign up or sign in (including via Google OAuth
              through Clerk).
            </li>
            <li>
              <strong>Workspace &amp; project content:</strong> Audio and video
              meeting recordings you upload, transcripts, speaker edits, project
              briefs, version history, intake form responses, custom templates,
              and agency branding assets.
            </li>
            <li>
              <strong>Client portal activity:</strong> Reviewer name, email,
              approval decision, comments, and intake answers submitted through
              revocable 7-day client links.
            </li>
            <li>
              <strong>Billing &amp; usage metadata:</strong> Workspace plan
              status, billing period dates, and recording minutes consumed.
              Orders and payment details are collected and processed by{" "}
              <strong>Paddle.com</strong> as Merchant of Record under{" "}
              <a
                className="text-link"
                href="https://www.paddle.com/legal/privacy"
                target="_blank"
                rel="noopener noreferrer"
              >
                Paddle&rsquo;s Privacy Notice
              </a>
              —payment card numbers are never stored on ClientBrief servers.
            </li>
            <li>
              <strong>Technical &amp; product analytics data:</strong> Standard
              request logs, error telemetry, and privacy-scoped product usage
              events needed to keep the service reliable.
            </li>
          </ul>
        </section>

        <section>
          <h2>2. How We Use Your Information</h2>
          <ul>
            <li>
              Authenticate users, manage Clerk agency organizations, and enforce
              per-organization and private-meeting access controls.
            </li>
            <li>
              Transcribe uploaded meeting recordings and generate source-cited
              project briefs, scope items, decisions, and follow-up drafts.
            </li>
            <li>
              Host white-labeled client intake forms and revocable brief review
              portals created by your workspace administrators.
            </li>
            <li>
              Manage workspace free trials, paid subscriptions, and shared
              recording allowances.
            </li>
            <li>
              Maintain security, prevent abuse, troubleshoot issues, and respond
              to support requests.
            </li>
          </ul>
          <p>
            We do not sell your personal information, share your client content
            with data brokers, or use your uploaded recordings, transcripts, or
            project briefs for advertising.
          </p>
        </section>

        <section>
          <h2>3. Zero-Knowledge Encryption &amp; Third-Party Audio Purge</h2>
          <p>
            Workspaces can enable ClientBrief&rsquo;s{" "}
            <strong>Zero-Knowledge Encryption Vault</strong> in Settings:
          </p>
          <ul>
            <li>
              <strong>Client-side AES-256-GCM encryption:</strong> Transcripts,
              briefs, decisions, tasks, follow-up drafts, and shared client
              review/intake payloads are encrypted in your browser using a
              workspace key wrapped via PBKDF2-SHA256 (600,000 iterations). Your
              passphrase, recovery key, and decrypted key never leave your
              browser memory.
            </li>
            <li>
              <strong>Immediate AssemblyAI purge:</strong> Third-party
              transcription jobs on AssemblyAI are deleted automatically as soon
              as transcription completes or fails.
            </li>
            <li>
              <strong>Optional zero audio retention:</strong> When auto-delete
              audio is enabled in your vault settings, raw recordings are also
              deleted from private Storage immediately after transcription.
            </li>
            <li>
              <strong>Ephemeral AI drafting:</strong> For encrypted workspaces,
              decrypted transcript text sent for AI brief drafting is processed
              strictly in memory and is never written to the database in
              plaintext.
            </li>
          </ul>
        </section>

        <section>
          <h2>4. Google Sign-In Data</h2>
          <p>
            When you sign in with Google, ClientBrief requests only basic
            profile information (your name, email address, and profile picture)
            to create and authenticate your account. We do not access your
            Google Drive, Gmail, Calendar, or other Google Workspace data.
          </p>
        </section>

        <section>
          <h2>5. Cookies &amp; Product Analytics</h2>
          <p>
            ClientBrief uses essential authentication cookies (via Clerk) to
            keep you signed in securely and protect API requests against
            cross-site request forgery. We use PostHog proxied through our own
            domain for basic product analytics with{" "}
            <strong>session replay disabled</strong> and automatic stripping of
            URL fragments (including <code>#token</code> and <code>#k</code>{" "}
            decryption keys). We do not run third-party advertising trackers.
          </p>
        </section>

        <section>
          <h2>6. Service Providers &amp; Sub-processors</h2>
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
              control (RLS), and private media storage.
            </li>
            <li>
              <strong>AssemblyAI:</strong> Speech-to-text transcription and
              language detection (jobs auto-deleted on completion).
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
              <strong>PostHog:</strong> Privacy-conscious product analytics
              (session replay disabled).
            </li>
          </ul>
        </section>

        <section>
          <h2>7. Access Controls, Retention &amp; Deletion</h2>
          <p>
            All workspace data is isolated per organization via Postgres
            Row-Level Security (RLS), with optional per-meeting{" "}
            <strong>Private</strong> visibility restricted to the uploader and
            workspace admins. Administrators can revoke client review/intake
            links at any time and delete recordings, meetings, or projects from
            the workspace.
          </p>
          <p>
            We retain account and workspace data while your workspace remains
            active or as required by law (such as tax and billing records
            retained by Paddle). When you delete a meeting or request account
            deletion, we purge associated recordings, transcripts, outputs, and
            links from active systems promptly.
          </p>
        </section>

        <section>
          <h2>8. Your Privacy Rights (GDPR, CCPA &amp; DPDP)</h2>
          <p>
            Depending on your location (including the EU/UK under GDPR,
            California under CCPA/CPRA, and India under the DPDP Act), you have
            the right to access, correct, export, restrict, or delete your
            personal data, and to withdraw consent where processing is based on
            consent. You can export your transcripts, briefs, and tasks directly
            inside ClientBrief, or email{" "}
            <a className="text-link" href="mailto:avunorstudio@gmail.com">
              avunorstudio@gmail.com
            </a>{" "}
            to exercise any privacy request. We respond within 30 days.
          </p>
        </section>

        <section>
          <h2>9. Security &amp; Contact</h2>
          <p>
            We protect your data using HTTPS/TLS with HSTS, tenant-isolated
            database policies, scoped authentication tokens, and our optional
            client-side Zero-Knowledge Vault. For privacy questions, also review
            our{" "}
            <Link className="text-link" href="/terms">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link className="text-link" href="/refund-policy">
              Refund Policy
            </Link>
            , or contact <strong>Avunor Studio</strong> at{" "}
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
