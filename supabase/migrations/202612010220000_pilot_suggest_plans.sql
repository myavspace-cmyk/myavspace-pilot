-- Suggest a Change (workspace or app-wide ideas with votes) and Plans & Billing (sandbox only, no real charges).
create table if not exists public.pilot_admins (user_id uuid primary key references auth.users on delete cascade);
alter table public.pilot_admins enable row level security;
create policy pilot_admins_select on public.pilot_admins for select to authenticated using (user_id = auth.uid());
create or replace function public.is_pilot_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.pilot_admins where user_id = auth.uid()); $$;

create table if not exists public.suggestions (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('workspace','app')),
  org_id uuid references public.orgs on delete cascade,      -- workspace of a company
  owner_user uuid references auth.users on delete cascade,   -- workspace of a freelancer (private list)
  author uuid references auth.users on delete set null,
  author_label text,
  title text not null check (length(title) between 3 and 140),
  body text not null check (length(body) between 1 and 2000),
  area text not null,
  status text not null default 'open' check (status in ('open','review','approved','declined','implemented')),
  threshold int not null default 2 check (threshold between 1 and 500),
  decision_note text,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  check (scope = 'app' or org_id is not null or owner_user is not null)
);
alter table public.suggestions enable row level security;
create table if not exists public.suggestion_votes (
  suggestion_id uuid not null references public.suggestions on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  primary key (suggestion_id, user_id)
);
alter table public.suggestion_votes enable row level security;

create or replace function public.can_see_suggestion(s public.suggestions) returns boolean
language sql stable security definer set search_path = '' as $$
  select s.removed_at is null and (s.scope = 'app' or (s.org_id is not null and public.is_member(s.org_id)) or s.owner_user = auth.uid());
$$;
create or replace function public.can_review_suggestion(s public.suggestions) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when s.scope = 'app' then public.is_pilot_admin()
              when s.org_id is not null then public.is_org_admin(s.org_id)
              else s.owner_user = auth.uid() end;
$$;
create policy suggestions_select on public.suggestions for select to authenticated using (public.can_see_suggestion(suggestions));
create policy suggestion_votes_select on public.suggestion_votes for select to authenticated using (
  exists (select 1 from public.suggestions s where s.id = suggestion_votes.suggestion_id and public.can_see_suggestion(s)));

