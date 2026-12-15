#!/bin/sh
DB=$1; A=$(dirname "$0")/as.sh; P="psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At"
ADM=00000000-0000-4000-8000-000000000001; PLN=00000000-0000-4000-8000-000000000004; T=00000000-0000-4000-8000-000000000002; PRV=00000000-0000-4000-8000-000000000009; FR=00000000-0000-4000-8000-000000000010; RIV=00000000-0000-4000-8000-000000000005; L=a0000000-0000-4000-8000-00000000000b
E1=e0000000-0000-4000-8000-000000000001
ok(){ case "$1" in ERROR*) echo "REFUSED: ${1#ERROR }" | cut -c1-100;; *) echo "ok";; esac; }
$P -c "update public.events set start_date = current_date + 5, end_date = current_date + 6 where id='$E1'" >/dev/null
R=$($A $DB $ADM "select public.create_staffing_request('$E1', 'A1', current_date + 5, '08:00', 8, 1)")
echo "position room set by production edit: $(ok "$($A $DB $ADM "select public.update_position_request('$R', current_date + 5, '08:00', 8, 1, '', 'Ballroom  A', '')")") -> linked room: $($P -c "select r.name from public.staffing_requests s join public.rooms r on r.id = s.room_id where s.id='$R'")"
$P -c "update public.staffing_requests set position_id = 'd1000000-0000-4000-8000-00000000000a' where id='$R'" >/dev/null
$A $DB $ADM "select public.route_staffing('$R', '$L')" >/dev/null; O=$($A $DB $PRV "select public.send_offer('$R', '$FR', 50)"); $A $DB $FR "select public.respond_offer('$O', true)" >/dev/null
RA=$($P -c "select room_id from public.staffing_requests where id='$R'"); DEPT=$($P -c "select department_id from public.av_positions p join public.staffing_requests s on s.position_id=p.id where s.id='$R'")
K=$($A $DB $PLN "select public.ros_item_save('$E1', null, null, jsonb_build_object('room_id','$RA','starts_at',(now() + interval '100 hours')::text,'ends_at',(now() + interval '101 hours')::text,'kind','session','title','Keynote'))")
echo "planner adds agenda item: $(ok $K)"
echo "planner adds technical item: $(ok "$($A $DB $PLN "select public.ros_item_save('$E1', null, null, jsonb_build_object('room_id','$RA','starts_at',(now() + interval '99 hours')::text,'ends_at',(now() + interval '100 hours')::text,'kind','load_in','title','x'))")")"
TR=$($A $DB $ADM "select public.ros_item_save('$E1', null, null, jsonb_build_object('room_id','$RA','starts_at',(now() + interval '98 hours')::text,'ends_at',(now() + interval '99 hours')::text,'kind','rehearsal','title','Tech rehearsal'))"); echo "production adds technical item: $(ok $TR)"
echo "production edits planner item: $(ok "$($A $DB $ADM "select public.ros_item_save('$E1', '$K', 1, '{\"title\":\"x\"}')")")"
echo "in-house tech adds item: $(ok "$($A $DB $T "select public.ros_item_save('$E1', null, null, jsonb_build_object('room_id','$RA','starts_at',(now() + interval '98 hours')::text,'ends_at',(now() + interval '99 hours')::text,'kind','other','title','x'))")")"
echo "planner adds cue: $(ok "$($A $DB $PLN "select public.ros_cue_save('$K', null, null, 'A1', '$DEPT', 'Mic 1 live', null)")")"
echo "production adds cues: $(ok "$($A $DB $ADM "select public.ros_cue_save('$K', null, null, 'A1', '$DEPT', 'Mic 1 live', null)")"), $(ok "$($A $DB $ADM "select public.ros_cue_save('$K', null, null, 'X9', null, 'Other dept', null)")")"
v(){ echo "items $($A $DB $1 "select count(*) from public.ros_items where event_id='$E1'"), cues $($A $DB $1 "select coalesce(string_agg(cue_no, ',' order by cue_no),'none') from public.ros_cues where event_id='$E1'")"; }
echo "window 48 h (first item in ~98 h): freelancer $(v $FR) | provider $(v $PRV) | planner $(v $PLN) | rival $(v $RIV)"
echo "planner sets access: $(ok "$($A $DB $PLN "select public.set_ros_access('$E1', null, 120)")")"; $A $DB $ADM "select public.set_ros_access('$E1', null, 120)" >/dev/null
echo "window 120 h: freelancer $(v $FR) | provider $(v $PRV) | planner $(v $PLN) | rival $(v $RIV)"
echo "delete room with items (no force): $(ok "$($A $DB $ADM "select public.room_delete('$RA', 1, false)")")"
echo "history rows: $($A $DB $ADM "select count(*) from public.ros_history where event_id='$E1'") (planner sees $($A $DB $PLN "select count(*) from public.ros_history where event_id='$E1'"), freelancer sees $($A $DB $FR "select count(*) from public.ros_history where event_id='$E1'"))"
