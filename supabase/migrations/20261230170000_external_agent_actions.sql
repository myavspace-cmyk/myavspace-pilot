-- Standing action consent is carried only in server-sealed OAuth tokens.
-- This ledger prevents duplicate execution and records the result for the user.
create table public.agent_action_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  grant_id uuid not null references public.agent_connection_grants(id) on delete cascade,
  request_id uuid not null,
  action text not null,
  payload jsonb not null,
  payload_hash text not null,
  status text not null check (status in ('pending','running','succeeded','review','rejected')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  finished_at timestamptz,
  unique (grant_id,request_id)
);
alter table public.agent_action_log enable row level security;
revoke all on public.agent_action_log from public, anon, authenticated;
grant select (id,user_id,grant_id,request_id,action,payload,status,created_at,expires_at,finished_at)
  on public.agent_action_log to authenticated;
create policy agent_action_log_own on public.agent_action_log for select to authenticated using (user_id = auth.uid());

create function public.agent_action_start(p_grant uuid,p_request uuid,p_action text,p_payload jsonb,p_hash text,p_review boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_status text; v_hash text; v_action text;
begin
  if auth.uid() is null or not public.agent_grant_valid(p_grant)
    or p_request is null or p_action is null or p_action !~ '^[a-z_]{1,64}$'
    or p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 8192
    or p_hash is null or p_hash !~ '^[A-Za-z0-9_-]{43}$' or p_review is null
  then return null; end if;
  -- Serialize new requests from this user, including rate and duplicate checks.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,1));
  select id,status,payload_hash,action into v_id,v_status,v_hash,v_action from public.agent_action_log
    where grant_id = p_grant and request_id = p_request and user_id = auth.uid();
  if found then
    if v_hash <> p_hash or v_action <> p_action then return null; end if;
    return jsonb_build_object('id',v_id,'status',v_status,'created',false);
  end if;
  if (select count(*) from public.agent_action_log where user_id = auth.uid()
      and created_at > now() - interval '1 minute') >= 20 then return null; end if;
  insert into public.agent_action_log(user_id,grant_id,request_id,action,payload,payload_hash,status)
    values(auth.uid(),p_grant,p_request,p_action,p_payload,p_hash,case when p_review then 'pending' else 'running' end)
    returning id,status into v_id,v_status;
  return jsonb_build_object('id',v_id,'status',v_status,'created',true);
end $$;
create function public.agent_action_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.agent_action_log;
begin
  select * into r from public.agent_action_log where id = p_id and user_id = auth.uid() for update;
  if not found or r.status <> 'pending' or r.expires_at <= now() or not public.agent_grant_valid(r.grant_id)
    then return null; end if;
  update public.agent_action_log set status = 'running' where id = p_id;
  return jsonb_build_object('action',r.action,'payload',r.payload);
end $$;
create function public.agent_action_finish(p_id uuid,p_success boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.agent_action_log set status = case when p_success then 'succeeded' else 'review' end, finished_at = now()
    where id = p_id and user_id = auth.uid() and status = 'running';
  return found;
end $$;
create function public.agent_action_reject(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.agent_action_log set status = 'rejected', finished_at = now()
    where id = p_id and user_id = auth.uid() and status = 'pending';
  return found;
end $$;
revoke all on function public.agent_action_start(uuid,uuid,text,jsonb,text,boolean) from public,anon;
revoke all on function public.agent_action_claim(uuid) from public,anon;
revoke all on function public.agent_action_finish(uuid,boolean) from public,anon;
revoke all on function public.agent_action_reject(uuid) from public,anon;
grant execute on function public.agent_action_start(uuid,uuid,text,jsonb,text,boolean) to authenticated;
grant execute on function public.agent_action_claim(uuid) to authenticated;
grant execute on function public.agent_action_finish(uuid,boolean) to authenticated;
grant execute on function public.agent_action_reject(uuid) to authenticated;
