#!/bin/sh
# Realistic financial activity through the real RPCs, as the users who would do it.
DB=$1; A=$(dirname "$0")/as.sh; ADM=00000000-0000-4000-8000-000000000001; PLN=00000000-0000-4000-8000-000000000004; RIV=00000000-0000-4000-8000-000000000005
E1=e0000000-0000-4000-8000-000000000001; E2=e0000000-0000-4000-8000-000000000002
Q=$($A $DB $ADM "select public.save_quote('$E1', null, 'Main show AV', '[{\"label\":\"Audio\",\"qty\":1,\"rate\":1000}]', 0, current_date + 15, 'n', true)"); echo "quote sent: $Q"
echo "draft quote: $($A $DB $ADM "select public.save_quote('$E1', null, 'Second look', '[{\"label\":\"Video\",\"qty\":1,\"rate\":500}]', 0, current_date + 15, 'n', false) is not null")"
echo "planner approves: $($A $DB $PLN "select public.approve_quote('$Q')")"
echo "deposit invoice: $($A $DB $ADM "select public.save_invoice('$E1', null, 'deposit', '[{\"label\":\"Deposit\",\"qty\":1,\"rate\":300}]', 0, current_date + 30, 'n', true) is not null")"
echo "change requested: $($A $DB $PLN "select public.request_change('$E1', 'Extra mic', 'one more')")"
C=$(psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "select id from public.change_requests where event_id='$E1'")
echo "change priced: $($A $DB $ADM "select public.propose_change('$C', '[{\"label\":\"Mic\",\"qty\":1,\"rate\":40}]', 0, '', '', '')")"
echo "quote request: $($A $DB $PLN "select public.create_brief('Spring gala', 'Hall', 'Chicago', current_date + 60, current_date + 60, 100, array['audio'], current_date + 30, array['a0000000-0000-4000-8000-00000000000d']::uuid[], 'please quote') is not null")"
echo "rival quote: $($A $DB $RIV "select public.save_quote('$E2', null, 'Rival AV', '[{\"label\":\"Audio\",\"qty\":1,\"rate\":777}]', 0, current_date + 15, 'n', true) is not null")"
