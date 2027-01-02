#!/usr/bin/env bash
# Local-only check of supabase/migrations/20270102060000_message_group_look.sql and its rollback, on a throwaway
# PostgreSQL. It also re-runs the earlier group checks on top of the new version, with the AI check off.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/message-group-look/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="ml_check_$$"; dir=tests/db/message-group-look; groups=tests/db/message-groups; mod=20270102060000_message_group_look
trap 'for x in a b; do psql -q -c "drop database if exists ${db}_$x" >/dev/null 2>&1; done' EXIT
q() { local n=$1; shift; psql -q -X -d "${db}_$n" -v ON_ERROR_STOP=1 "$@"; }
snap() { q a -At -c "select md5(coalesce((select string_agg(pg_get_functiondef(p.oid) || coalesce(p.proacl::text, ''), '' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace), '') || coalesce((select string_agg(table_name || column_name || data_type || coalesce(column_default, ''), '' order by table_name, column_name) from information_schema.columns where table_schema = 'public'), '') || coalesce((select string_agg(indexdef, '' order by indexname) from pg_indexes where schemaname = 'public'), ''))"; }
for x in a b; do
  psql -q -c "create database ${db}_$x"
  q $x -f $groups/stubs.sql
  q $x -c "alter table public.support_tickets add primary key (id), add priority text default 'normal'; create table public.support_messages (id bigserial, ticket_id uuid, author uuid, by_admin boolean default false, internal boolean default false, body text); create table public.support_events (id bigserial, ticket_id uuid, by uuid, what text);"
  for m in 20270101130001_message_groups 20270101132358_message_groups_rules_save_fix 20270102041920_message_group_moderator; do q $x -1 -f supabase/migrations/$m.sql; done
done
q a -c "update public.msg_group_rules set open = true, per_minute = 60; set test.uid = '00000000-0000-0000-0000-0000000000a1'; select public.msg_group_create('Live before', '', null);
  insert into public.msg_group_members (group_id, user_id, role) select g.id, ('00000000-0000-0000-0000-0000000000' || x)::uuid, case x when 'b2' then 'admin' else 'member' end from public.msg_groups g, unnest(array['b2','c3','d4']) x;
  select public.msg_group_post(id, 'from before') from public.msg_groups;" >/dev/null
before=$(snap); q a -1 -f supabase/migrations/$mod.sql; after=$(snap); q b -1 -f supabase/migrations/$mod.sql
out=$(q a -f $dir/behaviour.sql 2>&1) || true
old=$(q b -f $groups/behaviour.sql 2>&1) || true
r() { [ "$2" = "$3" ] && out="$out"$'\n'"PASS: $1" || out="$out"$'\n'"FAIL: $1 ($2 / $3)"; }
r "R1 the earlier group checks still pass" "$(echo "$old" | grep -oE "PASS: G[0-9]+ " | sort -u | wc -l)/$(echo "$old" | grep -cE "FAIL: |ERROR: " || true)" "$(grep -oE "'G[0-9]+ " $groups/behaviour.sql | sort -u | wc -l)/0"
q a -f supabase/rollback/${mod}_rollback.sql
r "R2 rollback restores the earlier functions, tables and grants" "$(snap)" "$before"
r "R3 and keeps every message" "$(q a -At -c "select count(*) from public.msg_group_messages where body in ('from before','a reply','plain','older app','waiting')")" "5"
q a -1 -f supabase/migrations/$mod.sql
r "R4 migration re-applies identically" "$(snap)" "$after"
echo "$old" | grep -E "FAIL: |ERROR: " || true
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sort -V -u
want=$(( $(grep -oE "'L[0-9]+ " $dir/behaviour.sql | sort -u | wc -l) + 4 ))
pass=$(echo "$out" | grep -oE "PASS: [LR][0-9]+ " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "GROUP LOOK DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "GROUP LOOK DB CHECK: PASS ($pass/$want)"
