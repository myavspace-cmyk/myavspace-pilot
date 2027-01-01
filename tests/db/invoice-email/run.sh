#!/usr/bin/env bash
# Local-only check of supabase/migrations/20261231050000_invoice_email.sql and its rollback, on a throwaway PostgreSQL.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/invoice-email/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="ie_check_$$"; dir=tests/db/invoice-email; mig=supabase/migrations/20261231050000_invoice_email.sql; rb=supabase/rollback/20261231050000_invoice_email_rollback.sql
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
q() { psql -q -X -d "$db" -v ON_ERROR_STOP=1 "$@"; }
snap() { q -At -c "select md5(coalesce(string_agg(p.oid::regprocedure::text || '|' || p.prosecdef || '|' || coalesce(p.proacl::text, '') || '|' || pg_get_functiondef(p.oid), E'\n' order by p.proname), '')) || ':' || coalesce(to_regclass('public.invoice_shares')::text, 'none') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'invoice_share%' or p.proname in ('email_fill','email_claim','email_enqueue'))"; }
q -f $dir/stubs.sql
q -f $dir/seed.sql
before=$(snap)
q -1 -f $mig
after=$(snap)
out=$(q -f $dir/behaviour.sql 2>&1) || true
q -f $rb
[ "$(snap)" = "$before" ] && out="$out"$'\nPASS: R1 rollback puts email_fill and email_claim back and removes the rest' || out="$out"$'\nFAIL: R1 rollback puts email_fill and email_claim back and removes the rest'
[ "$(q -At -c "select count(*) from public.invoices")|$(q -At -c "select count(*) from auth.users")|$(q -At -c "select count(*) from public.email_outbox where status = 'queued'")|$(q -At -c "select count(*) from public.email_outbox")" = "2|6|0|7" ] \
  && out="$out"$'\nPASS: R2 rollback leaves invoices, accounts and email history alone, and no invoice email is left waiting' || out="$out"$'\nFAIL: R2 rollback leaves invoices, accounts and email history alone, and no invoice email is left waiting'
q -c "delete from public.email_outbox; delete from public.email_types where key = 'invoice_share'"
q -1 -f $mig
[ "$(snap)" = "$after" ] && out="$out"$'\nPASS: R3 migration re-applies identically' || out="$out"$'\nFAIL: R3 migration re-applies identically'
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sed 's/ \[.*\]$//' | sort -V -u
want=$(grep -oE "'[EVLP][0-9]+[a-z]? " $dir/behaviour.sql | sort -u | wc -l); want=$((want + 3))
pass=$(echo "$out" | grep -oE "PASS: [EVLPR][0-9]+[a-z]? " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "INVOICE EMAIL DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "INVOICE EMAIL DB CHECK: PASS ($pass/$want)"
