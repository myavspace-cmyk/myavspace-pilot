#!/usr/bin/env bash
# Local-only check of supabase/migrations/20261231040000_user_menu_prefs.sql and its rollback, on a throwaway PostgreSQL.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/menu-prefs/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="mp_check_$$"; dir=tests/db/menu-prefs; mig=supabase/migrations/20261231040000_user_menu_prefs.sql
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
q() { psql -q -X -d "$db" -v ON_ERROR_STOP=1 "$@"; }
snap() { q -At -c "select md5(coalesce(string_agg(p.oid::regprocedure::text || '|' || p.prosecdef || '|' || coalesce(p.proacl::text, '') || '|' || pg_get_functiondef(p.oid), E'\n' order by p.proname), '')) || ':' || coalesce(to_regclass('public.user_menu_prefs')::text, 'none') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'my_menu_%'"; }
q -f $dir/stubs.sql
before=$(snap)
q -1 -f $mig
after=$(snap)
out=$(q -f $dir/behaviour.sql 2>&1) || true
q -f supabase/rollback/20261231040000_user_menu_prefs_rollback.sql
[ "$(snap)" = "$before" ] && out="$out"$'\nPASS: R1 rollback removes the table and functions' || out="$out"$'\nFAIL: R1 rollback removes the table and functions'
[ "$(q -At -c "select count(*) from auth.users")" = "1" ] && out="$out"$'\nPASS: R2 rollback leaves accounts alone' || out="$out"$'\nFAIL: R2 rollback leaves accounts alone'
q -1 -f $mig
[ "$(snap)" = "$after" ] && out="$out"$'\nPASS: R3 migration re-applies identically' || out="$out"$'\nFAIL: R3 migration re-applies identically'
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sed 's/ \[.*\]$//' | sort -V -u
want=$(grep -oE "'M[0-9]+[a-z]? " $dir/behaviour.sql | sort -u | wc -l); want=$((want + 3))
pass=$(echo "$out" | grep -oE "PASS: [MR][0-9]+[a-z]? " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "MENU PREFS DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "MENU PREFS DB CHECK: PASS ($pass/$want)"
