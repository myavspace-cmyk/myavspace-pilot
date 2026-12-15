-- Public landing page ("/" for signed-out visitors), editable in MAVS Admin > Content Management > Landing page.
-- One draft and one published version; every publish is kept as a version that can be restored into the draft.
-- Pictures go in the public site-images bucket (content admins upload). Links must be site paths or https; pictures must be
-- from that bucket or the app's own /brand files, so the page can't be pointed at outside content by mistake.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-images', 'site-images', true, 10485760, array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do nothing;
create policy site_images_insert on storage.objects for insert to authenticated with check (bucket_id = 'site-images' and public.admin_can('content'));
create policy site_images_update on storage.objects for update to authenticated using (bucket_id = 'site-images' and public.admin_can('content'));
create policy site_images_delete on storage.objects for delete to authenticated using (bucket_id = 'site-images' and public.admin_can('content'));

create table public.landing_content (
  key text primary key check (key = 'home'), draft jsonb not null, published jsonb not null,
  updated_at timestamptz not null default now(), updated_by uuid, published_at timestamptz, published_by uuid, version int not null default 1);
create table public.landing_versions (
  version int primary key, content jsonb not null, published_at timestamptz not null default now(), published_by uuid);
alter table public.landing_content enable row level security;
alter table public.landing_versions enable row level security;
revoke all on public.landing_content, public.landing_versions from anon, authenticated;

insert into public.landing_content (key, draft, published) select 'home', c, c from (select $j${
 "hero": {"title1": "THE LIVE EVENTS", "title2": "MARKETPLACE", "tagline": "Connect. Collaborate. Create.",
   "body": "One network connecting the companies, professionals, services, equipment, and opportunities that power live events.",
   "image": "", "image_alt": "", "join_label": "JOIN MAVS", "login_label": "LOGIN", "phone1_image": "", "phone2_image": "", "show_phones": true},
 "banner": {"show": false, "text": "", "link": "", "link_label": ""},
 "explore": {"show": true, "title": "Explore the Industry", "subtitle": "Everything you need for live-event production, all in one place.",
   "categories": [
    {"key": "crew", "title": "Crew & Professionals", "desc": "Freelance AV technicians, stagehands, production managers, engineers, technical specialists and labor providers.", "icon": "users", "image": "", "image_alt": "", "link": "/gigs", "show": true},
    {"key": "equipment", "title": "Equipment Rental", "desc": "Audio, video, lighting, LED walls, projection, cameras and production equipment.", "icon": "speaker", "image": "", "image_alt": "", "link": "/rentals", "show": true},
    {"key": "transport", "title": "Transportation & Logistics", "desc": "Production trucking, equipment transportation, freight, logistics coordination and delivery.", "icon": "truck", "image": "", "image_alt": "", "link": "", "show": true},
    {"key": "staging", "title": "Staging, Rigging & Structures", "desc": "Staging, truss, rigging, scenic and temporary event structures.", "icon": "rigging", "image": "", "image_alt": "", "link": "", "show": true},
    {"key": "event_services", "title": "Event Services & Production", "desc": "AV production companies, event planners, event management, technical production, hybrid and virtual events.", "icon": "sparkles", "image": "", "image_alt": "", "link": "/find-av", "show": true},
    {"key": "business", "title": "Business Services", "desc": "Insurance, payroll, accounting, financing, business consulting and industry software.", "icon": "briefcase", "image": "", "image_alt": "", "link": "", "show": true},
    {"key": "venues", "title": "Venues & Accommodations", "desc": "Hotels, convention centers, conference facilities, meeting spaces and event venues.", "icon": "building", "image": "", "image_alt": "", "link": "", "show": true},
    {"key": "repair", "title": "Repair & Maintenance", "desc": "AV equipment repair, maintenance, technical support and electronics servicing.", "icon": "wrench", "image": "", "image_alt": "", "link": "", "show": true}]},
 "ecosystem": {"show": true, "nodes": ["AV Companies", "Professionals", "Equipment Rental", "Business Services", "Event Services", "Transportation", "Production Services", "Venues"]},
 "join": {"show": true, "title1": "JOIN THE MAVS", "title2": "OPEN MARKETPLACE", "subtitle": "Built for the people and businesses behind live events.",
   "body": "Discover opportunities, connect with trusted partners, find resources, and grow your business or career across the live-event industry.",
   "benefits": ["Find trusted companies & professionals", "Discover jobs & project opportunities", "Hire crew & specialized services", "Rent & source production equipment", "Connect with industry partners", "Build your network & grow"],
   "cta_label": "JOIN MAVS"},
 "strip": {"show": true, "images": [
   {"image": "", "alt": "", "label": "Cameras"}, {"image": "", "alt": "", "label": "Stages"}, {"image": "", "alt": "", "label": "Conferences"},
   {"image": "", "alt": "", "label": "Transportation"}, {"image": "", "alt": "", "label": "Equipment"}, {"image": "", "alt": "", "label": "Crew"}]},
 "footer": {"about": "MyAVSpace is the live events marketplace from MAVS Ventures, connecting the companies, professionals and services behind every show.",
   "social": {"instagram": "", "linkedin": "", "facebook": "", "youtube": ""}, "copyright": "MAVS Ventures"}
}$j$::jsonb c) x;
insert into public.landing_versions (version, content, published_at) select 1, published, now() from public.landing_content;

