#!/usr/bin/env bash
# create_brief planner fix: compatibility with the original function, explicit company, negatives, grants, rollback.
# Local throwaway DB (never the pilot). Run as non-root.
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d)
trap '"$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null 2>&1; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55439 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55439 -U postgres -d postgres"
$P -f supabase/tests/local/pilot_stub.sql
$P <<'SQL'
alter table public.orgs add column listed boolean default true;
create table public.briefs (id uuid primary key default gen_random_uuid(), planner_org uuid, title text, venue text, city text, start_date date, end_date date,
  headcount int, needs text[], deadline date, created_by uuid);
create table public.quote_requests (id uuid primary key default gen_random_uuid(), brief_id uuid, production_org uuid, note text, unique (brief_id, production_org));
create function public.pilot_today() returns date language sql stable as $$ select current_date $$;
SQL
# the ORIGINAL function, verbatim from the repository migration (as on the pilot)
awk '/function public.create_brief\(/{g=1} g{print} g&&/^end \$\$;/{exit}' supabase/migrations/20261201034941_pilot_find_av.sql | $P
$P -c "grant execute on function public.create_brief(text,text,text,date,date,int,text[],date,uuid[],text) to authenticated"
$P -f supabase/migrations/20261213140000_create_brief_planner.sql
$P <<'SQL' 2>&1 | grep -oE "(PASS|FAIL).*"
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3');
insert into public.orgs (id, name, kind) values ('00000000-0000-0000-0000-0000000000f1', 'Acme', 'planner'), ('00000000-0000-0000-0000-0000000000f2', 'Bravo', 'planner'),
  ('00000000-0000-0000-0000-0000000000f3', 'Northwind', 'production'), ('00000000-0000-0000-0000-0000000000f4', 'Hidden', 'production');
update public.orgs set listed = false where id = '00000000-0000-0000-0000-0000000000f4';
-- a1: one planner (Acme); a2: two planners (Acme, Bravo); a3: production only
insert into public.memberships values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1', 'admin', null),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a2', 'member', null), ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a2', 'member', null),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000a3', 'admin', null);
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('role','authenticated',true), set_config('request.jwt.claims', json_build_object('sub', u)::text, true) $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c then raise notice 'PASS %', m; else raise exception 'FAIL %', m; end if; end $$;
create function pg_temp.fails(q text, pat text, m text) returns void language plpgsql as $$ begin execute q; raise exception 'FAIL % (no error)', m; exception when others then
  if sqlerrm like 'FAIL %' then raise; end if; if sqlerrm !~* pat then raise exception 'FAIL % (wrong error: %)', m, sqlerrm; end if; raise notice 'PASS %', m; end $$;
\set NW '{00000000-0000-0000-0000-0000000000f3}'
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
  select public.create_brief('Gala', 'Hall', 'Chicago', current_date + 10, current_date + 11, 200, '{audio}', null, :'NW', 'hi') as b1 \gset
commit; reset role;
select pg_temp.ok((select planner_org from public.briefs where id = :'b1') = '00000000-0000-0000-0000-0000000000f1', 'compat: one planning company, old signature unchanged');
select pg_temp.ok((select count(*) from public.quote_requests where brief_id = :'b1') = 1, 'compat: quote request created');
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
  select pg_temp.fails($$select public.create_brief('Gala', null, null, current_date + 10, current_date + 11, null, null, null, '{00000000-0000-0000-0000-0000000000f3}', null)$$, 'Choose which planning company', 'two planning companies: old signature refuses to guess');
  select public.create_brief_for('00000000-0000-0000-0000-0000000000f2', 'Expo', null, null, current_date + 5, current_date + 5, null, null, null, :'NW', null) as b2 \gset
commit; reset role;
select pg_temp.ok((select planner_org from public.briefs where id = :'b2') = '00000000-0000-0000-0000-0000000000f2', 'explicit company: brief filed under the chosen planning company');
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
  select pg_temp.fails($$select public.create_brief_for('00000000-0000-0000-0000-0000000000f2', 'X', null, null, current_date + 5, current_date + 5, null, null, null, '{00000000-0000-0000-0000-0000000000f3}', null)$$, 'Only event planners', 'planning company the caller is not in: refused');
  select pg_temp.fails($$select public.create_brief_for(null, 'X', null, null, current_date + 5, current_date + 5, null, null, null, '{00000000-0000-0000-0000-0000000000f3}', null)$$, 'Only event planners', 'no company: refused');
  select pg_temp.fails($$select public.create_brief_for('00000000-0000-0000-0000-0000000000f1', ' ', null, null, current_date + 5, current_date + 5, null, null, null, '{00000000-0000-0000-0000-0000000000f3}', null)$$, 'Name your event', 'validation kept: title');
  select pg_temp.fails($$select public.create_brief_for('00000000-0000-0000-0000-0000000000f1', 'X', null, null, current_date - 1, current_date, null, null, null, '{00000000-0000-0000-0000-0000000000f3}', null)$$, 'past', 'validation kept: past start');
  select pg_temp.fails($$select public.create_brief_for('00000000-0000-0000-0000-0000000000f1', 'X', null, null, current_date + 5, current_date + 5, null, null, null, '{00000000-0000-0000-0000-0000000000f4}', null)$$, 'None of those companies', 'validation kept: unlisted company');
rollback;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
  select pg_temp.fails($$select public.create_brief_for('00000000-0000-0000-0000-0000000000f3', 'X', null, null, current_date + 5, current_date + 5, null, null, null, '{00000000-0000-0000-0000-0000000000f3}', null)$$, 'Only event planners', 'production company as planner: refused');
rollback;
begin; set local role anon;
  select pg_temp.fails($$select public.create_brief_for('00000000-0000-0000-0000-0000000000f1', 'X', null, null, current_date + 5, current_date + 5, null, null, null, '{00000000-0000-0000-0000-0000000000f3}', null)$$, 'permission denied', 'anon: no execute (new)');
  select pg_temp.fails($$select public.create_brief('X', null, null, current_date + 5, current_date + 5, null, null, null, '{00000000-0000-0000-0000-0000000000f3}', null)$$, 'permission denied', 'anon: no execute (old)');
rollback;
SQL
$P -f supabase/rollback/20261213140000_create_brief_planner_rollback.sql >/dev/null
Q="psql -X -qtA -h $D -p 55439 -U postgres -d postgres -c"
[ "$($Q "select count(*) from pg_proc where proname = 'create_brief_for'")" = 0 ] && [ "$($Q "select md5(prosrc) from pg_proc where proname = 'create_brief'")" = "320bff1bb2b754fc6f2ae8e75bc1732c" ] && echo "PASS rollback restores the original create_brief exactly (pilot checksum)" || echo "FAIL rollback"
