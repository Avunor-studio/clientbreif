-- Security audit & encryption gap hardening:
-- 1. Enforce private visibility even when created_by_user_id is null.
-- 2. Add zero-knowledge encryption support for client intake links & responses.
-- 3. Enforce strict encryption-mode matching in submit_review, submit_intake, and create_encrypted_review_link.
-- 4. Enforce revision, cleanup, active-run, and segment-ID invariants in save_encrypted_transcript & save_encrypted_version.

-- 1. Fix private visibility RLS on public.meetings
alter policy tenant_read on public.meetings using (
  organization_id = (select private.org_id())
  and deleted_at is null
  and (
    visibility = 'workspace'
    or created_by_user_id = nullif(btrim((select auth.jwt())->>'sub'), '')
    or (select private.is_admin())
  )
);

-- 2. Zero-knowledge client intake links
alter table public.intake_links
  add column if not exists encryption_version integer not null default 0 check (encryption_version in (0, 1)),
  add column if not exists wrapped_link_key text,
  add column if not exists wrapped_link_key_iv text;

grant select (encryption_version, wrapped_link_key, wrapped_link_key_iv)
  on public.intake_links to authenticated;

drop function if exists public.submit_intake(text, text, text, jsonb, jsonb);
create function public.submit_intake(
  p_hash text,
  p_name text,
  p_email text,
  p_answers jsonb,
  p_custom_answers jsonb default '{}'::jsonb,
  p_encrypted_payload text default null,
  p_iv text default null
) returns uuid
language plpgsql set search_path='' as $$
declare
  l public.intake_links;
  response_id uuid;
begin
  select * into l from public.intake_links where token_hash = p_hash for update;
  if l.id is null or l.revoked_at is not null or l.expires_at <= now() then
    raise exception 'Intake link expired or unavailable';
  end if;
  select id into response_id from public.intake_responses where link_id = l.id;
  if response_id is not null then
    return response_id;
  end if;
  if l.encryption_version = 1 then
    if p_encrypted_payload is null or p_iv is null then
      raise exception 'Encrypted intake links require an encrypted response';
    end if;
    insert into public.intake_responses(
      organization_id, project_id, link_id, name, email, answers, custom_answers,
      encryption_version, encrypted_payload, iv
    )
    values (
      l.organization_id, l.project_id, l.id, p_name, p_email, '{}'::jsonb, '{}'::jsonb,
      1, p_encrypted_payload, p_iv
    )
    returning id into response_id;
  else
    if p_encrypted_payload is not null or p_iv is not null then
      raise exception 'Unencrypted intake links do not accept encrypted payloads';
    end if;
    insert into public.intake_responses(
      organization_id, project_id, link_id, name, email, answers, custom_answers
    )
    values (
      l.organization_id, l.project_id, l.id, p_name, p_email, p_answers, coalesce(p_custom_answers, '{}'::jsonb)
    )
    returning id into response_id;
  end if;
  return response_id;
