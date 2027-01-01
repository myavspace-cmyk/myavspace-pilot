set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
do $test$
declare d jsonb; c uuid; v uuid;
begin
  if has_table_privilege(current_user,'public.share_links','SELECT') then raise exception 'Direct table access'; end if;
  d := public.share_dashboard('freelancer'); c := (d->>'code')::uuid;
  if not (d->>'enabled')::boolean or (d->>'actions')::int <> 0 then raise exception 'Bad dashboard'; end if;
  perform public.share_log_action(c,'copy');
  if (public.share_dashboard('freelancer')->>'actions')::int <> 1 then raise exception 'Action not recorded'; end if;
  begin
    perform public.share_admin_save('freelancer','Unauthorized',true,1);
    raise exception 'Unauthorized save accepted';
  exception when others then if sqlerrm <> 'ADMIN_DENIED' then raise; end if; end;
  v := public.share_record_visit(c);
  if public.share_claim_visit(v) then raise exception 'Self attribution'; end if;
  perform set_config('test.code',c::text,false); perform set_config('test.visit',v::text,false);
end $test$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-0000-000000000002',false);
do $test$ begin
  perform public.share_log_action(current_setting('test.code')::uuid,'email');
  if not public.share_claim_visit(current_setting('test.visit')::uuid) then raise exception 'Claim failed'; end if;
  if public.share_claim_visit(current_setting('test.visit')::uuid) then raise exception 'Duplicate claim'; end if;
end $test$;
select set_config('test.admin','yes',false);
do $test$ begin
  if (select (r->>'signups')::int from jsonb_array_elements(public.share_admin_report()) r where r->>'workstation'='freelancer') <> 1 then raise exception 'Report count'; end if;
  perform public.share_admin_save('freelancer','Updated {link}',false,1);
  if public.share_record_visit(current_setting('test.code')::uuid) is not null then raise exception 'Paused link counted'; end if;
  begin
    perform public.share_admin_save('freelancer','Stale',true,1);
    raise exception 'Stale save accepted';
  exception when others then if sqlerrm not like 'Template changed.%' then raise; end if; end;
end $test$;
reset role;
set role anon;
do $test$ begin
  if has_function_privilege(current_user,'public.share_dashboard(text)','EXECUTE') or
     has_function_privilege(current_user,'public.share_admin_report()','EXECUTE') or
     has_table_privilege(current_user,'public.share_visits','SELECT') then raise exception 'Anonymous access'; end if;
end $test$;
reset role;
