import { getImageProps } from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUpRight,
  AudioLines,
  Check,
  ChevronDown,
  FileCheck2,
  FilePenLine,
  Upload,
} from "lucide-react";
import { MarketingLayout, WorkspaceCta } from "@/components/marketing";
import {
  DocumentStack3D,
  Hero3DStage,
  HeroSection3D,
  TiltCard3D,
} from "@/components/motion-3d";
import { OutputDemo } from "@/components/output-demo";
import { TranscriptWalkthrough } from "@/components/transcript-walkthrough";
import { publicMetadata } from "@/lib/seo";
import "./homepage.css";

const title =
  "ClientBrief — AI Meeting Transcription & Approved Project Briefs for Agencies";
const description =
  "Turn recorded client meetings and intake answers into source-cited project briefs, version diffs, tasks, branded PDFs, and 7-day revocable client approval links.";

export const metadata = publicMetadata(title, description, "/", [
  "AI meeting transcription for agencies",
  "client brief generator",
  "client approval software",
  "scope creep detection",
  "agency project handoff",
]);

const steps = [
  {
    icon: Upload,
    title: "Upload or collect intake",
    text: "Add an audio or video recording in English or auto-detected languages, alongside optional pre-call client intake answers.",
    detail: "MP3, WAV, M4A, MP4, WebM · Up to 250 MB / 60 min",
  },
  {
    icon: AudioLines,
    title: "Verify every transcript line",
    text: "Search across speakers and phrases, jump the player to any cited timestamp, and save speaker or text corrections first.",
    detail: "English & multi-language detection",
  },
  {
    icon: FilePenLine,
    title: "Draft and compare versions",
    text: "Generate source-cited briefs using custom agency templates, compare saved versions with inline diffs, and search project memory.",
    detail: "Cited timestamps & intake sources",
  },
  {
    icon: FileCheck2,
    title: "Share for white-label approval",
    text: "Send a 7-day revocable link under your agency branding. Clients leave section comments and approve or export branded PDFs.",
    detail: "Immutable versions · Branded PDF",
  },
];

const comparisonRows = [
  [
    "Source citations per brief item",
    "Every scope item, decision, and task cites exact transcript timestamps or intake answers",
    "Unverified summary bullets",
    "Manual copy-paste",
  ],
  [
    "Human review before sharing",
    "Transcript and draft edits happen internally; clients only see explicitly shared versions",
    "Bot often emails raw notes automatically",
    "Manual doc cleanup",
  ],
  [
    "Client approval & comments",
    "7-day revocable link with section-level client comments locked to one version",
    "No formal version sign-off",
    "Scattered email threads",
  ],
  [
    "Scope-creep tracking",
    "Compares later calls against approved brief baselines and exports Change Order PDFs",
    "None",
    "Manual spreadsheet tracking",
  ],
  [
    "White-label portals & PDFs",
    "Custom agency logo, display name, accent color, and branded Brief & Change Order PDFs",
    "Third-party vendor branding",
    "Manual formatting",
  ],
  [
    "Multi-language calls",
    "Automatic language detection with English or source-language brief output",
    "Varies by tier",
    "External translation",
  ],
] as const;

const questions = [
  [
    "What is ClientBrief and who is it built for?",
    "ClientBrief is a post-meeting workspace built for client-facing creative, web, and marketing agencies. It turns recorded discovery and kickoff calls into transcript-cited project briefs, action items, scope-change comparisons, and client-approved handoffs.",
  ],
  [
    "How does AI meeting transcription work?",
    "Upload an MP3, WAV, M4A, MP4, or WebM file up to 250 MB and 60 minutes. Choose fixed English or automatic multi-language detection. ClientBrief produces a speaker-labeled transcript with clickable timestamps so your team can correct speakers and wording before drafting outputs.",
  ],
  [
    "Can ClientBrief translate non-English calls into English briefs?",
    "Yes. When uploading a recording, select Auto-detect language for spoken transcription and choose English for the brief output language (or keep the detected spoken language).",
  ],
  [
    "Can clients approve a project brief or leave section feedback without an account?",
    "Yes. An agency admin creates a 7-day revocable review link for an exact saved brief version. Clients open the link without logging in, add comments on specific scope items, deliverables, or open questions, and submit their approval or change request.",
  ],
  [
    "What stays private inside the agency workspace?",
    "Client review links expose only the shared brief version and your agency branding. Raw recordings, full transcripts, internal task lists, project memory search, and other client projects never leave the authenticated workspace.",
  ],
  [
    "Can we customize brief sections, intake forms, and branding?",
    "Yes. Workspace admins can configure white-label branding (agency name, HTTPS logo, accent color, and custom footer) for /review, /intake, and PDF exports, plus reusable brief and intake templates for different service lines.",
  ],
  [
    "Which export formats are supported?",
    "Export transcripts as plain text (TXT), project briefs as Markdown or branded PDF (including client sign-off records), tasks as CSV, and confirmed scope changes as Change Order PDFs.",
  ],
  [
    "How much does ClientBrief cost?",
    "Every new agency workspace starts with a 14-day free trial and 60 shared recording minutes with no credit card required. Paid Agency Workspaces are US$29 per workspace per month.",
  ],
] as const;

