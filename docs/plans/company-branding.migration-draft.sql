-- Company branding (owner request 2026-12-15). EXECUTABLE DRAFT, NOT APPLIED; needs separate database approval.
-- One branding row per company: brand color, slogan, logo in a PRIVATE bucket. Members of that company read it;
-- only that company's admins change it. Nothing is readable across companies; logos are served as short-lived signed
-- URLs. Apply with: psql -v ON_ERROR_STOP=1 -f <this file> (one transaction; fails before any change if present).
begin;
do $pre$ begin
  if to_regclass('public.org_branding') is not null then raise exception 'PREFLIGHT: already applied'; end if;
  if exists (select 1 from storage.buckets where id = 'org-logos') then raise exception 'PREFLIGHT: bucket org-logos exists'; end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'org_logos_%')
    then raise exception 'PREFLIGHT: org_logos_* storage policies exist'; end if;
  if to_regprocedure('public.is_member(uuid)') is null or to_regprocedure('public.is_org_admin(uuid)') is null
     or to_regprocedure('public.safe_uuid(text)') is null or to_regprocedure('storage.foldername(text)') is null
    then raise exception 'PREFLIGHT: is_member / is_org_admin / safe_uuid / storage.foldername missing'; end if;
  if (select prosecdef from pg_proc where oid = 'public.is_member(uuid)'::regprocedure) is not true
     or (select prosecdef from pg_proc where oid = 'public.is_org_admin(uuid)'::regprocedure) is not true
    then raise exception 'PREFLIGHT: is_member / is_org_admin are expected to be security definer'; end if;
end $pre$;

create table public.org_branding (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  primary_color text check (primary_color is null or primary_color ~ '^#[0-9a-f]{6}$'),
  slogan text check (slogan is null or (length(slogan) between 1 and 80 and slogan !~ '[<>\r\n]')),
  logo_path text check (logo_path is null or logo_path ~ '^[0-9a-f-]{36}/logo-[0-9]{10,13}\.(png|jpg|webp)$'),
  updated_by uuid not null default auth.uid(),
  updated_at timestamptz not null default now(),
  check (logo_path is null or split_part(logo_path, '/', 1) = org_id::text));
alter table public.org_branding enable row level security;
revoke all on public.org_branding from anon, authenticated;
grant select (org_id, primary_color, slogan, logo_path) on public.org_branding to authenticated;
create policy org_branding_select on public.org_branding for select to authenticated using (public.is_member(org_id));

-- Admin-only, validated. Colors lowercase #rrggbb; slogan trimmed; logo path must be inside the company's folder.
create or replace function public.set_org_branding(p_org uuid, p_color text, p_slogan text, p_logo_path text, p_clear_logo boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_color text := lower(nullif(trim(coalesce(p_color, '')), '')); v_slogan text := nullif(regexp_replace(trim(coalesce(p_slogan, '')), '\s+', ' ', 'g'), '');
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change its branding'; end if;
  if not exists (select 1 from public.orgs where id = p_org and kind in ('production', 'labor', 'planner')) then raise exception 'Not a company'; end if;
  if v_color is not null and v_color !~ '^#[0-9a-f]{6}$' then raise exception 'Pick a color like #1f6feb'; end if;
  if v_slogan is not null and (length(v_slogan) > 80 or v_slogan ~ '[<>]') then raise exception 'Slogan: up to 80 characters, no < or >'; end if;
  if p_logo_path is not null and (p_logo_path !~ '^[0-9a-f-]{36}/logo-[0-9]{10,13}\.(png|jpg|webp)$' or split_part(p_logo_path, '/', 1) <> p_org::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'org-logos' and o.name = p_logo_path)) then
    raise exception 'Upload the logo again'; end if;
  insert into public.org_branding (org_id, primary_color, slogan, logo_path)
    values (p_org, v_color, v_slogan, case when p_clear_logo then null else p_logo_path end)
  on conflict (org_id) do update set primary_color = excluded.primary_color, slogan = excluded.slogan,
    logo_path = case when p_clear_logo then null else coalesce(excluded.logo_path, public.org_branding.logo_path) end,
    updated_by = auth.uid(), updated_at = now();
end $$;
revoke execute on function public.set_org_branding(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.set_org_branding(uuid, text, text, text, boolean) to authenticated;

-- Private logo bucket: 512 KB, PNG/JPEG/WebP (no SVG: no script in images). Folder = company id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('org-logos', 'org-logos', false, 524288, array['image/png', 'image/jpeg', 'image/webp']);
create policy org_logos_read on storage.objects for select to authenticated
  using (bucket_id = 'org-logos' and public.is_member(public.safe_uuid((storage.foldername(name))[1])));
create policy org_logos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'org-logos' and public.is_org_admin(public.safe_uuid((storage.foldername(name))[1]))
              and name ~ '^[0-9a-f-]{36}/logo-[0-9]{10,13}\.(png|jpg|webp)$');
-- Admins may delete their company's logos that are no longer in use (replaced or removed). The logo in use can't be
-- deleted, so a company's header never points at a missing file. No update policy: uploads never overwrite.
create policy org_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'org-logos' and public.is_org_admin(public.safe_uuid((storage.foldername(name))[1]))
         and not exists (select 1 from public.org_branding b where b.logo_path = storage.objects.name));
commit;
-- Recovery: turn the company_branding switch off first (everyone is back on MyAVSpace branding at once, no database
-- change). Forward-fix any defect. company-branding.rollback-draft.sql removes it entirely if ever needed.
