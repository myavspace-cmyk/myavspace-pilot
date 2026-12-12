#!/usr/bin/env bash
# Local throwaway check of the floor plan disable and destructive rollback scripts (never the pilot). Run as non-root.
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d)
trap '"$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null 2>&1; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55436 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55436 -U postgres -d postgres"; Q="psql -X -qtA -h $D -p 55436 -U postgres -d postgres -c"
$P -f supabase/tests/local/pilot_stub.sql
for m in supabase/migrations/20261213100000_workspaces_flag.sql supabase/migrations/20261213110000_room_run_of_show.sql supabase/migrations/20261213120000_room_floor_plans.sql; do $P -f "$m"; done
chk() { [ "$($Q "$1")" = "$2" ] && echo "PASS $3" || echo "FAIL $3"; }
chk "select count(*) from public.feature_flags where key='floor_plans' and status='off'" 1 "migration: flag ships off"
$P -f supabase/rollback/20261213120000_room_floor_plans_disable.sql
chk "select has_function_privilege('authenticated','public.room_plan_publish(uuid)','execute')" f "disable: RPC execute revoked"
chk "select to_regclass('public.room_plans') is not null" t "disable: data kept"
$Q "insert into storage.objects (bucket_id, name, metadata) values ('room-plans', 'x/y.pdf', '{}')" >/dev/null
$P -f supabase/rollback/20261213120000_room_floor_plans_rollback.sql
chk "select count(*) from pg_proc where proname like 'room_plan%' or proname like 'plan\_%' or proname = 'plans_cleanup_claim'" 0 "rollback: functions dropped"
chk "select to_regclass('public.room_plans') is null and to_regclass('public.room_plan_pins') is null" t "rollback: tables dropped"
chk "select count(*) from pg_policies where policyname like 'room_plans_obj_%'" 0 "rollback: storage policies dropped"
chk "select count(*) from storage.buckets where id='room-plans'" 1 "rollback: non-empty bucket kept (files must be removed via Storage API)"
chk "select count(*) from public.event_rooms" 0 "rollback: run of show untouched (table present)"
chk "select count(*) from public.feature_flags where key in ('ros','workspaces')" 2 "rollback: other flags untouched"
