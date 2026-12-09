-- Security audit hardening:
-- 1. Store workspace-DEK-wrapped link key on review_links so agency members can decrypt client review comments without server ever seeing the link key.
-- 2. Prevent save_encrypted_transcript from racing with an active processing run.

alter table public.review_links
  add column if not exists wrapped_link_key text,
  add column if not exists wrapped_link_key_iv text;

grant select (wrapped_link_key, wrapped_link_key_iv) on public.review_links to authenticated;

drop function if exists public.create_encrypted_review_link(text, uuid, uuid, text, text, text);
create function public.create_encrypted_review_link(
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
  if exists (
    select 1 from public.processing_runs
    where meeting_id = p_meeting and organization_id = p_org and status = 'active'
  ) then
    raise exception 'Wait for the current processing stage to finish.';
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
