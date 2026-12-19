-- reports_export_log: exactly the statement production recorded for this migration (supabase_migrations.schema_migrations),
-- restored by the history reconciliation (#51). Its definition is also in the reports migration; re-applying it is harmless.
create or replace function public.admin_log_export(p_what text, p_count int, p_filters jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['accounts','billing','support','analytics']);
  perform public.admin_audit_write('export.' || left(p_what, 40), 'export', null, null, jsonb_build_object('rows', p_count, 'filters', p_filters), null);
end $$;
