-- Login page look, edited with the landing page in MAVS Admin > Content Management > Landing page (same draft / preview / publish).
-- Adds a "login" section to the landing content and teaches landing_check to validate it.

update public.landing_content set
  draft = draft || jsonb_build_object('login', $j${"image": "/brand/hero-live-events.webp", "darkness": 75, "logo": "", "heading": "Welcome Back",
    "subtitle": "Log in to your MyAVSpace account.", "slogan": "Connect. Collaborate. Create.", "providers": {"google": false, "apple": false, "azure": false}}$j$::jsonb),
  published = published || jsonb_build_object('login', $j${"image": "/brand/hero-live-events.webp", "darkness": 75, "logo": "", "heading": "Welcome Back",
    "subtitle": "Log in to your MyAVSpace account.", "slogan": "Connect. Collaborate. Create.", "providers": {"google": false, "apple": false, "azure": false}}$j$::jsonb)
where key = 'home' and not (published ? 'login');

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
           union all select x #>> '{}' from jsonb_path_query(p, 'lax $.hero.phone2_image') x union all select x #>> '{}' from jsonb_path_query(p, 'lax $.login.logo') x loop
    if coalesce(v, '') <> '' and v !~* '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/site-images/[A-Za-z0-9/_.-]+$' and v !~ '^/brand/[A-Za-z0-9_.-]+$' then
      raise exception 'Upload pictures here (they must come from the site''s own image library)'; end if;
  end loop;
  if jsonb_array_length(coalesce(p #> '{explore,categories}', '[]')) > 12 then raise exception 'Up to 12 categories'; end if;
  if jsonb_array_length(coalesce(p #> '{join,benefits}', '[]')) > 10 then raise exception 'Up to 10 benefits'; end if;
  if jsonb_array_length(coalesce(p #> '{strip,images}', '[]')) > 8 then raise exception 'Up to 8 strip pictures'; end if;
  if p ? 'login' then
    if jsonb_typeof(p -> 'login') <> 'object' then raise exception 'Bad login settings'; end if;
    if jsonb_typeof(p #> '{login,darkness}') is distinct from 'number' or (p #>> '{login,darkness}')::numeric not between 40 and 90 then
      raise exception 'Login background darkness must be 40 to 90 percent'; end if;
    if length(coalesce(p #>> '{login,heading}', '')) not between 2 and 60 then raise exception 'Login heading: 2 to 60 characters'; end if;
    if length(coalesce(p #>> '{login,subtitle}', '')) > 120 or length(coalesce(p #>> '{login,slogan}', '')) > 80 then raise exception 'Login subtitle or slogan is too long'; end if;
    if exists (select 1 from jsonb_each(coalesce(p #> '{login,providers}', '{}')) e where e.key not in ('google','apple','azure') or jsonb_typeof(e.value) <> 'boolean') then
      raise exception 'Unknown sign-in provider'; end if;
  end if;
end $$;
revoke execute on function public.landing_check(jsonb) from public, anon, authenticated;

insert into public.landing_versions (version, content, published_at)
select version, published, now() from public.landing_content where key = 'home' on conflict (version) do update set content = excluded.content;
