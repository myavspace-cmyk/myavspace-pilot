#!/usr/bin/env bash
# Local-only check of supabase/migrations/20261231030000_marketing_send_hold.sql and its rollback, on top of
# 20261231020000_marketing_design_safeguards, against a throwaway PostgreSQL. No Supabase, no network, no production access.
# Usage: PGHOST=/path/to/socket PGUSER=postgres bash tests/db/marketing-send-hold/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
db="sh_check_$$"; dir=tests/db/marketing-send-hold; mig=supabase/migrations/20261231030000_marketing_send_hold.sql
rb=supabase/rollback/20261231030000_marketing_send_hold_rollback.sql
psql -q -c "create database $db"
trap 'psql -q -c "drop database if exists $db" >/dev/null' EXIT
q() { psql -q -X -d "$db" -v ON_ERROR_STOP=1 "$@"; }
q -f tests/db/marketing-safeguards/stubs.sql
q -f $dir/stubs.sql
# Today's functions, as the earlier migrations define them, then PR #194's migration.
for n in admin_comm_save admin_comm_template_save admin_comm_submit admin_comm_review; do
  awk "/^create or replace function public.$n\\(/,/^end \\\$\\\$;/" supabase/migrations/20261208102911_communications.sql | q
done
for n in email_claim email_mark admin_email_overview; do
  awk "/^create or replace function public.$n\\(/,/^end \\\$\\\$;/" supabase/migrations/20261208161342_email_notifications.sql | q
done
q -c "revoke execute on function public.email_claim(integer) from public, anon, authenticated; grant execute on function public.email_claim(integer) to service_role;"
q -1 -f supabase/migrations/20261231020000_marketing_design_safeguards.sql
snap() { q -At -f $dir/snapshot.sql; }
before=$(snap)
q -1 -f $mig
after=$(snap)
out=$(q -f $dir/behaviour.sql 2>&1) || true
# Rollback must refuse while an email is held, then succeed once an admin has dealt with it.
if refusal=$(q -f $rb 2>&1); then out="$out"$'\nFAIL: R0a rollback refuses while Marketing emails are held'
else echo "$refusal" | grep -q "still held" && out="$out"$'\nPASS: R0a rollback refuses while Marketing emails are held' || out="$out"$'\nFAIL: R0a rollback refuses while Marketing emails are held'; fi
q -c "set test.admin = 'yes'; set test.uid = '00000000-0000-0000-0000-00000000000a'; select public.admin_email_discard_held(1);" >/dev/null
q -f $rb
rolled=$(snap)
out="$out"$'\n'$(q -f $dir/after-rollback.sql 2>&1 || true)
[ "$rolled" = "$before" ] && out="$out"$'\nPASS: R0 rollback restores definitions, flags and grants exactly' || out="$out"$'\nFAIL: R0 rollback restores definitions, flags and grants exactly'
q -1 -f $mig
again=$(snap)
[ "$again" = "$after" ] && out="$out"$'\nPASS: R5 migration re-applies identically after rollback' || out="$out"$'\nFAIL: R5 migration re-applies identically after rollback'
echo "$out" | grep -oE "(PASS|FAIL): .*|ERROR: .*" | sed 's/ \[.*\]$//' | sort -V -u
want=$(cat $dir/behaviour.sql $dir/after-rollback.sql | grep -oE "'[HR][0-9]+[a-z]? " | sort -u | wc -l); want=$((want + 3))
pass=$(echo "$out" | grep -oE "PASS: [HR][0-9]+[a-z]? " | sort -u | wc -l)
if echo "$out" | grep -qE "FAIL: |ERROR: " || [ "$pass" -ne "$want" ]; then echo "MARKETING SEND HOLD DB CHECK: FAIL ($pass/$want)"; exit 1; fi
echo "MARKETING SEND HOLD DB CHECK: PASS ($pass/$want)"
