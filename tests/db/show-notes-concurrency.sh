#!/usr/bin/env bash
# Issue #47: show-notes lost-update guard, on a THROWAWAY local Postgres (never the pilot). Uses the live
# save_show_note (tests/db/fixtures) and this repo's migration file, then checks every acceptance criterion with real
# concurrent sessions. Needs Postgres 16 binaries. Run from the repo root: bash tests/db/show-notes-concurrency.sh
set -uo pipefail
PG=${PG_BIN:-/usr/lib/postgresql/16/bin}; D=$(mktemp -d /tmp/notesdb.XXXXXX); PORT=${PG_PORT:-55442}
MIG=supabase/migrations/20261213160000_show_note_checked_save.sql
"$PG/initdb" -D "$D/data" -U postgres >/dev/null 2>&1
"$PG/pg_ctl" -D "$D/data" -o "-p $PORT -k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
trap '"$PG/pg_ctl" -D "$D/data" stop -m fast >/dev/null' EXIT
Q() { psql -h "$D" -p $PORT -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
A=11111111-1111-1111-1111-111111111111; B=44444444-4444-4444-4444-444444444444; F=55555555-5555-5555-5555-555555555555
E=22222222-2222-2222-2222-222222222222; O=33333333-3333-3333-3333-333333333333
# As user $1, run SQL; prints the result or the error message (one line).
S() { { psql -h "$D" -p $PORT -U postgres -d postgres -qAt -c "set role authenticated; set test.uid = '$1'; $2" 2>&1 || true; } | grep -vE "^SET$|^CONTEXT|^PL/pgSQL|^SQL statement" | sed 's/^ERROR: *//' | head -1; }
PASS=0; FAIL=0; ok() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "PASS $1"; else FAIL=$((FAIL+1)); echo "FAIL $1: got [$2] want [$3]"; fi; }
has() { case "$2" in *"$3"*) PASS=$((PASS+1)); echo "PASS $1";; *) FAIL=$((FAIL+1)); echo "FAIL $1: got [$2] want ~[$3]";; esac; }
note() { Q -c "select coalesce(went_well,'') from public.show_notes where event_id = '$E' and author = '$1'"; }
ver() { Q -c "select updated_at from public.show_notes where event_id = '$E' and author = '$1'"; }
Q <<SQL
create role anon; create role authenticated;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('test.uid', true), '')::uuid \$\$;
grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
create table public.orgs (id uuid primary key);
create table public.events (id uuid primary key, end_date date, planner_org uuid, production_org uuid, labor_org uuid);
create table public.staffing_requests (id uuid primary key, event_id uuid, labor_org uuid, status text);
create table public.offers (id uuid primary key, event_id uuid, freelancer_id uuid, request_id uuid, status text);
create table public.test_roles (event_id uuid, uid uuid, role text);
create function public.event_role(p uuid) returns text language sql stable security definer set search_path = '' as \$\$ select role from public.test_roles where event_id = p and uid = auth.uid() \$\$;
create function public.pilot_today() returns date language sql stable as \$\$ select date '2026-12-13' \$\$;
create function public.is_member(uuid) returns boolean language sql stable as \$\$ select true \$\$;
-- show_notes as live: columns, keys, checks; RLS with the live select-only policy; no write grants to app roles.
create table public.show_notes (event_id uuid references public.events(id) on delete cascade, author uuid references auth.users(id) on delete cascade,
  went_well text check (length(went_well) <= 2000), improve text check (length(improve) <= 2000), remember text check (length(remember) <= 2000),
  shared boolean, share_org uuid references public.orgs(id) on delete set null, updated_at timestamptz, primary key (event_id, author));
