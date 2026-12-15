-- release/preflight-readonly.sql: the D2, D3 and D4 preflights run READ-ONLY against production, then rolled back.
-- Each block raises on any mismatch; success prints nothing. Release day: run again just before each step.
-- D3's strict-order check (migration 0 applied as reviewed) is left out here because 0 isn't applied yet; the real
-- 0b file still enforces it.
begin;
set transaction read only;
do $pre$
declare
  v_bad text;
begin
  select string_agg(x.sig, ', ') into v_bad from (values
    ('action_items()', '1163f9f4ae122726888d014dd785e4b9'),
    ('add_change_position(uuid,text,date,time without time zone,numeric,integer)', 'faf1ffe95dc7dc1db3c5ae1dfd744d28'),
    ('event_money(uuid)', 'd106fbae6279f35703adef1fae461dec'),
    ('notify_org(uuid,uuid,text,text,text)', 'c786ab34813745a4ebf86e651de82bce'),
    ('propose_change(uuid,jsonb,numeric,text,text,text)', 'ab01dfa439d2cc18018666ca41c5c016'),
    ('respond_quote_request(uuid,numeric,text,boolean,text)', '0df2e559e9bdb9bd85b5fde81ae3e999'),
    ('save_invoice(uuid,uuid,text,jsonb,numeric,date,text,boolean)', '4885441d744425360e3764dd68511594'),
    ('save_quote(uuid,uuid,text,jsonb,numeric,date,text,boolean)', 'bdea0af8264e82169bde5699fd0cc8a4'),
    ('set_invoice_status(uuid,text,text)', '4a815b17d845b53763763b4d5150caf8')) x(sig, h)
  where to_regprocedure('public.' || x.sig) is null
     or md5(pg_get_functiondef(to_regprocedure('public.' || x.sig))) <> x.h;
  if v_bad is not null then raise exception 'PREFLIGHT: functions changed since this draft: %', v_bad; end if;

  select string_agg(x.n, ', ') into v_bad from (values
    ('activity_select', '9e76810a408a37560fd0f358dee77b98'), ('change_revisions_select', '56d28e9fc106992527bbea98e712ffee'),
    ('invoices_select', 'e6b51f6cf8631d6bce64db46c401071e'), ('quote_requests_select', '3ebab13aab1edc8a2700d5d808a20c78'),
    ('quote_revisions_select', '56d28e9fc106992527bbea98e712ffee'), ('quotes_select', 'e6b51f6cf8631d6bce64db46c401071e')) x(n, h)
  where not exists (select 1 from pg_policy p where p.polname = x.n
     and md5(coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) = x.h);
  if v_bad is not null then raise exception 'PREFLIGHT: policies changed since this draft: %', v_bad; end if;

  if to_regclass('public.finance_access_grants') is not null or to_regclass('public.finance_access_log') is not null
     or to_regprocedure('public.sees_client_finance(uuid)') is not null then
    raise exception 'PREFLIGHT: already applied (finance_access_* or sees_client_finance exists)';
  end if;
end $pre$;
do $pre$
declare v_bad text;
begin
  select string_agg(x.sig, ', ') into v_bad from (values
    ('labor_crew(uuid)', '7ab270b7d1338f0af6380c64ffd2a9d4'),
    ('crew_invoice_senders(uuid)', '7064d1c453671bec55772b115feb66c8'),
    ('handles_crew(uuid)', '233020203ef1f204104fda2be20cc6af'),
    ('is_labor_coordinator(uuid)', 'd7e0dd832f2c8a63630c970c0f0e690a'),
    ('set_member_department(uuid,uuid,text)', 'a15eab5cf33f55df819f70a19629c5da'),
    ('set_crew_invoice(uuid,text,text)', '7619ffb7f4f97ed759a2fe2f14c43130'),
    ('create_crew_invoice(uuid[],text)', '9dfcaa1e5dc3e80e59c0a22c3e5f0c68')) x(sig, h)
  where to_regprocedure('public.' || x.sig) is null or md5(pg_get_functiondef(to_regprocedure('public.' || x.sig))) <> x.h;
  if v_bad is not null then raise exception 'PREFLIGHT: functions changed since this draft: %', v_bad; end if;
  select string_agg(x.n, ', ') into v_bad from (values
    ('roster_select', '7aab59d61598131e0f270918322b30d8'), ('offer_pay_select', '8445ab187ba1b4672c959a054b72a829'),
    ('crew_invoices_select', 'e4724c5039b2bd131e622dc8ff4dfda2'), ('labor_bill_rates_select', 'b5ddacad4dbc64251860d8a7fb9b8a18')) x(n, h)
  where not exists (select 1 from pg_policy p where p.polname = x.n
     and md5(coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) = x.h);
  if v_bad is not null then raise exception 'PREFLIGHT: policies changed since this draft: %', v_bad; end if;
  if (select string_agg(column_name::text, ',' order by column_name) from information_schema.column_privileges
      where table_schema = 'public' and table_name = 'labor_roster' and grantee = 'authenticated' and privilege_type = 'SELECT')
     is distinct from 'added_at,default_rate,labor_org,rate_unit,staff,user_id' then
    raise exception 'PREFLIGHT: labor_roster column grants changed since this draft';
  end if;
  if to_regclass('public.payroll_access_grants') is not null then raise exception 'PREFLIGHT: already applied'; end if;
  if exists (select 1 from pg_trigger where tgrelid = 'public.memberships'::regclass and not tgisinternal
             and tgname <> 'account_approval_on_membership') then
    raise exception 'PREFLIGHT: memberships triggers changed since this draft';
  end if;
end $pre$;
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
select 'ALL PREFLIGHTS PASSED (read-only)' as result;
rollback;
