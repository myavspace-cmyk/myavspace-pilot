-- Company branding: ROLLBACK DRAFT, NOT APPLIED; needs separate database approval. Not a routine step: the first
-- response to any problem is turning the company_branding switch off (no database change). Use this only to remove
-- the feature's database objects entirely. One transaction; refuses unless the migration is present.
-- Logo FILES are not deleted here (Supabase blocks direct SQL deletes on storage.objects). With the policies gone no
-- member can read, list or upload them; an operator can empty the bucket from the dashboard or Storage API afterwards
-- and then delete the bucket.
begin;
do $pre$ begin
  if to_regclass('public.org_branding') is null then raise exception 'PREFLIGHT: company branding is not applied'; end if;
end $pre$;
drop policy if exists org_logos_read on storage.objects;
drop policy if exists org_logos_write on storage.objects;
drop policy if exists org_logos_delete on storage.objects;
drop function public.set_org_branding(uuid, text, text, text, boolean);
drop table public.org_branding;          -- the app treats a missing table as "no branding" (company name, MyAVSpace colours)
commit;
