-- Professional Positions & Skills: people manage their own positions (level + years each, one preferred),
-- skills and certifications. Removal is soft (removed_at), so history stays and nothing is erased.
alter table public.user_positions add column if not exists removed_at timestamptz;
alter table public.user_skills add column if not exists removed_at timestamptz;

create or replace function public.user_positions_check() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_user uuid := coalesce(new.user_id, old.user_id); n int; p int;
begin
  select count(*), count(*) filter (where is_preferred) into n, p from public.user_positions where user_id = v_user and removed_at is null;
  if n > 0 and p <> 1 then raise exception 'Choose one preferred position from your selected positions'; end if;
  if exists (select 1 from public.user_positions where user_id = v_user and removed_at is not null and is_preferred) then
    raise exception 'A removed position cannot be preferred'; end if;
  return null;
end $$;

-- p_rows: [{position_id, level, years}]; p_preferred must be one of them (required when any are selected).
create or replace function public.save_my_positions(p_rows jsonb, p_preferred uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_pid uuid; v_ids uuid[] := '{}'; v_level text; v_years numeric; n int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' then raise exception 'Bad position list'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_pid := (r->>'position_id')::uuid;
    if v_pid = any(v_ids) then continue; end if;
    if not exists (select 1 from public.av_positions where id = v_pid) then raise exception 'Unknown position'; end if;
    -- Inactive positions can be kept by people who already have them, but not newly chosen.
    if not exists (select 1 from public.av_positions where id = v_pid and active)
       and not exists (select 1 from public.user_positions where user_id = auth.uid() and position_id = v_pid and removed_at is null) then
      raise exception 'That position is no longer offered'; end if;
    v_level := nullif(r->>'level', '');
    if v_level is not null and v_level not in ('entry','intermediate','advanced','expert') then raise exception 'Pick an experience level'; end if;
    v_years := nullif(r->>'years', '')::numeric;
    if v_years is not null and (v_years < 0 or v_years > 60) then raise exception 'Years of experience must be between 0 and 60'; end if;
    v_ids := v_ids || v_pid;
    insert into public.user_positions (user_id, position_id, level, years, is_preferred, removed_at)
    values (auth.uid(), v_pid, v_level, v_years, false, null)
    on conflict (user_id, position_id) do update set level = excluded.level, years = excluded.years, is_preferred = false, removed_at = null;
  end loop;
  if array_length(v_ids, 1) > 0 and (p_preferred is null or not p_preferred = any(v_ids)) then
    raise exception 'Choose your preferred position from your selected positions'; end if;
  update public.user_positions set removed_at = now(), is_preferred = false
    where user_id = auth.uid() and removed_at is null and not position_id = any(v_ids);
  update public.user_positions set is_preferred = (position_id = p_preferred) where user_id = auth.uid() and removed_at is null;
  select count(*) into n from public.user_positions where user_id = auth.uid() and removed_at is null;
  return n;
end $$;

create or replace function public.save_my_skills(p_skills uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from unnest(coalesce(p_skills, '{}')) x where not exists (select 1 from public.av_skills s where s.id = x and (s.active or exists (
      select 1 from public.user_skills u where u.user_id = auth.uid() and u.skill_id = x and u.removed_at is null)))) then
    raise exception 'That skill is not offered'; end if;
  insert into public.user_skills (user_id, skill_id) select auth.uid(), x from unnest(coalesce(p_skills, '{}')) x
    on conflict (user_id, skill_id) do update set removed_at = null;
  update public.user_skills set removed_at = now() where user_id = auth.uid() and removed_at is null and not skill_id = any(coalesce(p_skills, '{}'));
  select count(*) into n from public.user_skills where user_id = auth.uid() and removed_at is null;
  return n;
end $$;

-- Certifications are always self-reported when entered; only reviewers can verify.
create or replace function public.add_my_certification(p_cert uuid, p_name text, p_issuer text, p_issued date, p_expires date, p_doc text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := nullif(trim(p_name), '');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_cert is not null then select coalesce(v_name, name) into v_name from public.av_certifications where id = p_cert and active; end if;
  if v_name is null then raise exception 'Name the certification'; end if;
  if p_issued is not null and p_expires is not null and p_expires < p_issued then raise exception 'Expiration must be after the issue date'; end if;
  if p_doc is not null and p_doc <> '' and split_part(p_doc, '/', 1) <> auth.uid()::text then raise exception 'Upload the document from your own profile'; end if;
  insert into public.user_certifications (user_id, certification_id, name, issuer, issued_on, expires_on, document_path)
  values (auth.uid(), p_cert, left(v_name, 120), nullif(left(trim(coalesce(p_issuer, '')), 120), ''), p_issued, p_expires, nullif(p_doc, ''))
  returning id into v_id;
  return v_id;
end $$;
create or replace function public.remove_my_certification(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.user_certifications set removed_at = now() where id = p_id and user_id = auth.uid() and removed_at is null;
  if not found then raise exception 'Certification not found'; end if;
end $$;
create or replace function public.review_certification(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.user_certifications;
begin
  select * into c from public.user_certifications where id = p_id and removed_at is null;
  if c.id is null then raise exception 'Certification not found'; end if;
  if c.user_id = auth.uid() then raise exception 'You can''t verify your own certification'; end if;
  if not public.can_review_person(c.user_id) then raise exception 'Only the technician''s company or labor provider admins, or MyAVSpace admins, can verify certifications'; end if;
  if p_status not in ('verified','rejected','self_reported') then raise exception 'Unknown status'; end if;
  update public.user_certifications set status = p_status, verified_by = case when p_status = 'self_reported' then null else auth.uid() end,
    verified_at = case when p_status = 'self_reported' then null else now() end where id = p_id;
end $$;

-- Does this person hold a verified, unexpired certification for each mandatory requirement of a position?
create or replace function public.meets_position_requirements(p_user uuid, p_position uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.av_position_certifications pc where pc.position_id = p_position and pc.required)
    or exists (select 1 from public.av_position_certifications pc join public.user_certifications uc on uc.certification_id = pc.certification_id
               where pc.position_id = p_position and pc.required and uc.user_id = p_user and uc.removed_at is null and uc.status = 'verified'
                 and (uc.expires_on is null or uc.expires_on >= public.pilot_today()));
$$;

-- Private bucket for certification documents: owner and reviewers only.
insert into storage.buckets (id, name, public, file_size_limit) values ('cert-docs', 'cert-docs', false, 5242880) on conflict (id) do nothing;
create policy cert_docs_insert on storage.objects for insert to authenticated with check (bucket_id = 'cert-docs' and split_part(name, '/', 1) = auth.uid()::text);
create policy cert_docs_read on storage.objects for select to authenticated using (bucket_id = 'cert-docs' and (split_part(name, '/', 1) = auth.uid()::text or public.can_review_person(split_part(name, '/', 1)::uuid)));

revoke execute on function public.save_my_positions(jsonb, uuid), public.save_my_skills(uuid[]), public.add_my_certification(uuid, text, text, date, date, text),
  public.remove_my_certification(uuid), public.review_certification(uuid, text), public.admin_import_positions(jsonb) from public, anon;
grant execute on function public.save_my_positions(jsonb, uuid), public.save_my_skills(uuid[]), public.add_my_certification(uuid, text, text, date, date, text),
  public.remove_my_certification(uuid), public.review_certification(uuid, text), public.meets_position_requirements(uuid, uuid), public.admin_import_positions(jsonb) to authenticated;
