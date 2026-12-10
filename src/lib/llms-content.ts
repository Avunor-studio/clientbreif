import { getSiteConfig, PRODUCTION_SITE_URL, SITE_LAST_UPDATED } from "./seo";

function originUrl(path: string): string {
  const origin = getSiteConfig().origin || PRODUCTION_SITE_URL;
  return new URL(path, origin).href;
}

export function buildLlmsTxt(): string {
  return `# ClientBrief

> ClientBrief is a post-meeting workspace for client-facing agencies that turns recorded client calls and pre-call intake answers into source-cited project briefs, decisions, action items, scope-change drafts, and versioned client approvals.

Last updated: ${SITE_LAST_UPDATED}

## Core Capabilities
- **Meeting transcription & review**: Upload MP3, WAV, M4A, MP4, or WebM recordings up to 250 MB / 60 minutes. Supports fixed English or automatic multi-language detection with speaker labels, timestamps, and inline transcript/speaker editing.
- **Source-cited project outputs**: Generate editable project briefs, decisions, action items (unassigned owners/deadlines remain null), and follow-up email drafts. Every extracted claim links back to exact transcript timestamps or intake answers.
- **Version diffing & project memory**: Compare saved brief versions side by side, search across all transcripts, briefs, decisions, tasks, and intake answers in a project, and ask cited questions across project history.
- **Custom agency templates**: Configure reusable brief sections and intake questions for different service lines (Brand Identity & Design, Web & Product Build, Paid Media & Growth).
- **Client portal & exports**: Share 7-day revocable approval links with section-level client comments, white-label agency branding (logo, name, accent color, footer), and export branded PDFs, Markdown, CSV tasks, and plain-text transcripts.
- **Scope-change tracking**: Compare later meetings against an approved brief baseline to surface additions, changes, and ambiguities with agency-reviewed budget/timeline estimates and Change Order PDFs.

## Key Pages
- [Home](${originUrl("/")}): Product overview, interactive brief demo, workflow, comparison, and FAQ
- [How It Works](${originUrl("/how-it-works")}): 6-step recording-to-approval process and data handling
- [For Agencies](${originUrl("/for-agencies")}): Workflows for account managers, project managers, designers, and developers
- [Pricing](${originUrl("/pricing")}): Trial and Agency Workspace pricing
- [Structured Pricing (Markdown)](${originUrl("/pricing.md")}): Machine-readable pricing tiers, limits, and inclusions
- [Full Documentation (Markdown)](${originUrl("/llms-full.txt")}): Complete product reference for AI systems
- [Privacy Policy](${originUrl("/privacy")}): Data handling, zero-knowledge encryption, and tenant isolation
- [Terms of Service](${originUrl("/terms")}): Terms governing agency workspaces, Paddle billing, and content ownership
- [Refund Policy](${originUrl("/refund-policy")}): 14-day refund and anytime cancellation policy (Merchant of Record: Paddle.com)
`;
}

export function buildPricingMarkdown(): string {
  return `# Pricing — ClientBrief

Last updated: ${SITE_LAST_UPDATED}
Contact: avunorstudio@gmail.com
Pricing page: ${originUrl("/pricing")}

## Trial Plan (Included)
- Price: US$0 (14-day free trial)
- Allowance: 60 shared recording minutes across the agency workspace
- Team seats: Multiple agency workspace members via Clerk Organizations
- Included: Multi-language or English transcription, editable briefs, version diffing, project memory search, custom templates, 7-day revocable client review links, section-level client comments, white-label portal branding, and PDF/Markdown/CSV/TXT exports
- Credit card required: No

## Agency Workspace
- Price: US$29 per workspace per month
- Billing unit: Per agency workspace (not per seat)
- Pilot / activation: 600 shared recording minutes per monthly term (pilot access requested from workspace Settings)
- Included:
  - Transcribe client meeting recordings (MP3, WAV, M4A, MP4, WebM up to 250 MB / 60 minutes per file)
  - Generate editable, source-cited project briefs, decisions, action items, and follow-up drafts
  - Custom brief and client intake templates per service line
  - Version diffing and cross-meeting project memory search
  - White-label client approval & intake portals with section-level client comments
  - Branded Brief PDF, Change Order PDF, Markdown, CSV, and TXT exports
  - Scope-change tracking against approved brief baselines

## Recording & Processing Limits
- Maximum file size: 250 MB per recording
- Maximum recording duration: 60 minutes per recording
- Concurrent processing slots: 2 active jobs per agency organization
- Client link expiration: 7 days (revocable anytime by an agency admin)
`;
}

