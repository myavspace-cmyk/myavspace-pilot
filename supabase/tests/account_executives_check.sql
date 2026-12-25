-- Disposable, seeded local Supabase only. Requires the AE migration.
-- All fixture changes are rolled back. Never run against production.
begin;
create function pg_temp.ae_as(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',p_user,'role','authenticated')::text, true);
  perform set_config('role','authenticated',true);
end $$;
grant execute on function pg_temp.ae_as(uuid) to authenticated;
do $$
declare staff uuid; client uuid; other_client uuid; result jsonb; denied boolean;
begin
  select id into staff from auth.users where email='tech.sam@example.com';
  select p.id into client from public.profiles p where p.id<>staff and public.ae_client(p.id) order by p.id limit 1;
  select p.id into other_client from public.profiles p where p.id<>staff and p.id<>client and public.ae_client(p.id) order by p.id limit 1;
  if staff is null or client is null or other_client is null then raise exception 'Seeded test accounts required'; end if;
  update public.account_controls set internal_staff=true, approval='approved', blocked=false, suspended_until=null where user_id=staff;
  insert into public.ae_staff(user_id,active,permissions) values(staff,true,array['view_accounts','notes']);
  insert into public.ae_assignments(staff_id,client_id) values(staff,client);
  perform pg_temp.ae_as(staff);
  if not public.ae_access() then raise exception 'Staff access missing'; end if;
  result := public.ae_my_accounts();
  if jsonb_array_length(result->'accounts')<>1 or result->'accounts'->0->>'id'<>client::text then
    raise exception 'Assigned account isolation failed';
  end if;
  perform public.ae_update(client,'notes','Test note');
  denied := false;
  begin perform public.ae_update(client,'followups','2027-01-01'); exception when others then denied := true; end;
  if not denied then raise exception 'Unassigned permission allowed'; end if;
  denied := false;
  begin perform public.ae_update(other_client,'notes','Forbidden'); exception when others then denied := true; end;
  if not denied then raise exception 'Unassigned account write allowed'; end if;
  denied := false;
  begin perform public.ae_set_staff(staff,true,array['view_accounts']); exception when others then denied := true; end;
  if not denied then raise exception 'Staff can manage grants'; end if;
  denied := false;
  begin perform 1 from public.ae_staff; exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Direct table access allowed'; end if;
  execute 'reset role';
  update public.ae_staff set active=false where user_id=staff;
  perform pg_temp.ae_as(staff);
  if public.ae_access() then raise exception 'Revocation failed'; end if;
  denied := false;
  begin perform public.ae_my_accounts(); exception when others then denied := true; end;
  if not denied then raise exception 'Revoked account read allowed'; end if;
  execute 'reset role';
end $$;
rollback;
