-- Fix billing subscription edge cases, encrypted transcript status reset, and explicit service_role grants.

grant all on public.workspace_vaults to service_role;
grant all on public.security_audit_logs to service_role;

-- Reset failed status when saving an encrypted transcript (matches edit_transcript behavior)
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
      status = case when status in ('uploading', 'transcribing', 'failed') then 'transcript_ready' else status end,
      error = case when status = 'failed' then null else error end
  where id = p_meeting and organization_id = p_org;

  return next_rev;
end $$;
revoke all on function public.save_encrypted_transcript(text, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_encrypted_transcript(text, uuid, integer, jsonb) to service_role;

-- Harden sync_workspace_subscription against check(term_end > term_start) violations and null term_end mid-cycle resets
create or replace function public.sync_workspace_subscription(
  p_org text,
  p_active boolean,
  p_status text,
  p_term_start timestamptz default null,
  p_term_end timestamptz default null,
  p_entitlement_id text default null,
  p_product_id text default null,
  p_management_url text default null,
  p_event_id text default null,
  p_event_type text default null
) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  plan_row private.workspace_plans;
  inserted_event text;
  effective_start timestamptz;
  effective_end timestamptz;
begin
  if nullif(trim(p_org), '') is null then
    raise exception 'Invalid workspace organization ID';
  end if;
  if p_status not in ('none', 'active', 'cancelled', 'billing_issue', 'expired') then
    raise exception 'Invalid subscription status';
  end if;

  if p_event_id is not null and btrim(p_event_id) <> '' then
    insert into private.billing_events(event_id, org_id, event_type)
    values (p_event_id, p_org, coalesce(p_event_type, 'unknown'))
    on conflict (event_id) do nothing
    returning event_id into inserted_event;
    if inserted_event is null then
      return public.recording_allowance(p_org);
    end if;
  end if;

  insert into private.workspace_plans(org_id) values (p_org) on conflict do nothing;
  select * into strict plan_row from private.workspace_plans where org_id = p_org for update;

  if p_active then
    if p_term_end is null and plan_row.plan = 'pro' and plan_row.term_end > clock_timestamp() then
      effective_end := plan_row.term_end;
    else
      effective_end := coalesce(p_term_end, clock_timestamp() + interval '1 month');
      if effective_end <= clock_timestamp() then
        effective_end := clock_timestamp() + interval '1 month';
      end if;
    end if;

    -- Keep the same term_start within the same billing period so monthly usage is never reset mid-cycle.
    if plan_row.plan = 'pro' and abs(extract(epoch from (plan_row.term_end - effective_end))) < 3600 then
      effective_start := plan_row.term_start;
    else
      effective_start := least(coalesce(p_term_start, clock_timestamp()), clock_timestamp());
      if effective_start >= effective_end then
        effective_start := effective_end - interval '1 month';
      end if;
    end if;

    update private.workspace_plans
    set plan = 'pro',
        term_start = effective_start,
        term_end = effective_end,
        requested_at = null,
        rc_status = p_status,
        rc_entitlement_id = coalesce(p_entitlement_id, rc_entitlement_id),
        rc_product_id = coalesce(p_product_id, rc_product_id),
        rc_management_url = coalesce(p_management_url, rc_management_url),
        updated_at = clock_timestamp()
    where org_id = p_org;
  else
    -- Only expire if this workspace is on a RevenueCat 'pro' plan (do not cut short an active free trial or manual pilot).
    if plan_row.plan = 'pro' then
      update private.workspace_plans
      set term_start = case
            when term_start >= clock_timestamp() then clock_timestamp() - interval '1 second'
            else term_start
          end,
          term_end = least(term_end, clock_timestamp()),
          rc_status = case when p_status in ('billing_issue', 'expired') then p_status else 'expired' end,
          rc_management_url = coalesce(p_management_url, rc_management_url),
          updated_at = clock_timestamp()
      where org_id = p_org;
    else
      update private.workspace_plans
      set rc_status = case when p_status in ('billing_issue', 'expired') then p_status else rc_status end,
          rc_management_url = coalesce(p_management_url, rc_management_url),
          updated_at = clock_timestamp()
      where org_id = p_org;
    end if;
  end if;

  return public.recording_allowance(p_org);
end $$;
revoke all on function public.sync_workspace_subscription(text, boolean, text, timestamptz, timestamptz, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.sync_workspace_subscription(text, boolean, text, timestamptz, timestamptz, text, text, text, text, text) to service_role;
