-- Features 2 & 3: custom brief/intake templates, multi-language support,
-- white-label client portal branding, and section-level client review comments.

create table public.workspace_branding (
  organization_id text primary key,
  display_name text not null default '' check (length(display_name) <= 120),
  logo_url text not null default '' check (length(logo_url) <= 500 and (logo_url = '' or logo_url ~ '^https://')),
  accent_color text not null default '#111111' check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  footer_note text not null default '' check (length(footer_note) <= 300),
  updated_at timestamptz not null default now()
);

alter table public.workspace_branding enable row level security;
revoke all on public.workspace_branding from public, anon, authenticated;
grant select on public.workspace_branding to authenticated;
grant all on public.workspace_branding to service_role;
create policy tenant_read on public.workspace_branding
  for select to authenticated
  using (organization_id = (select private.org_id()));

create table public.workspace_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 500),
  brief_sections jsonb not null default '[]'::jsonb
    check (jsonb_typeof(brief_sections) = 'array' and octet_length(brief_sections::text) <= 20000),
  intake_questions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(intake_questions) = 'array' and octet_length(intake_questions::text) <= 20000),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create index workspace_templates_org on public.workspace_templates(organization_id, created_at desc);
create unique index workspace_templates_one_default on public.workspace_templates(organization_id) where is_default;

alter table public.workspace_templates enable row level security;
revoke all on public.workspace_templates from public, anon, authenticated;
grant select on public.workspace_templates to authenticated;
grant all on public.workspace_templates to service_role;
create policy tenant_read on public.workspace_templates
  for select to authenticated
  using (organization_id = (select private.org_id()));

alter table public.projects add column template_id uuid;
alter table public.projects
  add constraint projects_template_fk
  foreign key (template_id, organization_id)
  references public.workspace_templates(id, organization_id);
grant insert (template_id), update (template_id) on public.projects to authenticated;
create index projects_template_idx on public.projects(template_id, organization_id) where template_id is not null;

alter table public.intake_links add column template_id uuid references public.workspace_templates(id) on delete set null;
grant select (template_id) on public.intake_links to authenticated;
create index intake_links_template_idx on public.intake_links(template_id) where template_id is not null;

alter table public.intake_responses
  add column custom_answers jsonb not null default '{}'::jsonb
  check (jsonb_typeof(custom_answers) = 'object' and octet_length(custom_answers::text) <= 32000);

alter table public.processing_runs add column template_id uuid references public.workspace_templates(id) on delete set null;
create index processing_template on public.processing_runs(template_id) where template_id is not null;

alter table public.meetings
  add column language_mode text not null default 'en' check (language_mode in ('en', 'auto')),
  add column detected_language text,
  add column output_language text not null default 'en' check (output_language in ('en', 'source'));

alter table public.review_responses
  add column section_comments jsonb not null default '[]'::jsonb
  check (jsonb_typeof(section_comments) = 'array' and octet_length(section_comments::text) <= 20000);

-- Replace RPCs cleanly (drop prior signatures first so defaults do not create ambiguous overloads).
drop function if exists public.commit_transcript(uuid, jsonb, numeric);
create function public.commit_transcript(
  p_run uuid,
  p_segments jsonb,
  p_duration numeric,
  p_detected_language text default null
) returns boolean
language plpgsql set search_path='' as $$
declare r public.processing_runs; m public.meetings;
begin
  select * into r from public.processing_runs where id = p_run;
  select * into m from public.meetings where id = r.meeting_id for update;
  if r.status <> 'active' or m.deleted_at is not null or m.recording_deleted or m.id is null then
    return false;
  end if;
  if m.transcript_revision = 0 then
    insert into public.transcript_segments(id, organization_id, meeting_id, speaker, start_ms, end_ms, text)
    select (s->>'id')::uuid, r.organization_id, r.meeting_id, s->>'speaker', (s->>'start_ms')::integer, (s->>'end_ms')::integer, s->>'text'
    from jsonb_array_elements(p_segments) s;
    update public.meetings
    set transcript_revision = 1,
        duration_seconds = p_duration,
        detected_language = coalesce(nullif(btrim(p_detected_language), ''), detected_language),
        status = 'transcript_ready',
        error = null
    where id = m.id;
  end if;
  update public.processing_runs set status = 'completed', finished_at = now() where id = r.id;
  return true;
