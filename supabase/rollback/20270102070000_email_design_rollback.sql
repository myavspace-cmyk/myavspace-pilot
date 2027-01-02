-- Manual rollback after reverting the worker and app. Export saved designs first.
drop function if exists public.email_design_worker();
drop function if exists public.admin_email_design_preview();
drop function if exists public.admin_email_design_save(text,bigint,jsonb);
drop function if exists public.admin_email_design_get();
drop table if exists public.email_design_settings;
