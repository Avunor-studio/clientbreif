import Link from "next/link";
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  Download,
  FileText,
  ShieldCheck,
} from "lucide-react";
import {
  BriefPreview,
  MarketingLayout,
  WorkspaceCta,
} from "@/components/marketing";
import { publicMetadata } from "@/lib/seo";

const title =
  "How ClientBrief Works — Recording to Client Approval in 6 Steps";
const description =
  "See how ClientBrief turns multi-language or English client recordings and intake forms into cited project briefs, version diffs, branded PDFs, and revocable client approvals.";
export const metadata = publicMetadata(title, description, "/how-it-works", [
  "meeting recording to project brief",
  "multi-language meeting transcription",
  "client brief approval workflow",
  "version diffing project briefs",
]);
const steps = [
  {
    title: "Organize clients, templates, and recordings.",
    text: "Create your agency workspace, assign an optional service-line template, send a pre-call intake link, and upload your call recording in English or auto-detected languages.",
    detail: "MP3 · WAV · M4A · MP4 · WebM · Up to 250 MB and 60 minutes",
  },
  {
    title: "Verify speakers and jump to exact moments.",
    text: "Search the conversation, click any timestamp citation to jump playback and highlight the exact transcript segment, and save speaker or text corrections before drafting.",
    detail: "Supports English and AssemblyAI automatic language detection",
  },
  {
    title: "Generate a source-cited first draft.",
    text: "Generate a project brief, custom template sections, decisions, action items, and a follow-up draft in English or the detected spoken language. Every claim cites transcript segments or intake fields, while unstated owners and deadlines remain empty.",
    detail: "AI drafts stay inside the workspace until your team reviews and saves",
  },
  {
    title: "Edit, compare versions, and search project memory.",
    text: "Refine scope items and tasks, save immutable versions, and inspect inline word-level diffs between any two versions. Search across all meetings in a project or ask cited questions across project history.",
    detail: "Every saved version preserves a clean audit trail",
  },
  {
    title: "Collect white-labeled client approvals and section comments.",
    text: "An agency admin generates a seven-day revocable link to an exact brief version. Clients see your agency name, logo, and accent color, leave section- or item-level comments, and approve or request changes without logging in.",
    detail: "Recordings, transcripts, and internal tasks never leave the workspace",
  },
  {
    title: "Export branded PDFs and catch scope creep early.",
    text: "Download transcripts as TXT, briefs as Markdown or Branded PDF (with client sign-off records), and tasks as CSV. Compare follow-up calls against approved brief baselines to export Change Order PDFs.",
    detail: "Turn verbal scope changes into documented change requests",
  },
];
export default function HowItWorks() {
  return (
    <MarketingLayout
      path="/how-it-works"
      title={title}
      description={description}
      schemaOptions={{ breadcrumbName: "How it works", steps }}
    >
      <section className="subpage-hero site-width">
        <span className="eyebrow">How it works</span>
        <h1>From meeting recording to client approval.</h1>
        <p>
          Six deliberate steps built around human review, source citations, and
          immutable client sign-off.
        </p>
        <a href="#the-process" className="text-link">
          Follow the process <ArrowDown size={16} aria-hidden="true" />
        </a>
        <div>
          <span className="subpage-meta">Updated December 2026</span>
        </div>
      </section>
      <section className="process-layout site-width" id="the-process">
        <div className="process-intro">
          <span className="eyebrow">The complete workflow</span>
          <h2>Built around human review.</h2>
          <BriefPreview compact />
        </div>
        <ol className="process-list">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="step-number">0{index + 1}</span>
              <div>
                <h2>{step.title}</h2>
                <p>{step.text}</p>
                <span className="process-detail">{step.detail}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section className="data-section" id="recordings">
        <div className="site-width marketing-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Recordings &amp; data</span>
              <h2>Know what you upload. Know what you share.</h2>
            </div>
            <p>
              Practical security and retention controls before bringing client
              conversations into your workspace.
            </p>
          </div>
          <div className="data-columns">
            <article>
              <ShieldCheck size={22} aria-hidden="true" />
              <h3>Agency access</h3>
              <p>
                Organization membership controls access to every client project.
                Administrators manage branding, templates, members, share links,
                and deletion. Members create meetings and edit project outputs.
              </p>
            </article>
            <article>
              <FileText size={22} aria-hidden="true" />
              <h3>Recording processing</h3>
              <p>
                Recordings stay in private tenant-isolated storage. External
                transcription and AI providers process recordings or transcripts
                to produce outputs; review provider terms before uploading
                confidential data.
              </p>
            </article>
            <article>
              <Download size={22} aria-hidden="true" />
              <h3>Retention &amp; deletion</h3>
              <p>
                Deleting only a recording removes playback while preserving
                transcripts and saved briefs. Full meeting deletion immediately
                revokes review links and queues provider and storage cleanup.
              </p>
            </article>
          </div>
          <div className="data-consent">
            <Check size={17} aria-hidden="true" />
            <p>
              Upload recordings only when you have permission to process them,
              including participant consent where required. Review and intake
              links expire in seven days and can be revoked anytime.
            </p>
          </div>
        </div>
      </section>
      <section className="site-width capability-detail">
        <h2>Everything needed from discovery to sign-off.</h2>
        <p>
          ClientBrief covers pre-call intake, multi-language transcription,
          custom templates, version diffs, project memory search, white-label
          portals, branded PDFs, and scope-change tracking in one workspace.
        </p>
        <div className="row" style={{ gap: 20 }}>
          <Link href="/for-agencies" className="text-link">
            See agency use cases <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
          <Link href="/pricing" className="text-link">
            View pricing <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </section>
      <WorkspaceCta />
    </MarketingLayout>
  );
}
