-- LOCAL DISPOSABLE DATABASE ONLY. Run after migrations with:
-- psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -v test_user=<seeded-active-user-uuid> -f tests/sql/ai-usage-local.sql
-- All fixture changes are rolled back. Use an active account with an eligible plan.
begin;
select set_config('mavs.test_user', :'test_user', true);
select set_config('request.jwt.claim.sub', :'test_user', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', :'test_user', 'role', 'authenticated')::text, true);
delete from public.ai_usage_monthly where user_id = current_setting('mavs.test_user')::uuid;
update public.plans set limits = limits || '{"ai_voice_minutes":1,"ai_text_messages":10,"ai_advanced":0}'::jsonb;
do $$
declare r jsonb; i integer;
begin
  if has_table_privilege('authenticated', 'public.ai_usage_monthly', 'SELECT')
     or has_table_privilege('anon', 'public.ai_usage_monthly', 'INSERT')
     or has_function_privilege('anon', 'public.ai_usage_reserve(text,integer)', 'EXECUTE')
  then raise exception 'Usage permissions are too broad'; end if;
  r := public.ai_usage_reserve('status', 0);
  if r->>'status' <> 'ok' then raise exception 'Fixture has no eligible plan: %', r; end if;
  for i in 1..4 loop
    r := public.ai_usage_reserve('voice', 15);
    if r->>'status' <> 'ok' then raise exception 'Voice reservation failed: %', r; end if;
  end loop;
  r := public.ai_usage_reserve('voice', 1);
  if r->>'status' <> 'limit' or (r->>'voice_seconds')::integer <> 60
    then raise exception 'Voice limit not enforced: %', r; end if;
  for i in 1..6 loop
    r := public.ai_usage_reserve('text', 0);
    if r->>'status' <> 'ok' then raise exception 'Text reservation failed: %', r; end if;
  end loop;
  r := public.ai_usage_reserve('text', 0);
  if r->>'status' <> 'limit' or (r->>'messages')::integer <> 10
    then raise exception 'Message limit not enforced: %', r; end if;
end $$;
rollback;