const { props: workspacePreview } = getImageProps({
  src: "/images/clientbrief-meeting-workspace.jpg",
  alt: "ClientBrief workspace showing recording playback, speaker-labeled transcript, and editable project brief",
  width: 1200,
  height: 690,
  sizes: "(max-width: 900px) calc(100vw - 86px), (max-width: 1192px) calc(100vw - 122px), 1070px",
  loading: "eager",
  fetchPriority: "high",
});

export default function Home() {
  return (
    <MarketingLayout
      path="/"
      title={title}
      description={description}
      schemaOptions={{ faqs: questions }}
    >
      <HeroSection3D>
        <p className="home-audience">For client-facing agencies</p>
        <h1>
          <span>Turn client calls into</span>{" "}
          <span>approved project briefs.</span>
        </h1>
        <p className="home-intro">
          Upload a meeting recording. Verify the transcript, edit the source-cited
          draft, and share a white-labeled brief for client sign-off.
        </p>
        <div className="home-actions">
          <Link className="btn btn-primary" href="/app" prefetch={false}>
            Create a workspace <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
          <a className="btn btn-outline" href="#outputs">
            See an example <ArrowDown size={15} aria-hidden="true" />
          </a>
        </div>
        <Hero3DStage>
          <picture>
            <source
              media="(max-width: 640px)"
              srcSet="/images/clientbrief-meeting-workspace-mobile.jpg"
              width={354}
              height={390}
            />
            <img {...workspacePreview} />
          </picture>
        </Hero3DStage>
      </HeroSection3D>

      <section className="definition-band" aria-labelledby="what-is-clientbrief">
        <div className="site-width definition-grid">
          <div className="definition-copy">
            <h2 id="what-is-clientbrief">What is ClientBrief?</h2>
            <p>
              ClientBrief is a post-meeting workspace for agencies that transforms
              client recordings and intake forms into source-cited project briefs,
              version diffs, action items, scope-change comparisons, and branded
              PDFs. Every claim links back to its transcript timestamp or intake
              answer, and clients approve immutable brief versions through
              seven-day revocable links without creating an account.
            </p>
          </div>
          <dl className="definition-facts">
            <div>
              <dt>Recording limits</dt>
              <dd>Up to 250 MB / 60 min (MP3, WAV, M4A, MP4, WebM)</dd>
            </div>
            <div>
              <dt>Languages &amp; exports</dt>
              <dd>English or auto-detect · Branded PDF, MD, CSV, TXT</dd>
            </div>
            <div>
              <dt>Trial &amp; pricing</dt>
              <dd>14-day trial (60 min) · US$29 / workspace / month</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="site-width home-section home-outputs" id="outputs">
        <div className="section-heading home-section-heading">
          <div>
            <p className="eyebrow">Website discovery example</p>
            <h2>See how a conversation becomes a brief.</h2>
          </div>
          <p>
            Start with one moment from the call, then explore the drafts your
            team can edit, compare, and save.
          </p>
        </div>
        <TranscriptWalkthrough />
        <OutputDemo />
      </section>

      <section className="home-workflow" id="workflow">
        <div className="site-width home-section">
          <div className="home-section-heading">
            <h2>From recording to client approval.</h2>
            <p>
              Review what was said, decide what goes into the brief, and keep
              the approved version with the project.
            </p>
          </div>
          <DocumentStack3D />
          <ol className="workflow-cards">
            {steps.map(({ icon: Icon, title, text, detail }) => (
              <li key={title}>
                <TiltCard3D>
                  <span className="workflow-icon">
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                  <span className="workflow-detail">{detail}</span>
                </TiltCard3D>
              </li>
            ))}
          </ol>
          <Link className="text-link" href="/how-it-works">
            Explore the full workflow <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section className="site-width home-section home-comparison" id="comparison">
        <div className="home-section-heading">
          <p className="eyebrow">Why agencies switch</p>
          <h2>ClientBrief vs. generic note-takers and manual docs.</h2>
          <p>
            Generic call recorders stop at meeting summaries. ClientBrief carries
            discovery calls through client sign-off and scope control.
          </p>
        </div>
        <div className="comparison-table-wrap">
          <table className="comparison-table">
            <thead>
              <tr>
                <th scope="col">Capability</th>
                <th scope="col">ClientBrief</th>
                <th scope="col">Generic AI note-takers</th>
                <th scope="col">Manual docs &amp; email</th>
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map(([feature, cb, generic, manual]) => (
                <tr key={feature}>
                  <th scope="row">{feature}</th>
                  <td>{cb}</td>
                  <td>{generic}</td>
                  <td>{manual}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="site-width home-section home-faq" id="faq">
        <div className="home-section-heading">
          <h2>Frequently asked questions.</h2>
          <p>Recording formats, multi-language support, client review, exports, and pricing.</p>
        </div>
        <div className="faq-list">
          {questions.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <ChevronDown size={17} aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
        <div className="home-faq-links">
          <Link className="text-link" href="/how-it-works#recordings">
            <Check size={15} aria-hidden="true" /> Read about recordings and data
          </Link>
          <Link className="text-link" href="/for-agencies">
            See agency use cases <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
          <Link className="text-link" href="/pricing">
            See plans <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
        <p className="freshness-note">Last updated December 2026</p>
      </section>
      <WorkspaceCta />
    </MarketingLayout>
  );
}
