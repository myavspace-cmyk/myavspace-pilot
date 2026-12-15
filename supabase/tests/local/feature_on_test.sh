#!/usr/bin/env bash
# Throwaway local test (no pilot connection): starts a temporary Postgres, creates minimal auth/feature_flags stand-ins
# that mimic the pilot's verified feature_enabled() semantics, applies the real feature_on() from the migration, and checks
# it fails closed. Usage: bash supabase/tests/local/feature_on_test.sh
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d); trap 'pg_ctl_stop' EXIT
pg_ctl_stop() { "$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"; }
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55432 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55432 -U postgres -d postgres"
$P <<'SQL'
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub','')::uuid $$;
create table public.feature_flags (key text primary key, name text, description text, routes text[] default '{}', status text default 'on',
  emergency_off boolean default false, allow_users uuid[] default '{}', block_users uuid[] default '{}', rollout_pct int default 100);
-- Stand-in with the pilot's verified order: missing row -> true; emergency_off -> false; allow_users -> true even if off; off -> false.
create function public.feature_enabled(p_key text, p_user uuid) returns boolean language plpgsql stable as $$
declare f public.feature_flags; begin
  select * into f from public.feature_flags where key = p_key; if not found then return true; end if;
  if f.emergency_off then return false; end if;
  if p_user is not null and p_user = any(f.allow_users) then return true; end if;
  return f.status <> 'off'; end $$;
SQL
$P -f supabase/migrations/20261213100000_workspaces_flag.sql
U=11111111-1111-1111-1111-111111111111
chk() { local claims=$1 key=$2 want=$3 got; got=$($P -t -A -c "set local role authenticated; select set_config('request.jwt.claims','$claims',true); select public.feature_on('$key');" | tail -1)
  [ "$got" = "$want" ] && echo "PASS $4" || { echo "FAIL $4 (got $got want $want)"; exit 1; }; }
chk "{\"sub\":\"$U\"}" workspaces f "seeded flag is off"
$P -c "update public.feature_flags set allow_users = '{$U}' where key = 'workspaces'"
chk "{\"sub\":\"$U\"}" workspaces f "allow_users cannot override status off"
chk "{\"sub\":\"$U\"}" missing_key f "missing row is off (feature_enabled alone says on)"
chk "{}" workspaces f "null caller is off"
$P -c "update public.feature_flags set status = 'on', allow_users = '{}' where key = 'workspaces'"
chk "{\"sub\":\"$U\"}" workspaces t "status on, signed-in caller"
chk "{}" workspaces f "status on, null caller still off"
$P -c "update public.feature_flags set emergency_off = true where key = 'workspaces'"
chk "{\"sub\":\"$U\"}" workspaces f "emergency_off"
r=$($P -t -A -c "set role anon; select public.feature_on('workspaces');" 2>&1 || true); echo "$r" | grep -q "permission denied" && echo "PASS anon has no execute" || { echo "FAIL anon execute: $r"; exit 1; }
$P -f supabase/rollback/20261213100000_workspaces_flag_disable.sql && $P -t -A -c "select status from public.feature_flags where key='workspaces'" | grep -qx off && echo "PASS disable sets off"
$P -f supabase/rollback/20261213100000_workspaces_flag_rollback.sql && echo "PASS destructive rollback applies"
