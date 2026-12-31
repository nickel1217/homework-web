-- The Edge functions provide domain-separated digests only. No family codes,
-- OCR codes, QR contents, device credentials or child data are stored here.
begin;

create schema if not exists pairing_private;
revoke all on schema pairing_private from public, anon, authenticated, service_role;

create table if not exists pairing_private.tickets (
  ticket_hash text primary key,
  owner_hash text not null,
  family_hash text not null,
  expires_at timestamptz not null,
  used boolean not null default false
);
create unique index if not exists one_pending_pair
  on pairing_private.tickets(owner_hash, family_hash) where not used;

create table if not exists pairing_private.devices (
  device_hash text primary key,
  owner_hash text not null
);
alter table pairing_private.tickets enable row level security;
alter table pairing_private.devices enable row level security;
revoke all on pairing_private.tickets, pairing_private.devices
  from public, anon, authenticated, service_role;

create or replace function public.device_pairing(
  p_action text, p_owner text, p_family text, p_ticket text default null, p_device text default null
) returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $pair$
declare
  ticket pairing_private.tickets%rowtype;
  digest_format constant text := '^[0-9a-f]{64}$';
  success constant jsonb := '{"ok":true}';
  invalid constant jsonb := '{"ok":false,"code":"invalid"}';
  expired constant jsonb := '{"ok":false,"code":"expired"}';
  unauthorized constant jsonb := '{"ok":false,"code":"unauthorized"}';
begin
  if (p_owner ~ digest_format) is not true then return invalid; end if;

  -- Bind each credential to the current OCR configuration. An old credential
  -- cannot be used after the server's access code changes.
  if p_action in ('check','revoke') then
    if (p_device ~ digest_format) is not true then return unauthorized; end if;
    if p_action = 'check' then
      perform 1 from pairing_private.devices where device_hash=p_device and owner_hash=p_owner;
    else
      delete from pairing_private.devices where device_hash=p_device and owner_hash=p_owner;
    end if;
    if not found then return unauthorized; end if;
    return success;
  end if;

  if (p_ticket ~ digest_format and p_family ~ digest_format) is not true then return invalid; end if;
  if p_action = 'create' then
    -- The partial unique index serializes concurrent replacements. Used tickets
    -- remain visible to the issuing screen only for the original 5-minute TTL.
    delete from pairing_private.tickets where expires_at <= clock_timestamp();
    begin
      insert into pairing_private.tickets as t(ticket_hash,owner_hash,family_hash,expires_at)
        values (p_ticket,p_owner,p_family,clock_timestamp() + interval '300 seconds')
        on conflict (owner_hash,family_hash) where not used do update
          set ticket_hash=excluded.ticket_hash, expires_at=excluded.expires_at
          where t.ticket_hash <> excluded.ticket_hash;
      if not found then return invalid; end if;
    exception when unique_violation then
      return invalid;
    end;
    return success;
  elsif p_action = 'status' then
    select * into ticket from pairing_private.tickets
      where ticket_hash=p_ticket and owner_hash=p_owner and family_hash=p_family;
    return jsonb_build_object('ok',true,'state',case
      when not found or ticket.expires_at <= clock_timestamp() then 'expired'
      when ticket.used then 'used' else 'pending' end);
  elsif p_action = 'cancel' then
    delete from pairing_private.tickets where ticket_hash=p_ticket and owner_hash=p_owner
      and family_hash=p_family and not used and expires_at > clock_timestamp();
    if not found then return expired; end if;
    return success;
  elsif p_action is distinct from 'redeem' or (p_device ~ digest_format) is not true then
    return invalid;
  end if;

  -- Check expiry after acquiring the lock. A wrong family or an already
  -- registered device must not consume another device's pending ticket.
  select * into ticket from pairing_private.tickets
    where ticket_hash=p_ticket and owner_hash=p_owner for update;
  if not found or ticket.used or ticket.expires_at <= clock_timestamp() then return expired; end if;
  if ticket.family_hash <> p_family then return '{"ok":false,"code":"wrong_family"}'; end if;
  insert into pairing_private.devices(device_hash,owner_hash)
    values(p_device,p_owner) on conflict do nothing;
  if not found then return invalid; end if;
  update pairing_private.tickets set used=true where ticket_hash=p_ticket;
  return success;
end;
$pair$;

revoke all on function public.device_pairing(text,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.device_pairing(text,text,text,text,text) to service_role;
notify pgrst, 'reload schema';
commit;
