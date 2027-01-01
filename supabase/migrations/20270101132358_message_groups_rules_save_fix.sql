-- Fixes "UPDATE requires a WHERE clause" when a Super Admin saves the group rules: the API's database role refuses an
-- update without one. Same function as 20270101130001_message_groups.sql with "where id" added (the table has one row).
create or replace function public.admin_group_rules_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare old public.msg_group_rules; nw public.msg_group_rules; k text; rs text[];
begin
  perform public.msg_super(true);
  select * into old from public.msg_group_rules for update;
  for k in select jsonb_object_keys(p) loop
    if k not in ('open','max_groups','max_members','max_subadmins','max_message','per_minute','photos','always_approve','reasons','fee_pct','processing_paid_by','ad_share_pct') then raise exception 'Unknown setting %', k; end if;
  end loop;
  nw := jsonb_populate_record(old, p);
  select coalesce(array_agg(x order by o), '{}') into rs from (select trim(x) x, min(o) o from unnest(nw.reasons) with ordinality u(x, o) where trim(x) <> '' group by trim(x)) q;
  if not 'Other' = any (rs) then rs := rs || 'Other'::text; end if;
  if cardinality(rs) > 20 or exists (select 1 from unnest(rs) x where length(x) > 60) then raise exception 'Reasons: up to 20, 60 characters each'; end if;
  nw.reasons := rs; nw.updated_at := now();
  update public.msg_group_rules set open = nw.open, max_groups = nw.max_groups, max_members = nw.max_members, max_subadmins = nw.max_subadmins, max_message = nw.max_message, per_minute = nw.per_minute,
    photos = nw.photos, always_approve = nw.always_approve, reasons = nw.reasons, fee_pct = nw.fee_pct, processing_paid_by = nw.processing_paid_by, ad_share_pct = nw.ad_share_pct, updated_at = nw.updated_at
    where id;
  insert into public.admin_audit (admin_id, action, target_type, target_id, before, after, reason) values (auth.uid(), 'msg_group_rules.update', 'msg_group_rules', 'rules', to_jsonb(old), to_jsonb(nw), 'Group rules');
end $$;
