#!/bin/sh
# paytests.sh <db> [after]: crew pay / roster-note visibility for every account, then payroll grant scenarios (after only)
# Needs pay-seed.sql loaded on top of the seeded database (in-house and outside bookings, crew invoices, roster rates and notes).
DB=$1; A=$(dirname "$0")/as.sh; U=00000000-0000-4000-8000-0000000000
D=a0000000-0000-4000-8000-00000000000d; E=a0000000-0000-4000-8000-00000000000e; B=a0000000-0000-4000-8000-00000000000b
crew() { r=$($A $DB $1 "select count(default_rate)||'r/'||count(notes)||'n' from labor_crew('$2')"); case "$r" in ERROR*) echo "-";; *) echo "$r";; esac; }
row() { u=$1; n=$2
  direct=$($A $DB $U$u "select count(default_rate) from labor_roster" | sed 's/ERROR permission denied.*/denied/')
  own=$($A $DB $U$u "select coalesce(string_agg(default_rate::text,','),'none') from my_roster_terms()" | sed 's/ERROR function.*/n\/a/')
  printf "%-26s %-7s %-7s %-7s %-7s %-4s %-4s %-12s\n" "$n" "$direct" "$(crew $U$u $D)" "$(crew $U$u $E)" "$(crew $U$u $B)" \
    "$($A $DB $U$u "select count(*) from offer_pay")" "$($A $DB $U$u "select count(*) from crew_invoices")" "$own"; }
hdr() { printf "%-26s %-7s %-7s %-7s %-7s %-4s %-4s %-12s\n" account direct crew_D crew_E crew_B pay inv own_rate; }
hdr
row 01 "D admin"; row 02 "D tech"; row 03 "D tech (own in-house offer)"; row 06 "D tech + E admin"; row 08 "D labor coordinator"
row 04 "planner"; row 05 "E admin"; row 09 "B labor-co admin"; row 11 "B labor staff (no dept yet)"; row 10 "freelancer (B, E roster)"
[ "$2" = after ] || exit 0
echo; echo "== payroll authorization"
echo "tech grants self:        $($A $DB ${U}02 "select set_payroll_access('$D','${U}02',true,'x')")"
echo "non-admin grants other:  $($A $DB ${U}08 "select set_payroll_access('$D','${U}03',true,'x')")"
echo "admin, no reason:        $($A $DB ${U}01 "select set_payroll_access('$D','${U}03',true,' ')")"
echo "admin grants outsider:   $($A $DB ${U}01 "select set_payroll_access('$D','${U}09',true,'x')")"
echo "direct insert grant:     $($A $DB ${U}02 "insert into payroll_access_grants(org_id,user_id,reason) values ('$D','${U}02','x')")"
echo "direct insert log:       $($A $DB ${U}02 "insert into payroll_access_log(org_id,user_id,granted) values ('$D','${U}02',true)")"
echo "self-promote to labor:   $($A $DB ${U}02 "update memberships set department='labor' where user_id=auth.uid() returning 1")"
echo "rival admin grants in D: $($A $DB ${U}05 "select set_payroll_access('$D','${U}03',true,'x')")"
echo "admin grants D tech 03:  $($A $DB ${U}01 "select set_payroll_access('$D','${U}03',true,'Runs weekly payroll')") ok"
echo "E admin grants 06 in E:  (06 is already E admin)"
hdr; row 03 "03 with D payroll"; row 02 "02 (no grant)"
echo "03 sees grants/log:      $($A $DB ${U}03 "select count(*) from payroll_access_grants")/$($A $DB ${U}03 "select count(*) from payroll_access_log")   admin: $($A $DB ${U}01 "select count(*) from payroll_access_grants")/$($A $DB ${U}01 "select count(*) from payroll_access_log")   tech 02: $($A $DB ${U}02 "select count(*) from payroll_access_grants")/$($A $DB ${U}02 "select count(*) from payroll_access_log")"
echo "03 marks invoice paid:   $($A $DB ${U}03 "select set_crew_invoice((select id from crew_invoices where user_id='${U}03'),'paid','x')")"
echo "03 grants 02 onward:     $($A $DB ${U}03 "select set_payroll_access('$D','${U}02',true,'x')")"
echo "admin revokes 03:        $($A $DB ${U}01 "select set_payroll_access('$D','${U}03',false,'Role ended')") ok"
hdr; row 03 "03 after revoke"
$A $DB ${U}01 "select set_payroll_access('$D','${U}03',true,'Back on payroll')" >/dev/null
# Exit audit controls. Use psql directly so a pipeline cannot hide SQL failure.
exit_sql() {
  psql ${PGARGS:--h /tmp -p 5499 -U postgres} -X -qAt -v ON_ERROR_STOP=1 -d "$DB" "$@"
}
exit_fail() { echo "Payroll exit control failed: $1" >&2; exit 1; }
target="org_id='$D' and user_id='${U}03'"
remove="delete from public.memberships where $target returning user_id"
state="select (select count(*) from public.memberships where $target),
 (select count(*) from public.payroll_access_grants where $target),
 (select count(*) from public.payroll_access_log where $target),
 (select count(*) from public.payroll_access_log where $target and not granted
  and actor='${U}01' and reason='system: membership ended')"
