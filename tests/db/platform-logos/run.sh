#!/usr/bin/env bash
# Local-only check of the platform logo migrations on a throwaway PostgreSQL (no Supabase, no network, no production).
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/platform-logos/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="logo_check_$$"
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
psql -q -d "$db" -v ON_ERROR_STOP=1 -f tests/db/platform-logos/stubs.sql
psql -q -d "$db" -v ON_ERROR_STOP=1 -f supabase/migrations/20261227092000_separate_platform_logo_assets.sql >/dev/null
psql -q -d "$db" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/20261230040000_platform_logos_everywhere.sql >/dev/null
out=$(psql -q -d "$db" -f tests/db/platform-logos/behaviour.sql 2>&1) || true
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sort -u
want=$(grep -oE "'L[0-9]+ " tests/db/platform-logos/behaviour.sql | sort -u | wc -l)
pass=$(echo "$out" | grep -oE "PASS: L[0-9]+ " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "PLATFORM LOGOS DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "PLATFORM LOGOS DB CHECK: PASS ($pass/$want)"
