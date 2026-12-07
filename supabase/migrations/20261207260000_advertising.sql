-- Phase 5 (Geovani, Dec 7): Advertising Management Center.
-- Ads are shown to FREE members only: anyone whose account (or company) is on a paid or ad-free plan never sees one,
-- MyAVSpace staff never see one, and members can turn off ad targeting. Every ad is labelled "Sponsored".
-- Targeting uses only account type, plan, AV department, position, city/state and company service categories.
-- Nothing charges advertisers automatically; invoices are records, and "paid" needs a payment reference and is audited.
-- Rollback: supabase/rollback/20261207260000_advertising_rollback.sql

-- 1. Advertisers, contacts, packages, agreements, invoices.
create table public.advertisers (
  id uuid primary key default gen_random_uuid(), company text not null, industry text, website text, billing_email text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  status_reason text, notes text, created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.advertiser_contacts (
  id uuid primary key default gen_random_uuid(), advertiser_id uuid not null references public.advertisers(id) on delete cascade,
  name text not null, role text, email text, phone text, created_at timestamptz not null default now());
create table public.ad_packages (
  id uuid primary key default gen_random_uuid(), name text not null,
  model text not null check (model in ('daily','weekly','monthly','fixed','cpm','cpc','featured','exclusive')),
  price numeric(10,2) not null check (price >= 0), placements text[] not null default '{}', description text, active boolean not null default true,
  created_at timestamptz not null default now());
create table public.ad_agreements (
  id uuid primary key default gen_random_uuid(), advertiser_id uuid not null references public.advertisers(id) on delete cascade,
  package_id uuid references public.ad_packages(id), title text not null,
  model text not null check (model in ('daily','weekly','monthly','fixed','cpm','cpc','featured','exclusive')),
  rate numeric(10,2) not null default 0, quantity numeric(12,2) not null default 1, discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  total numeric(12,2) generated always as (round(rate * quantity * (1 - discount_pct / 100), 2)) stored,
  starts_on date, ends_on date, terms text, status text not null default 'draft' check (status in ('draft','active','ended','cancelled')),
  signed_on date, created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create sequence public.ad_invoice_no start 1001;
create table public.ad_invoices (
  id uuid primary key default gen_random_uuid(), advertiser_id uuid not null references public.advertisers(id) on delete cascade,
  agreement_id uuid references public.ad_agreements(id), number text not null unique default ('AD-' || nextval('public.ad_invoice_no')),
  amount numeric(12,2) not null check (amount >= 0), issued_on date, due_on date,
  status text not null default 'draft' check (status in ('draft','issued','paid','void')),
  paid_on date, payment_ref text, note text, created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());

-- 2. Placements (where ads can appear) and campaigns.
create table public.ad_placements (
  key text primary key, name text not null, description text, enabled boolean not null default true,
  desktop_w int, desktop_h int, mobile_w int, mobile_h int, sort int not null default 0, rendered boolean not null default true);
insert into public.ad_placements (key, name, description, enabled, desktop_w, desktop_h, mobile_w, mobile_h, sort, rendered) values
  ('freelancer_dashboard','Freelancer dashboard','Home page for freelancers',true,970,250,320,100,1,true),
  ('production_dashboard','Production company dashboard','Home page for production companies',true,970,250,320,100,2,true),
  ('labor_dashboard','Labor provider dashboard','Home page for labor companies',true,970,250,320,100,3,true),
  ('planner_dashboard','Event planner dashboard','Home page for event planners',true,970,250,320,100,4,true),
  ('internal_dashboard','Internal staff dashboard','Off: MyAVSpace staff don''t see ads',false,970,250,320,100,5,true),
  ('marketplace','B2B marketplace','Find AV Services',true,728,90,320,100,6,true),
  ('gigs_jobs','Gigs and jobs','Gigs and Jobs pages',true,728,90,320,100,7,true),
  ('classes','Classes and training','Classes page',true,728,90,320,100,8,true),
  ('bulletin','Bulletin','Bulletin page',true,728,90,320,100,9,true),
  ('public_landing','Public landing pages','For the public site (not built yet)',false,970,250,320,100,10,false),
  ('sponsored_email','Sponsored email','For email newsletters (after email sending is set up)',false,600,200,600,200,11,false);

create table public.ad_campaigns (
  id uuid primary key default gen_random_uuid(), advertiser_id uuid not null references public.advertisers(id) on delete cascade,
  agreement_id uuid references public.ad_agreements(id), name text not null,
  headline text not null, body text, cta_label text not null default 'Learn more', url text not null check (url ~* '^https://'),
  logo_url text, image_url text, mobile_image_url text, video_url text,
  placements text[] not null default '{}', starts_on date, ends_on date,
  status text not null default 'draft' check (status in ('draft','active','paused','archived')),
  priority int not null default 5 check (priority between 1 and 10), weight int not null default 10 check (weight between 1 and 100),
  max_impressions int check (max_impressions > 0), freq_cap_day int check (freq_cap_day between 1 and 50),
  pricing_model text not null default 'flat' check (pricing_model in ('flat','cpm','cpc')), rate numeric(10,2) not null default 0, budget numeric(12,2),
  target_categories text[] not null default '{}', target_plans text[] not null default '{}', target_departments uuid[] not null default '{}',
  target_positions uuid[] not null default '{}', target_markets text[] not null default '{}', target_industries text[] not null default '{}',
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.ad_impressions (
  id uuid primary key default gen_random_uuid(), campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  placement text not null, user_id uuid, category text, at timestamptz not null default now(), clicked_at timestamptz);
create index on public.ad_impressions (campaign_id, at);
create index on public.ad_impressions (user_id, campaign_id, at);

do $$ declare t text; begin
  foreach t in array array['advertisers','advertiser_contacts','ad_packages','ad_agreements','ad_invoices','ad_placements','ad_campaigns','ad_impressions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.ad_invoice_no from anon, authenticated;

-- Members can turn off ad targeting (they then only get ads aimed at everyone).
alter table public.profiles add column ad_personalization boolean not null default true;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ad-creatives', 'ad-creatives', true, 52428800, array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'])
on conflict (id) do nothing;
create policy ad_creatives_insert on storage.objects for insert to authenticated with check (bucket_id = 'ad-creatives' and public.admin_can('advertising'));
create policy ad_creatives_update on storage.objects for update to authenticated using (bucket_id = 'ad-creatives' and public.admin_can('advertising'));
create policy ad_creatives_delete on storage.objects for delete to authenticated using (bucket_id = 'ad-creatives' and public.admin_can('advertising'));

-- 3. Who may see ads: free members only.
create or replace function public.viewer_sees_ads(p_user uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_payer uuid; sp public.sandbox_plans; pl public.plans; today date := public.pilot_today();
begin
  if p_user is null then return false; end if;
  if public.account_category(p_user) = 'internal' then return false; end if;
  select coalesce((select x.org_id from public.memberships x where x.user_id = p_user order by x.org_id limit 1), p_user) into v_payer;
  select * into sp from public.sandbox_plans where sandbox_plans.payer = v_payer;
  if found and sp.status in ('active','trial') then
    select * into pl from public.plans where code = sp.plan;
    -- Paid plans (by price or usage fee) and ad-free plans never see ads, including during trials and complimentary periods.
    if coalesce(sp.locked_price, pl.monthly_price, 0) > 0 or coalesce(sp.locked_pct, pl.pct, 0) > 0 or coalesce(pl.ad_free, false) then return false; end if;
  end if;
  if exists (select 1 from public.membership_grants g join public.plans gp on gp.code = g.plan_code
             where g.payer = v_payer and g.revoked_at is null and g.ends_on >= today and g.starts_on <= today
               and (gp.ad_free or gp.monthly_price > 0 or gp.pct > 0)) then return false; end if;
  return true;
end $$;

-- Is a campaign running right now (dates, status, advertiser, caps, budget)?
create or replace function public.ad_campaign_live(c public.ad_campaigns) returns boolean language sql stable security definer set search_path = '' as $$
  select c.status = 'active'
    and (c.starts_on is null or c.starts_on <= public.pilot_today()) and (c.ends_on is null or c.ends_on >= public.pilot_today())
    and exists (select 1 from public.advertisers a where a.id = c.advertiser_id and a.status = 'approved')
    and (c.max_impressions is null or (select count(*) from public.ad_impressions i where i.campaign_id = c.id) < c.max_impressions)
    and (c.budget is null or c.pricing_model = 'flat' or (case c.pricing_model
          when 'cpm' then (select count(*) from public.ad_impressions i where i.campaign_id = c.id) / 1000.0 * c.rate
          else (select count(*) from public.ad_impressions i where i.campaign_id = c.id and i.clicked_at is not null) * c.rate end) < c.budget) $$;

-- 4. Pick an ad for the signed-in viewer on a page, record the impression, and return what to show (or nothing).
create or replace function public.ad_serve(p_placement text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); cat text; pk text := p_placement; c public.ad_campaigns; imp uuid; adv text; personal boolean; city text;
  depts uuid[]; poss uuid[]; services text[]; plan text;
begin
  if uid is null or not public.viewer_sees_ads(uid) then return null; end if;
  cat := public.account_category(uid);
  if pk = 'dashboard' then pk := cat || '_dashboard'; end if;
  if not exists (select 1 from public.ad_placements where key = pk and enabled) then return null; end if;
  select coalesce(ad_personalization, true), lower(coalesce(p.city, '')) into personal, city from public.profiles p where p.id = uid;
  select coalesce(array_agg(distinct ap.department_id), '{}'), coalesce(array_agg(distinct up.position_id), '{}') into depts, poss
    from public.user_positions up join public.av_positions ap on ap.id = up.position_id where up.user_id = uid and up.removed_at is null;
  select coalesce(array_agg(lower(s)), '{}') into services from public.memberships x join public.orgs o on o.id = x.org_id, unnest(o.services) s where x.user_id = uid;
  select sp.plan into plan from public.sandbox_plans sp
    where sp.payer = coalesce((select x.org_id from public.memberships x where x.user_id = uid order by x.org_id limit 1), uid) and sp.status in ('active','trial');
  select * into c from public.ad_campaigns a
  where pk = any(a.placements) and public.ad_campaign_live(a)
    and (cardinality(a.target_categories) = 0 or cat = any(a.target_categories))
    -- With ad targeting turned off, only ads aimed at everyone (or just at the account type) are shown.
    and (personal or (cardinality(a.target_plans) + cardinality(a.target_departments) + cardinality(a.target_positions) + cardinality(a.target_markets) + cardinality(a.target_industries)) = 0)
    and (cardinality(a.target_plans) = 0 or coalesce(plan, 'none') = any(a.target_plans))
    and (cardinality(a.target_departments) = 0 or a.target_departments && depts)
    and (cardinality(a.target_positions) = 0 or a.target_positions && poss)
    and (cardinality(a.target_markets) = 0 or exists (select 1 from unnest(a.target_markets) m where city like '%' || lower(m) || '%'))
    and (cardinality(a.target_industries) = 0 or exists (select 1 from unnest(a.target_industries) t where lower(t) = any(services)))
    and (a.freq_cap_day is null or (select count(*) from public.ad_impressions i where i.campaign_id = a.id and i.user_id = uid and i.at > now() - interval '1 day') < a.freq_cap_day)
  order by -ln(greatest(random(), 1e-9)) / (a.weight * a.priority)
  limit 1;
  if not found then return null; end if;
  insert into public.ad_impressions (campaign_id, placement, user_id, category) values (c.id, pk, uid, cat) returning id into imp;
  select company into adv from public.advertisers where id = c.advertiser_id;
  return jsonb_build_object('impression', imp, 'advertiser', adv, 'headline', c.headline, 'body', c.body, 'cta', c.cta_label,
    'logo', c.logo_url, 'image', c.image_url, 'mobile_image', c.mobile_image_url, 'video', c.video_url, 'placement', pk);
end $$;

-- A click: only on the viewer's own impression; returns the stored destination (no open redirect).
create or replace function public.ad_click(p_impression uuid) returns text language plpgsql security definer set search_path = '' as $$
declare u text;
begin
  update public.ad_impressions set clicked_at = coalesce(clicked_at, now()) where id = p_impression and user_id = auth.uid();
  select c.url into u from public.ad_impressions i join public.ad_campaigns c on c.id = i.campaign_id where i.id = p_impression and i.user_id = auth.uid();
  return u;
end $$;

create or replace function public.set_ad_personalization(p_on boolean) returns void language sql security definer set search_path = '' as $$
  update public.profiles set ad_personalization = coalesce(p_on, true) where id = auth.uid() $$;

-- 5. Admin (Advertising permission).
create or replace function public.ad_stats(p_campaign uuid, p_since timestamptz) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('impressions', count(*), 'clicks', count(clicked_at), 'viewers', count(distinct user_id),
    'ctr', case when count(*) > 0 then round(count(clicked_at)::numeric * 100 / count(*), 2) else 0 end)
  from public.ad_impressions where campaign_id = p_campaign and (p_since is null or at >= p_since) $$;

create or replace function public.admin_ads() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('advertising');
  return jsonb_build_object(
    'advertisers', coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object('campaigns', (select count(*) from public.ad_campaigns c where c.advertiser_id = a.id),
        'booked', (select coalesce(sum(total), 0) from public.ad_agreements g where g.advertiser_id = a.id and g.status in ('active','ended')),
        'outstanding', (select coalesce(sum(amount), 0) from public.ad_invoices v where v.advertiser_id = a.id and v.status = 'issued')) order by a.status, a.company)
      from public.advertisers a), '[]'),
    'campaigns', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('advertiser', a.company, 'live', public.ad_campaign_live(c),
        'stats', public.ad_stats(c.id, null), 'stats30', public.ad_stats(c.id, now() - interval '30 days')) order by c.status, c.updated_at desc)
      from public.ad_campaigns c join public.advertisers a on a.id = c.advertiser_id), '[]'),
    'placements', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('impressions30', (select count(*) from public.ad_impressions i where i.placement = p.key and i.at > now() - interval '30 days'),
        'clicks30', (select count(*) from public.ad_impressions i where i.placement = p.key and i.at > now() - interval '30 days' and i.clicked_at is not null)) order by p.sort)
      from public.ad_placements p), '[]'),
    'packages', coalesce((select jsonb_agg(to_jsonb(p) order by p.active desc, p.name) from public.ad_packages p), '[]'),
    'totals', jsonb_build_object(
      'booked', (select coalesce(sum(total), 0) from public.ad_agreements where status in ('active','ended')),
      'invoiced', (select coalesce(sum(amount), 0) from public.ad_invoices where status in ('issued','paid')),
      'paid', (select coalesce(sum(amount), 0) from public.ad_invoices where status = 'paid'),
      'impressions30', (select count(*) from public.ad_impressions where at > now() - interval '30 days'),
      'clicks30', (select count(*) from public.ad_impressions where at > now() - interval '30 days' and clicked_at is not null)),
    'targets', jsonb_build_object(
      'departments', (select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by display_order) from public.av_departments where active),
      'positions', (select jsonb_agg(jsonb_build_object('id', id, 'name', acronym || ' · ' || title) order by acronym) from public.av_positions where active),
      'plans', (select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'acct', acct)) from public.plans where not ad_free and monthly_price = 0 and pct = 0)));
