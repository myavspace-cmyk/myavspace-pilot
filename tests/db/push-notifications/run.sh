#!/usr/bin/env bash
# Local-only check of supabase/migrations/20261229010000_push_notifications.sql against a throwaway PostgreSQL with small
# stand-ins for auth, vault, pg_net and pg_cron. No Supabase, no network, no production access.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/push-notifications/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="push_check_$$"
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
psql -q -d "$db" -v ON_ERROR_STOP=1 -f tests/db/push-notifications/stubs.sql
psql -q -d "$db" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/20261229010000_push_notifications.sql >/dev/null
out=$(psql -q -d "$db" -f tests/db/push-notifications/behaviour.sql 2>&1)
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sort -u
pass=$(echo "$out" | grep -oE "PASS: P[0-9]+[a-z]? " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne 29 ]; then echo "PUSH DB CHECK: FAIL ($pass/29)"; exit 1; fi
echo "PUSH DB CHECK: PASS ($pass/29)"
