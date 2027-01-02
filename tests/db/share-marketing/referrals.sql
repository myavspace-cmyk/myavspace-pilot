set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
do $test$
declare h jsonb; t jsonb;
begin
  if has_table_privilege(current_user,'public.referral_messages','SELECT') then raise exception 'Direct access'; end if;
  h := public.my_referral_history();
  if (h->>'count')::int <> 1 or h->'people'->0->>'name' <> 'Referred Two' then raise exception 'Bad history %',h; end if;
  t := public.my_referral_thread('10000000-0000-4000-8000-000000000002');
  if t->>'name' <> 'Referred Two' then raise exception 'Bad thread %',t; end if;
  perform public.send_referral_message('10000000-0000-4000-8000-000000000002','Hello!');
  if public.my_referral_thread('10000000-0000-4000-8000-000000000003') is not null then raise exception 'Unrelated thread exposed'; end if;
  begin
    perform public.send_referral_message('10000000-0000-4000-8000-000000000003','Hello');
    raise exception 'Unrelated message accepted';
  exception when others then if sqlerrm <> 'This conversation is unavailable.' then raise; end if; end;
end $test$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
do $test$
declare t jsonb;
begin
  t := public.my_referral_thread('10000000-0000-4000-8000-000000000001');
  if t->'messages'->0->>'body' <> 'Hello!' then raise exception 'Message not received %',t; end if;
  perform public.mark_referral_chat_read('10000000-0000-4000-8000-000000000001');
  perform public.send_referral_message('10000000-0000-4000-8000-000000000001','Hi back!');
  if jsonb_array_length(public.my_referral_chats()) <> 1 then raise exception 'Missing incoming chat'; end if;
end $test$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',false);
do $test$
declare d jsonb; v uuid;
begin
  if (public.my_referral_history()->>'count')::int <> 0 or
     public.my_referral_thread('10000000-0000-4000-8000-000000000001') is not null then raise exception 'Private data exposed'; end if;
  d := public.share_dashboard('staff');
  if not (d->>'enabled')::boolean then raise exception 'Staff share unavailable'; end if;
  v := public.share_record_visit((d->>'code')::uuid);
  perform set_config('test.staff_visit',v::text,false);
end $test$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
do $test$ begin
  if not public.share_claim_visit(current_setting('test.staff_visit')::uuid) then raise exception 'Staff referral not claimed'; end if;
  if public.my_referral_thread('10000000-0000-4000-8000-000000000003') is null then raise exception 'Staff chat missing'; end if;
end $test$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',false);
do $test$ begin
  if (public.my_referral_history()->>'count')::int <> 1 then raise exception 'Staff referral count'; end if;
  perform public.send_referral_message('10000000-0000-4000-8000-000000000004','Welcome!');
end $test$;
reset role;
set role anon;
do $test$ begin
  if has_function_privilege(current_user,'public.my_referral_history()','EXECUTE') or
     has_function_privilege(current_user,'public.send_referral_message(uuid,text)','EXECUTE') then raise exception 'Anonymous access'; end if;
end $test$;
reset role;