end $$;
revoke all on function public.submit_intake(text, text, text, jsonb, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.submit_intake(text, text, text, jsonb, jsonb, text, text) to service_role;

-- 3. Harden create_encrypted_review_link & submit_review
create or replace function public.create_encrypted_review_link(
  p_org text,
  p_meeting uuid,
  p_version uuid,
  p_hash text,
  p_payload text,
  p_iv text,
  p_wrapped_key text default null,
  p_wrapped_key_iv text default null
) returns jsonb
language plpgsql set search_path='' as $$
declare
  m public.meetings;
  l public.review_links;
begin
  if p_wrapped_key is null or p_wrapped_key_iv is null then
    raise exception 'Encrypted review links must include a workspace-wrapped link key';
  end if;
  select * into m from public.meetings
  where id = p_meeting and organization_id = p_org
  for update;
  if m.id is null or m.deleted_at is not null then
    raise exception 'Meeting unavailable';
  end if;
  if not exists (
    select 1 from public.output_versions v
    where v.id = p_version and v.meeting_id = p_meeting
      and v.organization_id = p_org
  ) then
    raise exception 'Version unavailable for sharing';
  end if;

  insert into public.review_links (
    organization_id, version_id, token_hash, expires_at,
    encryption_version, encrypted_brief_payload, encrypted_brief_iv,
    wrapped_link_key, wrapped_link_key_iv
  )
  values (
    p_org, p_version, p_hash, now() + interval '7 days',
    1, p_payload, p_iv,
    p_wrapped_key, p_wrapped_key_iv
  )
  returning * into l;

  return to_jsonb(l);
end $$;
revoke all on function public.create_encrypted_review_link(text, uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_encrypted_review_link(text, uuid, uuid, text, text, text, text, text) to service_role;

create or replace function public.submit_review(
  p_hash text,
  p_name text,
  p_email text,
  p_decision text,
  p_comments text,
  p_section_comments jsonb default '[]'::jsonb,
  p_encrypted_payload text default null,
  p_iv text default null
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
  if l.encryption_version = 1 then
    if p_encrypted_payload is null or p_iv is null then
      raise exception 'Encrypted review links require an encrypted response';
    end if;
    insert into public.review_responses (
      organization_id, link_id, name, email, decision, comments, section_comments,
      encryption_version, encrypted_payload, iv
    )
    values (
      l.organization_id, l.id, p_name, p_email, p_decision, '', '[]'::jsonb,
      1, p_encrypted_payload, p_iv
    )
    returning * into r;
  else
    if p_encrypted_payload is not null or p_iv is not null then
      raise exception 'Unencrypted review links do not accept encrypted payloads';
    end if;
    insert into public.review_responses (
      organization_id, link_id, name, email, decision, comments, section_comments
    )
    values (
      l.organization_id, l.id, p_name, p_email, p_decision, p_comments, coalesce(p_section_comments, '[]'::jsonb)
    )
    returning * into r;
  end if;
  return to_jsonb(r);
end $$;
revoke all on function public.submit_review(text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.submit_review(text, text, text, text, text, jsonb, text, text) to service_role;

-- 4. Harden save_encrypted_transcript & save_encrypted_version invariants
create or replace function public.save_encrypted_transcript(
  p_org text,
  p_meeting uuid,
  p_revision integer,
  p_segments jsonb
) returns integer
language plpgsql set search_path='' as $$
declare
  m public.meetings;
  next_rev integer;
  existing_count integer;
  supplied_count integer;
  distinct_count integer;
  s jsonb;
begin
  select * into m from public.meetings
  where id = p_meeting and organization_id = p_org and deleted_at is null
  for update;
  if m.id is null or m.cleanup_status in ('pending', 'failed') then
    raise exception 'Meeting unavailable';
  end if;
  if exists (
    select 1 from public.processing_runs
    where meeting_id = p_meeting and organization_id = p_org and status = 'active'
  ) then
    raise exception 'Wait for the current processing stage to finish.';
  end if;
  if m.transcript_revision <= 0 then
    raise exception 'Transcript not ready';
  end if;
  if m.transcript_revision <> p_revision then
    raise exception 'Transcript changed in another session. Refresh first.';
  end if;

  select count(*) into existing_count
  from public.transcript_segments
  where meeting_id = p_meeting and organization_id = p_org;

  supplied_count := jsonb_array_length(p_segments);
  select count(distinct (seg->>'id')::uuid) into distinct_count
  from jsonb_array_elements(p_segments) seg;

  if supplied_count <> existing_count or distinct_count <> existing_count then
    raise exception 'All existing transcript segments must be encrypted together without duplicates.';
  end if;

  for s in select * from jsonb_array_elements(p_segments) loop
    update public.transcript_segments
    set speaker = 'Encrypted',
        text = '',
        start_ms = (s->>'start_ms')::integer,
        end_ms = (s->>'end_ms')::integer,
        encryption_version = 1,
        encrypted_payload = s->>'encrypted_payload',
        iv = s->>'iv'
    where id = (s->>'id')::uuid
      and meeting_id = p_meeting
      and organization_id = p_org;
    if not found then
      raise exception 'Unknown transcript segment';
    end if;
  end loop;

  next_rev := m.transcript_revision + 1;
  update public.meetings
  set transcript_revision = next_rev,
      encryption_version = 1,
      status = case when status in ('uploading', 'transcribing') then 'transcript_ready' else status end
  where id = p_meeting and organization_id = p_org;

  return next_rev;
end $$;
revoke all on function public.save_encrypted_transcript(text, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_encrypted_transcript(text, uuid, integer, jsonb) to service_role;

create or replace function public.save_encrypted_version(
  p_org text,
  p_meeting uuid,
  p_revision integer,
  p_created_by text,
  p_payload text,
  p_iv text
) returns jsonb
language plpgsql set search_path='' as $$
declare
  m public.meetings;
  v public.output_versions;
begin
  select * into m from public.meetings
  where id = p_meeting and organization_id = p_org and deleted_at is null
  for update;
  if m.id is null or m.cleanup_status in ('pending', 'failed') then
    raise exception 'Meeting unavailable';
  end if;
  if exists (
    select 1 from public.processing_runs
    where meeting_id = p_meeting and organization_id = p_org and status = 'active'
  ) then
    raise exception 'Wait for the current processing stage to finish.';
  end if;
  if m.transcript_revision <= 0 or m.transcript_revision <> p_revision then
    raise exception 'Meeting changed. Refresh before saving.';
  end if;

  insert into public.output_versions (
    organization_id, meeting_id, content, transcript_revision, created_by,
    encryption_version, encrypted_payload, iv
  )
  values (
    p_org, p_meeting, '{}'::jsonb, p_revision, p_created_by,
    1, p_payload, p_iv
  )
  returning * into v;

  update public.meetings
  set encryption_version = 1,
      status = 'ready',
      error = null
  where id = p_meeting and organization_id = p_org;

  return to_jsonb(v);
end $$;
revoke all on function public.save_encrypted_version(text, uuid, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.save_encrypted_version(text, uuid, integer, text, text, text) to service_role;