-- Checks every link and picture in the content.
create or replace function public.landing_check(p jsonb) returns void language plpgsql immutable set search_path = '' as $$
declare v text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Bad content'; end if;
  if length(p::text) > 60000 then raise exception 'Too much content'; end if;
  if not (p ? 'hero' and p ? 'explore' and p ? 'join' and p ? 'strip' and p ? 'footer' and p ? 'ecosystem' and p ? 'banner') then raise exception 'Missing a section'; end if;
  for v in select x #>> '{}' from jsonb_path_query(p, 'lax $.**.link') x union all select x #>> '{}' from jsonb_path_query(p, 'lax $.footer.social.*') x loop
    if coalesce(v, '') <> '' and not (v ~ '^/[A-Za-z0-9/_#?=&.-]*$' and v !~ '^//') and v !~* '^https://[^\s"<>]+$' then
      raise exception 'Links must be a page on this site (starting with /) or start with https:// (%)', left(v, 60); end if;
  end loop;
  for v in select x #>> '{}' from jsonb_path_query(p, 'lax $.**.image') x union all select x #>> '{}' from jsonb_path_query(p, 'lax $.hero.phone1_image') x
           union all select x #>> '{}' from jsonb_path_query(p, 'lax $.hero.phone2_image') x loop
    if coalesce(v, '') <> '' and v !~* '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/site-images/[A-Za-z0-9/_.-]+$' and v !~ '^/brand/[A-Za-z0-9_.-]+$' then
      raise exception 'Upload pictures here (they must come from the site''s own image library)'; end if;
  end loop;
  if jsonb_array_length(coalesce(p #> '{explore,categories}', '[]')) > 12 then raise exception 'Up to 12 categories'; end if;
  if jsonb_array_length(coalesce(p #> '{join,benefits}', '[]')) > 10 then raise exception 'Up to 10 benefits'; end if;
  if jsonb_array_length(coalesce(p #> '{strip,images}', '[]')) > 8 then raise exception 'Up to 8 strip pictures'; end if;
end $$;

-- Public: the published page, which /p pages exist (for footer links), and contact details.
create or replace function public.landing_public() returns jsonb language sql stable security definer set search_path = '' as $$
  select l.published || jsonb_build_object('pages', coalesce((select jsonb_agg(i.slug) from public.content_items i
      where i.kind = 'page' and i.status in ('published','in_review') and i.published_version is not null
        and (i.publish_at is null or i.publish_at <= now()) and (i.unpublish_at is null or i.unpublish_at > now())), '[]'),
    'contact', public.platform_public())
  from public.landing_content l where l.key = 'home' $$;

create or replace function public.admin_landing() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('content');
  return (select jsonb_build_object('draft', l.draft, 'published', l.published, 'version', l.version, 'updated_at', l.updated_at,
      'updated_by', (select email from auth.users where id = l.updated_by), 'published_at', l.published_at,
      'published_by', (select email from auth.users where id = l.published_by), 'unpublished_changes', l.draft is distinct from l.published,
      'versions', coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'at', v.published_at, 'by', (select email from auth.users where id = v.published_by)) order by v.version desc)
        from (select * from public.landing_versions order by version desc limit 20) v), '[]'),
      'pages', coalesce((select jsonb_agg(i.slug) from public.content_items i where i.kind = 'page' and i.published_version is not null), '[]'))
    from public.landing_content l where l.key = 'home');
end $$;

create or replace function public.admin_landing_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('content');
  perform public.landing_check(p);
  update public.landing_content set draft = p, updated_at = now(), updated_by = auth.uid() where key = 'home';
end $$;

create or replace function public.admin_landing_publish() returns int language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  perform public.admin_require_fresh('content');
  perform set_config('mavs.reason', 'Landing page published', true);
  update public.landing_content set published = draft, version = version + 1, published_at = now(), published_by = auth.uid() where key = 'home' returning version into v;
  insert into public.landing_versions (version, content, published_by) select v, published, auth.uid() from public.landing_content where key = 'home';
  return v;
end $$;

create or replace function public.admin_landing_restore(p_version int) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('content');
  update public.landing_content set draft = (select content from public.landing_versions where version = p_version), updated_at = now(), updated_by = auth.uid()
  where key = 'home' and exists (select 1 from public.landing_versions where version = p_version);
  if not found then raise exception 'Version not found'; end if;
end $$;

create trigger audit_admin_change after insert or update or delete on public.landing_content for each row execute function public.audit_admin_change();
revoke execute on function public.landing_check(jsonb) from public, anon, authenticated;
grant execute on function public.landing_public() to anon, authenticated;
revoke execute on function public.admin_landing(), public.admin_landing_save(jsonb), public.admin_landing_publish(), public.admin_landing_restore(int) from public, anon;
grant execute on function public.admin_landing(), public.admin_landing_save(jsonb), public.admin_landing_publish(), public.admin_landing_restore(int) to authenticated;
