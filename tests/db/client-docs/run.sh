#!/usr/bin/env bash
# Local-only check of the client quotes and invoices migration and its rollback, on a throwaway PostgreSQL.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/client-docs/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="cd_check_$$"; dir=tests/db/client-docs; v=20270102011500_client_quotes_invoices
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
q() { psql -q -X -d "$db" -v ON_ERROR_STOP=1 "$@"; }
q -f $dir/stubs.sql; q -f supabase/migrations/$v.sql; q -f supabase/migrations/20270102015500_client_invoice_payments.sql
out=$(q -f $dir/behaviour.sql 2>&1) || true
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*"
q -f supabase/rollback/20270102015500_client_invoice_payments_rollback.sql; q -f supabase/rollback/${v}_rollback.sql
n=$(echo "$out" | grep -c "PASS: C" || true)
left=$(q -At -c "select count(*) from pg_proc where proname like 'client_doc%' or proname like 'client_invoice%'"); kept=$(q -At -c "select count(*) from public.client_docs_archive")
if [ "$n" -ne 21 ] || [ "$left" != 0 ] || [ "$kept" != 2 ]; then echo "CLIENT DOCS DB CHECK: FAIL ($n/21, functions left $left, archived $kept)"; exit 1; fi
echo "CLIENT DOCS DB CHECK: PASS (21/21 and rollback)"
