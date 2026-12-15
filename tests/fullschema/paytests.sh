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
row 04 "planner"; row 05 "E admin"; row 09 "B labor-co admin"; row 10 "freelancer (B, E roster)"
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
psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -qc "delete from memberships where org_id='$D' and user_id='${U}03'"
hdr; row 03 "03 granted, left company"
echo "log entries:             $(psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "select string_agg(granted::text||':'||reason, ' | ' order by id) from payroll_access_log")"
