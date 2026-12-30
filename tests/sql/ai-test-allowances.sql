begin;
do $$
declare r jsonb;
begin
  if (select count(*) from public.ai_test_allowances) <> 6 then raise exception 'Missing grants'; end if;
  if has_table_privilege('authenticated','public.ai_test_allowances','SELECT')
    or has_table_privilege('anon','public.ai_test_allowances','SELECT')
  then raise exception 'Unexpected direct access'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000101',true);
  r := public.ai_usage_reserve('status',0);
  if r->>'status' <> 'ok' or (r->>'voice_limit')::int <> 3600 or (r->>'message_limit')::int <> 200
    or (r->>'advanced')::boolean is not true then raise exception 'Invalid test allowance: %',r; end if;
  update public.ai_test_allowances set expires_at = now() - interval '1 second'
    where user_id = '00000000-0000-4000-8000-000000000101';
  r := public.ai_usage_reserve('status',0);
  if (r->>'voice_limit')::int <> 300 or (r->>'message_limit')::int <> 20
    then raise exception 'Expired grant did not fall back: %',r; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  r := public.ai_usage_reserve('status',0);
  if (r->>'voice_limit')::int <> 300 or (r->>'message_limit')::int <> 20
    then raise exception 'Non-test allowance changed: %',r; end if;
end $$;
rollback;
