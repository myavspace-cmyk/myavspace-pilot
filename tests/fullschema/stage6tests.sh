#!/bin/sh
DB=$1; A=$(dirname "$0")/as.sh; P="psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At"
ADM=00000000-0000-4000-8000-000000000001; PLN=00000000-0000-4000-8000-000000000004; RIV=00000000-0000-4000-8000-000000000005; FR=00000000-0000-4000-8000-000000000010; T=00000000-0000-4000-8000-000000000002; L=a0000000-0000-4000-8000-00000000000b
E1=e0000000-0000-4000-8000-000000000001; E3=e0000000-0000-4000-8000-000000000003
ok(){ case "$1" in ERROR*) echo "REFUSED: ${1#ERROR }" | cut -c1-100;; *) echo "ok";; esac; }
anon(){ psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "begin" -c "set local role anon" -c "$1" -c "commit" 2>&1 | grep -vE "^(BEGIN|SET|COMMIT)$" | sed 's/^ERROR: */ERROR /' | head -1; }
$P -c "update public.profiles set slug = 'test-free' where id='$FR'" >/dev/null
echo "--- confidential controls"
echo "other company enables: $(ok "$($A $DB $RIV "select public.set_event_confidential('$E3', true, null)")")"
echo "planner enables: $(ok "$($A $DB $PLN "select public.set_event_confidential('$E3', true, null)")"); production enables: $(ok "$($A $DB $ADM "select public.set_event_confidential('$E3', true, null)")")"
echo "production lifts its own: $(ok "$($A $DB $ADM "select public.set_event_confidential('$E3', false, 'our side is public')")") -> still confidential: $($A $DB $ADM "select public.event_is_confidential('$E3')"), offline allowed: $($A $DB $ADM "select public.event_offline_allowed('$E3')")"
echo "in-house tech reads the log: $($A $DB $T "select count(*) from public.event_confidentiality_log")"
echo "--- marketplace"
R=$(psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -Atq -c "insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount, labor_org, status) values ('$E3','A1', (select start_date from public.events where id='$E3'), '09:00', 8, 1, '$L', 'routed') returning id")
$P -c "insert into public.gigs (request_id, event_id, labor_org, rate) values ('$R', '$E3', '$L', 60)" >/dev/null
$P -c "insert into public.pilot_invites (email, role) values ('outsider@test.local','member'); insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-4000-8000-000000000011','outsider@test.local', now())" >/dev/null 2>&1
echo "outside freelancer sees: $($A $DB 00000000-0000-4000-8000-000000000011 "select string_agg(event_name || ' / venue=' || coalesce(venue, 'hidden'), '; ') from public.open_gigs()")"
echo "--- email for a confidential show"
$P -c "insert into public.notifications (user_id, event_id, kind, title, link) values ('$ADM', '$E3', 'quote_approved', 'Quote approved: Fresh AV · Fresh Show', '/x')" >/dev/null
echo "email payload title: $($P -c "select coalesce(string_agg(coalesce(subject,'(no subject)') || ' / vars.title=' || coalesce(vars->>'title','?'), ' | '), 'none') from public.email_outbox where event_id='$E3'" 2>&1 | head -1)"
echo "--- profiles"
$P -c "update public.events set start_date = current_date - 10, end_date = current_date - 9 where id='$E1'" >/dev/null
O=$($P -c "select o.id from public.offers o where o.event_id='$E1' and o.freelancer_id='$FR' and o.status='confirmed' limit 1")
$P -c "insert into public.worked_hours (offer_id, event_id, time_in, time_out, hours, status) values ('$O', '$E1', now() - interval '8 hours', now(), 8, 'approved') on conflict (offer_id) do update set status='approved'" >/dev/null
echo "someone else marks it verified: $(ok "$($A $DB $T "select public.pro_set_verified_work('$O', true, true)")")"
echo "freelancer shows it (client hidden): $(ok "$($A $DB $FR "select public.pro_set_verified_work('$O', true, false)")")"
echo "member view: $($A $DB $T "select public.pro_profile('test-free')->'verified_work'")"
$A $DB $FR "select public.pro_set_verified_work('$O', true, true)" >/dev/null; echo "with client shown: $($A $DB $T "select public.pro_profile('test-free')->'verified_work'")"
$A $DB $PLN "select public.set_event_confidential('$E1', true, null)" >/dev/null; echo "show made confidential: $($A $DB $T "select public.pro_profile('test-free')->'verified_work'")"
echo "public (signed-out) view of a members-only profile: $(anon "select public.pro_profile('test-free')")"
TOK=$($A $DB $FR "select public.pro_share_link_create('{\"reviews\": false, \"availability\": false}', 14)")
echo "with share link: keys $(anon "select string_agg(key, ',' order by key) from jsonb_object_keys(public.pro_profile('test-free', null, '$TOK')) key" | cut -c1-200)"
echo "  reviews/availability present: $(anon "select (public.pro_profile('test-free', null, '$TOK') ? 'reviews')::text || '/' || (public.pro_profile('test-free', null, '$TOK') ? 'availability')::text")"
echo "bad token: $(anon "select public.pro_profile('test-free', null, 'nope')")"
LID=$($P -c "select id from public.profile_share_links limit 1"); $A $DB $FR "select public.pro_share_link_revoke('$LID')" >/dev/null; echo "revoked token: $(anon "select public.pro_profile('test-free', null, '$TOK')")"
RT=$($A $DB $FR "select public.pro_add_reference('Dana Lead', 'Acme Productions', 'Show caller', 'dana@example.com')")
echo "reference before consent: $($A $DB $T "select public.pro_profile('test-free')->'references'")"
echo "consent (signed out): $(anon "select public.pro_reference_consent('$RT')") -> $($A $DB $T "select public.pro_profile('test-free')->'references'")"
echo "reuse consent token: $(anon "select public.pro_reference_consent('$RT')")"
echo "contact email by the owner: $($A $DB $FR "select contact_email from public.profile_references")"
echo "pro_profile_core called directly: $($A $DB $T "select public.pro_profile_core('test-free', null, true)")"
