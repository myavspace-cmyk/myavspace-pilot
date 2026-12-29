-- Fix for 20261230020000_test_accounts: pilot_invites requires an invite to name a company, or be independent or a
-- platform admin (pilot_invites_check). Sample invites are now marked independent; their company is set in
-- test_account_finish. Only test_account_authorize changes; grants are kept by create or replace.
create or replace function public.test_account_authorize(p_action text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; out jsonb;
begin
  if p_action = 'setup' then
    perform public.admin_require_super(true);
    -- Each sample address is pre-invited (the pilot's account gate) as independent, with no company: the company comes in finish.
    insert into public.pilot_invites (email, full_name, invited_by, independent)
      select x.email, x.full_name, auth.uid(), true from public.test_account_catalog() x
      where not exists (select 1 from public.test_accounts t where t.ws_key = x.ws_key)
      on conflict (email) do nothing;
    select coalesce(jsonb_agg(jsonb_build_object('key', x.ws_key, 'email', x.email)), '[]'::jsonb) into out
      from public.test_account_catalog() x where not exists (select 1 from public.test_accounts t where t.ws_key = x.ws_key);
    perform public.admin_audit_write('test_accounts.setup', 'test_accounts', null, null, jsonb_build_object('missing', out), null);
    return jsonb_build_object('by', auth.uid(), 'missing', out);
  elsif p_action = 'switch' then
    perform public.admin_require_fresh('support');
    select x.*, t.user_id into c from public.test_account_catalog() x join public.test_accounts t on t.ws_key = x.ws_key where x.ws_key = p_key;
    if c.user_id is null then raise exception 'That test account is not set up yet'; end if;
    perform public.admin_audit_write('test_accounts.switch', 'user', c.user_id::text, null, jsonb_build_object('workstation', p_key), null);
    return jsonb_build_object('email', c.email);
  end if;
  raise exception 'Unknown action';
end $$;
