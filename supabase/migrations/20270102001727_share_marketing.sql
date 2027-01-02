-- Dashboard sharing and workstation marketing templates.
begin;

create table public.share_templates (
  workstation text primary key check (workstation in ('freelancer','staff','labor_provider','production','labor_department','event_planner','platform')),
  body text not null check (char_length(body) between 1 and 1200),
  enabled boolean not null default true,
  version bigint not null default 1,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.share_templates(workstation,body) values
 ('freelancer','Hey! MyAVSpace helps AV technicians discover gigs, manage availability and connect with production companies. Take a look:'),
 ('staff','MyAVSpace helps in-house AV staff manage schedules and stay connected with their teams. Take a look:'),
 ('labor_provider','MyAVSpace helps labor providers coordinate crews, bookings and availability. Take a look:'),
 ('production','MyAVSpace helps production companies find AV talent and manage event workflows. Take a look:'),
 ('labor_department','MyAVSpace helps labor departments coordinate staffing and crew schedules. Take a look:'),
 ('event_planner','MyAVSpace helps event planners find production partners and organize show requests. Take a look:'),
 ('platform','MyAVSpace brings live event planning, AV production and staffing together. Take a look:');

create table public.share_links (
  code uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workstation text not null references public.share_templates(workstation),
  created_at timestamptz not null default now(),
  unique(user_id, workstation)
);
create table public.share_actions (
  id bigint generated always as identity primary key,
  code uuid not null references public.share_links(code) on delete cascade,
  action text not null check (action in ('copy','sms','email','native','qr')),
  created_at timestamptz not null default now()
);
create index share_actions_code on public.share_actions(code);
create table public.share_visits (
  id uuid primary key default gen_random_uuid(),
  code uuid not null references public.share_links(code) on delete cascade,
  visited_at timestamptz not null default now(),
  claimed_by uuid unique references auth.users(id) on delete set null,
  claimed_at timestamptz
);
create index share_visits_code on public.share_visits(code, visited_at);
alter table public.share_templates enable row level security;
alter table public.share_links enable row level security;
alter table public.share_actions enable row level security;
alter table public.share_visits enable row level security;
revoke all on public.share_templates, public.share_links, public.share_actions, public.share_visits from public, anon, authenticated, service_role;
revoke all on sequence public.share_actions_id_seq from public, anon, authenticated, service_role;

-- A workstation selects public marketing copy only. It grants no application access.
create function public.share_dashboard(p_workstation text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.share_templates; c uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to share.'; end if;
  select * into t from public.share_templates where workstation = p_workstation;
  if not found then raise exception 'Unknown workstation.'; end if;
  insert into public.share_links(user_id,workstation) values (auth.uid(),p_workstation)
    on conflict (user_id,workstation) do nothing;
  select code into c from public.share_links where user_id = auth.uid() and workstation = p_workstation;
  return jsonb_build_object('code',c,'body',t.body,'enabled',t.enabled,
    'actions',(select count(*) from public.share_actions where code=c),
    'visits',(select count(*) from public.share_visits where code=c),
    'signups',(select count(*) from public.share_visits where code=c and claimed_at is not null));
end $$;

create function public.share_log_action(p_code uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_action not in ('copy','sms','email','native','qr') then return; end if;
  if not exists(select 1 from public.share_links l join public.share_templates t on t.workstation=l.workstation
      where l.code=p_code and l.user_id=auth.uid() and t.enabled) then return; end if;
  -- Limit accidental repeats and runaway clients.
  if exists(select 1 from public.share_actions where code=p_code and action=p_action
      and created_at > now() - interval '1 second') then return; end if;
  insert into public.share_actions(code,action) values (p_code,p_action);
end $$;

-- Anonymous link visits are approximate. The returned random token is kept in an HTTP-only cookie.
create function public.share_record_visit(p_code uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not exists(select 1 from public.share_links l join public.share_templates t on t.workstation=l.workstation
      where l.code=p_code and t.enabled) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_code::text, 0));
  if (select count(*) from public.share_visits where code=p_code and visited_at > now() - interval '1 minute') >= 120 then return null; end if;
  insert into public.share_visits(code) values (p_code) returning id into v;
  return v;
end $$;

create function public.share_claim_visit(p_visit uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v public.share_visits; created timestamptz;
begin
  if auth.uid() is null then return false; end if;
  select created_at into created from auth.users where id=auth.uid();
  select * into v from public.share_visits where id=p_visit for update;
  if not found or v.claimed_at is not null or v.visited_at < now() - interval '30 days'
     or created is null or created < v.visited_at
     or exists(select 1 from public.share_links where code=v.code and user_id=auth.uid())
     or exists(select 1 from public.share_visits where claimed_by=auth.uid()) then return false; end if;
  update public.share_visits set claimed_by=auth.uid(), claimed_at=now() where id=v.id;
  return true;
end $$;

create function public.share_admin_report() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.workstation) from (
    select t.workstation,t.body,t.enabled,t.version,
      (select count(*) from public.share_links l where l.workstation=t.workstation) as links,
      (select count(*) from public.share_actions a join public.share_links l on l.code=a.code where l.workstation=t.workstation) as actions,
      (select count(*) from public.share_visits v join public.share_links l on l.code=v.code where l.workstation=t.workstation) as visits,
      (select count(*) from public.share_visits v join public.share_links l on l.code=v.code where l.workstation=t.workstation and v.claimed_at is not null) as signups
    from public.share_templates t
  ) r), '[]'::jsonb);
end $$;
create function public.share_admin_save(p_workstation text,p_body text,p_enabled boolean,p_version bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.share_templates;
begin
  perform public.admin_require('communications');
  if p_body is null or char_length(trim(p_body)) not between 1 and 1200 or p_enabled is null then
    raise exception 'Enter a message of 1 to 1200 characters.'; end if;
  select * into old from public.share_templates where workstation=p_workstation for update;
  if not found or p_version is distinct from old.version then raise exception 'Template changed. Reload and try again.'; end if;
  update public.share_templates set body=trim(p_body),enabled=p_enabled,version=version+1,updated_by=auth.uid(),updated_at=now()
    where workstation=p_workstation;
  perform public.admin_audit_write('share.template','share_template',p_workstation,
    jsonb_build_object('version',old.version),jsonb_build_object('enabled',p_enabled,'version',old.version+1),null);
end $$;

revoke all on function public.share_dashboard(text), public.share_log_action(uuid,text), public.share_record_visit(uuid),
 public.share_claim_visit(uuid), public.share_admin_report(), public.share_admin_save(text,text,boolean,bigint)
 from public, anon, authenticated, service_role;
grant execute on function public.share_dashboard(text), public.share_log_action(uuid,text), public.share_claim_visit(uuid),
 public.share_admin_report(), public.share_admin_save(text,text,boolean,bigint) to authenticated;
grant execute on function public.share_record_visit(uuid) to anon, authenticated;
commit;
