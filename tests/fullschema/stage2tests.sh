#!/bin/sh
DB=$1; A=$(dirname "$0")/as.sh; P="psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At"
ADM=00000000-0000-4000-8000-000000000001; PRV=00000000-0000-4000-8000-000000000009; FR=00000000-0000-4000-8000-000000000010; L=a0000000-0000-4000-8000-00000000000b
E1=e0000000-0000-4000-8000-000000000001; E2=e0000000-0000-4000-8000-000000000002
$P -c "update public.events set start_date = current_date + 30, end_date = current_date + 31 where id in ('$E1','$E2')" >/dev/null
pos(){ who=${6:-$ADM}; r=$($A $DB $who "select public.create_staffing_request('$1', '$2', current_date + $3, $4, $5, 1)"); $A $DB $who "select public.route_staffing('$r', '$L')" >/dev/null; echo $r; }
offer(){ $A $DB $PRV "select public.send_offer('$1', '$FR', 50, '${2:-standard}')"; }
RQ=$($P -c "select id from public.quotes where event_id='$E2' limit 1"); $A $DB 00000000-0000-4000-8000-000000000004 "select public.approve_quote('$RQ')" >/dev/null
R1=$(pos $E1 A1 30 "'08:00'" 8); R2=$(pos $E2 V1 30 "'14:00'" 4 00000000-0000-4000-8000-000000000005); R3=$(pos $E1 L1 30 "'16:00'" 4); R4=$(pos $E1 A2 31 null 8); R5=$(pos $E1 X 31 "'20:00'" 2)
O1=$(offer $R1); O2=$(offer $R2 urgent); O3=$(offer $R3); O4=$(offer $R4)
echo "expiry: standard $($P -c "select round(extract(epoch from expires_at - sent_at)/3600) from public.offers where id='$O1'") h, urgent $($P -c "select round(extract(epoch from expires_at - sent_at)/3600) from public.offers where id='$O2'") h; terms snapshot: $($P -c "select cancellation_terms->>'name' from public.offers where id='$O1'")"
# concurrent: accept O1 (Chicago 08:00+8) while O2 (Denver 14:00 = Chicago 15:00, +4) is accepted on a second device
( psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "begin" -c "set local role authenticated" -c "set local request.jwt.claims = '{\"sub\":\"$FR\",\"role\":\"authenticated\"}'" -c "select public.respond_offer('$O1', true)" -c "select pg_sleep(1.5)" -c "commit" > ${TMPDIR:-/tmp}/fullschema-a.out 2>&1 & )
sleep 0.4; B=$($A $DB $FR "select public.respond_offer('$O2', true)"); sleep 1.5
echo "concurrent overlapping accepts: first $(grep -c ERROR ${TMPDIR:-/tmp}/fullschema-a.out) errors; second: $B"
echo "  confirmed now: $($P -c "select string_agg(r.position, ',') from public.offers o join public.staffing_requests r on r.id=o.request_id where o.freelancer_id='$FR' and o.status='confirmed' and o.event_id in ('$E1','$E2')")"
echo "back-to-back 16:00 after 08:00+8: $($A $DB $FR "select public.respond_offer('$O3', true)")ok"
echo "TBD offer, plain accept: $($A $DB $FR "select public.respond_offer('$O4', true)")"
echo "TBD offer, with agreement: $($A $DB $FR "select public.respond_offer('$O4', true, true)")ok -> tbd_agreed_at set: $($P -c "select tbd_agreed_at is not null from public.offers where id='$O4'")"
echo "send overlapping offer (day 2 TBD blocks the day): $(offer $R5)"
echo "set time on TBD booking (change_call 09:00): $($A $DB $PRV "select public.change_call('$O4', '09:00', 8, '', 'time set')")ok -> change_pending: $($P -c "select change_pending from public.offers where id='$O4'")"
echo "change_call into overlap (O3 to 07:00, overlaps A1): $($A $DB $PRV "select public.change_call('$O3', '07:00', 4, '', 'x')")"
R6=$(pos $E1 Z 40 "'10:00'" 2); O6=$(offer $R6); $P -c "update public.offers set expires_at = now() - interval '1 minute' where id='$O6'" >/dev/null
echo "accept expired offer: $($A $DB $FR "select public.respond_offer('$O6', true)")"
echo "expire_offers as user: $($A $DB $PRV "select public.expire_offers()")"
echo "expire_offers (scheduler/service): $($P -c "select public.expire_offers()") then $($P -c "select public.expire_offers()")"
echo "cancel booking (crew, with reason): $($A $DB $FR "select public.cancel_booking('$O3', 'sick')")ok -> span removed: $($P -c "select count(*) from public.booking_spans where offer_id='$O3'") ; fee fields: none"
echo "event_role after cancel (crew on other bookings still on show): $($A $DB $FR "select public.event_role('$E1')")"
