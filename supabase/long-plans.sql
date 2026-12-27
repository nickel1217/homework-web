-- Long assignments share the same timer rows as regular tasks. Metadata is
-- exposed only through the family-scoped RPCs below.
begin;

create table if not exists public.family_study_plans (
  family_code text primary key, revision text not null, plans jsonb not null
);
create table if not exists public.family_long_tasks (
  family_code text not null, id text not null, goal jsonb not null, primary key(family_code,id)
);
create table if not exists public.family_plan_calendar (
  family_code text not null, id text not null, quota jsonb not null, primary key(family_code,id)
);
create table if not exists public.family_long_task_progress (
  family_code text not null, id text not null, entry jsonb not null, primary key(family_code,id)
);
alter table public.family_study_plans enable row level security;
alter table public.family_long_tasks enable row level security;
alter table public.family_plan_calendar enable row level security;
alter table public.family_long_task_progress enable row level security;

create or replace function public.homework_planner(family text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('revision',revision,'plans',plans,
    'goals',coalesce((select jsonb_agg(goal order by id) from public.family_long_tasks where family_code=family),'[]'),
    'days',coalesce((select jsonb_agg(quota order by id) from public.family_plan_calendar where family_code=family),'[]'),
    'entries',coalesce((select jsonb_agg(entry order by entry->>'at',id) from public.family_long_task_progress where family_code=family),'[]'))
  from public.family_study_plans where family_code=family and length(family)>0
$$;

create or replace function public.homework_plan_write(family text, previous text, planner jsonb, originals jsonb, replacements jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current_rev text;
  row_data public.family_tasks;
  old_row public.family_tasks;
begin
  if coalesce(length(family),0)=0 or coalesce(planner->>'revision','')='' or previous is null then
    raise exception 'Missing plan identity';
  end if;
  insert into public.family_study_plans values (family,'','[]') on conflict do nothing;
  select revision into current_rev from public.family_study_plans where family_code=family for update;
  if current_rev = planner->>'revision' then return true; end if;
  if current_rev <> previous then return false; end if;

  -- Check all preconditions before the first change. A tablet may have just
  -- started a timer without changing the planner revision.
  for old_row in select * from jsonb_populate_recordset(null::public.family_tasks, originals) loop
    if old_row.family_code is distinct from family or old_row.id not like 'long:%' then raise exception 'Bad task identity'; end if;
    select * into row_data from public.family_tasks where family_code=family and id=old_row.id for update;
    if not found or row_data is distinct from old_row then return false; end if;
  end loop;
  delete from public.family_tasks t where t.family_code=family and t.id like 'long:%'
    and t.id in (select item->>'id' from jsonb_array_elements(originals) item);
  for row_data in select * from jsonb_populate_recordset(null::public.family_tasks, replacements) loop
    if row_data.family_code is distinct from family or row_data.id not like 'long:%'
      or row_data.repeat_type <> 'none' or row_data.auto_complete then raise exception 'Invalid daily task'; end if;
    insert into public.family_tasks select row_data.*;
  end loop;

  update public.family_study_plans set revision=planner->>'revision',plans=planner->'plans' where family_code=family;
  delete from public.family_long_tasks where family_code=family;
  delete from public.family_plan_calendar where family_code=family;
  delete from public.family_long_task_progress where family_code=family;
  insert into public.family_long_tasks select family,v->>'id',v from jsonb_array_elements(planner->'goals') v;
  insert into public.family_plan_calendar select family,v->>'id',v from jsonb_array_elements(planner->'days') v;
  insert into public.family_long_task_progress select family,v->>'id',v from jsonb_array_elements(planner->'entries') v;
  if exists (select 1 from public.family_plan_calendar d full join public.family_tasks t
      on t.family_code=d.family_code and t.id=d.id
      where (d.family_code=family and (t.id is null or d.quota->>'date'<>t.start_date))
         or (t.family_code=family and t.id like 'long:%' and d.id is null)) then
    raise exception 'Incomplete daily schedule';
  end if;
  return true;
end;
$$;
revoke all on function public.homework_planner(text),public.homework_plan_write(text,text,jsonb,jsonb,jsonb) from public;
grant execute on function public.homework_planner(text),public.homework_plan_write(text,text,jsonb,jsonb,jsonb) to anon,authenticated;
notify pgrst, 'reload schema';
commit;
