-- Only reads the companion revision and learning-day count to verify hatching.
-- Own tables contain only hashes, consent, limits and usage;
-- no family IDs, chat messages, model responses or plaintext credentials.
begin;

create schema if not exists buddy_private;
revoke all on schema buddy_private from public, anon, authenticated, service_role;

create table if not exists buddy_private.devices (
  token_hash text primary key,
  rules jsonb, -- NULL means revoked. Keep today's count even after disabling.
  session_start timestamptz,
  usage_day date,
  used integer not null default 0
);

create table if not exists buddy_private.budget (
  singleton boolean primary key default true check (singleton),
  last_call timestamptz,
  usage_day date,
  used integer not null default 0
);
insert into buddy_private.budget (singleton) values (true) on conflict do nothing;

-- A reservation has no kind until the Edge function is about to call the
-- provider. Locally answered questions cost quota but are not model calls.
create table if not exists buddy_private.requests (
  request_id uuid primary key default gen_random_uuid(),
  token_hash text not null references buddy_private.devices(token_hash),
  recorded_at timestamptz not null,
  kind text check (kind in ('chat', 'draft')),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  check ((input_tokens is null) = (output_tokens is null)),
  check (kind is not null or input_tokens is null)
);
create index if not exists study_buddy_recorded_at on buddy_private.requests (recorded_at);

alter table buddy_private.devices enable row level security;
alter table buddy_private.budget enable row level security;
alter table buddy_private.requests enable row level security;
revoke all on buddy_private.requests from public, anon, authenticated, service_role;
revoke all on buddy_private.devices, buddy_private.budget from public, anon, authenticated, service_role;

