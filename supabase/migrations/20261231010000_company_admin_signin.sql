-- Company Admin panel, phase 1 (owner decisions on Issue #12, 2026-12-31): every admin of a company on a paid plan gets
-- a Company Admin panel. Phase 1 holds the company's branding (existing org_branding) and its own branded sign-in link,
-- /login/<link>, showing the company's logo, color and name with "Powered by MyAVSpace".
--
-- "Paid" while billing is in practice mode = the company's chosen plan (sandbox_plans) is a paid one (monthly price or a
-- percentage), in trial or active, not expired. No real card is involved.
-- The sign-in link is OFF until a company admin turns it on; turning it on makes that company's name, slogan, color and
-- logo visible to anyone with the link (company logos are otherwise members-only). It stops working by itself if the
-- company leaves its paid plan, is moderated, or branding is switched off platform-wide.
-- Ships unused: the app shows nothing unless MAVS_FEATURES includes company_admin.

create or replace function public.company_is_paid(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sandbox_plans s join public.plans p on p.code = s.plan
    where s.payer = p_org and s.payer_kind = 'org' and s.status in ('trial', 'active')
      and (s.expires_on is null or s.expires_on >= public.pilot_today())
      and (coalesce(p.monthly_price, 0) > 0 or coalesce(p.pct, 0) > 0))
$$;
create or replace function public.company_admin_access(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.is_org_admin(p_org) and public.company_is_paid(p_org)
    and exists (select 1 from public.orgs o where o.id = p_org and o.kind::text in ('production', 'labor', 'planner'))
$$;

create table public.company_signin_links (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$' and slug !~ '--'),
  enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.company_signin_links enable row level security;
revoke all on public.company_signin_links from anon, authenticated;

-- Which of my companies have the Company Admin panel (for the menu and the panel itself).
create or replace function public.company_admin_orgs() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('org_id', o.id, 'name', o.name, 'kind', o.kind::text) order by o.name), '[]'::jsonb)
  from public.memberships m join public.orgs o on o.id = m.org_id
  where m.user_id = auth.uid() and m.role = 'admin' and public.company_admin_access(o.id)
$$;

