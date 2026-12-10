-- RevenueCat Web Billing workspace subscriptions & webhook idempotency

-- 1. Expand workspace_plans to support RevenueCat 'pro' subscriptions
do $$
declare
  c_name text;
begin
  select conname into c_name
  from pg_constraint
  where conrelid = 'private.workspace_plans'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%plan%trial%pilot%';
  if c_name is not null then
    execute format('alter table private.workspace_plans drop constraint %I', c_name);
  end if;
end $$;

alter table private.workspace_plans
  add constraint workspace_plans_plan_check check (plan in ('trial', 'pilot', 'pro'));

alter table private.workspace_plans
  add column if not exists rc_status text not null default 'none'
    check (rc_status in ('none', 'active', 'cancelled', 'billing_issue', 'expired')),
  add column if not exists rc_entitlement_id text,
  add column if not exists rc_product_id text,
  add column if not exists rc_management_url text,
  add column if not exists updated_at timestamptz not null default now();

-- 2. Webhook event deduplication table
create table if not exists private.billing_events (
  event_id text primary key,
  org_id text not null,
  event_type text not null,
  processed_at timestamptz not null default now()
);

alter table private.billing_events enable row level security;
revoke all on private.billing_events from public, anon, authenticated;
grant select, insert on private.billing_events to service_role;

-- 3. Update recording_allowance to include 'pro' capacity and subscription metadata
create or replace function public.recording_allowance(p_org text, p_seconds integer default 0)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  plan_row private.workspace_plans;
  used integer;
  held integer;
  capacity integer;
  remaining integer;
begin
  if nullif(trim(p_org),'') is null or p_seconds is null or p_seconds < 0 then
    raise exception 'Invalid workspace or recording duration';
  end if;
  insert into private.workspace_plans(org_id) values(p_org) on conflict do nothing;
  select * into strict plan_row from private.workspace_plans where org_id=p_org for update;
  capacity := case when plan_row.plan in ('pilot','pro') then 36000 else 3600 end;
  select coalesce(sum(seconds) filter (where settled),0), coalesce(sum(seconds) filter (where not settled),0)
    into used,held from private.recording_usage where org_id=p_org and term_start=plan_row.term_start;
  remaining := case when now() >= plan_row.term_end then 0 else greatest(0,capacity-used-held) end;
  if p_seconds > remaining then
    raise sqlstate 'PT402' using message='This recording exceeds your workspace allowance. Open Settings to upgrade your workspace plan.';
  end if;
  return jsonb_build_object(
    'plan', plan_row.plan,
    'endsAt', plan_row.term_end,
    'limitSeconds', capacity,
    'usedSeconds', used,
    'reservedSeconds', held,
    'remainingSeconds', remaining,
    'requested', plan_row.requested_at is not null,
    'subscriptionStatus', plan_row.rc_status,
    'managementUrl', plan_row.rc_management_url,
    'productId', plan_row.rc_product_id
  );
end $$;
revoke all on function public.recording_allowance(text, integer) from public, anon, authenticated;
grant execute on function public.recording_allowance(text, integer) to service_role;

-- 4. Server-verified RevenueCat subscription sync RPC (idempotent & preserves mid-period usage)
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
    effective_end := coalesce(p_term_end, clock_timestamp() + interval '1 month');
    if effective_end <= clock_timestamp() then
      effective_end := clock_timestamp() + interval '1 month';
    end if;

    -- Keep the same term_start within the same billing period so monthly usage is never reset mid-cycle.
    if plan_row.plan = 'pro' and abs(extract(epoch from (plan_row.term_end - effective_end))) < 3600 then
      effective_start := plan_row.term_start;
    else
      effective_start := coalesce(p_term_start, clock_timestamp());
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
      set term_end = least(term_end, clock_timestamp()),
          rc_status = 'expired',
          rc_management_url = coalesce(p_management_url, rc_management_url),
          updated_at = clock_timestamp()
      where org_id = p_org;
    else
      update private.workspace_plans
      set rc_status = case when p_status = 'expired' then 'expired' else rc_status end,
          rc_management_url = coalesce(p_management_url, rc_management_url),
          updated_at = clock_timestamp()
      where org_id = p_org;
    end if;
  end if;

  return public.recording_allowance(p_org);
end $$;
revoke all on function public.sync_workspace_subscription(text, boolean, text, timestamptz, timestamptz, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.sync_workspace_subscription(text, boolean, text, timestamptz, timestamptz, text, text, text, text, text) to service_role;
