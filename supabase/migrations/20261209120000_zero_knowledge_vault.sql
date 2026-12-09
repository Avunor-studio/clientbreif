-- Zero-Knowledge Client-Side Vault, Private Meeting Visibility, and Security Audit Logs

create table if not exists public.workspace_vaults (
  organization_id text primary key,
  kdf_salt text not null check (length(kdf_salt) between 16 and 128),
  kdf_iterations integer not null default 600000 check (kdf_iterations between 100000 and 2000000),
  wrapped_dek text not null check (length(wrapped_dek) between 16 and 4096),
  wrapped_dek_iv text not null check (length(wrapped_dek_iv) between 8 and 128),
  recovery_wrapped_dek text not null check (length(recovery_wrapped_dek) between 16 and 4096),
  recovery_wrapped_dek_iv text not null check (length(recovery_wrapped_dek_iv) between 8 and 128),
  auto_delete_audio boolean not null default true,
  key_version integer not null default 1 check (key_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.workspace_vaults enable row level security;
revoke all on public.workspace_vaults from public, anon, authenticated;
grant select on public.workspace_vaults to authenticated;

drop policy if exists tenant_read on public.workspace_vaults;
create policy tenant_read on public.workspace_vaults
  for select to authenticated
  using (organization_id = (select private.org_id()));

create table if not exists public.security_audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  actor_user_id text,
  action text not null check (length(action) between 1 and 80),
  resource_type text not null check (length(resource_type) between 1 and 60),
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists security_audit_org_created
  on public.security_audit_logs (organization_id, created_at desc);

alter table public.security_audit_logs enable row level security;
revoke all on public.security_audit_logs from public, anon, authenticated;
grant select on public.security_audit_logs to authenticated;

drop policy if exists tenant_read on public.security_audit_logs;
create policy tenant_read on public.security_audit_logs
  for select to authenticated
  using (organization_id = (select private.org_id()));

-- Encryption & visibility columns (backwards-compatible defaults: encryption_version = 0 for legacy rows)
alter table public.meetings
  add column if not exists encryption_version integer not null default 0 check (encryption_version in (0, 1)),
  add column if not exists encrypted_audio_iv text,
  add column if not exists visibility text not null default 'workspace' check (visibility in ('workspace', 'private')),
  add column if not exists created_by_user_id text;

alter table public.transcript_segments
  add column if not exists encryption_version integer not null default 0 check (encryption_version in (0, 1)),
  add column if not exists encrypted_payload text,
  add column if not exists iv text;

alter table public.output_versions
  add column if not exists encryption_version integer not null default 0 check (encryption_version in (0, 1)),
  add column if not exists encrypted_payload text,
  add column if not exists iv text;

alter table public.review_links
  add column if not exists encryption_version integer not null default 0 check (encryption_version in (0, 1)),
  add column if not exists encrypted_brief_payload text,
  add column if not exists encrypted_brief_iv text;

grant select (encryption_version) on public.review_links to authenticated;

alter table public.review_responses
  add column if not exists encryption_version integer not null default 0 check (encryption_version in (0, 1)),
  add column if not exists encrypted_payload text,
  add column if not exists iv text;

alter table public.intake_responses
  add column if not exists encryption_version integer not null default 0 check (encryption_version in (0, 1)),
  add column if not exists encrypted_payload text,
  add column if not exists iv text;

-- Enforce per-meeting private visibility at the Postgres RLS layer (cascades to segments, versions, tasks, links, runs)
alter policy tenant_read on public.meetings using (
  organization_id = (select private.org_id())
  and deleted_at is null
  and (
    visibility = 'workspace'
    or created_by_user_id is null
    or created_by_user_id = nullif(btrim((select auth.jwt())->>'sub'), '')
    or (select private.is_admin())
  )
);

-- Atomically save client-encrypted transcript segments (zero plaintext stored in Postgres)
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
begin
  select * into m from public.meetings
  where id = p_meeting and organization_id = p_org and deleted_at is null
  for update;
  if m.id is null then
    raise exception 'Meeting not found';
  end if;
  if m.transcript_revision <> p_revision then
    raise exception 'Transcript changed in another session. Refresh first.';
  end if;
  delete from public.transcript_segments
  where meeting_id = p_meeting and organization_id = p_org;

  insert into public.transcript_segments (
    id, organization_id, meeting_id, speaker, start_ms, end_ms, text,
    encryption_version, encrypted_payload, iv
  )
  select
    (s->>'id')::uuid,
    p_org,
    p_meeting,
    'Encrypted',
    (s->>'start_ms')::integer,
    (s->>'end_ms')::integer,
    '',
    1,
    s->>'encrypted_payload',
    s->>'iv'
  from jsonb_array_elements(p_segments) s;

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

-- Save a client-encrypted output version (zero plaintext stored in Postgres)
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
  if m.id is null then
    raise exception 'Meeting not found';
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

-- Create a zero-knowledge 7-day revocable client review link (stores only ciphertext encrypted with #k fragment key)
create or replace function public.create_encrypted_review_link(
  p_org text,
  p_meeting uuid,
  p_version uuid,
  p_hash text,
  p_payload text,
  p_iv text
) returns jsonb
language plpgsql set search_path='' as $$
declare
  l public.review_links;
begin
  if not exists (
    select 1 from public.output_versions v
    join public.meetings m on m.id = v.meeting_id
    where v.id = p_version and v.meeting_id = p_meeting
      and v.organization_id = p_org and m.deleted_at is null
  ) then
    raise exception 'Version unavailable for sharing';
  end if;

  insert into public.review_links (
    organization_id, version_id, token_hash, expires_at,
    encryption_version, encrypted_brief_payload, encrypted_brief_iv
  )
  values (
    p_org, p_version, p_hash, now() + interval '7 days',
    1, p_payload, p_iv
  )
  returning * into l;

  return to_jsonb(l);
end $$;
revoke all on function public.create_encrypted_review_link(text, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.create_encrypted_review_link(text, uuid, uuid, text, text, text) to service_role;

-- Extend submit_review with optional encrypted payload/iv for zero-knowledge review links (backwards-compatible)
drop function if exists public.submit_review(text, text, text, text, text, jsonb);
create function public.submit_review(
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
  if p_encrypted_payload is not null and p_iv is not null then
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
