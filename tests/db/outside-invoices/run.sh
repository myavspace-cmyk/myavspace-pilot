#!/usr/bin/env bash
# Local-only check of supabase/migrations/20261231060000_outside_invoices.sql and its rollback, on a throwaway PostgreSQL.
# Builds on the invoice email check's stand-ins (and applies 20261231050000 first, as in production).
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/outside-invoices/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="oi_check_$$"; dir=tests/db/outside-invoices; mig=supabase/migrations/20261231060000_outside_invoices.sql; rb=supabase/rollback/20261231060000_outside_invoices_rollback.sql
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
q() { psql -q -X -d "$db" -v ON_ERROR_STOP=1 "$@"; }
snap() { q -At -c "select md5(coalesce(string_agg(p.oid::regprocedure::text || '|' || p.prosecdef || '|' || coalesce(p.proacl::text, '') || '|' || pg_get_functiondef(p.oid), E'\n' order by p.oid::regprocedure::text), '')) || ':' || coalesce(to_regclass('public.outside_invoices')::text, 'none') || ':' || (select pg_get_constraintdef(oid) from pg_constraint where conname = 'invoice_shares_kind_check') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'invoice_share%' or p.proname like 'outside_%')"; }
q -f tests/db/invoice-email/stubs.sql
q -f $dir/extra-stubs.sql
q -f tests/db/invoice-email/seed.sql
q -1 -f supabase/migrations/20261231050000_invoice_email.sql 2>&1 | grep -v "transaction" || true
q -f $dir/seed.sql
before=$(snap)
q -1 -f $mig 2>&1 | grep -v "transaction" || true
after=$(snap)
out=$(q -f $dir/behaviour.sql 2>&1) || true
q -f $rb
[ "$(snap)" = "$before" ] && out="$out"$'\nPASS: R1 rollback puts the invoice email functions back and removes the rest' || out="$out"$'\nFAIL: R1 rollback puts the invoice email functions back and removes the rest'
[ "$(q -At -c "select count(*) from public.invoices")|$(q -At -c "select count(*) from public.crew_invoices")|$(q -At -c "select count(*) from auth.users")" = "2|1|9" ] \
  && out="$out"$'\nPASS: R2 rollback leaves other invoices and accounts alone' || out="$out"$'\nFAIL: R2 rollback leaves other invoices and accounts alone'
q -1 -f $mig 2>&1 | grep -v "transaction" || true
[ "$(snap)" = "$after" ] && out="$out"$'\nPASS: R3 migration re-applies identically' || out="$out"$'\nFAIL: R3 migration re-applies identically'
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sed 's/ \[.*\]$//' | sort -V -u
want=$(grep -oE "'[OCIPSG][0-9]+[a-z]? " $dir/behaviour.sql | sort -u | wc -l); want=$((want + 3))
pass=$(echo "$out" | grep -oE "PASS: [OCIPSGR][0-9]+[a-z]? " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "OUTSIDE INVOICES DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "OUTSIDE INVOICES DB CHECK: PASS ($pass/$want)"