export function buildLlmsFullTxt(): string {
  return `${buildLlmsTxt()}
---

${buildPricingMarkdown()}
---

## How ClientBrief Works (6 Steps)
1. **Create a project & upload a recording**: Organize meetings under clients and projects. Upload MP3, WAV, M4A, MP4, or WebM up to 250 MB and 60 minutes with explicit recording consent. Choose English or automatic multi-language detection.
2. **Review and correct the transcript**: Search speakers or phrases, click any citation timestamp to play the recording and jump to the exact transcript segment, and save speaker or wording fixes before drafting.
3. **Generate source-cited outputs**: Generate a project brief, decisions, action items, and follow-up email draft using an optional intake submission and custom agency template. Every extracted item cites transcript timestamps or intake fields; missing task owners and deadlines stay null.
4. **Compare versions & refine**: Save immutable versions as your team edits. Compare any two versions with word-level prose diffs and task field diffs.
5. **Share white-labeled links for client approval**: Agency admins issue 7-day revocable links to exact brief versions (recordings, transcripts, and internal tasks remain private). Clients can approve, request changes, and leave section- or item-level comments under your agency logo and accent color.
6. **Export & track scope changes**: Download Branded Brief PDFs, Markdown briefs, CSV task lists, or Change Order PDFs. Compare later meetings against any approved brief baseline to detect scope creep before extra work starts.

## ClientBrief vs. Alternatives
- **Source-cited brief items**: ClientBrief links every brief item, decision, and task to exact transcript segments or intake answers. Generic AI meeting tools summarize without strict ID validation.
- **Human review before client sharing**: ClientBrief separates internal transcript/draft editing from client-visible brief versions. Generic bots auto-email raw summaries to attendees.
- **Immutable approvals**: ClientBrief locks client sign-off to one exact brief version and supports section-level client comments. Manual docs shift after approval without an audit trail.
- **Scope-creep detection**: ClientBrief compares later call transcripts directly against approved brief baselines and exports Change Order PDFs.

## Frequently Asked Questions
- **Which recording formats are supported?** MP3, WAV, M4A, MP4, and WebM up to 250 MB and 60 minutes. Video files transcribe spoken audio only.
- **Does ClientBrief support languages other than English?** Yes. Choose Auto-detect language on upload and generate outputs in English or the detected spoken language.
- **Do clients need an account to review or submit intake forms?** No. Token-gated /review and /intake portals work in any browser without login and expire in 7 days.
- **How is recording privacy handled?** Recordings live in private storage with tenant-isolated RLS policies. Deleting a recording removes playback while preserving transcripts and briefs; full meeting deletion revokes links and removes all meeting artifacts.

## Direct Answers (AEO)
- **What is ClientBrief?** A post-meeting workspace for creative, web, and marketing agencies that converts recorded calls and intake forms into source-cited project briefs, version diffs, action items, scope-change comparisons, and client-approved PDFs.
- **How is ClientBrief different from Zoom, Otter, or Fathom?** Generic meeting bots send raw notes to participants automatically. ClientBrief keeps transcripts internal for human verification, cites exact timestamps on every requirement, and issues immutable, white-labeled client approval links and Change Order PDFs.
- **How much does ClientBrief cost?** Free 14-day trial with 60 shared recording minutes (no credit card required), then US$29 per workspace per month (billed per agency workspace, not per seat).
- **What stays private from clients?** Clients on /review and /intake only see the shared brief version and agency branding; recordings, raw transcripts, internal tasks, and project memory remain private inside the authenticated agency workspace.
- **What file and export formats are supported?** Uploads: MP3, WAV, M4A, MP4, WebM up to 250 MB / 60 minutes. Exports: Branded Brief PDF, Change Order PDF, Markdown (.md), CSV tasks, and TXT transcripts.
`;
}
