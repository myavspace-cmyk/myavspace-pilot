#!/usr/bin/env bash
# Local-only check of supabase/migrations/20261230020000_test_accounts.sql against a throwaway PostgreSQL with stand-ins
# for the tables it reads. No Supabase, no network, no production access.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/test-accounts/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="ta_check_$$"
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
psql -q -d "$db" -v ON_ERROR_STOP=1 -f tests/db/test-accounts/stubs.sql
psql -q -d "$db" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/20261230020000_test_accounts.sql >/dev/null
psql -q -d "$db" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/20261230030000_test_accounts_invite_fix.sql >/dev/null
out=$(psql -q -d "$db" -f tests/db/test-accounts/behaviour.sql 2>&1) || true
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sort -u
want=$(grep -oE "'T[0-9]+[a-z]? " tests/db/test-accounts/behaviour.sql | sort -u | wc -l)
pass=$(echo "$out" | grep -oE "PASS: T[0-9]+[a-z]? " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "TEST ACCOUNTS DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "TEST ACCOUNTS DB CHECK: PASS ($pass/$want)"
