-- Independent of all homework tables. Only hashes, consent, limits and usage;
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

alter table buddy_private.devices enable row level security;
alter table buddy_private.budget enable row level security;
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
  duration interval;
  ends_at timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return '{"ok":false,"code":"invalid"}';
  end if;

  if p_action = 'enable' then
    if (jsonb_typeof(p_rules->'daily') = 'number' and p_rules->>'daily' in ('5','10','20','30')
        and jsonb_typeof(p_rules->'minutes') = 'number' and p_rules->>'minutes' in ('5','10','15')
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
  -- Serialize allowed calls across devices. Reserve before contacting the model.
  select * into strict budget_row from buddy_private.budget where singleton for update;
  at_time := clock_timestamp();
  today := (at_time at time zone 'Asia/Shanghai')::date;
  if device.usage_day is distinct from today then device.used := 0; end if;
  if budget_row.usage_day is distinct from today then budget_row.used := 0; end if;
  cap := (device.rules->>'daily')::int;
  if device.used >= cap or budget_row.used >= 40 then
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
  return jsonb_build_object('ok',true, 'tutor',device.rules->>'tutor', 'fun',device.rules->'fun',
    'remaining',least(cap - device.used, 40 - budget_row.used) - 1,
    'seconds',ceil(extract(epoch from ends_at - at_time))::int);
end;
$gate$;

revoke all on function public.study_buddy_gate(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.study_buddy_gate(text,text,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
