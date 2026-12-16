#!/bin/sh
# payconcurrency.sh <db>: races on a database with migrations 0 + 0b and pay-seed.sql (copied; the copy is modified).
# Two coordinators paying one crew invoice; two admins granting / revoking the same payroll access; revocation seen by
# an open session at its next statement.
DB=$1; P="psql ${PGARGS:--h /tmp -p 5499 -U postgres}"; U=00000000-0000-4000-8000-0000000000; D=a0000000-0000-4000-8000-00000000000d
run(){ $P -d $DB -At -v ON_ERROR_STOP=1 -c "begin" -c "set local role authenticated" -c "set local request.jwt.claims='{\"sub\":\"$1\",\"role\":\"authenticated\"}'" -c "$2" -c "select pg_sleep(1.5)" -c "commit" 2>&1 | grep ERROR | sed 's/^ERROR: *//' | head -1; }
INV=$($P -d $DB -At -c "select id from crew_invoices where labor_org='$D' and status='sent' limit 1")
echo "two coordinators pay one crew invoice:"; (r=$(run ${U}01 "select set_crew_invoice('$INV','paid','A')"); echo "  first: ${r:-ok}") & sleep 0.3; r=$(run ${U}08 "select set_crew_invoice('$INV','paid','B')"); echo "  second: ${r:-ok}"; wait
echo "  paid notices to the crew member: $($P -d $DB -At -c "select count(*) from notifications where kind='crew_paid' and user_id='${U}03'")"
$P -d $DB -qc "insert into memberships(org_id,user_id,role) values ('$D','${U}05','admin') on conflict do nothing"
echo "two admins grant the same payroll access:"; (r=$(run ${U}01 "select set_payroll_access('$D','${U}02',true,'A grants')"); echo "  first: ${r:-ok}") & sleep 0.3; r=$(run ${U}05 "select set_payroll_access('$D','${U}02',true,'B grants')"); echo "  second: ${r:-ok}"; wait
echo "  grant rows: $($P -d $DB -At -c "select count(*) from payroll_access_grants where user_id='${U}02'"), log rows: $($P -d $DB -At -c "select count(*) from payroll_access_log where user_id='${U}02'")"
echo "two admins revoke it:"; (r=$(run ${U}01 "select set_payroll_access('$D','${U}02',false,'A revokes')"); echo "  first: ${r:-ok}") & sleep 0.3; r=$(run ${U}05 "select set_payroll_access('$D','${U}02',false,'B revokes')"); echo "  second: ${r:-ok}"; wait
echo "  grant rows: $($P -d $DB -At -c "select count(*) from payroll_access_grants where user_id='${U}02'"), log rows: $($P -d $DB -At -c "select count(*) from payroll_access_log where user_id='${U}02'")"
$P -d $DB -qc "insert into payroll_access_grants(org_id,user_id,reason,granted_by) values ('$D','${U}02','x','${U}01')"
echo "revocation reaches an open session at its next statement:"
( $P -d $DB -At -c "begin" -c "set local role authenticated" -c "set local request.jwt.claims='{\"sub\":\"${U}02\",\"role\":\"authenticated\"}'" -c "select '  crew invoices before: '||count(*) from crew_invoices" -c "select pg_sleep(1.5)" -c "select '  after revoke, same transaction: '||count(*) from crew_invoices" -c "commit" 2>&1 | grep invoices\\\|revoke ) & sleep 0.5; $P -d $DB -qc "delete from payroll_access_grants where user_id='${U}02'"; wait
