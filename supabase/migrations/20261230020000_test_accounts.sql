-- Test accounts for MyAVSpace admins (owner decisions on Issue #12, 2026-12-28): one sample account per workstation,
-- so a Super Admin (or an admin with the Support permission) can see and try the app exactly as each kind of user.
-- No real person's account is entered. Every setup and switch needs a fresh admin sign-in and is written to admin_audit.
--
-- Kept away from real people:
--   * sample companies are not listed (Find AV Services) and sample people are not discoverable (Find freelancers);
--   * jobs, classes, gigs and posts of sample companies are hidden from real accounts (restrictive policies, same
--     pattern as the moderation policies), and from the open_gigs / list_classes listings;
--   * email to sample accounts is never sent (marked skipped in the outbox); addresses are @example.com.
-- Accounts are created only when an admin presses "Set up test accounts" (edge function test-accounts, which holds the
-- service key inside Supabase). Ships unused: the app shows nothing unless MAVS_FEATURES includes test_accounts.

create table public.test_orgs (
  kind public.org_kind primary key,
  org_id uuid not null unique references public.orgs(id) on delete cascade
);
create table public.test_accounts (
  ws_key text primary key check (ws_key in ('freelancer', 'staff', 'labor_provider', 'production', 'labor_department', 'event_planner')),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.test_orgs enable row level security;
alter table public.test_accounts enable row level security;
revoke all on public.test_orgs, public.test_accounts from anon, authenticated;

-- The fixed catalog: workstation, display name, company kind, email. Emails are reserved (example.com never delivers).
create or replace function public.test_account_catalog() returns table (ws_key text, label text, full_name text, role_title text, email text)
language sql immutable set search_path = '' as $$
  values
    ('freelancer', 'Freelancers', 'Test Freelancer', 'A1 — Audio Engineer', 'mavs-test-freelancer@example.com'),
    ('staff', 'Staff', 'Test Staff Tech', 'In-house video tech', 'mavs-test-staff@example.com'),
    ('labor_provider', 'Labor Providers', 'Test Labor Coordinator', 'Crew coordinator', 'mavs-test-labor@example.com'),
    ('production', 'Production', 'Test Production Admin', 'Company admin', 'mavs-test-production@example.com'),
    ('labor_department', 'Labor Department', 'Test Labor Department', 'Labor coordinator', 'mavs-test-labordept@example.com'),
    ('event_planner', 'Event Planners', 'Test Event Planner', 'Event planner', 'mavs-test-planner@example.com')
$$;

create or replace function public.is_test_user(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (select 1 from public.test_accounts where user_id = p_user) $$;
create or replace function public.is_test_org(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and exists (select 1 from public.test_orgs where org_id = p_org) $$;
-- Whether the signed-in person may see things belonging to this company: always, unless it is a sample company and the
-- viewer is a real account outside it (admins in an admin session still see everything, as with moderation).
create or replace function public.test_visible(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.is_test_org(p_org) or public.is_test_user(auth.uid()) or public.is_member(p_org) or public.is_pilot_admin() $$;

create policy jobs_test_isolation on public.jobs as restrictive for select to authenticated using (public.test_visible(org_id));
create policy classes_test_isolation on public.classes as restrictive for select to authenticated using (public.test_visible(org_id));
create policy posts_test_isolation on public.posts as restrictive for select to authenticated using (public.test_visible(org_id));
create policy gigs_test_isolation on public.gigs as restrictive for select to authenticated using (public.test_visible(labor_org));

-- Listings that bypass row security get the same rule (definitions as live, plus "and public.test_visible(o.id)").
create or replace function public.open_gigs()
 returns table(gig_id uuid, event_name text, venue text, city text, "position" text, work_date date, call_time time without time zone, hours numeric, rate numeric, notes text, labor_name text, my_status text, created_at timestamp with time zone)
 language sql stable security definer set search_path to ''
as $function$
  select g.id, e.name, e.venue, e.city, r.position, r.work_date, r.call_time, r.hours, g.rate, g.notes, o.name,
    (select a.status from public.gig_applications a where a.gig_id = g.id and a.user_id = auth.uid()), g.created_at
  from public.gigs g join public.staffing_requests r on r.id = g.request_id join public.events e on e.id = g.event_id join public.orgs o on o.id = g.labor_org
  where auth.uid() is not null and g.moderated_at is null
    and (g.status = 'open' or exists (select 1 from public.gig_applications a where a.gig_id = g.id and a.user_id = auth.uid()))
    and coalesce(public.event_role(g.event_id), 'freelancer') = 'freelancer'
    and not exists (select 1 from public.memberships m where m.user_id = auth.uid())
    and public.test_visible(o.id)
  order by r.work_date, r.call_time;
$function$;

create or replace function public.list_classes()
 returns table(id uuid, org_id uuid, org_name text, title text, instructor text, provider text, class_date date, start_time time without time zone, duration text, format text, location text, price numeric, seats integer, taken integer, level text, description text, status text, mine boolean, can_manage boolean)
 language sql stable security definer set search_path to ''
as $function$
  select c.id, c.org_id, o.name, c.title, c.instructor, c.provider, c.class_date, c.start_time, c.duration, c.format, c.location, c.price, c.seats,
    (select count(*)::int from public.class_registrations r where r.class_id = c.id and r.status = 'registered'),
    c.level, c.description, c.status,
    exists (select 1 from public.class_registrations r where r.class_id = c.id and r.user_id = auth.uid() and r.status = 'registered'),
    public.is_member(c.org_id)
  from public.classes c join public.orgs o on o.id = c.org_id
  where auth.uid() is not null and (c.moderated_at is null or public.is_member(c.org_id)) and (c.status = 'open' or public.is_member(c.org_id)) and c.class_date >= public.pilot_today() - 1
    and public.test_visible(o.id)
  order by c.class_date, c.start_time;
$function$;

-- Email to sample accounts is never sent.
create or replace function public.trg_test_email_skip() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_test_user(new.user_id) or lower(new.to_email) like 'mavs-test-%@example.com' then
    new.status := 'skipped'; new.skip_reason := 'Test account';
  end if;
  return new;
end $$;
create trigger email_outbox_test_skip before insert on public.email_outbox for each row execute function public.trg_test_email_skip();

-- ---------- admin entry points ----------
-- List for the admin page: Super Admins and admins with the Support permission.
create or replace function public.test_accounts_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('support');
  return coalesce((select jsonb_agg(jsonb_build_object('key', c.ws_key, 'label', c.label, 'name', c.full_name, 'ready', t.user_id is not null) order by c.ord)
    from (select x.*, row_number() over () ord from public.test_account_catalog() x) c left join public.test_accounts t on t.ws_key = c.ws_key), '[]'::jsonb);
end $$;

-- Called by the edge function with the admin's own session before it acts. Setup: Super Admin only. Switch: Super Admin
-- or Support permission. Both need a fresh sign-in, and both are written to the admin audit log.
create or replace function public.test_account_authorize(p_action text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; out jsonb;
begin
  if p_action = 'setup' then
    perform public.admin_require_super(true);
    -- Each sample address is pre-invited (the pilot's account gate), with no company: the company comes in finish.
    insert into public.pilot_invites (email, full_name, invited_by)
      select x.email, x.full_name, auth.uid() from public.test_account_catalog() x
      where not exists (select 1 from public.test_accounts t where t.ws_key = x.ws_key)
      on conflict (email) do nothing;
    select coalesce(jsonb_agg(jsonb_build_object('key', x.ws_key, 'email', x.email)), '[]'::jsonb) into out
      from public.test_account_catalog() x where not exists (select 1 from public.test_accounts t where t.ws_key = x.ws_key);
    perform public.admin_audit_write('test_accounts.setup', 'test_accounts', null, null, jsonb_build_object('missing', out), null);
    return jsonb_build_object('by', auth.uid(), 'missing', out);
  elsif p_action = 'switch' then
    perform public.admin_require_fresh('support');
    select x.*, t.user_id into c from public.test_account_catalog() x join public.test_accounts t on t.ws_key = x.ws_key where x.ws_key = p_key;
    if c.user_id is null then raise exception 'That test account is not set up yet'; end if;
    perform public.admin_audit_write('test_accounts.switch', 'user', c.user_id::text, null, jsonb_build_object('workstation', p_key), null);
    return jsonb_build_object('email', c.email);
  end if;
  raise exception 'Unknown action';
end $$;

-- Called by the edge function (service role) right after it created the sign-in for a sample address.
create or replace function public.test_account_finish(p_key text, p_user uuid, p_by uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c record; prod uuid; lab uuid; plan uuid;
begin
  select * into c from public.test_account_catalog() where ws_key = p_key;
  if c.ws_key is null or not exists (select 1 from auth.users where id = p_user and lower(email) = c.email) then
    raise exception 'Not a test account';
  end if;
  -- The three sample companies, made once, never listed.
  if not exists (select 1 from public.test_orgs where kind = 'production') then
    insert into public.orgs (name, kind, listed) values ('Test Production Co', 'production', false) returning id into prod;
    insert into public.test_orgs values ('production', prod);
  end if;
  if not exists (select 1 from public.test_orgs where kind = 'labor') then
    insert into public.orgs (name, kind, listed) values ('Test Labor Co', 'labor', false) returning id into lab;
    insert into public.test_orgs values ('labor', lab);
  end if;
  if not exists (select 1 from public.test_orgs where kind = 'planner') then
    insert into public.orgs (name, kind, listed) values ('Test Event Planners', 'planner', false) returning id into plan;
    insert into public.test_orgs values ('planner', plan);
  end if;
  select org_id into prod from public.test_orgs where kind = 'production';
  select org_id into lab from public.test_orgs where kind = 'labor';
  select org_id into plan from public.test_orgs where kind = 'planner';

  insert into public.test_accounts (ws_key, user_id, created_by) values (p_key, p_user, p_by) on conflict (ws_key) do nothing;
  update public.profiles set full_name = c.full_name, role_title = c.role_title, discoverable = false where id = p_user;
  case p_key
    when 'freelancer' then insert into public.labor_roster (labor_org, user_id) values (lab, p_user) on conflict do nothing;
    when 'staff' then
      insert into public.memberships (org_id, user_id, role) values (prod, p_user, 'member') on conflict do nothing;
      insert into public.labor_roster (labor_org, user_id, staff) values (prod, p_user, true) on conflict do nothing;
    when 'labor_provider' then insert into public.memberships (org_id, user_id, role) values (lab, p_user, 'admin') on conflict do nothing;
    when 'production' then insert into public.memberships (org_id, user_id, role) values (prod, p_user, 'admin') on conflict do nothing;
    when 'labor_department' then insert into public.memberships (org_id, user_id, role, department) values (prod, p_user, 'member', 'labor') on conflict do nothing;
    when 'event_planner' then insert into public.memberships (org_id, user_id, role) values (plan, p_user, 'admin') on conflict do nothing;
  end case;
  update public.account_controls set approval = 'approved', updated_at = now() where user_id = p_user;
  -- When email verification (20261228010000) is in place, sample accounts count as verified (their inbox can't exist).
  if to_regclass('public.email_verifications') is not null then
    execute 'insert into public.email_verifications (user_id, email, method) values ($1, $2, ''confirmed_before_change'') on conflict (user_id) do nothing'
      using p_user, c.email;
  end if;
end $$;

-- For the in-app banner: which test account the signed-in person is, if any.
create or replace function public.my_test_account() returns text
language sql stable security definer set search_path = '' as $$
  select x.label from public.test_accounts t join public.test_account_catalog() x on x.ws_key = t.ws_key where t.user_id = auth.uid() $$;

-- ---------- grants ----------
revoke execute on function public.test_account_catalog(), public.is_test_user(uuid), public.is_test_org(uuid), public.trg_test_email_skip(),
  public.test_account_finish(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.test_account_finish(text, uuid, uuid) to service_role;
revoke execute on function public.test_accounts_status(), public.test_account_authorize(text, text), public.my_test_account() from public, anon;
grant execute on function public.test_accounts_status(), public.test_account_authorize(text, text), public.my_test_account() to authenticated;
-- test_visible runs inside row policies (as the signed-in person).
revoke execute on function public.test_visible(uuid) from public, anon;
grant execute on function public.test_visible(uuid) to authenticated;
