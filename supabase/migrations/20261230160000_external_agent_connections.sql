-- External connections use separate, revocable grants and never alter subscriptions.
create table public.agent_connection_grants (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  code_hash text unique,
  code_expires_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  request_window timestamptz,
  request_count integer not null default 0 check (request_count >= 0),
  created_at timestamptz not null default now()
);
alter table public.agent_connection_grants enable row level security;
revoke all on public.agent_connection_grants from public, anon, authenticated;
grant select (id,user_id,client_id,expires_at,revoked_at,created_at) on public.agent_connection_grants to authenticated;
create policy agent_grants_own on public.agent_connection_grants for select to authenticated using (user_id = auth.uid());

-- Only a trusted billing integration may attest a settled paid entitlement.
-- Sandbox plan selections alone never unlock external connections.
create table public.agent_paid_entitlements (
  payer uuid primary key,
  payment_reference text not null check (length(payment_reference) between 1 and 200),
  verified_at timestamptz not null default now(),
  valid_until timestamptz not null,
  revoked_at timestamptz
);
alter table public.agent_paid_entitlements enable row level security;
revoke all on public.agent_paid_entitlements from public, anon, authenticated;
grant select, insert, update, delete on public.agent_paid_entitlements to service_role;

-- Entitlement follows the same payer selection as AI usage. Trials and free plans are excluded.
create function public.agent_paid_entitled() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); payer_id uuid; category text; sp public.sandbox_plans; pl public.plans;
begin
  if u is null then return false; end if;
  select m.org_id, o.kind::text into payer_id, category from public.memberships m
    join public.orgs o on o.id = m.org_id where m.user_id = u order by m.org_id limit 1;
  if payer_id is null then payer_id := u; category := 'free'; end if;
  if not exists (select 1 from public.agent_paid_entitlements where payer = payer_id
    and revoked_at is null and verified_at <= now() and valid_until > now()) then return false; end if;
  select * into sp from public.sandbox_plans where payer = payer_id;
  if not found or sp.status is distinct from 'active'
    or (sp.expires_on is not null and sp.expires_on < (now() at time zone 'UTC')::date)
  then return false; end if;
  select * into pl from public.plans where code = sp.plan and acct = category;
  return coalesce(pl.code is not null and pl.status <> 'draft'
    and (coalesce(pl.monthly_price,0) > 0 or coalesce(pl.annual_price,0) > 0 or coalesce(pl.pct,0) > 0), false);
end $$;
create function public.agent_grant_create(p_id uuid, p_client text, p_code_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.agent_paid_entitled()
    or p_id is null or p_client is null or length(p_client) > 500
    or p_code_hash is null or p_code_hash !~ '^[A-Za-z0-9_-]{43}$'
  then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  if (select count(*) from public.agent_connection_grants where user_id = auth.uid()
    and revoked_at is null and expires_at > now() and (code_hash is null or code_expires_at > now())) >= 5
  then return false; end if;
  insert into public.agent_connection_grants(id,user_id,client_id,code_hash,code_expires_at,expires_at)
    values (p_id,auth.uid(),p_client,p_code_hash,now()+interval '2 minutes',now()+interval '30 days');
  return true;
end $$;
create function public.agent_grant_consume(p_id uuid, p_code_hash text, p_client text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.agent_paid_entitled() then return false; end if;
  update public.agent_connection_grants set code_hash = null
    where id = p_id and user_id = auth.uid() and client_id = p_client and code_hash = p_code_hash
      and code_expires_at > now() and expires_at > now() and revoked_at is null;
  return found;
end $$;
create function public.agent_grant_valid(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.agent_paid_entitled() and exists (
    select 1 from public.agent_connection_grants where id = p_id and user_id = auth.uid()
      and code_hash is null and revoked_at is null and expires_at > now()
  )
$$;
create function public.agent_grant_revoke(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.agent_connection_grants set revoked_at = now(), code_hash = null
    where id = p_id and user_id = auth.uid() and revoked_at is null;
  return found;
end $$;
-- Limit reads per connection across all application instances.
create function public.agent_grant_take(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.agent_grant_valid(p_id) then return false; end if;
  update public.agent_connection_grants set
    request_count = case when request_window is null or request_window <= now() - interval '1 minute' then 1 else request_count + 1 end,
    request_window = case when request_window is null or request_window <= now() - interval '1 minute' then now() else request_window end
  where id = p_id and user_id = auth.uid() and revoked_at is null and expires_at > now()
    and (request_window is null or request_window <= now() - interval '1 minute' or request_count < 60);
  return found;
end $$;
revoke all on function public.agent_grant_take(uuid) from public, anon;
grant execute on function public.agent_grant_take(uuid) to authenticated;
revoke all on function public.agent_paid_entitled() from public, anon;
revoke all on function public.agent_grant_create(uuid,text,text) from public, anon;
revoke all on function public.agent_grant_consume(uuid,text,text) from public, anon;
revoke all on function public.agent_grant_valid(uuid) from public, anon;
revoke all on function public.agent_grant_revoke(uuid) from public, anon;
grant execute on function public.agent_paid_entitled() to authenticated;
grant execute on function public.agent_grant_create(uuid,text,text) to authenticated;
grant execute on function public.agent_grant_consume(uuid,text,text) to authenticated;
grant execute on function public.agent_grant_valid(uuid) to authenticated;
grant execute on function public.agent_grant_revoke(uuid) to authenticated;
