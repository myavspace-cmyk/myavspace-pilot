#!/usr/bin/env bash
# Two-session concurrency checks for floor plans (local throwaway DB, never the pilot). Run as non-root.
#  1. Two publishes in one room at the same time -> serialized: one current plan, sequential versions, no error.
#  2. Cleanup skips a stale row that another transaction holds (SKIP LOCKED), and claims it once released.
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d)
trap '"$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null 2>&1; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55435 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55435 -U postgres -d postgres"; Q="psql -X -qtA -h $D -p 55435 -U postgres -d postgres -c"
$P -f supabase/tests/local/pilot_stub.sql
for m in supabase/migrations/20261213100000_workspaces_flag.sql supabase/migrations/20261213110000_room_run_of_show.sql supabase/migrations/20261213120000_room_floor_plans.sql; do $P -f "$m"; done
$P -f supabase/tests/local/plans_test.sql >/dev/null 2>&1   # fixtures (users, rooms, crew); its own checks run separately
A1=00000000-0000-0000-0000-0000000000a1
RA=$($Q "select id from public.event_rooms where name = 'Ballroom A'"); EV=$($Q "select event_id from public.event_rooms where name = 'Ballroom A'")
mk() { # verified plan in room A, created directly as the superuser (fixture only)
  local id; id=$($Q "select gen_random_uuid()")
  $Q "insert into public.room_plans (id, event_id, room_id, title, storage_path, mime, bytes, uploaded_by, status, object_id, object_etag, verified_at)
      values ('$id', '$EV', '$RA', 'Conc', '$EV/$RA/$id.pdf', 'application/pdf', 10, '$A1', 'verified', gen_random_uuid(), 'e-$id', now());
      insert into storage.objects (id, bucket_id, name, metadata) select object_id, 'room-plans', storage_path, json_build_object('eTag', object_etag, 'size', 10) from public.room_plans where id = '$id';" >/dev/null
  echo "$id"; }
AS="select set_config('role','authenticated',true), set_config('request.jwt.claims','{\"sub\":\"$A1\"}',true);"
PA=$(mk); PB=$(mk); BEFORE=$($Q "select coalesce(max(version),0) from public.room_plans where room_id = '$RA'")
( $Q "begin; $AS select public.room_plan_publish('$PA'); select pg_sleep(2); commit;" >/tmp/pa.out 2>&1 ) &
sleep 0.5
T0=$(date +%s.%N); $Q "begin; $AS select public.room_plan_publish('$PB'); commit;" >/tmp/pb.out 2>&1; T1=$(date +%s.%N); wait
W=$(echo "$T1 - $T0 > 1" | bc)
[ "$W" = 1 ] && echo "PASS publish: second publish waited for the room lock" || echo "FAIL publish did not wait"
[ "$($Q "select count(*) from public.room_plans where room_id = '$RA' and is_current")" = 1 ] && echo "PASS publish: one current plan after concurrent publishes" || echo "FAIL current count"
[ "$($Q "select string_agg(version::text, ',' order by version) from public.room_plans where id in ('$PA','$PB')")" = "$((BEFORE+1)),$((BEFORE+2))" ] && echo "PASS publish: sequential versions" || echo "FAIL versions"
[ "$($Q "select status from public.room_plans where id = '$PB'")" = published ] && ! grep -q ERROR /tmp/pa.out /tmp/pb.out && echo "PASS publish: no errors, last one current" || echo "FAIL publish errors"
# cleanup vs a held row
PX=$($Q "select gen_random_uuid()")
$Q "insert into public.room_plans (id, event_id, room_id, title, storage_path, mime, bytes, uploaded_by, created_at) values ('$PX', '$EV', '$RA', 'Stale', '$EV/$RA/$PX.pdf', 'application/pdf', 10, '$A1', now() - interval '3 hours')" >/dev/null
( $Q "begin; select 1 from public.room_plans where id = '$PX' for update; select pg_sleep(3); commit;" >/dev/null 2>&1 ) &
sleep 0.5
SV="select set_config('role','service_role',true);"
C1=$($Q "begin; $SV select count(*) from public.plans_cleanup_claim(500) where path like '%$PX%'; commit;" | grep -E '^[0-9]+$' | tail -1)
[ "$C1" = 0 ] && [ "$($Q "select status from public.room_plans where id = '$PX'")" = pending ] && echo "PASS cleanup: row held by another transaction skipped" || echo "FAIL cleanup did not skip ($C1)"
wait
C2=$($Q "begin; $SV select count(*) from public.plans_cleanup_claim(500) where path like '%$PX%'; commit;" | grep -E '^[0-9]+$' | tail -1)
[ "$C2" = 1 ] && echo "PASS cleanup: claimed once released" || echo "FAIL cleanup after release ($C2)"