create or replace function public.study_buddy_gate(p_action text, p_token text, p_rules jsonb default null)
returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $gate$
declare
  device buddy_private.devices%rowtype;
  budget_row buddy_private.budget%rowtype;
  at_time timestamptz;
  today date;
  cap integer;
  global_cap constant integer := 300;
  reservation uuid;
  profile_prefix text;
  profile_text text;
  duration interval;
  ends_at timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return '{"ok":false,"code":"invalid"}';
  end if;

  if p_action = 'enable' then
    if (jsonb_typeof(p_rules->'daily') = 'number' and p_rules->>'daily' in ('5','10','20','30','50','80','100','150','200')
        and jsonb_typeof(p_rules->'minutes') = 'number' and p_rules->>'minutes' in ('5','10','15','20','30')
        and p_rules->>'tutor' in ('off','hint','step','explain')
        and jsonb_typeof(p_rules->'fun') = 'boolean') is not true then
      return '{"ok":false,"code":"invalid"}';
    end if;
    insert into buddy_private.devices (token_hash, rules) values (p_token,
      jsonb_build_object('daily', p_rules->'daily', 'minutes', p_rules->'minutes',
                         'tutor', p_rules->'tutor', 'fun', p_rules->'fun'))
    on conflict (token_hash) do update set rules = excluded.rules;
    return '{"ok":true}';
  elsif p_action = 'disable' then
    update buddy_private.devices set rules = null where token_hash = p_token;
    return '{"ok":true}';
  elsif p_action is distinct from 'use' then
    return '{"ok":false,"code":"invalid"}';
  end if;

  select * into device from buddy_private.devices where token_hash = p_token for update;
  if not found or device.rules is null then
    return '{"ok":false,"code":"disabled"}';
  end if;
  -- A device must present the current companion revision, not just claim a
  -- number of days. Nothing from family_settings is returned to the caller.
  if coalesce(p_rules->>'revision','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    return '{"ok":false,"code":"egg"}';
  end if;
  profile_prefix := '{"revision":"' || (p_rules->>'revision') || '",';
  select child_name into profile_text from public.family_settings
    where id='zz-companion-v1' and starts_with(child_name,profile_prefix) limit 1;
  if profile_text is null or coalesce(jsonb_array_length(profile_text::jsonb->'days'),0) < 7 then
    return '{"ok":false,"code":"egg"}';
  end if;
  -- Serialize allowed calls across devices. Reserve before contacting the model.
  select * into strict budget_row from buddy_private.budget where singleton for update;
  at_time := clock_timestamp();
  today := (at_time at time zone 'Asia/Shanghai')::date;
  if device.usage_day is distinct from today then device.used := 0; end if;
  if budget_row.usage_day is distinct from today then budget_row.used := 0; end if;
  cap := (device.rules->>'daily')::int;
  if device.used >= cap or budget_row.used >= global_cap then
    return '{"ok":false,"code":"daily_limit"}';
  end if;
  if at_time < budget_row.last_call + interval '2 seconds' then
    return '{"ok":false,"code":"slow_down"}';
  end if;

  -- Changing the policy or crossing midnight does not restart a session.
  duration := make_interval(mins => (device.rules->>'minutes')::int);
  if device.session_start is null or at_time >= device.session_start + duration + interval '5 minutes' then
    device.session_start := at_time;
  end if;
  ends_at := device.session_start + duration;
  if at_time >= ends_at then
    return jsonb_build_object('ok',false,'code','rest',
      'seconds',ceil(extract(epoch from ends_at + interval '5 minutes' - at_time))::int);
  end if;

  update buddy_private.budget set usage_day = today, used = budget_row.used + 1, last_call = at_time
    where singleton;
  update buddy_private.devices set usage_day = today, used = device.used + 1, session_start = device.session_start
    where token_hash = p_token;
  insert into buddy_private.requests (token_hash, recorded_at) values (p_token, at_time)
    returning request_id into reservation;
  return jsonb_build_object('ok',true, 'requestId',reservation, 'tutor',device.rules->>'tutor', 'fun',device.rules->'fun',
    'remaining',least(cap - device.used, global_cap - budget_row.used) - 1,
    'seconds',ceil(extract(epoch from ends_at - at_time))::int);
end;
$gate$;

revoke all on function public.study_buddy_gate(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.study_buddy_gate(text,text,jsonb) to service_role;

create or replace function public.study_buddy_meter(
  p_action text, p_token text, p_request uuid default null, p_kind text default null,
  p_input integer default null, p_output integer default null
)
returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $meter$
declare
  rec buddy_private.requests%rowtype;
  today date := (clock_timestamp() at time zone 'Asia/Shanghai')::date;
  month_start date := date_trunc('month', today::timestamp)::date;
  report jsonb;
begin
  if p_token is not null and p_token !~ '^[0-9a-f]{64}$' then
    return '{"ok":false,"code":"invalid"}';
  end if;

  if p_action = 'usage' then
    -- The Edge function authenticates the parent before requesting all devices.
    if p_token is not null and not exists (
      select 1 from buddy_private.devices where token_hash = p_token and rules is not null
    ) then
      return '{"ok":false,"code":"disabled"}';
    end if;
    with usage_by_day as (
      select (recorded_at at time zone 'Asia/Shanghai')::date as day,
        count(*) as calls, sum(input_tokens) as input, sum(output_tokens) as output,
        count(*) filter (where input_tokens is null) as unknown
      from buddy_private.requests
      where kind is not null and (p_token is null or token_hash = p_token)
        and recorded_at >= (least(month_start, today - 6)::timestamp at time zone 'Asia/Shanghai')
        and recorded_at < ((today + 1)::timestamp at time zone 'Asia/Shanghai')
      group by 1
    ), days as (
      select d.day, coalesce(u.calls,0) as calls, coalesce(u.input,0) as input,
        coalesce(u.output,0) as output, coalesce(u.unknown,0) as unknown
      from (select today - i as day from generate_series(0, greatest(today - month_start, 6)) as g(i)) d
      left join usage_by_day u using (day)
    )
    select jsonb_build_object(
      'ok',true, 'scope',case when p_token is null then 'all' else 'device' end,
      'today',(select to_jsonb(d) - 'day' from days d where day = today),
      'month',(select jsonb_build_object('calls',sum(calls),'input',sum(input),
        'output',sum(output),'unknown',sum(unknown)) from days where day >= month_start),
      'days',(select jsonb_agg(jsonb_build_object('date',to_char(day,'YYYY-MM-DD'),
        'calls',calls,'input',input,'output',output,'unknown',unknown) order by day)
        from days where day >= today - 6)
    ) into report;
    return report;
  end if;

  -- Serialize transitions on the issued UUID. Replays cannot double count or
  -- change the kind, timestamp, token totals or owning device.
  select * into rec from buddy_private.requests
    where request_id = p_request and token_hash = p_token for update;
  if not found then
    return '{"ok":false,"code":"invalid"}';
  end if;
  if p_action = 'begin' then
    if p_kind is null or p_kind not in ('chat','draft') then
      return '{"ok":false,"code":"invalid"}';
    end if;
    if rec.kind is null then
      if rec.recorded_at < clock_timestamp() - interval '1 minute' or not exists (
        select 1 from buddy_private.devices where token_hash = p_token and rules is not null
      ) then
        return '{"ok":false,"code":"disabled"}';
      end if;
      update buddy_private.requests set kind = p_kind, recorded_at = clock_timestamp()
        where request_id = p_request;
    elsif rec.kind <> p_kind then
      return '{"ok":false,"code":"invalid"}';
    end if;
  elsif p_action = 'finish' then
    if rec.kind is null or (p_kind is not null and p_kind <> rec.kind)
        or p_input is null or p_input < 0 or p_output is null or p_output < 0 then
      return '{"ok":false,"code":"invalid"}';
    end if;
    if rec.input_tokens is null then
      update buddy_private.requests set input_tokens = p_input, output_tokens = p_output
        where request_id = p_request;
    elsif rec.input_tokens <> p_input or rec.output_tokens <> p_output then
      return '{"ok":false,"code":"invalid"}';
    end if;
  else
    return '{"ok":false,"code":"invalid"}';
  end if;
  return '{"ok":true}';
end;
$meter$;

revoke all on function public.study_buddy_meter(text,text,uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function public.study_buddy_meter(text,text,uuid,text,integer,integer) to service_role;
notify pgrst, 'reload schema';
commit;
