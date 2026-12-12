#!/usr/bin/env bash
# Local throwaway check of the ROS disable and destructive rollback scripts (never the pilot). Run as non-root.
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d)
trap '"$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null 2>&1; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55434 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55434 -U postgres -d postgres"
Q="psql -X -qtA -h $D -p 55434 -U postgres -d postgres -c"
$P -f supabase/tests/local/pilot_stub.sql
$P -f supabase/migrations/20261213100000_workspaces_flag.sql -f supabase/migrations/20261213110000_room_run_of_show.sql
$P -f supabase/rollback/20261213110000_room_run_of_show_disable.sql
[ "$($Q "select status from public.feature_flags where key='ros'")" = off ] && echo "PASS disable: flag off" || echo "FAIL disable flag"
[ "$($Q "select has_function_privilege('authenticated','public.ros_items_replace(uuid,uuid,date,int,jsonb)','execute')")" = f ] && echo "PASS disable: RPC execute revoked" || echo "FAIL disable revoke"
[ "$($Q "select to_regclass('public.ros_items') is not null")" = t ] && echo "PASS disable: data kept" || echo "FAIL disable kept"
$P -f supabase/rollback/20261213110000_room_run_of_show_rollback.sql
[ "$($Q "select count(*) from pg_proc where proname like 'ros\_%'")" = 0 ] && echo "PASS rollback: functions dropped" || echo "FAIL rollback functions"
[ "$($Q "select count(*) from information_schema.columns where table_schema='public' and ((table_name='events' and column_name='timezone') or (table_name='staffing_requests' and column_name='room_id'))")" = 0 ] && echo "PASS rollback: columns dropped" || echo "FAIL rollback columns"
[ "$($Q "select to_regclass('public.event_rooms') is null and to_regclass('public.ros_items') is null")" = t ] && echo "PASS rollback: tables dropped" || echo "FAIL rollback tables"
[ "$($Q "select count(*) from public.feature_flags where key='ros'")" = 0 ] && echo "PASS rollback: flag row removed" || echo "FAIL rollback flag"
[ "$($Q "select count(*) from public.feature_flags where key='workspaces'")" = 1 ] && echo "PASS rollback: workspaces untouched" || echo "FAIL workspaces"