end $$;
revoke all on function public.commit_transcript(uuid, jsonb, numeric, text) from public, anon, authenticated;
grant execute on function public.commit_transcript(uuid, jsonb, numeric, text) to service_role;

drop function if exists public.submit_review(text, text, text, text, text);
create function public.submit_review(
  p_hash text,
  p_name text,
  p_email text,
  p_decision text,
  p_comments text,
  p_section_comments jsonb default '[]'::jsonb
) returns jsonb
language plpgsql set search_path='' as $$
declare l public.review_links; r public.review_responses;
begin
  select * into l from public.review_links where token_hash = p_hash for update;
  if l.id is null or l.revoked_at is not null or l.expires_at <= now()
    or not exists (
      select 1 from public.output_versions v
      join public.meetings m on m.id = v.meeting_id
      where v.id = l.version_id and m.deleted_at is null
    ) then
    raise exception 'Review link expired or unavailable';
  end if;
  select * into r from public.review_responses where link_id = l.id;
  if r.id is not null then
    return to_jsonb(r);
  end if;
  insert into public.review_responses(organization_id, link_id, name, email, decision, comments, section_comments)
  values (l.organization_id, l.id, p_name, p_email, p_decision, p_comments, coalesce(p_section_comments, '[]'::jsonb))
  returning * into r;
  return to_jsonb(r);
end $$;
revoke all on function public.submit_review(text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_review(text, text, text, text, text, jsonb) to service_role;

drop function if exists public.submit_intake(text, text, text, jsonb);
create function public.submit_intake(
  p_hash text,
  p_name text,
  p_email text,
  p_answers jsonb,
  p_custom_answers jsonb default '{}'::jsonb
) returns uuid
language plpgsql set search_path='' as $$
declare l public.intake_links; response_id uuid;
begin
  select * into l from public.intake_links where token_hash = p_hash for update;
  if l.id is null or l.revoked_at is not null or l.expires_at <= now() then
    raise exception 'Intake link expired or unavailable';
  end if;
  select id into response_id from public.intake_responses where link_id = l.id;
  if response_id is not null then
    return response_id;
  end if;
  insert into public.intake_responses(organization_id, project_id, link_id, name, email, answers, custom_answers)
  values (l.organization_id, l.project_id, l.id, p_name, p_email, p_answers, coalesce(p_custom_answers, '{}'::jsonb))
  returning id into response_id;
  return response_id;
end $$;
revoke all on function public.submit_intake(text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.submit_intake(text, text, text, jsonb, jsonb) to service_role;

drop function if exists public.claim_generation(text, uuid, uuid);
create function public.claim_generation(
  p_org text,
  p_meeting uuid,
  p_intake uuid default null,
  p_template uuid default null
) returns jsonb
language plpgsql set search_path='' as $$
declare r jsonb; old_run public.processing_runs;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org, 0));
  if p_intake is not null and not exists (
    select 1 from public.intake_responses i
    join public.meetings m on m.project_id = i.project_id and m.organization_id = i.organization_id
    where i.id = p_intake and m.id = p_meeting and i.organization_id = p_org
  ) then
    raise exception 'Intake unavailable for this project';
  end if;
  if p_template is not null and not exists (
    select 1 from public.workspace_templates t
    where t.id = p_template and t.organization_id = p_org
  ) then
    raise exception 'Template unavailable for this workspace';
  end if;
  select * into old_run from public.processing_runs
  where meeting_id = p_meeting and organization_id = p_org and status = 'active';
  if old_run.id is not null and (
    old_run.kind <> 'generate'
    or old_run.intake_response_id is distinct from p_intake
    or old_run.template_id is distinct from p_template
  ) then
    raise exception 'Wait for the current processing stage to finish';
  end if;
  r := public.claim_run(p_org, p_meeting, 'generate');
  update public.processing_runs
  set intake_response_id = p_intake, template_id = p_template
  where id = (r->>'id')::uuid
  returning to_jsonb(processing_runs.*) into r;
  return r;
end $$;
revoke all on function public.claim_generation(text, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_generation(text, uuid, uuid, uuid) to service_role;