alter table public.show_notes enable row level security;
grant select on public.show_notes to authenticated;
create function public.is_member_stub(uuid) returns boolean language sql stable as \$\$ select false \$\$;
create policy show_notes_select on public.show_notes for select using (author = auth.uid() or (shared and share_org is not null and public.is_member_stub(share_org)));
insert into auth.users values ('$A'), ('$B'), ('$F'); insert into public.orgs values ('$O');
insert into public.events values ('$E', date '2026-12-01', null, '$O', null);
insert into public.test_roles values ('$E', '$A', 'production'), ('$E', '$B', 'production'), ('$E', '$F', 'freelancer');
SQL
Q -f tests/db/fixtures/save_show_note.live.sql >/dev/null
BEFORE=$(Q -c "select string_agg(polname||':'||polcmd::text, ',' order by polname) || ' / ' || has_table_privilege('authenticated','public.show_notes','INSERT,UPDATE,DELETE') || ' / ' || md5(pg_get_functiondef('public.save_show_note(uuid,text,text,text,boolean)'::regprocedure)) from pg_policy where polrelid = 'public.show_notes'::regclass")
Q -f "$MIG" >/dev/null || { echo "FAIL migration did not apply"; exit 1; }
AFTER=$(Q -c "select string_agg(polname||':'||polcmd::text, ',' order by polname) || ' / ' || has_table_privilege('authenticated','public.show_notes','INSERT,UPDATE,DELETE') || ' / ' || md5(pg_get_functiondef('public.save_show_note(uuid,text,text,text,boolean)'::regprocedure)) from pg_policy where polrelid = 'public.show_notes'::regclass")
[ -n "$BEFORE" ] || { echo "FAIL could not read the policy/grant baseline"; exit 1; }
echo "  baseline: $BEFORE"
ok "migration is additive: RLS policy, table write grants and save_show_note unchanged" "$AFTER" "$BEFORE"
Q -f "$MIG" >/dev/null && ok "migration is re-runnable" yes yes
REF="Your notes changed in another tab or device"
CHK() { echo "select public.save_show_note_checked('$E', '$2', '', '', false, $3)"; }   # user, text, p_was literal
# --- Baseline: the unchecked path really does lose an update (why this fix exists)
S $A "select public.save_show_note('$E','phone','','',false)" >/dev/null; S $A "select public.save_show_note('$E','laptop','','',false)" >/dev/null
ok "baseline: unchecked save_show_note silently overwrites" "$(note $A)" "laptop"
Q -c "delete from public.show_notes"
# --- Stale forms
S $A "$(CHK $A phone null) is not null" >/dev/null
has "stale empty form after a first save is refused" "$(S $A "$(CHK $A laptop null)")" "$REF"
ok "  ...first note kept" "$(note $A)" "phone"
V1=$(ver $A); S $A "$(CHK $A edit1 "'$V1'") is not null" >/dev/null
has "stale form (older version) is refused" "$(S $A "$(CHK $A stale "'$V1'")")" "$REF"
ok "  ...newer note kept" "$(note $A)" "edit1"
# --- Simultaneous saves on an existing note: A holds its transaction open; B starts while A is still running
V2=$(ver $A)
( psql -h "$D" -p $PORT -U postgres -d postgres -qAt -c "set role authenticated" -c "set test.uid = '$A'" -c "begin" -c "$(CHK $A first "'$V2'")" -c "select pg_sleep(2)" -c "commit" >/dev/null 2>&1 ) &
sleep 0.7; R=$(S $A "$(CHK $A second "'$V2'")"); wait
has "simultaneous save on existing note: second is refused" "$R" "$REF"; ok "  ...first kept" "$(note $A)" "first"
# --- Simultaneous FIRST saves (no row to lock yet)
Q -c "delete from public.show_notes"
( psql -h "$D" -p $PORT -U postgres -d postgres -qAt -c "set role authenticated" -c "set test.uid = '$A'" -c "begin" -c "$(CHK $A firstA null)" -c "select pg_sleep(2)" -c "commit" >/dev/null 2>&1 ) &
sleep 0.7; R=$(S $A "$(CHK $A firstB null)"); wait
has "simultaneous first-time saves: second is refused" "$R" "$REF"; ok "  ...first kept" "$(note $A)" "firstA"
# --- Many parallel saves with the same version: exactly one wins
V3=$(ver $A); for i in 1 2 3 4 5 6 7 8; do ( S $A "$(CHK $A "p$i" "'$V3'")" > "$D/p$i" ) & done; wait
W=0; for i in 1 2 3 4 5 6 7 8; do grep -q "$REF" "$D/p$i" || W=$((W+1)); done
ok "8 parallel saves with one version: exactly one succeeds" "$W" "1"
# --- Normal save
V4=$(ver $A); R=$(S $A "$(CHK $A normal "'$V4'") > '$V4'::timestamptz"); ok "normal save with the current version succeeds and returns a newer version" "$R" "t"
ok "  ...saved" "$(note $A)" "normal"
ok "version round-trips with microseconds" "$(Q -c "select (select updated_at::text from public.show_notes where author='$A') = '$(ver $A)'")" "t"
# --- Ownership and authorization
S $B "$(CHK $B Bown null) is not null" >/dev/null
ok "another user's save only writes their own note (A untouched)" "$(note $A)" "normal"; ok "  ...B has a separate note" "$(note $B)" Bown
has "freelancer without a confirmed booking cannot save" "$(S $F "$(CHK $F x null)")" "You did not work this show"
has "signed-out caller (no auth.uid) is refused" "$(S "" "$(CHK x x null)")" "Sign in again"
has "anon role cannot execute the checked save" "$({ psql -h "$D" -p $PORT -U postgres -d postgres -qAt -c "set role anon; $(CHK x x null)" 2>&1 || true; } | head -1)" "permission denied"
has "app role still cannot write show_notes directly" "$(S $A "update public.show_notes set went_well = 'hack' where author = '$A'")" "permission denied"
Q -c "update public.events set end_date = date '2026-12-20'"; V5=$(ver $A)
has "date rule still applies (show not over)" "$(S $A "$(CHK $A x "'$V5'")")" "Notes open after the show ends"
echo "--- $PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]
