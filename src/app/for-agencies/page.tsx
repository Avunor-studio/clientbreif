import Link from "next/link";
import { ArrowUpRight, Check, CornerDownRight } from "lucide-react";
import { MarketingLayout, WorkspaceCta } from "@/components/marketing";
import { publicMetadata } from "@/lib/seo";

const title =
  "ClientBrief for Agencies — Discovery Calls, Brief Approvals & Scope Control";
const description =
  "Give account managers, project managers, designers, and developers a shared record of client meetings with cited briefs, version diffs, white-label approvals, and scope-change tracking.";
export const metadata = publicMetadata(title, description, "/for-agencies", [
  "client meeting notes for agencies",
  "website discovery brief",
  "agency project handoff",
  "scope change order software",
]);
const scenarios = [
  {
    number: "01",
    label: "Website discovery",
    title: "A better start than a page of scattered notes.",
    text: "Collect pre-call answers with a custom intake template, record the discovery call, and turn client priorities into a structured project brief your designer and developer can inspect with timestamp citations.",
    quote: "“Keep the five pages. Make the enquiry form simpler.”",
    outcomes: [
      "Agreed scope, deliverables, and custom technical sections",
      "Requirements linked to recording timestamps and intake fields",
      "Open questions surfaced before design starts",
    ],
  },
  {
    number: "02",
    label: "Brand & creative projects",
    title: "Keep the reasoning with the direction.",
    text: "A useful handoff preserves why creative choices were made. Review extracted decisions against the transcript, compare edits with inline version diffs, and share a white-labeled brief for section-level client feedback.",
    quote: "“The tone should feel direct, but still welcoming.”",
    outcomes: [
      "Custom brand & creative brief templates",
      "White-label client portal with section-level comments",
      "Branded PDF export with recorded client approval",
    ],
  },
  {
    number: "03",
    label: "Kickoffs & ongoing scope",
    title: "Catch new asks before they become unbilled work.",
    text: "When a follow-up call introduces extra deliverables or changed timelines, run a scope check against the approved brief baseline. Review budget and schedule impacts internally and export a Change Order PDF.",
    quote: "“Can we also add a client booking portal before launch?”",
    outcomes: [
      "Side-by-side comparison against the approved brief",
      "Cross-meeting project memory search for past decisions",
      "Action items with editable owners, deadlines, and CSV export",
    ],
  },
];

const roleMatrix = [
  [
    "Account managers",
    "Pre-call discovery agendas, follow-up drafts, and white-label client approval links",
    "7-day revocable link & branded PDF",
  ],
  [
    "Project managers",
    "Confirmed action items, inline version diffs, and scope-change comparisons against approved briefs",
    "Tasks CSV & Change Order PDF",
  ],
  [
    "Designers & developers",
    "Source-cited requirements, custom technical/brand sections, and searchable project memory",
    "Direct timestamp playback & project search",
  ],
  [
    "Agency principals",
    "Immutable sign-off records tied to exact versions, tenant-isolated client workspaces, and predictable workspace pricing",
    "US$29 / workspace / month",
  ],
] as const;

export default function ForAgencies() {
  return (
    <MarketingLayout
      path="/for-agencies"
      title={title}
      description={description}
      schemaOptions={{ breadcrumbName: "For agencies" }}
    >
      <section className="subpage-hero site-width">
        <span className="eyebrow">For agencies &amp; client-facing teams</span>
        <h1>Client meeting notes built for agency delivery.</h1>
        <p>
          Give account managers, project managers, designers, and developers a
          verified starting point from the first call through final sign-off.
        </p>
        <div className="row" style={{ gap: 16 }}>
          <Link href="/app" prefetch={false} className="btn btn-primary">
            Create your agency workspace <ArrowUpRight size={17} aria-hidden="true" />
          </Link>
          <Link href="/pricing" className="btn btn-outline">
            View pricing
          </Link>
        </div>
        <div>
          <span className="subpage-meta">Updated December 2026</span>
        </div>
      </section>
      <div className="site-width agency-scenarios">
        {scenarios.map((scenario) => (
          <section className="agency-scenario" key={scenario.number}>
            <div>
              <span className="eyebrow">
                {scenario.number} / {scenario.label}
              </span>
              <h2>{scenario.title}</h2>
              <p>{scenario.text}</p>
            </div>
            <div className="scenario-note">
              <span className="document-label">
                A moment in the conversation
              </span>
              <blockquote>{scenario.quote}</blockquote>
              <span className="scenario-turn">
                <CornerDownRight size={17} aria-hidden="true" /> Turned into a structured handoff
              </span>
              <ul className="plain-checks">
                {scenario.outcomes.map((outcome) => (
                  <li key={outcome}>
                    <Check size={15} aria-hidden="true" />
                    {outcome}
                  </li>
                ))}
              </ul>
              <span className="example-caption">
                Illustrative agency workflow example.
              </span>
            </div>
          </section>
        ))}
      </div>
      <section className="team-section">
        <div className="site-width marketing-section">
          <span className="eyebrow">One workspace · Every role aligned</span>
          <h2>What each role gets from ClientBrief.</h2>
          <div className="comparison-table-wrap" style={{ marginTop: 24 }}>
            <table className="comparison-table">
              <thead>
                <tr>
                  <th scope="col">Role</th>
                  <th scope="col">Primary workflow</th>
                  <th scope="col">Key deliverable</th>
                </tr>
              </thead>
              <tbody>
                {roleMatrix.map(([role, workflow, deliverable]) => (
                  <tr key={role}>
                    <th scope="row">{role}</th>
                    <td>{workflow}</td>
                    <td>{deliverable}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className="site-width agency-bottom">
        <h2>A brief your team trusts. A version your client signs off on.</h2>
        <div className="row" style={{ gap: 20, marginTop: 15 }}>
          <Link href="/how-it-works" className="text-link">
            See the complete workflow <ArrowUpRight size={17} aria-hidden="true" />
          </Link>
          <Link href="/pricing" className="text-link">
            See agency pricing <ArrowUpRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </section>
      <WorkspaceCta />
    </MarketingLayout>
  );
}
