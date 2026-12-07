-- Switch the pilot from fictional to real data. DO NOT RUN until Kevin says go.
--
-- What it does, in one transaction:
--   1. Makes v_admin_email a MyAVSpace admin (that person must have signed in at least once).
--   2. Deletes every show that involves a fictional company, and everything hanging off those shows.
--   3. Deletes the fictional test logins (every @example.com account) and what they own.
--   4. Deletes fictional companies (companies with no real member left), their invites and sign-up requests.
--   5. Clears all notifications and activity (they all point at fictional shows), and the billing sandbox.
--   6. Turns off the pilot shortcuts (hours and check-in before show day).
-- It keeps: real accounts (anything not @example.com) and their companies (today: MAVS Ventures),
-- the positions / skills / certifications catalog, and real pending sign-up requests.
--
-- How to run: set the two values below, paste the whole file into the Supabase SQL editor, run.
-- To rehearse safely, change the last line to ROLLBACK: it prints what it would delete and keeps nothing.
-- Not covered: uploaded files in Storage (sign-in sheets etc.). Empty the "event-files" bucket from the
-- Supabase dashboard afterwards; the database rows pointing at them are deleted here.

begin;
do $sw$
declare
  v_admin_email text := 'CHANGE-ME@example.com';    -- the real person who will run MyAVSpace sign-ups
  v_confirm     text := 'no';                       -- set to: DELETE FICTIONAL DATA
  v_admin uuid; fake_users uuid[]; fake_orgs uuid[]; n int; out text := ''; r record;
begin
  if v_confirm <> 'DELETE FICTIONAL DATA' then raise exception 'Not confirmed. Set v_confirm first.'; end if;
  select id into v_admin from auth.users where lower(email) = lower(trim(v_admin_email)) and email not ilike '%@example.com';
  if v_admin is null then raise exception 'Admin email % has no real account yet. Sign in with it once, then run again.', v_admin_email; end if;

  select coalesce(array_agg(id), '{}') into fake_users from auth.users where email ilike '%@example.com';
  -- a company is fictional when no real (non-@example.com) person is a member of it
  select coalesce(array_agg(o.id), '{}') into fake_orgs from public.orgs o
  where not exists (select 1 from public.memberships m join auth.users u on u.id = m.user_id
                    where m.org_id = o.id and u.email not ilike '%@example.com');
  out := 'fake_users=' || cardinality(fake_users) || ' fake_orgs=' || cardinality(fake_orgs);

  insert into public.pilot_admins (user_id) values (v_admin) on conflict do nothing;

  -- 2. shows involving a fictional company (cascades to offers, hours, gear, quotes, invoices, rentals...)
  delete from public.events e where e.planner_org = any(fake_orgs) or e.production_org = any(fake_orgs) or e.labor_org = any(fake_orgs);
  get diagnostics n = row_count; out := out || ' shows=' || n;

  -- 3. rows that point at a fictional user with no automatic cleanup (found from the foreign keys,
  --    so new tables are covered too), then the users themselves (profiles, memberships cascade)
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.confdeltype in ('a','r')
      and c.connamespace = 'public'::regnamespace
  loop
    execute format('delete from %s where %I = any($1)', r.tbl, r.col) using fake_users;
    get diagnostics n = row_count; if n > 0 then out := out || ' ' || r.tbl || '=' || n; end if;
  end loop;
  delete from auth.users where id = any(fake_users);
  get diagnostics n = row_count; out := out || ' logins=' || n;

  -- 4. fictional companies, test invites and test sign-up requests
  delete from public.orgs where id = any(fake_orgs);
  get diagnostics n = row_count; out := out || ' companies=' || n;
  delete from public.pilot_invites where email ilike '%@example.com';
  delete from public.signup_requests where email ilike '%@example.com';

  -- 5. notices and history all describe fictional shows; billing sandbox was test money
  delete from public.notifications; delete from public.activity;
  delete from public.sandbox_charges; delete from public.sandbox_plans;

  -- 6. pilot shortcuts off
  update public.pilot_settings set value = 'false' where key in ('allow_early_hours', 'allow_early_checkin');

  select count(*) into n from public.orgs; out := out || ' | left: companies=' || n;
  select count(*) into n from auth.users; out := out || ' logins=' || n;
  select count(*) into n from public.events; out := out || ' shows=' || n;
  select count(*) into n from public.av_positions; out := out || ' positions_catalog=' || n;
  raise notice 'SWITCH RESULT %', out;
end $sw$;
commit;
