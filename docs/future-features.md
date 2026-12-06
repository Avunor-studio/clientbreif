# ClientBrief Future Features

Planned feature improvements organized by priority and product area.

## 1. Close the Client Approval & Notification Loop

- **Client review notifications**: When a client approves a brief, requests changes, or submits an intake form, email the agency's designated project contact via a Supabase Edge Function. Include the decision and a link to the signed-in meeting workspace, using the saved response ID to prevent duplicate sends on retry.
- **Pending approval digest**: Use Supabase Cron to send agency admins a weekday summary of briefs still awaiting review or expiring within 48 hours.
- **Slack notifications**: Let each agency connect a Slack channel to receive approval, intake submission, and change-request updates.
- **Client approval links for scope changes (Change Orders)**: Extend the immutable `/review#token=...` approval flow to confirmed scope changes—including optional budget and timeline impact—so clients can formally approve change orders.
- **Direct follow-up email sending**: Send generated follow-up drafts and review links directly from ClientBrief (with a preview and confirmation step) instead of manual copy-paste.

## 2. Smarter Meeting & Project Workflows *(Implemented)*

- **Version diffing**: Side-by-side/inline comparison between `output_versions` in the meeting editor (`src/lib/version-diff.ts`, `src/components/version-diff-view.tsx`) showing word-level prose diffs, added/removed brief items and decisions, and task field changes.
- **Audio/video citation timestamp seek**: Clicking any transcript citation in the brief, decisions, or tasks jumps both the media player and the transcript scroll container directly to the cited segment and highlights it during playback.
- **Cross-meeting project memory & search**: Search across all transcripts, briefs, decisions, tasks, and intake answers inside a project, plus an AI-assisted cited Q&A panel (`GET /api/projects/:id/search`, `POST /api/projects/:id/ask`).
- **Custom agency brief & intake templates**: Workspace admins can create reusable templates in Settings with starter presets (Brand Identity & Design, Web & Product Build, Paid Media & Growth), custom brief sections, and custom intake questions (`supabase/migrations/20261203120000_workflows_and_client_portal.sql`).
- **Multi-language transcription**: Upload supports AssemblyAI automatic language detection (`language_mode: "auto"`) and generating briefs in either English or the detected spoken language (`output_language`).

## 3. Client Portal & Export Polish *(Implemented)*

- **White-label agency branding**: Workspace admins can configure agency display name, HTTPS logo URL, accent color, and custom footer note in Settings, applied to `/review`, `/intake`, and exported PDFs.
- **Branded PDF export**: Download formatted, multi-page PDFs for saved briefs (`/api/meetings/:id/export?format=pdf&version=...`, including client review/approval status) and confirmed scope change orders (`/api/projects/:id/change-order-pdf?runId=...`).
- **Section-level client comments**: External reviewers on `/review` can attach item- and section-level comments directly to Overview, Scope, Deliverables, Requirements, Custom Sections, and Open Questions.

> **Database setup note**: Apply `supabase/migrations/20261203120000_workflows_and_client_portal.sql` to your Supabase project before using custom templates, white-label branding, multi-language mode, or section-level review comments.

## 4. Integrations & Growth

- **Task export & sync**: Push verified, cited tasks (with owner, deadline, and timestamp back-link) to Linear, Jira, Asana, or Notion.
- **Calendar & cloud recording import**: Import recordings directly from Zoom, Google Drive, or Google Meet instead of requiring manual file uploads.
- **Self-serve billing & usage**: Replace the manual SQL pilot approval flow (`private.approve_pilot`) with Clerk Billing or Stripe Checkout tied to `private.workspace_plans` for automated upgrades and monthly recording-minute renewals.
