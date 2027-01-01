-- Run only against the disposable fixture.
update public.org_branding_switch set enabled = true;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', false);
do $test$
declare
  org uuid := '10000000-0000-4000-8000-000000000001';
  v bigint;
begin
  if has_table_privilege(current_user, 'public.org_branding_dark_logo', 'SELECT') then raise exception 'Direct table access'; end if;
  v := public.set_org_branding_themes(org, 0, '#8208c9', null,
    p_dark_rgba => decode('ffffffff','hex'), p_dark_width => 1, p_dark_height => 1);
  if v <> 1 then raise exception 'Unexpected version'; end if;
  if not exists(select 1 from public.get_org_branding_themes(org) where has_dark_logo and not has_logo and dark_logo_version = 1)
    then raise exception 'Dark logo metadata missing'; end if;
  if not exists(select 1 from public.get_org_dark_logo(org, null) where logo_rgba = decode('ffffffff','hex'))
    then raise exception 'Dark pixels missing'; end if;
  if not exists(select 1 from public.get_org_dark_logo(org, 1) where logo_rgba is null)
    then raise exception 'Version check failed'; end if;
  begin
    perform public.set_org_branding_themes(org, 1, null, null,
      p_dark_rgba => decode('ff','hex'), p_dark_width => 1, p_dark_height => 1);
    raise exception 'Malformed pixels accepted';
  exception when others then
    if sqlerrm not like 'Dark logo:%' then raise; end if;
  end;
  begin
    perform public.set_org_branding_themes(org, 0, null, null, p_clear_dark => true);
    raise exception 'Stale version accepted';
  exception when others then
    if sqlerrm not like 'Someone else changed%' then raise; end if;
  end;
end $test$;

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
do $test$ begin
  if not exists(select 1 from public.get_org_dark_logo('10000000-0000-4000-8000-000000000001', null))
    then raise exception 'Member cannot read logo'; end if;
  begin
    perform public.set_org_branding_themes('10000000-0000-4000-8000-000000000001', 1, null, null, p_clear_dark => true);
    raise exception 'Member wrote branding';
  exception when others then
    if sqlerrm <> 'Only a company admin can change its branding' then raise; end if;
  end;
end $test$;

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000003', false);
do $test$ begin
  if exists(select 1 from public.get_org_dark_logo('10000000-0000-4000-8000-000000000001', null))
     or exists(select 1 from public.get_org_branding_themes('10000000-0000-4000-8000-000000000001'))
    then raise exception 'Cross-company disclosure'; end if;
  begin
    perform public.set_org_branding_themes('10000000-0000-4000-8000-000000000001', 1, null, null, p_clear_dark => true);
    raise exception 'Cross-company write';
  exception when others then
    if sqlerrm <> 'Only a company admin can change its branding' then raise; end if;
  end;
end $test$;

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', false);
do $test$ begin
  perform public.set_org_branding_themes('10000000-0000-4000-8000-000000000001', 1, '#8208c9', null, p_clear_dark => true);
  if exists(select 1 from public.get_org_dark_logo('10000000-0000-4000-8000-000000000001', null))
    then raise exception 'Dark logo was not removed'; end if;
end $test$;
reset role;
update public.org_branding_switch set enabled = false;
set role authenticated;
do $test$ begin
  if exists(select 1 from public.get_org_branding_themes('10000000-0000-4000-8000-000000000001'))
    then raise exception 'Disabled branding is visible'; end if;
end $test$;
reset role;