before=$(exit_sql -c "$state") || exit_fail baseline
case "$before" in "1|1|"*) ;; *) exit_fail "missing member or grant";; esac
if denial=$(exit_sql -c "$remove" 2>&1); then
  exit_fail "actorless removal succeeded"
else
  status=$?
fi
[ "$status" -eq 1 ] || [ "$status" -eq 3 ] || exit_fail "psql status $status"
printf '%s\n' "$denial" | grep -Eq '^ERROR: +AUDIT: grant-bearing exit requires a signed-in actor$' ||
  exit_fail "wrong refusal"
after=$(exit_sql -c "$state") || exit_fail "denial readback"
[ "$before" = "$after" ] || exit_fail "denial changed state"
removed=$(exit_sql -c 'begin' \
  -c "set local request.jwt.claims = '{\"sub\":\"${U}01\",\"role\":\"authenticated\"}'" \
  -c "$remove" -c 'commit') || exit_fail "attributed removal"
[ "$removed" = "${U}03" ] || exit_fail "expected one removal"
counts=${before#1|1|}
logs=${counts%|*}
exits=${counts#*|}
final=$(exit_sql -c "$state") || exit_fail "final readback"
[ "$final" = "0|0|$((logs + 1))|$((exits + 1))" ] || exit_fail "grant or audit mismatch"
echo "Payroll exit controls passed"
hdr; row 03 "03 granted, left company"
echo "log entries:             $(psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "select string_agg(granted::text||':'||reason, ' | ' order by id) from payroll_access_log")"
echo; echo "== labor company B: the same rule as production"
hdr; row 09 "B admin"; row 11 "B staff (pre-existing)"
echo "11 department after 0b:   $(psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "select coalesce(department,'none') from memberships where user_id='${U}11'")"
psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -qc "insert into auth.users (id, email, email_confirmed_at) values ('${U}12','laborlate@test.local',now())"
echo "12 joins B after 0b, dept: $(psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "select coalesce(department,'none') from memberships where user_id='${U}12'")"
echo "B admin sets warehouse:   $($A $DB ${U}09 "select set_member_department('$B','${U}11','warehouse')")"
echo "B admin removes 11 from labor: $($A $DB ${U}09 "select set_member_department('$B','${U}11','')") ok"
hdr; row 11 "B staff, no department"
INV=$(psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "select id from crew_invoices where labor_org='$B' limit 1")
echo "11 marks invoice paid:    $($A $DB ${U}11 "select set_crew_invoice('$INV','paid','x')")"
echo "11 still books crew:      staffing visible $($A $DB ${U}11 "select count(*) from staffing_requests where labor_org='$B'"), labor_crew rows $($A $DB ${U}11 "select count(*) from labor_crew('$B')")"
echo "B admin grants 11 payroll: $($A $DB ${U}09 "select set_payroll_access('$B','${U}11',true,'Bookkeeper')") ok"
hdr; row 11 "B staff + payroll grant"
echo "B admin restores 11 labor: $($A $DB ${U}09 "select set_member_department('$B','${U}11','labor')") ok"
hdr; row 11 "B staff back in labor"