-- A suggested link name from the company name: lowercase letters, digits and single dashes.
create or replace function public.company_slug_suggest(p_name text) returns text
language sql immutable set search_path = '' as $$
  select left(trim(both '-' from regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g'), '-+', '-', 'g')), 40)
$$;

create or replace function public.company_signin_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.company_signin_links; n text;
begin
  if not public.company_admin_access(p_org) then raise exception 'Only admins of a company on a paid plan can manage its sign-in link'; end if;
  select * into l from public.company_signin_links where org_id = p_org;
  select name into n from public.orgs where id = p_org;
  return jsonb_build_object('slug', l.slug, 'enabled', coalesce(l.enabled, false), 'suggested', public.company_slug_suggest(n),
    'branding_on', public.org_branding_on());
end $$;

-- Names that must never be a company link (app pages, MyAVSpace itself, admin areas).
create or replace function public.company_slug_reserved(p_slug text) returns boolean
language sql immutable set search_path = '' as $$
  select p_slug = any (array['admin','mavs','mavs-admin','myavspace','my-av-space','mavs-ventures','login','logout','signup','sign-in',
    'signin','support','help','api','auth','settings','team','billing','plans','test','demo','official','security','staff','www',
    'app','root','system','null','undefined','company','company-admin','reset','forgot-password','verify','legal','privacy','terms'])
    or p_slug like 'mavs-%' or p_slug like '%-mavs' or p_slug like 'myavspace%'
$$;

create or replace function public.company_signin_save(p_org uuid, p_slug text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare s text := lower(trim(coalesce(p_slug, '')));
begin
  if not public.company_admin_access(p_org) then raise exception 'Only admins of a company on a paid plan can manage its sign-in link'; end if;
  if s !~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$' or s ~ '--' then
    raise exception 'Use 3 to 40 lowercase letters, numbers and single dashes, starting and ending with a letter or number'; end if;
  if public.company_slug_reserved(s) then raise exception 'That link name is reserved. Choose another'; end if;
  insert into public.company_signin_links as l (org_id, slug, enabled, updated_by, updated_at)
  values (p_org, s, coalesce(p_enabled, false), auth.uid(), now())
  on conflict (org_id) do update set slug = excluded.slug, enabled = excluded.enabled, updated_by = auth.uid(), updated_at = now();
  perform public.log_company_admin(p_org, case when coalesce(p_enabled, false) then 'signin_link.on' else 'signin_link.off' end, s);
exception when unique_violation then raise exception 'Another company already uses that link name. Choose another';
end $$;

-- What a sign-in link shows (anyone, signed in or not): only while it is on, the company is on a paid plan and not
-- moderated. Color, slogan and logo only while company branding is on platform-wide.
create or replace function public.company_signin_public(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', o.name,
    'slogan', case when public.org_branding_on() then b.slogan end,
    'color', case when public.org_branding_on() then b.primary_color end,
    'logo_version', case when public.org_branding_on() and b.logo_rgba is not null then b.logo_version else 0 end)
  from public.company_signin_links l join public.orgs o on o.id = l.org_id left join public.org_branding b on b.org_id = o.id
  where l.slug = lower(p_slug) and l.enabled and o.moderated_at is null and public.company_is_paid(o.id)
$$;
create or replace function public.company_signin_logo(p_slug text, p_version bigint)
returns table (logo_rgba bytea, logo_width integer, logo_height integer)
language sql stable security definer set search_path = '' as $$
  select b.logo_rgba, b.logo_width, b.logo_height
  from public.company_signin_links l join public.orgs o on o.id = l.org_id join public.org_branding b on b.org_id = o.id
  where l.slug = lower(p_slug) and l.enabled and o.moderated_at is null and public.company_is_paid(o.id)
    and public.org_branding_on() and b.logo_rgba is not null and b.logo_version = p_version
$$;

-- Company Admin activity log (who changed what in the company's admin panel). Members can't change or delete it.
create table public.company_admin_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  actor uuid references auth.users(id) on delete set null,
  action text not null, detail text,
  at timestamptz not null default now()
);
create index company_admin_log_org on public.company_admin_log (org_id, at desc);
alter table public.company_admin_log enable row level security;
revoke all on public.company_admin_log from anon, authenticated;
revoke all on sequence public.company_admin_log_id_seq from anon, authenticated;
create trigger company_admin_log_no_update before update or delete on public.company_admin_log for each row execute function public.admin_audit_immutable();
create or replace function public.log_company_admin(p_org uuid, p_action text, p_detail text) returns void
language sql security definer set search_path = '' as $$
  insert into public.company_admin_log (org_id, actor, action, detail) values (p_org, auth.uid(), p_action, left(p_detail, 200)) $$;
create or replace function public.company_admin_log_list(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.company_admin_access(p_org) then raise exception 'Only admins of a company on a paid plan can see its admin log'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'who', p.full_name, 'action', x.action, 'detail', x.detail) order by x.at desc)
    from (select * from public.company_admin_log where org_id = p_org order by at desc limit 50) x left join public.profiles p on p.id = x.actor), '[]'::jsonb);
end $$;

-- ---------- grants ----------
revoke execute on function public.company_is_paid(uuid), public.log_company_admin(uuid, text, text), public.company_slug_reserved(text)
  from public, anon, authenticated;
revoke execute on function public.company_admin_access(uuid), public.company_admin_orgs(), public.company_signin_get(uuid),
  public.company_signin_save(uuid, text, boolean), public.company_admin_log_list(uuid), public.company_slug_suggest(text) from public, anon;
grant execute on function public.company_admin_access(uuid), public.company_admin_orgs(), public.company_signin_get(uuid),
  public.company_signin_save(uuid, text, boolean), public.company_admin_log_list(uuid), public.company_slug_suggest(text) to authenticated;
revoke execute on function public.company_signin_public(text), public.company_signin_logo(text, bigint) from public;
grant execute on function public.company_signin_public(text), public.company_signin_logo(text, bigint) to anon, authenticated;
