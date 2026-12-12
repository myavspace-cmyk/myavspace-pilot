#!/usr/bin/env bash
# Local throwaway database tests (never connect to the pilot). Must run as a non-root user (initdb refuses root).
# Usage: bash supabase/tests/local/run.sh   (from the repository root)
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d)
trap '"$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null 2>&1; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55433 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55433 -U postgres -d postgres"
$P -f supabase/tests/local/pilot_stub.sql
for m in "$@"; do $P -f "$m"; done
$P -f "${TESTS:-supabase/tests/local/ros_test.sql}" 2>&1 | grep -oE "(PASS|FAIL|ERROR).*"; echo "exit=${PIPESTATUS[0]}"
