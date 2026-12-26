-- Run only against a fresh disposable local Supabase stack after all migrations.
-- psql -X -v ON_ERROR_STOP=1 -v disposable=yes "postgresql://postgres@127.0.0.1:54322/postgres" -f supabase/tests/ae_sales_workspace_check.sql
\set ON_ERROR_STOP 1
\if :{?disposable}
\else
  \echo 'REFUSED: disposable=yes required'
  \quit 3
\endif
begin;
select set_config('ae_check.disposable', :'disposable', true);
do $guard$
begin
  if current_setting('ae_check.disposable',true) is distinct from 'yes' or exists
    (select 1 from auth.users where email is null or email !~* '@example\.(test|com)$') then
    raise exception 'REFUSED: disposable fictional database required';
  end if;
  if to_regprocedure('public.sales_directory()') is null or exists(select 1 from public.sales_accounts) then
    raise exception 'REFUSED: fresh sales workspace required';
  end if;
end $guard$;
create temp table ae_check_guard(ok boolean) on commit drop;
\ir account_executives_fixture.sql
create function pg_temp.act(p_user uuid, p_session uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims',json_build_object('sub',p_user,'role','authenticated','session_id',p_session)::text,true);
  perform set_config('role','authenticated',true);
end $$;
grant execute on function pg_temp.act(uuid,uuid) to authenticated;
do $test$
declare staff uuid; superid uuid; client uuid; outsider uuid; org uuid := gen_random_uuid();
  other_org uuid := gen_random_uuid(); ss uuid := gen_random_uuid(); sa uuid := gen_random_uuid();
  sc uuid := gen_random_uuid(); quoteid uuid; dealid uuid; mailid uuid; j jsonb; denied boolean;
begin
  select id into staff from pg_temp.ae_fx where k='staff';
  select id into superid from pg_temp.ae_fx where k='super';
  select id into client from pg_temp.ae_fx where k='client1';
  select id into outsider from pg_temp.ae_fx where k='client2';
  insert into public.orgs(id,name,kind) values(org,'Fictional Production','production'),(other_org,'Other Production','production');
  insert into public.memberships(org_id,user_id,role) values(org,client,'admin'),(other_org,outsider,'admin');
  insert into public.ae_staff(user_id,active,permissions) values(staff,true,array['view_accounts','pipeline','outreach','quotes','commissions']);
  insert into auth.sessions(id,user_id,created_at,updated_at,aal,user_agent,ip) values
    (ss,staff,now(),now(),'aal1','SalesCheck','10.0.0.1'),(sa,superid,now(),now(),'aal2','SalesCheck','10.0.0.2'),
    (sc,client,now(),now(),'aal1','SalesCheck','10.0.0.3');
  insert into auth.mfa_amr_claims(id,session_id,created_at,updated_at,authentication_method)
    values(gen_random_uuid(),sa,now(),now(),'password');
  insert into public.comm_prefs(user_id,marketing_email) values(client,true)
    on conflict(user_id) do update set marketing_email=true,email_unsubscribed_at=null;
  perform pg_temp.act(superid,sa);
  if public.admin_session_start() <> 'ok' then raise exception 'Super session failed'; end if;
  perform public.sales_admin_rate(500);
  perform pg_temp.act(staff,ss);
  denied := false;
  begin perform public.sales_admin_rate(1000); exception when others then denied := true; end;
  if not denied then raise exception 'AE changed commission rate'; end if;
  perform public.sales_claim(org);
  denied := false;
  begin perform public.sales_detail(other_org); exception when others then denied := true; end;
  if not denied then raise exception 'Unassigned company was visible'; end if;
  dealid := public.sales_deal_save(org,null,'Test deal','won',1000,null,null,'');
  j := public.sales_detail(org);
  if (j->'deals'->0->>'commission')::numeric is distinct from 50 then raise exception 'Wrong commission'; end if;
  quoteid := public.sales_quote_save(org,null,'Test quote','[{"description":"Service","quantity":"2","unit_price":"50"}]',current_date+7);
  perform public.sales_quote_publish(org,quoteid);
  mailid := public.sales_outreach_save(org,null,client,'Quote available','Please review.',quoteid);
  perform public.sales_outreach_send(org,mailid);
  perform pg_temp.act(client,sc);
  j := public.sales_client_quotes();
  if not (j @> jsonb_build_array(jsonb_build_object('id',quoteid,'total',100))) then raise exception 'Quote missing for client'; end if;
  perform public.sales_quote_decide(quoteid,true);
  denied := false;
  begin perform public.sales_quote_decide(quoteid,false); exception when others then denied := true; end;
  if not denied then raise exception 'Quote was decided twice'; end if;
  perform pg_temp.act(superid,sa);
  perform public.sales_admin_adjust(dealid,750,'Approved adjustment');
  execute 'reset role';
  if (select rate_bps from public.sales_deals where id=dealid) <> 750 then raise exception 'Adjustment missing'; end if;
  if not exists(select 1 from public.email_outbox where idem_key='sales:'||mailid::text) then raise exception 'Outbox entry missing'; end if;
  raise notice 'Sales workspace checks passed';
end $test$;
rollback;
