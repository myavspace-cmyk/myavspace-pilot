-- Crew compensation and private roster privacy (migration 0b). EXECUTABLE DRAFT, not applied anywhere real.
-- Owner approval #12 7723731707, items 1 and 2:
--   * crew pay: admins, labor coordinators and SEPARATELY AUTHORIZED payroll personnel only; technicians see their own pay;
--   * private roster notes: admins and labor coordinators only, a permission separate from payroll.
-- ONE RULE FOR BOTH COMPANY KINDS (owner, #12: consistent compensation privacy across production and labor companies):
-- crew pay and private notes follow is_labor_coordinator() = company admin or a member of its labor department, in
-- production AND labor companies, plus (pay only) a payroll grant. Labor companies gain the labor department setting:
-- Only an admin may designate a coordinator. Null and omitted departments remain unassigned.
-- Crew booking permissions are unchanged.
-- Ships in the same release window as migration 0 (#62), strictly after it (the preflight refuses otherwise). Apply with
--   psql -v ON_ERROR_STOP=1 -f <this file>     (one transaction; the preflight aborts it before any change)
-- Recovery is forward-fix only: restoring the old reads would re-open the disclosure.
begin;
set local search_path = pg_catalog, public, extensions;
lock table public.memberships in share row exclusive mode;

-- 0. PREFLIGHT. Hashes read from production 2026-12-15 (read-only); identical to the local full schema.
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
  if exists (select from public.memberships m join public.orgs o on o.id = m.org_id
             where o.kind = 'labor' and m.role <> 'admin' and m.department is not null) then
    raise exception 'PREFLIGHT: review existing labor designations before proceeding';
  end if;

  -- #49 1ba62b1 + D1 ccb4e80 + corrected D2. Two isolated PG17.12 builds.
  -- SHA-256 of key|md5 rows in C order, LF terminated. Never learn from the target.
  -- PG17.12 (731 keys) d8ea7dea84f69f0e047d4ba47f1002ab23f573622a25364196253aea0a20155b
  -- PG16.16 (695 keys) 80e7f37a964cbb0911bb4e8c585657b4995aa3a033a20d20488aada86a0db029
  if current_setting('server_version_num')::int not in (160016, 170012) then
    raise exception 'PREFLIGHT: unreviewed PostgreSQL version';
  end if;
  with names(sig) as (values ('action_items()'),('add_change_position(uuid,text,date,time without time zone,numeric,integer)'),
    ('event_money(uuid)'),('notify_org(uuid,uuid,text,text,text)'),('propose_change(uuid,jsonb,numeric,text,text,text)'),
    ('respond_quote_request(uuid,numeric,text,boolean,text)'),('save_invoice(uuid,uuid,text,jsonb,numeric,date,text,boolean)'),
    ('save_quote(uuid,uuid,text,jsonb,numeric,date,text,boolean)'),('set_invoice_status(uuid,text,text)'),
    ('sees_client_finance(uuid)'),('writes_client_finance(uuid)'),('set_finance_access(uuid,uuid,boolean,text)'),('is_inhouse_tech_user(uuid,uuid)'),
    ('is_member(uuid)'),('is_org_admin(uuid)'),('is_inhouse_tech(uuid)'),('event_role(uuid)'),('is_labor_coordinator(uuid)'),
    ('brief_is_mine(uuid)'),('can_view_event(uuid)'),('is_pilot_admin()'),('handles_crew(uuid)'),('is_warehouse(uuid)'),
    ('account_approval_on_membership()'),('end_finance_access()')),
  fn(sig) as (
    select p.oid::regprocedure::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (select split_part(sig,'(',1) from names)
  ),
  roles(r) as (values ('public'),('anon'),('authenticated'),('service_role')),
  tbl(t) as (values ('public.finance_access_grants'),('public.finance_access_log'),('public.memberships'),('public.quotes'),('public.invoices'),
    ('public.quote_revisions'),('public.change_revisions'),('public.quote_requests'),('public.activity')),
  privs(p) as (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')),
  rows(k, v) as (
    select 'fn:'||sig, coalesce((select md5(pg_get_functiondef(p.oid))||'|secdef='||p.prosecdef||'|cfg='||coalesce(array_to_string(p.proconfig,','),'')
       ||'|owner='||pg_get_userbyid(p.proowner)||'|lang='||l.lanname||'|vol='||p.provolatile::text
       ||'|exec='||(select string_agg(r||':'||has_function_privilege(r, p.oid, 'EXECUTE'), ',' order by r) from roles)
       from pg_proc p join pg_language l on l.oid=p.prolang where p.oid = to_regprocedure('public.'||sig)), 'MISSING') from fn
    union all select 'tbl:'||t, coalesce((select 'rls='||c.relrowsecurity||'|force='||c.relforcerowsecurity||'|owner='||pg_get_userbyid(c.relowner)||'|kind='||c.relkind::text
       from pg_class c where c.oid = to_regclass(t)), 'MISSING') from tbl
    union all select 'col:'||t||'.'||a.attname, format_type(a.atttypid,a.atttypmod)||'|nn='||a.attnotnull||'|id='||a.attidentity::text||'|def='||coalesce(pg_get_expr(d.adbin,d.adrelid),'')
       from tbl join pg_attribute a on a.attrelid=to_regclass(t) and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
    union all select 'con:'||t||'.'||c.conname, pg_get_constraintdef(c.oid)||'|valid='||c.convalidated||'|def='||c.condeferrable from tbl join pg_constraint c on c.conrelid=to_regclass(t)
    union all select 'idx:'||t||'.'||i.indexrelid::regclass::text, pg_get_indexdef(i.indexrelid)||'|'||i.indisvalid||'|'||i.indisready from tbl join pg_index i on i.indrelid=to_regclass(t)
    union all select 'trg:'||t||'.'||g.tgname, pg_get_triggerdef(g.oid)||'|enabled='||g.tgenabled::text||'|fn='||g.tgfoid::regprocedure::text from tbl join pg_trigger g on g.tgrelid=to_regclass(t) and not g.tgisinternal
    -- FK trigger names contain database-specific OIDs. Use constraint and operation instead.
    union all select 'fk-trigger:'||t||'.'||c.conname||':'||g.tgfoid::regprocedure::text,
      g.tgenabled::text||'|'||g.tgtype||'|'||g.tgrelid::regclass::text
      from tbl join pg_constraint c on c.conrelid=to_regclass(t) and c.contype='f'
      join pg_trigger g on g.tgconstraint=c.oid and g.tgisinternal
    union all select 'pol:'||t||'.'||p.polname, p.polcmd::text||'|perm='||p.polpermissive||'|roles='||(select string_agg(coalesce(pg_get_userbyid(x),'public'),',' order by coalesce(pg_get_userbyid(x),'public')) from unnest(p.polroles) x)
       ||'|using='||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||'|check='||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'') from tbl join pg_policy p on p.polrelid=to_regclass(t)
    union all select 'tpriv:'||t||':'||r, (select string_agg(p||'='||has_table_privilege(r, to_regclass(t), p), ',' order by p) from privs) from tbl, roles where to_regclass(t) is not null
    -- PG17 adds four effective MAINTAIN checks per table.
    union all select 'maintain:'||t||':'||r, has_table_privilege(r,to_regclass(t),'MAINTAIN')::text
      from tbl, roles where current_setting('server_version_num')::int >= 170000
    union all select 'cpriv:'||t||'.'||a.attname||':'||r, has_column_privilege(r, a.attrelid, a.attnum, 'SELECT')::text||has_column_privilege(r, a.attrelid, a.attnum, 'INSERT')::text||has_column_privilege(r, a.attrelid, a.attnum, 'UPDATE')::text||has_column_privilege(r,a.attrelid,a.attnum,'REFERENCES')::text
       from tbl join pg_attribute a on a.attrelid=to_regclass(t) and a.attnum>0 and not a.attisdropped, roles
    union all select 'seqdef:'||t||'.'||s.relname,
      concat_ws('|',d.refobjsubid,d.deptype,q.seqtypid::regtype,q.seqstart,q.seqincrement,q.seqmin,q.seqmax,q.seqcache,q.seqcycle)
      from tbl join pg_depend d on d.refobjid=to_regclass(t) and d.refclassid='pg_class'::regclass and d.classid='pg_class'::regclass
      join pg_class s on s.oid=d.objid join pg_sequence q on q.seqrelid=s.oid
    union all select 'seq:'||s.oid::regclass::text||':'||r, pg_get_userbyid(s.relowner)||'|'||has_sequence_privilege(r, s.oid, 'USAGE')::text||has_sequence_privilege(r, s.oid, 'SELECT')::text||has_sequence_privilege(r, s.oid, 'UPDATE')::text
       from tbl join pg_depend d on d.refobjid=to_regclass(t) and d.refclassid='pg_class'::regclass and d.classid='pg_class'::regclass join pg_class s on s.oid=d.objid and s.relkind='S', roles),
  expected(k, digest) as (values
    ('col:public.activity.action', 'bdc69357c39385bebadf0694271aecd8'),
    ('col:public.activity.actor', '2700f9bc7b6603706885e2aaa62e7b28'),
    ('col:public.activity.created_at', '39a3f11c5f70958ca1056007ce8aef7d'),
    ('col:public.activity.detail', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.activity.event_id', '2700f9bc7b6603706885e2aaa62e7b28'),
    ('col:public.activity.id', '2994ae1af25ae5d3e7a3173acdcee44c'),
    ('col:public.change_revisions.change_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.change_revisions.created_at', '39a3f11c5f70958ca1056007ce8aef7d'),
    ('col:public.change_revisions.created_by', '2700f9bc7b6603706885e2aaa62e7b28'),
    ('col:public.change_revisions.crew_need', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.change_revisions.event_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.change_revisions.id', '743d7ff247dae0dcc538f69924067b3f'),
    ('col:public.change_revisions.impact', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.change_revisions.lines', '0585f08f1cb1d3f09a682f918c8ebcdd'),
    ('col:public.change_revisions.rev_no', '457fd318a26fa1b680e648cd4dbd0584'),
    ('col:public.change_revisions.subtotal', '68d42fe65c94933926ee7f2563e8cb6a'),
    ('col:public.change_revisions.tax_rate', '3ce592574fd445f9944dc27361a3225a'),
    ('col:public.change_revisions.total', '68d42fe65c94933926ee7f2563e8cb6a'),
    ('col:public.finance_access_grants.granted_at', '39a3f11c5f70958ca1056007ce8aef7d'),
    ('col:public.finance_access_grants.granted_by', 'a5e5964b6bf9a9dafb131dc024a16771'),
    ('col:public.finance_access_grants.org_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.finance_access_grants.reason', 'bdc69357c39385bebadf0694271aecd8'),
    ('col:public.finance_access_grants.user_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.finance_access_log.actor', 'a5e5964b6bf9a9dafb131dc024a16771'),
    ('col:public.finance_access_log.at', '39a3f11c5f70958ca1056007ce8aef7d'),
    ('col:public.finance_access_log.granted', 'fa91ed7ce3161b4ec5805276434c58af'),
    ('col:public.finance_access_log.id', '2994ae1af25ae5d3e7a3173acdcee44c'),
    ('col:public.finance_access_log.org_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.finance_access_log.reason', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.finance_access_log.user_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.invoices.created_at', '39a3f11c5f70958ca1056007ce8aef7d'),
    ('col:public.invoices.created_by', '2700f9bc7b6603706885e2aaa62e7b28'),
    ('col:public.invoices.due_date', '80f28dc5bdff99697c07bb63e396c516'),
    ('col:public.invoices.event_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.invoices.id', '743d7ff247dae0dcc538f69924067b3f'),
    ('col:public.invoices.kind', '096e4596b35b6cf77de9a4dc282c81de'),
    ('col:public.invoices.lines', '0585f08f1cb1d3f09a682f918c8ebcdd'),
    ('col:public.invoices.notes', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.invoices.number', '8adfbea3bb6a6d3de8531297bb8948bc'),
    ('col:public.invoices.paid_at', '25c2e78b8b27bc5ac47416e755c335d0'),
    ('col:public.invoices.paid_note', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.invoices.sent_at', '25c2e78b8b27bc5ac47416e755c335d0'),
    ('col:public.invoices.status', '20adb6eae2c2b1f1547a68c1e822c80b'),
    ('col:public.invoices.subtotal', '68d42fe65c94933926ee7f2563e8cb6a'),
    ('col:public.invoices.tax_rate', '3ce592574fd445f9944dc27361a3225a'),
    ('col:public.invoices.total', '68d42fe65c94933926ee7f2563e8cb6a'),
    ('col:public.invoices.voided_at', '25c2e78b8b27bc5ac47416e755c335d0'),
    ('col:public.memberships.department', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.memberships.org_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.memberships.role', 'af448cccb2e4d6779aa6dbb9ce4ef4a8'),
    ('col:public.memberships.user_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.quote_requests.brief_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.quote_requests.created_at', '39a3f11c5f70958ca1056007ce8aef7d'),
    ('col:public.quote_requests.decline_reason', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.quote_requests.id', '743d7ff247dae0dcc538f69924067b3f'),
    ('col:public.quote_requests.note', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.quote_requests.production_org', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.quote_requests.quote_scope', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.quote_requests.quote_total', '065429681ca480d7256806904d848f04'),
    ('col:public.quote_requests.responded_at', '25c2e78b8b27bc5ac47416e755c335d0'),
    ('col:public.quote_requests.status', 'ac2db6c781637b1274699fc8c88ea837'),
    ('col:public.quote_revisions.amount', 'ac5a5e93683f931fd27c564ac76a463e'),
    ('col:public.quote_revisions.created_at', '39a3f11c5f70958ca1056007ce8aef7d'),
    ('col:public.quote_revisions.created_by', '2700f9bc7b6603706885e2aaa62e7b28'),
    ('col:public.quote_revisions.event_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.quote_revisions.lines', '3d17d3c346b5d8df87cc60505ee3bba1'),
    ('col:public.quote_revisions.notes', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.quote_revisions.quote_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.quote_revisions.rev', '457fd318a26fa1b680e648cd4dbd0584'),
    ('col:public.quote_revisions.subtotal', 'ac5a5e93683f931fd27c564ac76a463e'),
    ('col:public.quote_revisions.tax_rate', '85181a2841c2ee5ea9d3de7f64b98caa'),
    ('col:public.quote_revisions.valid_until', '80f28dc5bdff99697c07bb63e396c516'),
    ('col:public.quotes.amount', 'ac5a5e93683f931fd27c564ac76a463e'),
    ('col:public.quotes.approved_at', '25c2e78b8b27bc5ac47416e755c335d0'),
    ('col:public.quotes.approved_by', '2700f9bc7b6603706885e2aaa62e7b28'),
    ('col:public.quotes.approved_rev', 'a0574a315548532255cec7a4d1dee8ef'),
    ('col:public.quotes.change_note', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.quotes.created_at', '39a3f11c5f70958ca1056007ce8aef7d'),
    ('col:public.quotes.created_by', '2700f9bc7b6603706885e2aaa62e7b28'),
    ('col:public.quotes.event_id', 'ebd16cbc89d89915061197080d84beb0'),
    ('col:public.quotes.id', '743d7ff247dae0dcc538f69924067b3f'),
    ('col:public.quotes.lines', '0585f08f1cb1d3f09a682f918c8ebcdd'),
    ('col:public.quotes.notes', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.quotes.number', 'cc99b19b85b81878a1d5cfc29eb22b38'),
    ('col:public.quotes.rev', 'ffde94f86003800dc1d09c7c547777e1'),
    ('col:public.quotes.status', '525dfdb45c4e831e99aedb19385deeba'),
    ('col:public.quotes.subtotal', '065429681ca480d7256806904d848f04'),
    ('col:public.quotes.tax_rate', '3ce592574fd445f9944dc27361a3225a'),
    ('col:public.quotes.title', 'bdc69357c39385bebadf0694271aecd8'),
    ('col:public.quotes.valid_until', '80f28dc5bdff99697c07bb63e396c516'),
    ('con:public.activity.activity_actor_fkey', 'ef3c93cabf1fdcc3a21bc202760f012e'),
    ('con:public.activity.activity_event_id_fkey', '1292f112f3a1dd3eba8e468ccd72cc35'),
    ('con:public.activity.activity_pkey', '2b8b45220276c1e5687ef9fa1cc799c2'),
    ('con:public.change_revisions.change_revisions_change_id_fkey', '39c401276157f4f16fc4c709443d478f'),
    ('con:public.change_revisions.change_revisions_change_id_rev_no_key', '695dc01470a9d8d8749d5e5c0deb621f'),
    ('con:public.change_revisions.change_revisions_created_by_fkey', '34dd18b67e0914a40593cc875a3a3fed'),
    ('con:public.change_revisions.change_revisions_event_id_fkey', '1292f112f3a1dd3eba8e468ccd72cc35'),
    ('con:public.change_revisions.change_revisions_pkey', '2b8b45220276c1e5687ef9fa1cc799c2'),
    ('con:public.finance_access_grants.finance_access_grants_org_id_user_id_fkey', 'b54ebe9d42bf67642ed6b8155670d087'),
    ('con:public.finance_access_grants.finance_access_grants_pkey', '47ef5b9341ae9812d464aa769f53028c'),
    ('con:public.finance_access_grants.finance_access_grants_reason_check', 'ccd04c67367f48912d0288a62b3723fc'),
    ('con:public.finance_access_log.finance_access_log_org_id_fkey', '2120e9833e632e2109ddd9486c483a88'),
    ('con:public.finance_access_log.finance_access_log_pkey', '2b8b45220276c1e5687ef9fa1cc799c2'),
    ('con:public.finance_access_log.finance_access_log_reason_check', '90fe6ae9c59b2e3275a81e35d2336760'),
    ('con:public.finance_access_log.finance_access_log_user_id_fkey', '7753a27a5aa168252628fa900d96cb45'),
    ('con:public.invoices.invoices_created_by_fkey', '34dd18b67e0914a40593cc875a3a3fed'),
    ('con:public.invoices.invoices_event_id_fkey', '1292f112f3a1dd3eba8e468ccd72cc35'),
    ('con:public.invoices.invoices_kind_check', '49904f6e3606e5ada912af7e87431da5'),
    ('con:public.invoices.invoices_number_key', 'dbf67bf9507a63db99f6b057a48bcebe'),
    ('con:public.invoices.invoices_pkey', '2b8b45220276c1e5687ef9fa1cc799c2'),
    ('con:public.invoices.invoices_status_check', '8098075bafc04e239a698aba85ac3d8f'),
    ('con:public.memberships.memberships_department_check', 'c1453a92f32c05e0978c5c876850df05'),
    ('con:public.memberships.memberships_org_id_fkey', '6f11811006de52195fabd0ee0c6ea4d9'),
    ('con:public.memberships.memberships_pkey', '47ef5b9341ae9812d464aa769f53028c'),
    ('con:public.memberships.memberships_role_check', 'be492d5c6d92b78fd410398dadae0291'),
    ('con:public.memberships.memberships_user_id_fkey', '83db1033280853c5b6fb5b850abe9142'),
    ('con:public.quote_requests.quote_requests_brief_id_fkey', '7d3be935012dab9ab4cc3b9e2bb55f93'),
    ('con:public.quote_requests.quote_requests_brief_id_production_org_key', '57810d762f546f5a76709d5d8a8a037b'),
    ('con:public.quote_requests.quote_requests_pkey', '2b8b45220276c1e5687ef9fa1cc799c2'),
    ('con:public.quote_requests.quote_requests_production_org_fkey', 'be64a14eb17c277a3a44b57d38654126'),
    ('con:public.quote_requests.quote_requests_status_check', 'f4d8c9e6296da7f38581f71e4dcc176c'),
    ('con:public.quote_revisions.quote_revisions_created_by_fkey', '34dd18b67e0914a40593cc875a3a3fed'),
    ('con:public.quote_revisions.quote_revisions_event_id_fkey', '1292f112f3a1dd3eba8e468ccd72cc35'),
    ('con:public.quote_revisions.quote_revisions_pkey', '799134bf86e773f27a4373aa4bf2ce17'),
    ('con:public.quote_revisions.quote_revisions_quote_id_fkey', '4d081eee61e6578036a3b5961e51cf18'),
    ('con:public.quotes.quotes_approved_by_fkey', 'bb8f259901b5b4f922f465aad83adf8e'),
    ('con:public.quotes.quotes_created_by_fkey', '34dd18b67e0914a40593cc875a3a3fed'),
    ('con:public.quotes.quotes_event_id_fkey', '1292f112f3a1dd3eba8e468ccd72cc35'),
    ('con:public.quotes.quotes_pkey', '2b8b45220276c1e5687ef9fa1cc799c2'),
    ('con:public.quotes.quotes_status_check', '28e35e7a2bcc5aeea0f5c8795feb4b02'),
    ('cpriv:public.activity.action:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.action:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.activity.action:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.action:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.activity.actor:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.actor:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.activity.actor:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.actor:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.activity.created_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.created_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.activity.created_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.created_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.activity.detail:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.detail:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.activity.detail:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.detail:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.activity.event_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.event_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.activity.event_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.event_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.activity.id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.activity.id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.activity.id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.change_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.change_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.change_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.change_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.created_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.created_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.created_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.created_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.created_by:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.created_by:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.created_by:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.created_by:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.crew_need:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.crew_need:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.crew_need:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.crew_need:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.event_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.event_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.event_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.event_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.impact:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.impact:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.impact:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.impact:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.lines:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.lines:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.lines:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.lines:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.rev_no:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.rev_no:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.rev_no:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.rev_no:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.subtotal:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.subtotal:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.subtotal:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.subtotal:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.tax_rate:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.tax_rate:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.tax_rate:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.tax_rate:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.change_revisions.total:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.total:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.change_revisions.total:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.change_revisions.total:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.finance_access_grants.granted_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.granted_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.granted_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.granted_at:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.granted_by:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.granted_by:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.granted_by:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.granted_by:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.org_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.org_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.org_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.org_id:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.reason:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.reason:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.reason:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.reason:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.user_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.user_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_grants.user_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_grants.user_id:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.actor:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.actor:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.actor:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.actor:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.at:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.granted:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.granted:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.granted:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.granted:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.id:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.org_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.org_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.org_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.org_id:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.reason:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.reason:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.reason:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.reason:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.user_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.user_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.finance_access_log.user_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.finance_access_log.user_id:service_role', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.created_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.created_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.created_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.created_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.created_by:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.created_by:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.created_by:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.created_by:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.due_date:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.due_date:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.due_date:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.due_date:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.event_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.event_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.event_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.event_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.kind:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.kind:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.kind:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.kind:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.lines:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.lines:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.lines:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.lines:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.notes:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.notes:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.notes:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.notes:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.number:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.number:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.number:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.number:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.paid_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.paid_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.paid_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.paid_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.paid_note:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.paid_note:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.paid_note:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.paid_note:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.sent_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.sent_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.sent_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.sent_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.status:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.status:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.status:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.status:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.subtotal:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.subtotal:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.subtotal:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.subtotal:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.tax_rate:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.tax_rate:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.tax_rate:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.tax_rate:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.total:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.total:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.total:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.total:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.invoices.voided_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.voided_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.invoices.voided_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.invoices.voided_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.memberships.department:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.memberships.department:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.memberships.department:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.memberships.department:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.memberships.org_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.memberships.org_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.memberships.org_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.memberships.org_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.memberships.role:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.memberships.role:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.memberships.role:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.memberships.role:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.memberships.user_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.memberships.user_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.memberships.user_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.memberships.user_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.brief_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.brief_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.brief_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.brief_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.created_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.created_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.created_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.created_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.decline_reason:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.decline_reason:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.decline_reason:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.decline_reason:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.note:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.note:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.note:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.note:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.production_org:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.production_org:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.production_org:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.production_org:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.quote_scope:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.quote_scope:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.quote_scope:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.quote_scope:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.quote_total:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.quote_total:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.quote_total:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.quote_total:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.responded_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.responded_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.responded_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.responded_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_requests.status:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.status:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_requests.status:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_requests.status:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.amount:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.amount:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.amount:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.amount:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.created_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.created_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.created_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.created_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.created_by:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.created_by:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.created_by:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.created_by:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.event_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.event_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.event_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.event_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.lines:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.lines:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.lines:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.lines:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.notes:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.notes:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.notes:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.notes:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.quote_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.quote_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.quote_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.quote_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.rev:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.rev:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.rev:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.rev:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.subtotal:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.subtotal:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.subtotal:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.subtotal:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.tax_rate:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.tax_rate:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.tax_rate:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.tax_rate:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quote_revisions.valid_until:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.valid_until:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quote_revisions.valid_until:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quote_revisions.valid_until:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.amount:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.amount:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.amount:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.amount:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.approved_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.approved_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.approved_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.approved_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.approved_by:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.approved_by:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.approved_by:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.approved_by:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.approved_rev:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.approved_rev:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.approved_rev:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.approved_rev:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.change_note:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.change_note:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.change_note:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.change_note:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.created_at:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.created_at:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.created_at:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.created_at:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.created_by:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.created_by:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.created_by:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.created_by:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.event_id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.event_id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.event_id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.event_id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.id:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.id:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.id:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.id:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.lines:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.lines:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.lines:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.lines:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.notes:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.notes:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.notes:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.notes:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.number:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.number:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.number:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.number:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.rev:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.rev:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.rev:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.rev:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.status:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.status:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.status:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.status:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.subtotal:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.subtotal:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.subtotal:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.subtotal:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.tax_rate:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.tax_rate:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.tax_rate:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.tax_rate:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.title:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.title:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.title:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.title:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('cpriv:public.quotes.valid_until:anon', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.valid_until:authenticated', 'fa668be8e9eab48271064ab2b68ae963'),
    ('cpriv:public.quotes.valid_until:public', '025cdd193af17d9f4106699b053e0ebb'),
    ('cpriv:public.quotes.valid_until:service_role', '81f8bde6591eda6db4eb6db599ce1f80'),
    ('fk-trigger:public.activity.activity_actor_fkey:"RI_FKey_check_ins"()', '023f15c73495c2159e3ebd21dbec799a'),
    ('fk-trigger:public.activity.activity_actor_fkey:"RI_FKey_check_upd"()', '869c796442311ed9bd5002f878f9c95c'),
    ('fk-trigger:public.activity.activity_actor_fkey:"RI_FKey_noaction_del"()', '707808eec0dfd5e075381aea039d2c42'),
    ('fk-trigger:public.activity.activity_actor_fkey:"RI_FKey_noaction_upd"()', '4e7f0627c42238a1320cf9889ae209a4'),
    ('fk-trigger:public.activity.activity_event_id_fkey:"RI_FKey_cascade_del"()', 'efa853ab80f52c6f67ea2cdc5a9f76b4'),
    ('fk-trigger:public.activity.activity_event_id_fkey:"RI_FKey_check_ins"()', '023f15c73495c2159e3ebd21dbec799a'),
    ('fk-trigger:public.activity.activity_event_id_fkey:"RI_FKey_check_upd"()', '869c796442311ed9bd5002f878f9c95c'),
    ('fk-trigger:public.activity.activity_event_id_fkey:"RI_FKey_noaction_upd"()', 'e4e5512631adcd8592a4afe9cb8edade'),
    ('fk-trigger:public.change_revisions.change_revisions_change_id_fkey:"RI_FKey_cascade_del"()', 'd39ab67942ab304ce8c6e51e1869cd0c'),
    ('fk-trigger:public.change_revisions.change_revisions_change_id_fkey:"RI_FKey_check_ins"()', '56c4fec94a2838947e0243769f43cb22'),
    ('fk-trigger:public.change_revisions.change_revisions_change_id_fkey:"RI_FKey_check_upd"()', '1a4ac5cd83e3cf773a2edb927d17a9d8'),
    ('fk-trigger:public.change_revisions.change_revisions_change_id_fkey:"RI_FKey_noaction_upd"()', '55bf682271b46e7bde48d4dfd37318fb'),
    ('fk-trigger:public.change_revisions.change_revisions_created_by_fkey:"RI_FKey_check_ins"()', '56c4fec94a2838947e0243769f43cb22'),
    ('fk-trigger:public.change_revisions.change_revisions_created_by_fkey:"RI_FKey_check_upd"()', '1a4ac5cd83e3cf773a2edb927d17a9d8'),
    ('fk-trigger:public.change_revisions.change_revisions_created_by_fkey:"RI_FKey_noaction_del"()', '707808eec0dfd5e075381aea039d2c42'),
    ('fk-trigger:public.change_revisions.change_revisions_created_by_fkey:"RI_FKey_noaction_upd"()', '4e7f0627c42238a1320cf9889ae209a4'),
    ('fk-trigger:public.change_revisions.change_revisions_event_id_fkey:"RI_FKey_cascade_del"()', 'efa853ab80f52c6f67ea2cdc5a9f76b4'),
    ('fk-trigger:public.change_revisions.change_revisions_event_id_fkey:"RI_FKey_check_ins"()', '56c4fec94a2838947e0243769f43cb22'),
    ('fk-trigger:public.change_revisions.change_revisions_event_id_fkey:"RI_FKey_check_upd"()', '1a4ac5cd83e3cf773a2edb927d17a9d8'),
    ('fk-trigger:public.change_revisions.change_revisions_event_id_fkey:"RI_FKey_noaction_upd"()', 'e4e5512631adcd8592a4afe9cb8edade'),
    ('fk-trigger:public.finance_access_grants.finance_access_grants_org_id_user_id_fkey:"RI_FKey_cascade_del"()', 'acdb45ac048b4f4f7e33924ed806dce0'),
    ('fk-trigger:public.finance_access_grants.finance_access_grants_org_id_user_id_fkey:"RI_FKey_check_ins"()', '03d23adedb718db6f16361882193c415'),
    ('fk-trigger:public.finance_access_grants.finance_access_grants_org_id_user_id_fkey:"RI_FKey_check_upd"()', '56209e3d92b13614822237dc72af07b1'),
    ('fk-trigger:public.finance_access_grants.finance_access_grants_org_id_user_id_fkey:"RI_FKey_noaction_upd"()', 'ae22288363ac460fae7e510b77e390d2'),
    ('fk-trigger:public.finance_access_log.finance_access_log_org_id_fkey:"RI_FKey_check_ins"()', '74cada7b82acfe3537c58d84b948e2ce'),
    ('fk-trigger:public.finance_access_log.finance_access_log_org_id_fkey:"RI_FKey_check_upd"()', 'b1a533b723c008a7ffadbf2d4ced939d'),
    ('fk-trigger:public.finance_access_log.finance_access_log_org_id_fkey:"RI_FKey_noaction_del"()', '8faf3df2003333cf733299b196e93fd9'),
    ('fk-trigger:public.finance_access_log.finance_access_log_org_id_fkey:"RI_FKey_noaction_upd"()', 'd693ae58f3ff92db0b7f4e5bdd74be9b'),
    ('fk-trigger:public.finance_access_log.finance_access_log_user_id_fkey:"RI_FKey_check_ins"()', '74cada7b82acfe3537c58d84b948e2ce'),
    ('fk-trigger:public.finance_access_log.finance_access_log_user_id_fkey:"RI_FKey_check_upd"()', 'b1a533b723c008a7ffadbf2d4ced939d'),
    ('fk-trigger:public.finance_access_log.finance_access_log_user_id_fkey:"RI_FKey_noaction_del"()', '707808eec0dfd5e075381aea039d2c42'),
    ('fk-trigger:public.finance_access_log.finance_access_log_user_id_fkey:"RI_FKey_noaction_upd"()', '4e7f0627c42238a1320cf9889ae209a4'),
    ('fk-trigger:public.invoices.invoices_created_by_fkey:"RI_FKey_check_ins"()', '9c7d1eda84a50e05d959cd22a87a80cf'),
    ('fk-trigger:public.invoices.invoices_created_by_fkey:"RI_FKey_check_upd"()', '30ec8e7110f7468c9799a18f59d577a1'),
    ('fk-trigger:public.invoices.invoices_created_by_fkey:"RI_FKey_noaction_del"()', '707808eec0dfd5e075381aea039d2c42'),
    ('fk-trigger:public.invoices.invoices_created_by_fkey:"RI_FKey_noaction_upd"()', '4e7f0627c42238a1320cf9889ae209a4'),
    ('fk-trigger:public.invoices.invoices_event_id_fkey:"RI_FKey_cascade_del"()', 'efa853ab80f52c6f67ea2cdc5a9f76b4'),
    ('fk-trigger:public.invoices.invoices_event_id_fkey:"RI_FKey_check_ins"()', '9c7d1eda84a50e05d959cd22a87a80cf'),
    ('fk-trigger:public.invoices.invoices_event_id_fkey:"RI_FKey_check_upd"()', '30ec8e7110f7468c9799a18f59d577a1'),
    ('fk-trigger:public.invoices.invoices_event_id_fkey:"RI_FKey_noaction_upd"()', 'e4e5512631adcd8592a4afe9cb8edade'),
    ('fk-trigger:public.memberships.memberships_org_id_fkey:"RI_FKey_cascade_del"()', '8faf3df2003333cf733299b196e93fd9'),
    ('fk-trigger:public.memberships.memberships_org_id_fkey:"RI_FKey_check_ins"()', 'e3f6c3103afe422fe6251e0590f8201a'),
    ('fk-trigger:public.memberships.memberships_org_id_fkey:"RI_FKey_check_upd"()', 'ae22288363ac460fae7e510b77e390d2'),
    ('fk-trigger:public.memberships.memberships_org_id_fkey:"RI_FKey_noaction_upd"()', 'd693ae58f3ff92db0b7f4e5bdd74be9b'),
    ('fk-trigger:public.memberships.memberships_user_id_fkey:"RI_FKey_cascade_del"()', '707808eec0dfd5e075381aea039d2c42'),
    ('fk-trigger:public.memberships.memberships_user_id_fkey:"RI_FKey_check_ins"()', 'e3f6c3103afe422fe6251e0590f8201a'),
    ('fk-trigger:public.memberships.memberships_user_id_fkey:"RI_FKey_check_upd"()', 'ae22288363ac460fae7e510b77e390d2'),
    ('fk-trigger:public.memberships.memberships_user_id_fkey:"RI_FKey_noaction_upd"()', '4e7f0627c42238a1320cf9889ae209a4'),
    ('fk-trigger:public.quote_requests.quote_requests_brief_id_fkey:"RI_FKey_cascade_del"()', 'dce31345ffd609250b70d22c7eb6bb7b'),
    ('fk-trigger:public.quote_requests.quote_requests_brief_id_fkey:"RI_FKey_check_ins"()', 'c1791c10620c17af2f8dd48ab7f4c105'),
    ('fk-trigger:public.quote_requests.quote_requests_brief_id_fkey:"RI_FKey_check_upd"()', 'a3f7a998bb19f8a5e254044f12f97c68'),
    ('fk-trigger:public.quote_requests.quote_requests_brief_id_fkey:"RI_FKey_noaction_upd"()', 'c51cae15386d561a4e8c0df9414c32a0'),
    ('fk-trigger:public.quote_requests.quote_requests_production_org_fkey:"RI_FKey_cascade_del"()', '8faf3df2003333cf733299b196e93fd9'),
    ('fk-trigger:public.quote_requests.quote_requests_production_org_fkey:"RI_FKey_check_ins"()', 'c1791c10620c17af2f8dd48ab7f4c105'),
    ('fk-trigger:public.quote_requests.quote_requests_production_org_fkey:"RI_FKey_check_upd"()', 'a3f7a998bb19f8a5e254044f12f97c68'),
    ('fk-trigger:public.quote_requests.quote_requests_production_org_fkey:"RI_FKey_noaction_upd"()', 'd693ae58f3ff92db0b7f4e5bdd74be9b'),
    ('fk-trigger:public.quote_revisions.quote_revisions_created_by_fkey:"RI_FKey_check_ins"()', '9478f7bfcbdb014c62d66306f1b09045'),
    ('fk-trigger:public.quote_revisions.quote_revisions_created_by_fkey:"RI_FKey_check_upd"()', 'ff0afd839e18bee277643e542f2710e2'),
    ('fk-trigger:public.quote_revisions.quote_revisions_created_by_fkey:"RI_FKey_noaction_del"()', '707808eec0dfd5e075381aea039d2c42'),
    ('fk-trigger:public.quote_revisions.quote_revisions_created_by_fkey:"RI_FKey_noaction_upd"()', '4e7f0627c42238a1320cf9889ae209a4'),
    ('fk-trigger:public.quote_revisions.quote_revisions_event_id_fkey:"RI_FKey_cascade_del"()', 'efa853ab80f52c6f67ea2cdc5a9f76b4'),
    ('fk-trigger:public.quote_revisions.quote_revisions_event_id_fkey:"RI_FKey_check_ins"()', '9478f7bfcbdb014c62d66306f1b09045'),
    ('fk-trigger:public.quote_revisions.quote_revisions_event_id_fkey:"RI_FKey_check_upd"()', 'ff0afd839e18bee277643e542f2710e2'),
    ('fk-trigger:public.quote_revisions.quote_revisions_event_id_fkey:"RI_FKey_noaction_upd"()', 'e4e5512631adcd8592a4afe9cb8edade'),
    ('fk-trigger:public.quote_revisions.quote_revisions_quote_id_fkey:"RI_FKey_cascade_del"()', '17bc9b9d23cc266361a632f3b1548659'),
    ('fk-trigger:public.quote_revisions.quote_revisions_quote_id_fkey:"RI_FKey_check_ins"()', '9478f7bfcbdb014c62d66306f1b09045'),
    ('fk-trigger:public.quote_revisions.quote_revisions_quote_id_fkey:"RI_FKey_check_upd"()', 'ff0afd839e18bee277643e542f2710e2'),
    ('fk-trigger:public.quote_revisions.quote_revisions_quote_id_fkey:"RI_FKey_noaction_upd"()', '2ca9d20b7c3a37b3d163a8a09da7ac51'),
    ('fk-trigger:public.quotes.quotes_approved_by_fkey:"RI_FKey_check_ins"()', '569d643a2fc36e3f94b4a6d610947952'),
    ('fk-trigger:public.quotes.quotes_approved_by_fkey:"RI_FKey_check_upd"()', '2ca9d20b7c3a37b3d163a8a09da7ac51'),
    ('fk-trigger:public.quotes.quotes_approved_by_fkey:"RI_FKey_noaction_del"()', '707808eec0dfd5e075381aea039d2c42'),
    ('fk-trigger:public.quotes.quotes_approved_by_fkey:"RI_FKey_noaction_upd"()', '4e7f0627c42238a1320cf9889ae209a4'),
    ('fk-trigger:public.quotes.quotes_created_by_fkey:"RI_FKey_check_ins"()', '569d643a2fc36e3f94b4a6d610947952'),
    ('fk-trigger:public.quotes.quotes_created_by_fkey:"RI_FKey_check_upd"()', '2ca9d20b7c3a37b3d163a8a09da7ac51'),
    ('fk-trigger:public.quotes.quotes_created_by_fkey:"RI_FKey_noaction_del"()', '707808eec0dfd5e075381aea039d2c42'),
    ('fk-trigger:public.quotes.quotes_created_by_fkey:"RI_FKey_noaction_upd"()', '4e7f0627c42238a1320cf9889ae209a4'),
    ('fk-trigger:public.quotes.quotes_event_id_fkey:"RI_FKey_cascade_del"()', 'efa853ab80f52c6f67ea2cdc5a9f76b4'),
    ('fk-trigger:public.quotes.quotes_event_id_fkey:"RI_FKey_check_ins"()', '569d643a2fc36e3f94b4a6d610947952'),
    ('fk-trigger:public.quotes.quotes_event_id_fkey:"RI_FKey_check_upd"()', '2ca9d20b7c3a37b3d163a8a09da7ac51'),
    ('fk-trigger:public.quotes.quotes_event_id_fkey:"RI_FKey_noaction_upd"()', 'e4e5512631adcd8592a4afe9cb8edade'),
    ('fn:account_approval_on_membership()', 'e08ab079ea61bcf73c8777e43153da16'),
    ('fn:action_items()', 'e3e68705dbea2a6d9e00f0ede38b4bbf'),
    ('fn:add_change_position(uuid,text,date,time without time zone,numeric,integer)', '77885cbbc01cfb569751765b0f295414'),
    ('fn:brief_is_mine(uuid)', 'ecc5e6666254c09bd4e832b964224739'),
    ('fn:can_view_event(uuid)', '58b5e3cae469519ec9772e27ba765529'),
    ('fn:end_finance_access()', '547e06512fa8a29d2c6251d12e70b183'),
    ('fn:event_money(uuid)', '964d84f9251561495b76708b24eb0eb3'),
    ('fn:event_role(uuid)', '9b1fb51d20e6ef51d9dd5dec81daf821'),
    ('fn:handles_crew(uuid)', '5620d7b776f52310e47b2b0fd479354a'),
    ('fn:is_inhouse_tech(uuid)', '96e2ce0d330e09718baa005db1951631'),
    ('fn:is_inhouse_tech_user(uuid,uuid)', 'e56e7802f1a6768eda7d7892a639a1c0'),
    ('fn:is_labor_coordinator(uuid)', '51d7cbe057f979e9be09c228b9c74efe'),
    ('fn:is_member(uuid)', '672fe70a865588bc85aae484c0cda9d4'),
    ('fn:is_org_admin(uuid)', '36b42feef47ef9b60fc503513d7a3505'),
    ('fn:is_pilot_admin()', '67ea314027d3758b5331cf8d9014fd9e'),
    ('fn:is_warehouse(uuid)', '5786968252ec96e12811d6761f1c4aa3'),
    ('fn:notify_org(uuid,uuid,text,text,text)', 'fe1969bf3f439f44d6bc68aa2a310949'),
    ('fn:propose_change(uuid,jsonb,numeric,text,text,text)', 'cf1fd150cbb21d43e36fc6d3c3c70423'),
    ('fn:respond_quote_request(uuid,numeric,text,boolean,text)', 'a30099e4385280325bf01c1aed50888c'),
    ('fn:save_invoice(uuid,uuid,text,jsonb,numeric,date,text,boolean)', '57a76ea22bec990ead388d9baf903e62'),
    ('fn:save_quote(uuid,uuid,text,jsonb,numeric,date,text,boolean)', 'ae7005efdf578a713be9ac1a38ad4a09'),
    ('fn:sees_client_finance(uuid)', '1dde6c2f176f1503267bd5c594d44c86'),
    ('fn:set_finance_access(uuid,uuid,boolean,text)', '8e99dc9fd14a3caffd04f43ac436f229'),
    ('fn:set_invoice_status(uuid,text,text)', 'efb59b447e1c4d97c0833e8933570c14'),
    ('fn:writes_client_finance(uuid)', 'fd3420e82e9e194788104cb2dbae8c35'),
    ('idx:public.activity.activity_actor_idx', 'd8d6d9a61877dae0d3c6424313fe5960'),
    ('idx:public.activity.activity_event_id_idx', '063b095f320f7a9808fde195a8433c47'),
    ('idx:public.activity.activity_pkey', 'b84b299bc3ff009ffa7caaf1c7cf6532'),
    ('idx:public.change_revisions.change_revisions_change_id_rev_no_key', '29e08ae9b285e2f26df2e2803fa892ea'),
    ('idx:public.change_revisions.change_revisions_created_by_idx', 'ca63db98168bb99fa2a97471b98a32f8'),
    ('idx:public.change_revisions.change_revisions_event_id_idx', '7572b917e05f2d1ccbc1c1ea415d0f90'),
    ('idx:public.change_revisions.change_revisions_pkey', 'f4608fdd160a69d44f112fb62303d8e3'),
    ('idx:public.finance_access_grants.finance_access_grants_pkey', 'e32c5514012e9e2372674db0cf1b8238'),
    ('idx:public.finance_access_grants.finance_access_grants_user_idx', 'a7e3a01d4867f1908fce5353c3a71ebc'),
    ('idx:public.finance_access_log.finance_access_log_org_idx', '816e6e2e3f1443d3df217248c9f755d4'),
    ('idx:public.finance_access_log.finance_access_log_pkey', 'f585e2bd21aff19e1db21d5cdfd57653'),
    ('idx:public.finance_access_log.finance_access_log_user_idx', '6b46e96a573040fd625cb43f3b684f29'),
    ('idx:public.invoices.invoices_created_by_idx', '8d563c168380b06b82942f5ce06198fa'),
    ('idx:public.invoices.invoices_event_id_idx', 'e289d690ba1093258d9f2f35026a1a38'),
    ('idx:public.invoices.invoices_number_key', '2fb9138e491260c7c17e9d7743cc01b6'),
    ('idx:public.invoices.invoices_pkey', '4ce34f357307f46b1cdc67c672551c3f'),
    ('idx:public.memberships.memberships_pkey', '771fb7c82d58058cc2fb62338b3820a9'),
    ('idx:public.memberships.memberships_user_id_idx', '5aedb99466b40ca29e80b371aa6f2f3d'),
    ('idx:public.quote_requests.quote_requests_brief_id_production_org_key', 'c7e3a8164fdc8745d2fdff001b9c40f5'),
    ('idx:public.quote_requests.quote_requests_pkey', '9bcd6845c357f9ba11988c401b96b93f'),
    ('idx:public.quote_requests.quote_requests_production_org_idx', 'ef35ebeb50b1522472c74a1193e006c2'),
    ('idx:public.quote_revisions.quote_revisions_created_by_idx', 'fd2a2dabd1d58125d91d8113e230dc75'),
    ('idx:public.quote_revisions.quote_revisions_event_id_idx', '203658b4996644730c08c26933045fc5'),
    ('idx:public.quote_revisions.quote_revisions_pkey', 'a0c7e1ddb2b34347049f25221b7a03b0'),
    ('idx:public.quotes.quotes_approved_by_idx', '1d7cec3a0b13c79bfd975f7d6f954a7b'),
    ('idx:public.quotes.quotes_created_by_idx', '3a98c7477e19ef3296b1bcb02431c126'),
    ('idx:public.quotes.quotes_event_id_idx', 'eac7c86deb00fd624371584aeee88d05'),
    ('idx:public.quotes.quotes_pkey', '03c8f2479dfa49d704027c6daa367201'),
    ('maintain:public.activity:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.activity:authenticated', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.activity:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.activity:service_role', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.change_revisions:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.change_revisions:authenticated', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.change_revisions:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.change_revisions:service_role', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.finance_access_grants:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.finance_access_grants:authenticated', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.finance_access_grants:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.finance_access_grants:service_role', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.finance_access_log:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.finance_access_log:authenticated', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.finance_access_log:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.finance_access_log:service_role', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.invoices:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.invoices:authenticated', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.invoices:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.invoices:service_role', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.memberships:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.memberships:authenticated', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.memberships:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.memberships:service_role', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.quote_requests:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.quote_requests:authenticated', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.quote_requests:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.quote_requests:service_role', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.quote_revisions:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.quote_revisions:authenticated', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.quote_revisions:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.quote_revisions:service_role', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.quotes:anon', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.quotes:authenticated', 'b326b5062b2f0e69046810717534cb09'),
    ('maintain:public.quotes:public', '68934a3e9455fa72420237eb05902327'),
    ('maintain:public.quotes:service_role', 'b326b5062b2f0e69046810717534cb09'),
    ('pol:public.activity.activity_select', 'c789f3838fc9150303bf49e2ef4ad5a8'),
    ('pol:public.change_revisions.change_revisions_select', '658ae9ee5c236c4723a68379939e39c8'),
    ('pol:public.finance_access_grants.finance_access_grants_select', 'f485e699c35864a546a0e2eea33c2226'),
    ('pol:public.finance_access_log.finance_access_log_select', '8fb86985000ee58340a4e416c4e6f7d3'),
    ('pol:public.invoices.invoices_select', 'b5904c7510e2c0a2d44a33778e946bbe'),
    ('pol:public.memberships.memberships_select', 'b0c1eced155cf3c87c34f96a7461259f'),
    ('pol:public.quote_requests.quote_requests_select', 'ba84324fa30d8320f3e2b7dad5097a4c'),
    ('pol:public.quote_revisions.quote_revisions_select', '658ae9ee5c236c4723a68379939e39c8'),
    ('pol:public.quotes.quotes_select', 'b5904c7510e2c0a2d44a33778e946bbe'),
    ('seq:activity_id_seq:anon', 'f4f5ed682ad64e233084702083cbf853'),
    ('seq:activity_id_seq:authenticated', 'f4f5ed682ad64e233084702083cbf853'),
    ('seq:activity_id_seq:public', 'a7cff1605702dc2da6939a7ff5d69274'),
    ('seq:activity_id_seq:service_role', 'f4f5ed682ad64e233084702083cbf853'),
    ('seq:finance_access_log_id_seq:anon', 'a7cff1605702dc2da6939a7ff5d69274'),
    ('seq:finance_access_log_id_seq:authenticated', 'a7cff1605702dc2da6939a7ff5d69274'),
    ('seq:finance_access_log_id_seq:public', 'a7cff1605702dc2da6939a7ff5d69274'),
    ('seq:finance_access_log_id_seq:service_role', 'a7cff1605702dc2da6939a7ff5d69274'),
    ('seqdef:public.activity.activity_id_seq', '354b5e2938b464a57b414391db328878'),
    ('seqdef:public.finance_access_log.finance_access_log_id_seq', '354b5e2938b464a57b414391db328878'),
    ('tbl:public.activity', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tbl:public.change_revisions', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tbl:public.finance_access_grants', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tbl:public.finance_access_log', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tbl:public.invoices', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tbl:public.memberships', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tbl:public.quote_requests', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tbl:public.quote_revisions', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tbl:public.quotes', '1022f04918e3050ccfc9d18c3638e9a3'),
    ('tpriv:public.activity:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.activity:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.activity:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.activity:service_role', '695a26397a7f9eef0dcff098e641c442'),
    ('tpriv:public.change_revisions:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.change_revisions:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.change_revisions:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.change_revisions:service_role', '695a26397a7f9eef0dcff098e641c442'),
    ('tpriv:public.finance_access_grants:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.finance_access_grants:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.finance_access_grants:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.finance_access_grants:service_role', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.finance_access_log:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.finance_access_log:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.finance_access_log:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.finance_access_log:service_role', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.invoices:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.invoices:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.invoices:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.invoices:service_role', '695a26397a7f9eef0dcff098e641c442'),
    ('tpriv:public.memberships:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.memberships:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.memberships:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.memberships:service_role', '695a26397a7f9eef0dcff098e641c442'),
    ('tpriv:public.quote_requests:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.quote_requests:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.quote_requests:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.quote_requests:service_role', '695a26397a7f9eef0dcff098e641c442'),
    ('tpriv:public.quote_revisions:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.quote_revisions:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.quote_revisions:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.quote_revisions:service_role', '695a26397a7f9eef0dcff098e641c442'),
    ('tpriv:public.quotes:anon', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.quotes:authenticated', 'cbe1e6967fb091a4cd7744e9c60ea256'),
    ('tpriv:public.quotes:public', '53038d35c285c7bbe6324becbcd68795'),
    ('tpriv:public.quotes:service_role', '695a26397a7f9eef0dcff098e641c442'),
    ('trg:public.change_revisions.change_rev_notify', '8e95054c8cf6bfc27758a42202b0cd32'),
    ('trg:public.invoices.invoices_notify', 'eaa3462533f66ee6fcad7c197b2c6e4d'),
    ('trg:public.memberships.account_approval_on_membership', 'e87095e3dc812a3ad2b7dda5eee46788'),
    ('trg:public.memberships.end_finance_access', '75feed43b8d4d64353b3e2128bbe3844'),
    ('trg:public.quote_requests.feature_guard', '82958d25fc5a90748be18590a24e4de6'),
    ('trg:public.quote_requests.quote_requests_notify', '261a98881d3b70a67ece4ec340acc3a8'),
    ('trg:public.quotes.quote_gear', '1f458251dfc3588b053084da1e5730f1'),
    ('trg:public.quotes.quotes_notify', '121a47ed7a2b75cf75ce1c69393c18f6')
  ),
  inventory as (
    select k, digest, true as reference from expected
    where current_setting('server_version_num')::int = 170012 or k not like 'maintain:%'
    union all select k, md5(v), false from rows
  ),
  mismatches as (
    select k from inventory group by k
    having k is null or count(*) filter (where reference) <> 1
       or count(*) filter (where not reference) <> 1
       or count(digest) <> 2 or count(distinct digest) <> 1
  )
  select string_agg(coalesce(k, '<null>'), ', ' order by k) into v_bad from mismatches;
  if v_bad is not null then raise exception 'PREFLIGHT: D2 catalog mismatch: %', v_bad; end if;
end $pre$;

-- 0.5 Labor department for labor companies too (same meaning as in production companies: books and pays crew).
create or replace function public.set_member_department(p_org uuid, p_user uuid, p_department text) returns void
language plpgsql security definer set search_path to '' as $function$
declare k text; locked record; authorized boolean := false; target_locked boolean := false;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can set departments'; end if;
  -- Serialize designation with exit, rejoin and changes to the caller's authority.
  for locked in
    select m.user_id, m.role from public.memberships m
    where m.org_id = p_org and m.user_id in (auth.uid(), p_user)
    order by m.user_id for update
  loop
    if locked.user_id = auth.uid() then authorized := locked.role = 'admin'; end if;
    if locked.user_id = p_user then target_locked := true; end if;
  end loop;
  if not authorized then raise exception 'Only a company admin can set departments'; end if;
  if not target_locked then raise exception 'That person is not in your company'; end if;
  if nullif(p_department, '') is not null and p_department not in ('labor','warehouse') then raise exception 'Unknown department'; end if;
  select o.kind::text into k from public.orgs o where o.id = p_org;
  if nullif(p_department, '') is not null and not (k = 'production' or (k = 'labor' and p_department = 'labor')) then
    raise exception 'That department isn''t available for this company';
  end if;
  update public.memberships set department = nullif(p_department, '') where org_id = p_org and user_id = p_user;
  if not found then raise exception 'That person is not in your company'; end if;
end $function$;
revoke execute on function public.set_member_department(uuid, uuid, text) from public, anon, service_role;
grant execute on function public.set_member_department(uuid, uuid, text) to authenticated;

-- 1. Payroll authorization: its own table and log, separate from roster-note permission and from client finance.
create table public.payroll_access_grants (
  org_id uuid not null,
  user_id uuid not null,
  granted_by uuid not null default auth.uid(),
  reason text not null check (length(reason) between 1 and 500),
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id),
  foreign key (org_id, user_id) references public.memberships(org_id, user_id) on delete cascade);
alter table public.payroll_access_grants enable row level security;
revoke all on public.payroll_access_grants from anon, authenticated;
grant select on public.payroll_access_grants to authenticated;
create policy payroll_access_grants_select on public.payroll_access_grants for select to authenticated
  using (user_id = (select auth.uid()) or public.is_org_admin(org_id));

create table public.payroll_access_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete no action,
  user_id uuid not null references auth.users(id) on delete no action,
  granted boolean not null,
  actor uuid not null default auth.uid(),
  reason text check (reason is null or length(reason) <= 500),
  at timestamptz not null default now());
-- Keep evidence across membership exits. Parent deletion must respect retained history.
create index payroll_access_log_org_idx on public.payroll_access_log(org_id);
create index payroll_access_log_user_idx on public.payroll_access_log(user_id);
create index payroll_access_grants_user_idx on public.payroll_access_grants(user_id);

-- Only a trusted gateway may supply claims. Never infer an actor from the grant.
create function public.end_payroll_access() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  removed record;
  initiator uuid;
begin
  for removed in
    delete from public.payroll_access_grants
    where org_id = old.org_id and user_id = old.user_id returning org_id, user_id
  loop
    initiator := auth.uid();
    if initiator is null or auth.jwt()->>'role' is distinct from 'authenticated'
       or auth.jwt()->>'sub' is distinct from initiator::text
       or not exists (select from auth.users where id = initiator) then
      raise exception 'AUDIT: grant-bearing exit requires a signed-in actor';
    end if;
    insert into public.payroll_access_log (org_id, user_id, granted, actor, reason)
    values (removed.org_id, removed.user_id, false, initiator, 'system: membership ended');
    if not found then raise exception 'AUDIT: exit was not recorded'; end if;
  end loop;
  return old;
end $$;
revoke execute on function public.end_payroll_access() from public, anon, authenticated, service_role;
create trigger end_payroll_access before delete on public.memberships
  for each row execute function public.end_payroll_access();

alter table public.payroll_access_log enable row level security;
revoke all on public.payroll_access_log from anon, authenticated;
grant select on public.payroll_access_log to authenticated;
revoke all on public.payroll_access_grants, public.payroll_access_log from service_role;
grant select on public.payroll_access_grants, public.payroll_access_log to service_role;
revoke all on sequence public.payroll_access_log_id_seq from anon, authenticated, service_role;
create policy payroll_access_log_select on public.payroll_access_log for select to authenticated using (public.is_org_admin(org_id));

-- Admin-only, reason required, never oneself, only for current members. Revoking deletes the grant at once.
create or replace function public.set_payroll_access(p_org uuid, p_user uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  locked record;
  caller uuid := auth.uid();
  authorized boolean := false;
  target_locked boolean := false;
begin
  -- Use only tuples returned by this single locking snapshot. A second lookup
  -- could silently substitute a rejoined membership after waiting for DELETE.
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change payroll access'; end if;
  for locked in
    select m.user_id, m.role from public.memberships m
    where m.org_id = p_org and m.user_id in (caller, p_user)
    order by m.user_id for update
  loop
    if locked.user_id = caller then authorized := locked.role = 'admin'; end if;
    if locked.user_id = p_user then target_locked := true; end if;
  end loop;
  if not authorized then raise exception 'Only a company admin can change payroll access'; end if;
  if p_user = auth.uid() then raise exception 'You can''t change your own payroll access'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason'; end if;
  if p_on is null then raise exception 'Specify grant or revoke'; end if;
  if p_on then
    if not target_locked then raise exception 'That person isn''t on your team'; end if;
    insert into public.payroll_access_grants (org_id, user_id, reason)
    values (p_org, p_user, left(trim(p_reason), 500))
    on conflict (org_id, user_id) do update
      set reason = excluded.reason, granted_by = caller, granted_at = now();
    insert into public.payroll_access_log (org_id, user_id, granted, actor, reason)
    values (p_org, p_user, true, caller, left(trim(p_reason), 500));
  else
    if not target_locked then raise exception 'This person has no payroll access to remove'; end if;
    with removed as (
      delete from public.payroll_access_grants where org_id = p_org and user_id = p_user
      returning org_id, user_id
    )
    insert into public.payroll_access_log (org_id, user_id, granted, actor, reason)
    select org_id, user_id, false, caller, left(trim(p_reason), 500) from removed;
    if not found then raise exception 'This person has no payroll access to remove'; end if;
  end if;
  if not found then raise exception 'AUDIT: grant was not recorded'; end if;
end $$;
revoke execute on function public.set_payroll_access(uuid, uuid, boolean, text) from public, anon, service_role;
grant execute on function public.set_payroll_access(uuid, uuid, boolean, text) to authenticated;

-- Pay: coordinators, or a payroll grant held by a CURRENT member (leaving the company ends it and removes the grant).
create or replace function public.sees_crew_pay(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_labor_coordinator(p_org)
      or exists (select 1 from public.payroll_access_grants g join public.memberships m on m.org_id = g.org_id and m.user_id = g.user_id
                 where g.org_id = p_org and g.user_id = (select auth.uid()))
$$;
-- Private notes: coordinators only. A payroll grant does NOT open notes.
create or replace function public.sees_roster_notes(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select public.is_labor_coordinator(p_org) $$;
revoke execute on function public.sees_crew_pay(uuid), public.sees_roster_notes(uuid) from public, anon, service_role;
grant execute on function public.sees_crew_pay(uuid), public.sees_roster_notes(uuid) to authenticated;

-- 2. Roster: rate columns no longer readable from the table by anyone; reads go through the functions below.
revoke select (default_rate, rate_unit) on public.labor_roster from authenticated;

create or replace function public.labor_crew(p_labor_org uuid)
 returns table(user_id uuid, full_name text, email text, phone text, role_title text, city text, skills text[], bio text,
               default_rate numeric, rate_unit text, notes text, upcoming integer, confirmed_total integer)
 language plpgsql stable security definer set search_path to '' as $function$
declare v_pay boolean := public.sees_crew_pay(p_labor_org); v_notes boolean := public.sees_roster_notes(p_labor_org);
begin
  if not public.is_member(p_labor_org) then raise exception 'Not found'; end if;
  return query
    select p.id, p.full_name, p.email, p.phone, p.role_title, p.city, p.skills, p.bio,
      case when v_pay or r.user_id = auth.uid() then r.default_rate end,
      case when v_pay or r.user_id = auth.uid() then r.rate_unit end,
      case when v_notes then r.notes end,
      (select count(*)::int from public.offers o join public.staffing_requests s on s.id = o.request_id
        where o.freelancer_id = p.id and s.labor_org = p_labor_org and o.status = 'confirmed' and s.work_date >= current_date),
      (select count(*)::int from public.offers o join public.staffing_requests s on s.id = o.request_id
        where o.freelancer_id = p.id and s.labor_org = p_labor_org and o.status = 'confirmed')
    from public.labor_roster r join public.profiles p on p.id = r.user_id
    where r.labor_org = p_labor_org
    order by p.full_name;
end $function$;

-- Own compensation: every roster member reads their own default rate for each company (never notes).
create or replace function public.my_roster_terms() returns table(labor_org uuid, company text, default_rate numeric, rate_unit text)
language sql stable security definer set search_path = '' as $$
  select r.labor_org, o.name, r.default_rate, r.rate_unit from public.labor_roster r join public.orgs o on o.id = r.labor_org
  where r.user_id = (select auth.uid()) order by o.name
$$;
revoke execute on function public.my_roster_terms() from public, anon, service_role;
grant execute on function public.my_roster_terms() to authenticated;

-- 3. Booking pay: the freelancer; the company that booked them, by the same rule in both kinds of company.
alter policy offer_pay_select on public.offer_pay using (exists (
  select 1 from public.offers o join public.staffing_requests s on s.id = o.request_id join public.events e on e.id = o.event_id
  where o.id = offer_pay.offer_id and (
    o.freelancer_id = (select auth.uid())
    or (s.labor_org <> e.production_org and public.sees_crew_pay(s.labor_org)
        and exists (select 1 from public.memberships m where m.org_id = s.labor_org and m.user_id = o.sent_by))
    or (s.labor_org = e.production_org and public.sees_crew_pay(s.labor_org)))));

-- 4. Crew invoices: the sender, coordinators, payroll (read only: recording payment stays with coordinators). Recording
--    payment and the invoice notice now follow the coordinator rule in labor companies too (below).
alter policy crew_invoices_select on public.crew_invoices
  using (user_id = (select auth.uid()) or public.sees_crew_pay(labor_org));
create or replace function public.crew_invoice_senders(p_org uuid) returns table(user_id uuid, full_name text)
language sql stable security definer set search_path to '' as $function$
  select distinct p.id, p.full_name from public.crew_invoices i join public.profiles p on p.id = i.user_id
  where i.labor_org = p_org and public.sees_crew_pay(p_org);
$function$;

create or replace function public.set_crew_invoice(p_invoice uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path to '' as $function$
declare i public.crew_invoices;
begin
  select * into i from public.crew_invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Invoice not found'; end if;
  if p_status = 'paid' then
    if not public.is_labor_coordinator(i.labor_org) then raise exception 'Only the labor company can record payment'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be marked paid'; end if;
    update public.crew_invoices set status = 'paid', paid_at = now(), paid_note = nullif(left(trim(p_note), 200), '') where id = p_invoice;
    perform public.notify_user(i.user_id, null, 'crew_paid', i.number || ' was recorded as paid', '/invoices');
  elsif p_status = 'void' then
    if i.user_id <> auth.uid() then raise exception 'Only the sender can void this invoice'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be voided'; end if;
    update public.crew_invoices set status = 'void' where id = p_invoice;
  else raise exception 'Unknown status'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.create_crew_invoice(p_offers uuid[], p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare org uuid; n int; orgs int; iid uuid; ln jsonb; tot numeric;
begin
  p_offers := array(select distinct unnest(p_offers));
  if coalesce(array_length(p_offers, 1), 0) = 0 then raise exception 'Pick the shifts to bill'; end if;
  select count(*), count(distinct b.labor_org), min(b.labor_org::text)::uuid into n, orgs, org from public.billable_hours() b where b.offer_id = any(p_offers);
  if n = 0 then raise exception 'Those shifts are not ready to bill'; end if;
  if orgs > 1 then raise exception 'Bill one labor company per invoice'; end if;
  if n <> array_length(p_offers, 1) then raise exception 'Some shifts are already billed or not approved'; end if;
  select jsonb_agg(jsonb_build_object('label', b.event_name || ' · ' || b.job_position || ' · ' || to_char(b.work_date, 'Mon DD'), 'qty', b.hours, 'rate', b.rate) order by b.work_date), sum(b.amount)
    into ln, tot from public.billable_hours() b where b.offer_id = any(p_offers);
  insert into public.crew_invoices (user_id, labor_org, lines, total, notes) values (auth.uid(), org, ln, tot, nullif(left(trim(p_notes), 1000), '')) returning id into iid;
  insert into public.crew_invoice_items (offer_id, invoice_id) select unnest(p_offers), iid
    on conflict (offer_id) do update set invoice_id = excluded.invoice_id;
  -- The amount goes only to people who see crew pay: coordinators, in both kinds of company.
  perform public.notify_coordinators(org, null, 'crew_invoice', coalesce((select full_name from public.profiles where id = auth.uid()), 'Crew') || ' sent an invoice for $' || to_char(tot, 'FM999,990.00'), '/billing');
  return iid;
end $function$;

-- 5. Labor bill rates (what a labor company charges clients): coordinators only, no longer every member.
alter policy labor_bill_rates_select on public.labor_bill_rates using (public.is_labor_coordinator(labor_org));

commit;
