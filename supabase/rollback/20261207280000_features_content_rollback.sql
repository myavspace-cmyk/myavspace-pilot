-- Rollback for 20261207280000_features_content (Supabase SQL editor, project owner).
begin;
do $$ declare r record; begin
  for r in select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and t.tgname = 'feature_guard' loop
    execute format('drop trigger feature_guard on public.%I', r.relname);
  end loop;
end $$;
drop trigger if exists audit_admin_change on public.feature_flags;
drop trigger if exists audit_admin_change on public.content_items;
do $$ declare r record; begin for r in select def from public.rollback_platform_p6 loop execute r.def; end loop; end $$;
drop function if exists public.feature_gate(text), public.my_features_off(), public.feature_info(text), public.maintenance_info(), public.feature_guard(),
  public.admin_features(), public.admin_feature_save(text,jsonb), public.admin_feature_emergency(text,boolean,text), public.admin_maintenance(boolean,text,text),
  public.content_live(text[]), public.admin_content(), public.admin_content_get(uuid), public.admin_content_save(uuid,text,text,text,text,text,text,text[],integer,timestamptz,timestamptz),
  public.admin_content_publish(uuid), public.admin_content_review(uuid,boolean,text), public.admin_content_status(uuid,text), public.admin_content_restore(uuid,integer),
  public.content_is_legal(text), public.feature_enabled(text,uuid);
alter table public.feature_flags rename to feature_flags_archive;
alter table public.content_items rename to content_items_archive;
alter table public.content_versions rename to content_versions_archive;
delete from public.pilot_settings where key in ('maintenance_mode','maintenance_message','maintenance_until');
drop table public.rollback_platform_p6;
commit;
