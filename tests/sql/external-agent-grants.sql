begin;
do $$
declare g uuid := '00000000-0000-4000-8000-000000000100'; h text := repeat('a',43);
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  if public.agent_paid_entitled() or public.agent_grant_create(g,'client',h) then raise exception 'Free access allowed'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  if public.agent_paid_entitled() then raise exception 'Sandbox selection unlocked paid access'; end if;
  insert into public.agent_paid_entitlements(payer,payment_reference,valid_until)
    values ('00000000-0000-4000-8000-000000000010','test-payment',now()+interval '1 day');
  if not public.agent_paid_entitled() or not public.agent_grant_create(g,'client',h) then raise exception 'Paid grant failed'; end if;
  if public.agent_grant_valid(g) then raise exception 'Unconsumed code accepted'; end if;
  if not public.agent_grant_consume(g,h,'client') or public.agent_grant_consume(g,h,'client') then raise exception 'Code replay'; end if;
  if not public.agent_grant_valid(g) or not public.agent_grant_take(g) then raise exception 'Grant not usable'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  if public.agent_grant_valid(g) or public.agent_grant_revoke(g) then raise exception 'Cross-user access'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  update public.sandbox_plans set status = 'canceled';
  if public.agent_grant_valid(g) then raise exception 'Canceled plan retained access'; end if;
  update public.sandbox_plans set status = 'active';
  if not public.agent_grant_revoke(g) then raise exception 'Revocation failed'; end if;
  if public.agent_grant_valid(g) then raise exception 'Revoked grant still valid'; end if;
  if has_table_privilege('authenticated','public.agent_connection_grants','INSERT')
    or has_table_privilege('anon','public.agent_connection_grants','SELECT') then raise exception 'Unexpected table access'; end if;
end $$;
rollback;
