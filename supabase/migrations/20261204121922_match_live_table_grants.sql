-- Table permissions, copied from the live database.
-- Live got these from Supabase's old defaults. Newer Supabase projects (including
-- preview branches) no longer add them, so a database built only from these
-- migrations could not read or write any table. On live this changes nothing.
-- Row Level Security still decides which rows each person can see.

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to anon;
grant usage, select, update on all sequences in schema public to anon, authenticated, service_role;

-- Signed-out visitors have no access to these.
revoke select, insert, update, delete on public.activity, public.event_files, public.events, public.labor_roster,
  public.memberships, public.offer_pay, public.offers, public.orgs, public.pilot_invites, public.profiles,
  public.quotes, public.staffing_requests from anon;

-- Private roster notes stay hidden: signed-in users can read every roster column except notes.
revoke select on public.labor_roster from authenticated;
grant select (labor_org, user_id, default_rate, rate_unit, added_at) on public.labor_roster to authenticated;
