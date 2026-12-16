#!/bin/sh
DB=$1; A=$(dirname "$0")/as.sh; P="psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At"
ADM=00000000-0000-4000-8000-000000000001; PLN=00000000-0000-4000-8000-000000000004; T=00000000-0000-4000-8000-000000000002; RIV=00000000-0000-4000-8000-000000000005; E3=e0000000-0000-4000-8000-000000000003
Q=$($A $DB $ADM "select public.save_quote('$E3', null, 'Fresh AV', '[{\"label\":\"Projector package\",\"qty\":2,\"rate\":900},{\"label\":\"Early-booking discount\",\"qty\":1,\"rate\":-200},{\"label\":\"LED wall\",\"qty\":1,\"rate\":4000}]', 0, null, '', true)")
echo "planner approves quote with a discount line: $($A $DB $PLN "select public.approve_quote('$Q')")ok"
echo "gear sections drafted: $($P -c "select string_agg(line_no||':'||label, ', ' order by line_no) from public.gear_sections where event_id='$E3'")"
echo "service role edits the approved quote: $($P -c "update public.quotes set amount = 1 where id='$Q'" 2>&1 | grep -o 'ERROR.*' | cut -c1-80)"
echo "same-value update allowed: $($P -c "update public.quotes set amount = amount where id='$Q'")"
C=$($A $DB $PLN "select public.request_change('$E3', 'Room swap', 'x')"); $A $DB $ADM "select public.propose_change('$C', '[{\"label\":\"Remove second projector\",\"qty\":1,\"rate\":-500},{\"label\":\"Lectern mic\",\"qty\":1,\"rate\":40,\"category\":\"equipment\"}]', 0, '', '', '')" >/dev/null
echo "planner approves change with a credit line: $($A $DB $PLN "select public.respond_change('$C', 1, 'approve', '')")ok -> change sections: $($P -c "select string_agg(line_no||':'||label, ', ') from public.gear_sections where event_id='$E3' and source='change'")"
echo "readiness -> planner: $($A $DB $PLN "select public.event_readiness('$E3')")"
echo "             production: $($A $DB $ADM "select public.event_readiness('$E3')")"
echo "             other company: $($A $DB $RIV "select coalesce(public.event_readiness('$E3')::text, 'null')")"
echo "planner calls gear_short_exists: $($A $DB $PLN "select public.gear_short_exists('$E3')")"
echo "planner calls gear_availability: $($A $DB $PLN "select count(*) from public.gear_availability('$E3')")"
echo "production gear_availability still works: $($A $DB $ADM "select count(*) from public.gear_availability('$E3')") rows"
