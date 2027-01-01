#!/usr/bin/env bash
# Local-only check of supabase/migrations/20270101130001_message_groups.sql and its rollback, on a throwaway PostgreSQL.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/message-groups/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="mg_check_$$"; dir=tests/db/message-groups; name=20270101130001_message_groups; fix=20270101132358_message_groups_rules_save_fix
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
q() { psql -q -X -d "$db" -v ON_ERROR_STOP=1 "$@"; }
snap() { q -At -c "select md5(coalesce((select string_agg(pg_get_functiondef(p.oid) || coalesce(p.proacl::text, ''), '' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace), '') || coalesce((select string_agg(table_name || column_name || data_type || coalesce(column_default, ''), '' order by table_name, ordinal_position) from information_schema.columns where table_schema = 'public'), '') || coalesce((select string_agg(policyname || coalesce(qual, '') || coalesce(with_check, ''), '' order by policyname) from pg_policies), ''))"; }
q -f $dir/stubs.sql
before=$(snap); q -1 -f supabase/migrations/$name.sql; q -1 -f supabase/migrations/$fix.sql; after=$(snap)
out=$(q -f $dir/behaviour.sql 2>&1) || true
q -f supabase/rollback/${name}_rollback.sql
r() { [ "$2" = "$3" ] && out="$out"$'\n'"PASS: $1" || out="$out"$'\n'"FAIL: $1"; }
r "R1 rollback removes every table, function and policy it added" "$(snap)" "$before"
q -1 -f supabase/migrations/$name.sql; q -1 -f supabase/migrations/$fix.sql
r "R2 migration re-applies identically" "$(snap)" "$after"
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sort -V -u
want=$(( $(grep -oE "'G[0-9]+ " $dir/behaviour.sql | sort -u | wc -l) + 2 ))
pass=$(echo "$out" | grep -oE "PASS: [GR][0-9]+ " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "MESSAGE GROUPS DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "MESSAGE GROUPS DB CHECK: PASS ($pass/$want)"
