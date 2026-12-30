begin;
do $$
declare
  g uuid := '00000000-0000-4000-8000-000000000200';
  req uuid := '00000000-0000-4000-8000-000000000201';
  req2 uuid := '00000000-0000-4000-8000-000000000202';
  h text := repeat('a',43);
  r jsonb; id1 uuid; id2 uuid;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  insert into public.agent_paid_entitlements(payer,payment_reference,valid_until)
    values ('00000000-0000-4000-8000-000000000010','test-payment',now()+interval '1 day');
  if not public.agent_grant_create(g,'client',h) then raise exception 'Grant creation failed'; end if;
  if not public.agent_grant_consume(g,h,'client') then raise exception 'Grant consume failed'; end if;
  r := public.agent_action_start(g,req,'set_task_done','{"done":true}',h,false);
  if r is null or r->>'status' <> 'running' or r->>'created' <> 'true' then raise exception 'Start failed: %',r; end if;
  id1 := (r->>'id')::uuid;
  r := public.agent_action_start(g,req,'set_task_done','{"done":true}',h,false);
  if r->>'created' <> 'false' or (r->>'id')::uuid <> id1 then raise exception 'Duplicate not detected'; end if;
  r := public.agent_action_start(g,req,'set_task_done','{"done":false}',repeat('b',43),false);
  if r is not null then raise exception 'Mismatched retry accepted'; end if;
  if not public.agent_action_finish(id1,true) then raise exception 'Finish failed'; end if;
  r := public.agent_action_start(g,req2,'respond_offer','{"accept":true}',h,true);
  id2 := (r->>'id')::uuid;
  if r->>'status' <> 'pending' then raise exception 'Review missing'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  if public.agent_action_claim(id2) is not null or public.agent_action_finish(id1,true) then raise exception 'Cross-user action access'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  if not public.agent_grant_revoke(g) then raise exception 'Revoke failed'; end if;
  if public.agent_action_claim(id2) is not null then raise exception 'Revoked grant claimed'; end if;
  if has_table_privilege('authenticated','public.agent_action_log','INSERT')
    or has_table_privilege('anon','public.agent_action_log','SELECT') then raise exception 'Unexpected ledger access'; end if;
end $$;
rollback;
