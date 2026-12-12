-- The reserve step no longer trusts the client-declared duration.
-- It holds the whole remaining allowance (capped at one recording) so that several
-- uploads cannot each reserve 1 second and transcribe a full recording in parallel.
-- The settle step still replaces the held amount with the provider duration, so the
-- ledger holds the true usage and later uploads are blocked when the plan is spent.
create or replace function private.meter_transcription() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  info jsonb;
  reserved integer;
begin
  if tg_op='INSERT' then
    info := public.recording_allowance(new.organization_id, 0);
    reserved := least(3600, coalesce((info->>'remainingSeconds')::integer, 0));
    if reserved < 1 then
      raise sqlstate 'PT402' using message='This recording exceeds your workspace allowance. Open Settings to see usage and request pilot access.';
    end if;
    insert into private.recording_usage(run_id,org_id,term_start,seconds)
      select new.id,org_id,term_start,reserved from private.workspace_plans where org_id=new.organization_id;
  elsif new.status='completed' then
    -- commit_transcript has already saved the authoritative provider duration.
    update private.recording_usage u set seconds=greatest(1,least(3600,coalesce(ceil(m.duration_seconds)::integer,u.seconds))),settled=true
      from public.meetings m where u.run_id=new.id and m.id=new.meeting_id and not u.settled;
  elsif new.status in ('failed','cancelled') then
    delete from private.recording_usage where run_id=new.id and not settled;
  end if;
  return new;
end $$;

revoke all on function private.meter_transcription() from public, anon, authenticated;
grant execute on function private.meter_transcription() to service_role;
