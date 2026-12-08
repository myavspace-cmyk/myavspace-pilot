-- Rollback for 20261208160000_platform_settings (Supabase SQL editor, project owner). Restores submit_signup.
begin;
do $$ declare r record; begin for r in select def from public.rollback_platform_p10 loop execute r.def; end loop; end $$;
drop function if exists public.platform_public(), public.admin_platform(), public.admin_platform_save(jsonb), public.admin_integrations();
-- The new pilot_settings rows are left (unused without these functions).
drop table public.rollback_platform_p10;
commit;
