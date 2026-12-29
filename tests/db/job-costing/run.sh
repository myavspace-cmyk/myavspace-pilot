#!/usr/bin/env bash
# Local-only check of supabase/migrations/20261230010000_job_costing.sql against a throwaway PostgreSQL with stand-ins
# for the tables it reads. No Supabase, no network, no production access.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/job-costing/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="job_check_$$"
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
psql -q -d "$db" -v ON_ERROR_STOP=1 -f tests/db/job-costing/stubs.sql
psql -q -d "$db" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/20261230010000_job_costing.sql >/dev/null
out=$(psql -q -d "$db" -f tests/db/job-costing/behaviour.sql 2>&1) || true
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sort -u
want=$(grep -oE "'J[0-9]+[a-z]? " tests/db/job-costing/behaviour.sql | sort -u | wc -l)
pass=$(echo "$out" | grep -oE "PASS: J[0-9]+[a-z]? " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "JOB COSTING DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "JOB COSTING DB CHECK: PASS ($pass/$want)"
