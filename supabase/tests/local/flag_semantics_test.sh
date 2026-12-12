#!/usr/bin/env bash
# Feature-flag activation semantics with the pilot's REAL feature_enabled() body (copied verbatim, Dec 12, 2026) and the
# release's feature_on(). Proves how to turn a feature on for test accounts only. Local throwaway DB. Run as non-root.
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d)
trap '"$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null 2>&1; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55440 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55440 -U postgres -d postgres"
$P <<'SQL'
create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid $$;
grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
create table public.feature_flags (key text primary key, name text, description text, routes text[] default '{}', status text default 'on', emergency_off boolean default false,
  categories text[] default '{}', plans text[] default '{}', markets text[] default '{}', rollout_pct int default 100, allow_users uuid[] default '{}', block_users uuid[] default '{}',
  starts_at timestamptz, ends_at timestamptz);
create table public.memberships (org_id uuid, user_id uuid); create table public.sandbox_plans (payer uuid, plan text, status text);
create table public.membership_grants (payer uuid, revoked_at timestamptz, ends_on date, plan_code text); create table public.profiles (id uuid, city text);
create function public.pilot_today() returns date language sql as $$ select current_date $$;
-- internal = MyAVSpace team account (stand-in for the pilot's account_category)
create function public.account_category(u uuid) returns text language sql as $$ select case when u = '00000000-0000-0000-0000-0000000000f0' then 'internal' else 'customer' end $$;
create function public.feature_enabled(p_key text, p_user uuid) returns boolean language plpgsql stable as $f$
declare f public.feature_flags; cat text; v_plan text; v_city text; v_payer uuid;
begin
  select * into f from public.feature_flags where key = p_key;
  if not found then return true; end if;
  if f.emergency_off then return false; end if;
  if p_user is not null and p_user = any(f.block_users) then return false; end if;
  if p_user is not null and p_user = any(f.allow_users) then return true; end if;
  if f.status = 'off' then return false; end if;
  if (f.starts_at is not null and f.starts_at > now()) or (f.ends_at is not null and f.ends_at < now()) then return false; end if;
  if p_user is null then return f.status = 'on' and cardinality(f.categories) + cardinality(f.plans) + cardinality(f.markets) = 0 and f.rollout_pct = 100; end if;
  cat := public.account_category(p_user);
  if f.status = 'beta' then return cat = 'internal'; end if;
  if cardinality(f.categories) > 0 and not cat = any(f.categories) then return false; end if;
  if cardinality(f.plans) > 0 then
    v_payer := coalesce((select x.org_id from public.memberships x where x.user_id = p_user order by x.org_id limit 1), p_user);
    select sp.plan into v_plan from public.sandbox_plans sp where sp.payer = v_payer and sp.status in ('active','trial');
    if not coalesce(v_plan, 'none') = any(f.plans)
       and not exists (select 1 from public.membership_grants g where g.payer = v_payer and g.revoked_at is null and g.ends_on >= public.pilot_today() and g.plan_code = any(f.plans)) then
      return false; end if;
  end if;
  if cardinality(f.markets) > 0 then
    select lower(coalesce(p.city, '')) into v_city from public.profiles p where p.id = p_user;
    if not exists (select 1 from unnest(f.markets) m where v_city like '%' || lower(m) || '%') then return false; end if;
  end if;
  if f.rollout_pct < 100 and (('x' || substr(md5(p_user::text || ':' || f.key), 1, 7))::bit(28)::int % 100) >= f.rollout_pct then return false; end if;
  return true;
end $f$;
SQL
$P -f supabase/migrations/20261213100000_workspaces_flag.sql >/dev/null
T=00000000-0000-0000-0000-0000000000a1; C=00000000-0000-0000-0000-0000000000c1; I=00000000-0000-0000-0000-0000000000f0
on() { $P -tA -c "begin; set local role authenticated; select set_config('request.jwt.claims','{\"sub\":\"$1\"}',true); select public.feature_on('workspaces'); commit;" | grep -E '^(t|f)$'; }
flag() { $P -c "update public.feature_flags set $1 where key='workspaces'" >/dev/null; }
chk() { [ "$2" = "$3" ] && echo "PASS $1" || { echo "FAIL $1 (got $2 want $3)"; exit 1; }; }
flag "status='off', allow_users='{$T}', rollout_pct=100";  chk "status off + allow_users: test account still OFF" "$(on $T)" f
flag "status='on', rollout_pct=0, allow_users='{$T}'";     chk "on + rollout 0 + allow_users: test account ON" "$(on $T)" t
chk "on + rollout 0 + allow_users: other customer OFF" "$(on $C)" f
chk "on + rollout 0 + allow_users: internal account OFF" "$(on $I)" f
flag "status='beta', rollout_pct=100, allow_users='{$T}'"; chk "beta + allow_users: test account ON" "$(on $T)" t
chk "beta: other customer OFF" "$(on $C)" f
chk "beta: every internal account ON (not test-only)" "$(on $I)" t
flag "status='on', rollout_pct=0, allow_users='{$T}', block_users='{$T}'"; chk "block_users wins over allow_users" "$(on $T)" f
flag "status='on', rollout_pct=0, allow_users='{$T}', block_users='{}', emergency_off=true"; chk "emergency_off turns everyone OFF" "$(on $T)" f
