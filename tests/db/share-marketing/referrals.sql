set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
do $test$
declare h jsonb; t jsonb;
begin
  if not public.referral_share_eligible() then raise exception 'Freelancer not eligible'; end if;
  if has_table_privilege(current_user,'public.referral_messages','SELECT') then raise exception 'Direct access'; end if;
  begin
    perform public.share_dashboard('staff');
    raise exception 'Staff template accepted';
  exception when others then if sqlerrm <> 'Sharing is available to freelancers only.' then raise; end if; end;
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
do $test$ begin
  if public.referral_share_eligible() then raise exception 'Staff eligible'; end if;
  if (public.my_referral_history()->>'count')::int <> 0 or
     public.my_referral_thread('10000000-0000-4000-8000-000000000001') is not null then raise exception 'Private data exposed'; end if;
  begin
    perform public.share_dashboard('freelancer');
    raise exception 'Staff sharing accepted';
  exception when others then if sqlerrm <> 'Sharing is available to freelancers only.' then raise; end if; end;
end $test$;
reset role;
set role anon;
do $test$ begin
  if has_function_privilege(current_user,'public.my_referral_history()','EXECUTE') or
     has_function_privilege(current_user,'public.send_referral_message(uuid,text)','EXECUTE') then raise exception 'Anonymous access'; end if;
end $test$;
reset role;
