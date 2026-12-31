#!/usr/bin/env bash
# Local-only check of the Company Admin migration on a throwaway PostgreSQL (no Supabase, no network, no production).
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/company-admin/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="ca_check_$$"
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
psql -q -d "$db" -v ON_ERROR_STOP=1 -f tests/db/company-admin/stubs.sql
psql -q -d "$db" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/20261231010000_company_admin_signin.sql >/dev/null
out=$(psql -q -d "$db" -f tests/db/company-admin/behaviour.sql 2>&1) || true
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sort -u
want=$(grep -oE "'C[0-9]+ " tests/db/company-admin/behaviour.sql | sort -u | wc -l)
pass=$(echo "$out" | grep -oE "PASS: C[0-9]+ " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "COMPANY ADMIN DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "COMPANY ADMIN DB CHECK: PASS ($pass/$want)"