end $$;

create or replace function public.admin_advertiser(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('advertising');
  return (select to_jsonb(a) || jsonb_build_object(
    'contacts', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from public.advertiser_contacts x where x.advertiser_id = a.id), '[]'),
    'agreements', coalesce((select jsonb_agg(to_jsonb(g) || jsonb_build_object('package', (select name from public.ad_packages p where p.id = g.package_id)) order by g.created_at desc) from public.ad_agreements g where g.advertiser_id = a.id), '[]'),
    'invoices', coalesce((select jsonb_agg(to_jsonb(v) order by v.created_at desc) from public.ad_invoices v where v.advertiser_id = a.id), '[]'),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'status', c.status, 'live', public.ad_campaign_live(c), 'stats', public.ad_stats(c.id, null)) order by c.created_at desc)
      from public.ad_campaigns c where c.advertiser_id = a.id), '[]'))
  from public.advertisers a where a.id = p_id);
end $$;

create or replace function public.admin_advertiser_save(p_id uuid, p_company text, p_industry text, p_website text, p_billing_email text, p_notes text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform public.admin_require('advertising');
  if length(trim(coalesce(p_company, ''))) < 2 then raise exception 'Enter the company name'; end if;
  if coalesce(trim(p_website), '') <> '' and p_website !~* '^https?://' then raise exception 'Website must start with http:// or https://'; end if;
  if v is null then
    insert into public.advertisers (company, industry, website, billing_email, notes, created_by)
    values (trim(p_company), nullif(trim(coalesce(p_industry, '')), ''), nullif(trim(coalesce(p_website, '')), ''), nullif(trim(coalesce(p_billing_email, '')), ''), nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
    returning id into v;
  else
    update public.advertisers set company = trim(p_company), industry = nullif(trim(coalesce(p_industry, '')), ''), website = nullif(trim(coalesce(p_website, '')), ''),
      billing_email = nullif(trim(coalesce(p_billing_email, '')), ''), notes = nullif(trim(coalesce(p_notes, '')), ''), updated_at = now() where id = v;
    if not found then raise exception 'Advertiser not found'; end if;
  end if;
  return v;
end $$;

create or replace function public.admin_advertiser_status(p_id uuid, p_status text, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('advertising');
  if p_status not in ('pending','approved','rejected','suspended') then raise exception 'Unknown status'; end if;
  if p_status in ('rejected','suspended') and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  perform set_config('mavs.reason', coalesce(p_reason, ''), true);
  update public.advertisers set status = p_status, status_reason = nullif(trim(coalesce(p_reason, '')), ''), updated_at = now() where id = p_id;
  if not found then raise exception 'Advertiser not found'; end if;
  if p_status = 'suspended' then update public.ad_campaigns set status = 'paused', updated_at = now() where advertiser_id = p_id and status = 'active'; end if;
end $$;

create or replace function public.admin_advertiser_contact(p_advertiser uuid, p_id uuid, p_name text, p_role text, p_email text, p_phone text, p_remove boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('advertising');
  if coalesce(p_remove, false) then delete from public.advertiser_contacts where id = p_id and advertiser_id = p_advertiser; return; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the contact''s name'; end if;
  if p_id is null then insert into public.advertiser_contacts (advertiser_id, name, role, email, phone) values (p_advertiser, trim(p_name), nullif(trim(coalesce(p_role, '')), ''), nullif(trim(coalesce(p_email, '')), ''), nullif(trim(coalesce(p_phone, '')), ''));
  else update public.advertiser_contacts set name = trim(p_name), role = nullif(trim(coalesce(p_role, '')), ''), email = nullif(trim(coalesce(p_email, '')), ''), phone = nullif(trim(coalesce(p_phone, '')), '') where id = p_id and advertiser_id = p_advertiser;
  end if;
end $$;

create or replace function public.admin_ad_package_save(p_id uuid, p_name text, p_model text, p_price numeric, p_placements text[], p_description text, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform public.admin_require('advertising');
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Name the package'; end if;
  if v is null then insert into public.ad_packages (name, model, price, placements, description, active) values (trim(p_name), p_model, coalesce(p_price, 0), coalesce(p_placements, '{}'), nullif(trim(coalesce(p_description, '')), ''), coalesce(p_active, true)) returning id into v;
  else update public.ad_packages set name = trim(p_name), model = p_model, price = coalesce(p_price, 0), placements = coalesce(p_placements, '{}'), description = nullif(trim(coalesce(p_description, '')), ''), active = coalesce(p_active, active) where id = v;
    if not found then raise exception 'Package not found'; end if;
  end if;
  return v;
end $$;

create or replace function public.admin_ad_agreement_save(p_id uuid, p_advertiser uuid, p_package uuid, p_title text, p_model text, p_rate numeric, p_quantity numeric,
  p_discount numeric, p_starts date, p_ends date, p_terms text, p_status text, p_signed date) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform public.admin_require('advertising');
  if length(trim(coalesce(p_title, ''))) < 2 then raise exception 'Give the agreement a title'; end if;
  if p_ends is not null and p_starts is not null and p_ends < p_starts then raise exception 'End date is before start date'; end if;
  if v is null then
    insert into public.ad_agreements (advertiser_id, package_id, title, model, rate, quantity, discount_pct, starts_on, ends_on, terms, status, signed_on, created_by)
    values (p_advertiser, p_package, trim(p_title), p_model, coalesce(p_rate, 0), coalesce(p_quantity, 1), coalesce(p_discount, 0), p_starts, p_ends, nullif(trim(coalesce(p_terms, '')), ''), coalesce(p_status, 'draft'), p_signed, auth.uid())
    returning id into v;
  else
    update public.ad_agreements set package_id = p_package, title = trim(p_title), model = p_model, rate = coalesce(p_rate, 0), quantity = coalesce(p_quantity, 1), discount_pct = coalesce(p_discount, 0),
      starts_on = p_starts, ends_on = p_ends, terms = nullif(trim(coalesce(p_terms, '')), ''), status = coalesce(p_status, status), signed_on = p_signed, updated_at = now() where id = v and advertiser_id = p_advertiser;
    if not found then raise exception 'Agreement not found'; end if;
  end if;
  return v;
end $$;

create or replace function public.admin_ad_invoice_save(p_advertiser uuid, p_agreement uuid, p_amount numeric, p_issued date, p_due date, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform public.admin_require('advertising');
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter the amount'; end if;
  insert into public.ad_invoices (advertiser_id, agreement_id, amount, issued_on, due_on, note, created_by)
  values (p_advertiser, p_agreement, p_amount, p_issued, p_due, nullif(trim(coalesce(p_note, '')), ''), auth.uid()) returning id into v;
  return v;
end $$;

-- Invoice status. "Paid" is only for money already received outside the app (check, bank transfer) and needs its reference.
create or replace function public.admin_ad_invoice_status(p_id uuid, p_status text, p_ref text, p_paid_on date) returns void language plpgsql security definer set search_path = '' as $$
declare v public.ad_invoices;
begin
  select * into v from public.ad_invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  if p_status = 'paid' then perform public.admin_require_fresh('advertising'); else perform public.admin_require('advertising'); end if;
  if p_status not in ('draft','issued','paid','void') then raise exception 'Unknown status'; end if;
  if v.status = 'paid' and p_status <> 'paid' then raise exception 'A paid invoice can''t be reopened. Record a refund or credit separately.'; end if;
  if p_status = 'paid' and length(trim(coalesce(p_ref, ''))) < 3 then raise exception 'Enter the payment reference (check number, transfer ID)'; end if;
  perform set_config('mavs.reason', coalesce(p_ref, ''), true);
  update public.ad_invoices set status = p_status, issued_on = case when p_status = 'issued' then coalesce(issued_on, public.pilot_today()) else issued_on end,
    paid_on = case when p_status = 'paid' then coalesce(p_paid_on, public.pilot_today()) end, payment_ref = case when p_status = 'paid' then trim(p_ref) end, updated_at = now()
  where id = p_id;
end $$;

create or replace function public.admin_placement_save(p_key text, p_name text, p_enabled boolean, p_dw int, p_dh int, p_mw int, p_mh int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('advertising');
  update public.ad_placements set name = coalesce(nullif(trim(p_name), ''), name), enabled = coalesce(p_enabled, enabled), desktop_w = p_dw, desktop_h = p_dh, mobile_w = p_mw, mobile_h = p_mh where key = p_key;
  if not found then raise exception 'Placement not found'; end if;
end $$;

create or replace function public.admin_campaign_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; v_url text := trim(coalesce(p ->> 'url', ''));
  arr text[] := array(select jsonb_array_elements_text(coalesce(p -> 'placements', '[]')));
begin
  perform public.admin_require('advertising');
  if length(trim(coalesce(p ->> 'name', ''))) < 2 or length(trim(coalesce(p ->> 'headline', ''))) < 2 then raise exception 'Enter a campaign name and headline'; end if;
  if v_url !~* '^https://[^\s]+\.[^\s]+' then raise exception 'The destination must be an https:// web address'; end if;
  if not exists (select 1 from public.advertisers where id = (p ->> 'advertiser_id')::uuid) then raise exception 'Choose the advertiser'; end if;
  if exists (select 1 from unnest(arr) k where not exists (select 1 from public.ad_placements where key = k)) then raise exception 'Unknown placement'; end if;
  if (p ->> 'ends_on') is not null and (p ->> 'starts_on') is not null and (p ->> 'ends_on') <> '' and (p ->> 'starts_on') <> '' and (p ->> 'ends_on')::date < (p ->> 'starts_on')::date then raise exception 'End date is before start date'; end if;
  if v is null then insert into public.ad_campaigns (advertiser_id, name, headline, url, created_by) values ((p ->> 'advertiser_id')::uuid, 'x', 'x', 'https://x.x', auth.uid()) returning id into v; end if;
  update public.ad_campaigns set advertiser_id = (p ->> 'advertiser_id')::uuid, agreement_id = nullif(p ->> 'agreement_id', '')::uuid, name = left(trim(p ->> 'name'), 120),
    headline = left(trim(p ->> 'headline'), 90), body = nullif(left(trim(coalesce(p ->> 'body', '')), 200), ''), cta_label = coalesce(nullif(left(trim(coalesce(p ->> 'cta_label', '')), 30), ''), 'Learn more'),
    url = left(v_url, 600), logo_url = nullif(p ->> 'logo_url', ''), image_url = nullif(p ->> 'image_url', ''), mobile_image_url = nullif(p ->> 'mobile_image_url', ''), video_url = nullif(p ->> 'video_url', ''),
    placements = arr, starts_on = nullif(p ->> 'starts_on', '')::date, ends_on = nullif(p ->> 'ends_on', '')::date,
    priority = coalesce(nullif(p ->> 'priority', '')::int, 5), weight = coalesce(nullif(p ->> 'weight', '')::int, 10),
    max_impressions = nullif(p ->> 'max_impressions', '')::int, freq_cap_day = nullif(p ->> 'freq_cap_day', '')::int,
    pricing_model = coalesce(nullif(p ->> 'pricing_model', ''), 'flat'), rate = coalesce(nullif(p ->> 'rate', '')::numeric, 0), budget = nullif(p ->> 'budget', '')::numeric,
    target_categories = array(select jsonb_array_elements_text(coalesce(p -> 'target_categories', '[]'))),
    target_plans = array(select jsonb_array_elements_text(coalesce(p -> 'target_plans', '[]'))),
    target_departments = array(select (jsonb_array_elements_text(coalesce(p -> 'target_departments', '[]')))::uuid),
    target_positions = array(select (jsonb_array_elements_text(coalesce(p -> 'target_positions', '[]')))::uuid),
    target_markets = array(select trim(x) from jsonb_array_elements_text(coalesce(p -> 'target_markets', '[]')) x where trim(x) <> ''),
    target_industries = array(select trim(x) from jsonb_array_elements_text(coalesce(p -> 'target_industries', '[]')) x where trim(x) <> ''),
    updated_at = now()
  where id = v;
  return v;
end $$;

create or replace function public.admin_campaign_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = '' as $$
declare a text;
begin
  perform public.admin_require('advertising');
  if p_status not in ('draft','active','paused','archived') then raise exception 'Unknown status'; end if;
  if p_status = 'active' then
    select ad.status into a from public.ad_campaigns c join public.advertisers ad on ad.id = c.advertiser_id where c.id = p_id;
    if a <> 'approved' then raise exception 'Approve the advertiser before running its campaigns'; end if;
    if exists (select 1 from public.ad_campaigns where id = p_id and (cardinality(placements) = 0 or (image_url is null and mobile_image_url is null and video_url is null and body is null))) then
      raise exception 'Add at least one placement and a banner, video or description first'; end if;
  end if;
  update public.ad_campaigns set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'Campaign not found'; end if;
end $$;

create or replace function public.admin_campaign_duplicate(p_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform public.admin_require('advertising');
  insert into public.ad_campaigns (advertiser_id, agreement_id, name, headline, body, cta_label, url, logo_url, image_url, mobile_image_url, video_url, placements, starts_on, ends_on,
    status, priority, weight, max_impressions, freq_cap_day, pricing_model, rate, budget, target_categories, target_plans, target_departments, target_positions, target_markets, target_industries, created_by)
  select advertiser_id, agreement_id, name || ' (copy)', headline, body, cta_label, url, logo_url, image_url, mobile_image_url, video_url, placements, starts_on, ends_on,
    'draft', priority, weight, max_impressions, freq_cap_day, pricing_model, rate, budget, target_categories, target_plans, target_departments, target_positions, target_markets, target_industries, auth.uid()
  from public.ad_campaigns where id = p_id returning id into v;
  if v is null then raise exception 'Campaign not found'; end if;
  return v;
end $$;

create or replace function public.admin_campaign_report(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('advertising');
  return jsonb_build_object(
    'campaign', (select to_jsonb(c) || jsonb_build_object('advertiser', a.company, 'live', public.ad_campaign_live(c)) from public.ad_campaigns c join public.advertisers a on a.id = c.advertiser_id where c.id = p_id),
    'totals', public.ad_stats(p_id, null),
    'spend', (select case c.pricing_model when 'cpm' then round(count(i.*) / 1000.0 * c.rate, 2) when 'cpc' then round(count(i.clicked_at) * c.rate, 2) else null end
      from public.ad_campaigns c left join public.ad_impressions i on i.campaign_id = c.id where c.id = p_id group by c.pricing_model, c.rate),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'impressions', n, 'clicks', k) order by d) from
      (select (at at time zone 'America/New_York')::date d, count(*) n, count(clicked_at) k from public.ad_impressions where campaign_id = p_id group by 1) x), '[]'),
    'by_placement', coalesce((select jsonb_agg(jsonb_build_object('placement', placement, 'impressions', n, 'clicks', k)) from
      (select placement, count(*) n, count(clicked_at) k from public.ad_impressions where campaign_id = p_id group by 1) x), '[]'),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'impressions', n, 'clicks', k)) from
      (select category, count(*) n, count(clicked_at) k from public.ad_impressions where campaign_id = p_id group by 1) x), '[]'));
end $$;

-- 6. Audit and grants.
do $$ declare t text; begin
  foreach t in array array['advertisers','advertiser_contacts','ad_packages','ad_agreements','ad_invoices','ad_placements','ad_campaigns'] loop
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_admin_change()', t);
  end loop;
end $$;
revoke execute on function public.viewer_sees_ads(uuid), public.ad_campaign_live(public.ad_campaigns), public.ad_stats(uuid,timestamptz) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['ad_serve(text)','ad_click(uuid)','set_ad_personalization(boolean)','admin_ads()','admin_advertiser(uuid)',
    'admin_advertiser_save(uuid,text,text,text,text,text)','admin_advertiser_status(uuid,text,text)','admin_advertiser_contact(uuid,uuid,text,text,text,text,boolean)',
    'admin_ad_package_save(uuid,text,text,numeric,text[],text,boolean)',
    'admin_ad_agreement_save(uuid,uuid,uuid,text,text,numeric,numeric,numeric,date,date,text,text,date)',
    'admin_ad_invoice_save(uuid,uuid,numeric,date,date,text)','admin_ad_invoice_status(uuid,text,text,date)','admin_placement_save(text,text,boolean,integer,integer,integer,integer)',
    'admin_campaign_save(uuid,jsonb)','admin_campaign_status(uuid,text)','admin_campaign_duplicate(uuid)','admin_campaign_report(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