-- Reaching the vote threshold moves an idea to Under Review and tells the reviewers.
create or replace function public.suggestion_check(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suggestions; n int;
begin
  select * into s from public.suggestions where id = p_id;
  select count(*) into n from public.suggestion_votes where suggestion_id = p_id and withdrawn_at is null;
  if s.status = 'open' and n >= s.threshold then
    update public.suggestions set status = 'review' where id = p_id;
    if s.scope = 'app' then
      insert into public.notifications (user_id, kind, title, link) select a.user_id, 'suggestion', 'Ready for review: ' || s.title, '/suggest?tab=review' from public.pilot_admins a;
    elsif s.org_id is not null then
      insert into public.notifications (user_id, kind, title, link) select m.user_id, 'suggestion', 'Ready for review: ' || s.title, '/suggest?tab=review'
        from public.memberships m where m.org_id = s.org_id and m.role = 'admin';
    end if;
  end if;
end $$;

create or replace function public.save_suggestion(p_scope text, p_title text, p_body text, p_area text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare m record; sid uuid; lbl text;
begin
  if p_scope not in ('workspace','app') then raise exception 'Pick where to share it'; end if;
  if length(coalesce(trim(p_title), '')) < 3 then raise exception 'Give the idea a short title'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Describe the change'; end if;
  select x.org_id, o.kind into m from public.memberships x join public.orgs o on o.id = x.org_id where x.user_id = auth.uid() order by x.org_id limit 1;
  lbl := case m.kind when 'planner' then 'Event Planner' when 'production' then 'Production Company' when 'labor' then 'Labor Provider' else 'Freelancer' end;
  insert into public.suggestions (scope, org_id, owner_user, author, author_label, title, body, area, threshold)
  values (p_scope, case when p_scope = 'workspace' then m.org_id end, case when p_scope = 'workspace' and m.org_id is null then auth.uid() end,
          auth.uid(), lbl, left(trim(p_title), 140), left(trim(p_body), 2000), coalesce(nullif(trim(p_area), ''), 'Other'),
          case when p_scope = 'workspace' and m.org_id is null then 1 else 2 end)
  returning id into sid;
  insert into public.suggestion_votes (suggestion_id, user_id) values (sid, auth.uid());
  perform public.suggestion_check(sid);
  return sid;
end $$;

create or replace function public.vote_suggestion(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suggestions;
begin
  select * into s from public.suggestions where id = p_id;
  if s.id is null or not public.can_see_suggestion(s) then raise exception 'Suggestion not found'; end if;
  if s.status <> 'open' then raise exception 'Voting is closed for this suggestion'; end if;
  insert into public.suggestion_votes as sv (suggestion_id, user_id, withdrawn_at) values (p_id, auth.uid(), case when p_on then null else now() end)
  on conflict (suggestion_id, user_id) do update set withdrawn_at = excluded.withdrawn_at, created_at = case when excluded.withdrawn_at is null then now() else sv.created_at end;
  perform public.suggestion_check(p_id);
end $$;

-- Reviewers decide: approve or decline ideas under review, then mark approved ones implemented.
create or replace function public.decide_suggestion(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suggestions; lbl text;
begin
  select * into s from public.suggestions where id = p_id for update;
  if s.id is null or not public.can_see_suggestion(s) or not public.can_review_suggestion(s) then raise exception 'Only reviewers can decide on this suggestion'; end if;
  if not ((s.status in ('open','review') and p_status in ('approved','declined')) or (s.status = 'approved' and p_status = 'implemented')) then
    raise exception 'That step is not available for this suggestion'; end if;
  update public.suggestions set status = p_status, decision_note = coalesce(nullif(left(trim(p_note), 500), ''), decision_note) where id = p_id;
  lbl := case p_status when 'approved' then 'approved' when 'declined' then 'declined' else 'implemented' end;
  insert into public.notifications (user_id, kind, title, link)
  select v.user_id, 'suggestion', 'Suggestion ' || lbl || ': ' || s.title, '/suggest'
  from public.suggestion_votes v where v.suggestion_id = p_id and v.withdrawn_at is null and v.user_id <> auth.uid();
end $$;

create or replace function public.set_suggestion_threshold(p_id uuid, p_threshold int) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suggestions;
begin
  select * into s from public.suggestions where id = p_id;
  if s.id is null or not public.can_review_suggestion(s) then raise exception 'Only reviewers can change the vote threshold'; end if;
  update public.suggestions set threshold = greatest(1, least(500, p_threshold)) where id = p_id;
  perform public.suggestion_check(p_id);
end $$;

create or replace function public.remove_suggestion(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suggestions;
begin
  select * into s from public.suggestions where id = p_id;
  if s.id is null or (s.author is distinct from auth.uid() and not public.can_review_suggestion(s)) then raise exception 'Only the author or a reviewer can remove this'; end if;
  if s.author = auth.uid() and s.status not in ('open','declined') and not public.can_review_suggestion(s) then raise exception 'Ideas under review stay up until reviewers decide'; end if;
  update public.suggestions set removed_at = now() where id = p_id;
end $$;

create or replace function public.list_suggestions()
returns table (id uuid, scope text, workspace text, author_name text, author_label text, mine boolean, title text, body text, area text, status text,
  threshold int, votes int, voted boolean, can_review boolean, decision_note text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.scope, case when s.scope = 'app' then 'MyAVSpace' when s.org_id is not null then o.name else 'Your freelance workspace' end,
    coalesce(p.full_name, 'MyAVSpace'), s.author_label, s.author = auth.uid(), s.title, s.body, s.area, s.status, s.threshold,
    (select count(*)::int from public.suggestion_votes v where v.suggestion_id = s.id and v.withdrawn_at is null),
    exists (select 1 from public.suggestion_votes v where v.suggestion_id = s.id and v.user_id = auth.uid() and v.withdrawn_at is null),
    public.can_review_suggestion(s), s.decision_note, s.created_at
  from public.suggestions s left join public.orgs o on o.id = s.org_id left join public.profiles p on p.id = s.author
  where public.can_see_suggestion(s)
  order by case s.status when 'review' then 0 when 'open' then 1 when 'approved' then 2 else 3 end, s.created_at desc;
$$;

-- Plans & Billing sandbox: a chosen plan and simulated charges. Nothing reaches a card or bank.
create table if not exists public.sandbox_plans (
  payer uuid primary key,              -- org id for companies, user id for freelancers
  payer_kind text not null check (payer_kind in ('org','user')),
  plan text not null,
  status text not null default 'active' check (status in ('trial','active','canceled')),
  started_on date not null default public.pilot_today(),
  renews_on date,
  trial_ends date,
  changed_by uuid references auth.users,
  updated_at timestamptz not null default now()
);
alter table public.sandbox_plans enable row level security;
create table if not exists public.sandbox_charges (
  id uuid primary key default gen_random_uuid(),
  payer uuid not null,
  on_date date not null default public.pilot_today(),
  descr text not null,
  amount numeric(10,2) not null,
  created_at timestamptz not null default now()
);
alter table public.sandbox_charges enable row level security;
create or replace function public.can_see_payer(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select p = auth.uid() or public.is_org_admin(p); $$;
create policy sandbox_plans_select on public.sandbox_plans for select to authenticated using (public.can_see_payer(payer) or public.is_member(payer));
create policy sandbox_charges_select on public.sandbox_charges for select to authenticated using (public.can_see_payer(payer));

create or replace function public.choose_sandbox_plan(p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare m record; v_payer uuid; v_pk text; v_kind text; v_price numeric; v_name text; v_trial int := 0; cur public.sandbox_plans; starts_trial boolean;
begin
  select x.org_id, x.role, o.kind into m from public.memberships x join public.orgs o on o.id = x.org_id where x.user_id = auth.uid() order by x.org_id limit 1;
  if m.org_id is null then v_payer := auth.uid(); v_pk := 'user'; v_kind := 'free';
  else
    if m.role <> 'admin' then raise exception 'Only a company admin can change the plan'; end if;
    v_payer := m.org_id; v_pk := 'org'; v_kind := m.kind;
  end if;
  select pl.price, pl.name, pl.trial into v_price, v_name, v_trial from (values
    ('free_basic','free','Basic',0::numeric,0), ('free_pro','free','Pro',9.99,0),
    ('co_pct','production','Pay as you do business',0,0), ('co_flat','production','Flat monthly',300,0),
    ('lab_pct','labor','Pay as you do business',0,0), ('lab_flat','labor','Flat monthly',150,0),
    ('pl_basic','planner','Event Planner Basic',0,0), ('pl_std','planner','Event Planner Pro',29.95,3)
  ) as pl(code, acct, name, price, trial) where pl.code = p_plan and pl.acct = v_kind;
  if v_name is null then raise exception 'That plan is not offered for your account type'; end if;
  select * into cur from public.sandbox_plans sp where sp.payer = v_payer;
  if cur.plan = p_plan and cur.status <> 'canceled' then raise exception 'You are already on that plan'; end if;
  starts_trial := v_trial > 0 and cur.payer is null;
  insert into public.sandbox_plans as sp (payer, payer_kind, plan, status, started_on, renews_on, trial_ends, changed_by, updated_at)
  values (v_payer, v_pk, p_plan, case when starts_trial then 'trial' else 'active' end, public.pilot_today(),
          case when v_price > 0 then (public.pilot_today() + make_interval(months => case when starts_trial then v_trial else 1 end))::date end,
          case when starts_trial then (public.pilot_today() + make_interval(months => v_trial))::date end, auth.uid(), now())
  on conflict on constraint sandbox_plans_pkey do update set plan = excluded.plan, status = excluded.status, started_on = excluded.started_on, renews_on = excluded.renews_on,
    trial_ends = excluded.trial_ends, changed_by = excluded.changed_by, updated_at = now();
  if v_price > 0 and not starts_trial then
    insert into public.sandbox_charges (payer, descr, amount) values (v_payer, v_name || ' plan, first month (sandbox)', v_price);
  end if;
end $$;

create or replace function public.cancel_sandbox_plan() returns void
language plpgsql security definer set search_path = '' as $$
declare m record; v_payer uuid;
begin
  select x.org_id, x.role into m from public.memberships x where x.user_id = auth.uid() order by x.org_id limit 1;
  if m.org_id is not null and m.role <> 'admin' then raise exception 'Only a company admin can change the plan'; end if;
  v_payer := coalesce(m.org_id, auth.uid());
  update public.sandbox_plans sp set status = 'canceled', renews_on = null, trial_ends = null, changed_by = auth.uid(), updated_at = now() where sp.payer = v_payer and sp.status <> 'canceled';
  if not found then raise exception 'There is no plan to cancel'; end if;
end $$;

-- Starter ideas so the page is not empty (fictional, from the demo).
insert into public.suggestions (scope, author_label, title, body, area, threshold)
select 'app', '', 'Show travel time between back-to-back calls', 'When two calls on the same day are at different venues, show the estimated drive time between them and flag a gap under 45 minutes.', 'Schedule and calendar', 2
where not exists (select 1 from public.suggestions where title = 'Show travel time between back-to-back calls');
insert into public.suggestions (scope, org_id, author_label, title, body, area, threshold)
select 'workspace', o.id, '', 'Flag certifications that expire within 30 days', 'Mark technicians on the roster whose rigging or lift certification expires in the next 30 days, so the office can ask for renewals before a show.', 'Rosters and crew', 2
from public.orgs o where o.name = 'Coastline Crew Co' and not exists (select 1 from public.suggestions where title = 'Flag certifications that expire within 30 days');

revoke execute on function public.is_pilot_admin(), public.can_see_suggestion(public.suggestions), public.can_review_suggestion(public.suggestions), public.suggestion_check(uuid),
  public.save_suggestion(text, text, text, text), public.vote_suggestion(uuid, boolean), public.decide_suggestion(uuid, text, text), public.set_suggestion_threshold(uuid, int),
  public.remove_suggestion(uuid), public.list_suggestions(), public.can_see_payer(uuid), public.choose_sandbox_plan(text), public.cancel_sandbox_plan() from public, anon;
revoke execute on function public.suggestion_check(uuid) from authenticated;
grant execute on function public.is_pilot_admin(), public.can_see_suggestion(public.suggestions), public.can_review_suggestion(public.suggestions),
  public.save_suggestion(text, text, text, text), public.vote_suggestion(uuid, boolean), public.decide_suggestion(uuid, text, text), public.set_suggestion_threshold(uuid, int),
  public.remove_suggestion(uuid), public.list_suggestions(), public.can_see_payer(uuid), public.choose_sandbox_plan(text), public.cancel_sandbox_plan() to authenticated;
