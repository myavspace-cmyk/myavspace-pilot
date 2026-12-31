#!/usr/bin/env bash
# Local-only check of supabase/migrations/20261231020000_marketing_design_safeguards.sql and its rollback, against a throwaway
# PostgreSQL with stand-ins for the tables it reads. No Supabase, no network, no production access.
#   1. Load the five functions exactly as the earlier migrations define them (the state production runs today).
#   2. Apply the migration and check P1-P3 plus compatibility with today's worker call.
#   3. Run the rollback: definitions, flags and grants must match step 1 byte for byte, and the old behaviour must be back.
#   4. Apply the migration again: it must land identically (rollback leaves nothing behind).
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/marketing-safeguards/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="ms_check_$$"; dir=tests/db/marketing-safeguards; mig=supabase/migrations/20261231020000_marketing_design_safeguards.sql
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
q() { psql -q -X -d "$db" -v ON_ERROR_STOP=1 "$@"; }
q -f $dir/stubs.sql
for n in admin_comm_save admin_comm_template_save admin_comm_submit admin_comm_review; do
  awk "/^create or replace function public.$n\\(/,/^end \\\$\\\$;/" supabase/migrations/20261208102911_communications.sql | q
done
awk '/^create or replace function public.email_claim\(/,/^end \$\$;/' supabase/migrations/20261208161342_email_notifications.sql | q
q -c "revoke execute on function public.email_claim(integer) from public, anon, authenticated; grant execute on function public.email_claim(integer) to service_role;"
snap() { q -At -f $dir/snapshot.sql; }
before=$(snap)
q -1 -f $mig
after=$(snap)
out=$(q -f $dir/behaviour.sql 2>&1) || true
q -f supabase/rollback/20261231020000_marketing_design_safeguards_rollback.sql
rolled=$(snap)
out="$out"$'\n'$(q -f $dir/after-rollback.sql 2>&1 || true)
[ "$rolled" = "$before" ] && out="$out"$'\nPASS: R0 rollback restores definitions, flags and grants exactly' || out="$out"$'\nFAIL: R0 rollback restores definitions, flags and grants exactly'
q -1 -f $mig
again=$(snap)
[ "$again" = "$after" ] && out="$out"$'\nPASS: R7 migration re-applies identically after rollback' || out="$out"$'\nFAIL: R7 migration re-applies identically after rollback'
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sed 's/ \[.*\]$//' | sort -V -u
want=$(cat $dir/behaviour.sql $dir/after-rollback.sql | grep -oE "'[TR][0-9]+[a-z]? " | sort -u | wc -l); want=$((want + 2))
pass=$(echo "$out" | grep -oE "PASS: [TR][0-9]+[a-z]? " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "MARKETING SAFEGUARDS DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "MARKETING SAFEGUARDS DB CHECK: PASS ($pass/$want)"
