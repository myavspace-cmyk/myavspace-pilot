#!/usr/bin/env bash
# Local-only check of 20270101041404_notification_delete.sql and its rollback, on a throwaway PostgreSQL.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/notification-delete/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="nd_check_$$"
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
q() { psql -q -X -At -d "$db" -v ON_ERROR_STOP=1 "$@"; }
A=00000000-0000-0000-0000-0000000000a1; B=00000000-0000-0000-0000-0000000000b2
N1=00000000-0000-0000-0000-000000000001; N3=00000000-0000-0000-0000-000000000003
fail=0
is() { if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 (got $2, want $3)"; fail=1; fi; }
as() { q -c "set test.uid = '$1'; set role authenticated; $2"; }
q -f tests/db/menu-prefs/stubs.sql
q <<SQL
grant usage on schema auth to authenticated;
create table public.notifications (id uuid primary key, user_id uuid not null, title text, read_at timestamptz, dedupe_key text unique);
alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());
grant select on public.notifications to authenticated;
insert into public.notifications values ('$N1','$A','one',null,'k1'),('00000000-0000-0000-0000-000000000002','$A','two',null,null),('$N3','$B','three',null,null);
SQL
q -1 -f supabase/migrations/20270101041404_notification_delete.sql
as $A "select public.remove_notification('$N1')" >/dev/null
is "N1 deleted notification disappears for its owner" "$(as $A 'select count(*) from public.notifications')" 1
is "N2 the row is kept, marked read, with its send-once key" "$(q -c "select count(*) from public.notifications where id='$N1' and removed_at is not null and read_at is not null and dedupe_key='k1'")" 1
as $A "select public.remove_notification('$N3')" >/dev/null
is "N3 someone else's notification can't be deleted" "$(as $B 'select count(*) from public.notifications')" 1
is "N4 the public can't call it" "$(q -c "select has_function_privilege('anon','public.remove_notification(uuid)','execute')")" f
if q -c "select public.remove_notification('$N1')" >/dev/null 2>&1; then is "N5 sign-in required" allowed refused; else is "N5 sign-in required" refused refused; fi
q -f supabase/rollback/20270101041404_notification_delete_rollback.sql
is "R1 rollback shows everything again" "$(as $A 'select count(*) from public.notifications')" 2
q -1 -f supabase/migrations/20270101041404_notification_delete.sql
is "R2 migration re-applies" "$(q -c "select count(*) from pg_proc where proname='remove_notification'")" 1
[ $fail = 0 ] && echo "NOTIFICATION DELETE DB CHECK: PASS" || { echo "NOTIFICATION DELETE DB CHECK: FAIL"; exit 1; }
