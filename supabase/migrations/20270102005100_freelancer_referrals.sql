-- Freelancer-only sharing and private conversations between attributed referrals.
begin;

-- A staff roster entry alone does not make an account a freelancer.
create function public.referral_is_freelancer(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (
    select 1 from public.labor_roster r where r.user_id=p_user and not r.staff
  );
$$;

create function public.referral_account_ok(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and public.user_email_verified(p_user) and not exists (
    select 1 from public.account_controls c where c.user_id=p_user
      and (c.approval <> 'approved' or c.blocked or c.suspended_until > now())
  );
$$;

create function public.referral_share_eligible() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_email_verified() and public.referral_account_ok(auth.uid())
    and public.referral_is_freelancer(auth.uid());
$$;

create or replace function public.share_dashboard(p_workstation text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.share_templates; c uuid;
begin
  if not public.referral_share_eligible() or p_workstation is distinct from 'freelancer' then raise exception 'Sharing is available to freelancers only.'; end if;
  select * into t from public.share_templates where workstation = p_workstation;
  if not found then raise exception 'Unknown workstation.'; end if;
  insert into public.share_links(user_id,workstation) values (auth.uid(),p_workstation)
    on conflict (user_id,workstation) do nothing;
  select code into c from public.share_links where user_id = auth.uid() and workstation = p_workstation;
  return jsonb_build_object('code',c,'body',t.body,'enabled',t.enabled,
    'actions',(select count(*) from public.share_actions where code=c),
    'visits',(select count(*) from public.share_visits where code=c),
    'signups',(select count(*) from public.share_visits where code=c and claimed_at is not null));
end $$;

create or replace function public.share_log_action(p_code uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.referral_share_eligible() or p_action not in ('copy','sms','email','native','qr') then return; end if;
  if not exists(select 1 from public.share_links l join public.share_templates t on t.workstation=l.workstation
      where l.code=p_code and l.user_id=auth.uid() and l.workstation='freelancer' and t.enabled) then return; end if;
  -- Limit accidental repeats and runaway clients.
  if exists(select 1 from public.share_actions where code=p_code and action=p_action
      and created_at > now() - interval '1 second') then return; end if;
  insert into public.share_actions(code,action) values (p_code,p_action);
end $$;

create or replace function public.share_record_visit(p_code uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not exists(select 1 from public.share_links l join public.share_templates t on t.workstation=l.workstation
      where l.code=p_code and l.workstation='freelancer' and t.enabled and public.referral_is_freelancer(l.user_id)) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_code::text, 0));
  if (select count(*) from public.share_visits where code=p_code and visited_at > now() - interval '1 minute') >= 120 then return null; end if;
  insert into public.share_visits(code) values (p_code) returning id into v;
  return v;
end $$;

create or replace function public.share_claim_visit(p_visit uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v public.share_visits; created timestamptz;
begin
  if auth.uid() is null then return false; end if;
  select created_at into created from auth.users where id=auth.uid();
  select * into v from public.share_visits where id=p_visit for update;
  if not found or v.claimed_at is not null or v.visited_at < now() - interval '30 days'
     or created is null or created < v.visited_at
     or not exists(select 1 from public.share_links l where l.code=v.code and l.workstation='freelancer' and l.user_id<>auth.uid() and public.referral_is_freelancer(l.user_id))
     or exists(select 1 from public.share_visits where claimed_by=auth.uid()) then return false; end if;
  update public.share_visits set claimed_by=auth.uid(), claimed_at=now() where id=v.id;
  return true;
end $$;

-- One row per message. Only the functions below can read or write it.
create table public.referral_messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index referral_messages_pair_idx on public.referral_messages
  (least(sender_id,recipient_id), greatest(sender_id,recipient_id), id);
create index referral_messages_sender_time_idx on public.referral_messages(sender_id,created_at);
alter table public.referral_messages enable row level security;
revoke all on public.referral_messages from public, anon, authenticated, service_role;
revoke all on sequence public.referral_messages_id_seq from public, anon, authenticated, service_role;

create function public.referral_related(p_user uuid, p_other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and p_other is not null and p_user <> p_other and exists (
    select 1 from public.share_visits v join public.share_links l on l.code=v.code
    where l.workstation='freelancer' and v.claimed_at is not null
      and ((l.user_id=p_user and v.claimed_by=p_other)
        or (l.user_id=p_other and v.claimed_by=p_user))
  );
$$;

-- Only the signed-in referrer receives names and account IDs in this list.
create function public.my_referral_history() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); people jsonb;
begin
  if not coalesce(public.my_email_verified() and public.referral_account_ok(u),false) then
    return jsonb_build_object('eligible',false,'count',0,'people','[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',v.claimed_by,
      'name',coalesce(nullif(trim(p.full_name),''),'MyAVSpace member'),'joined_at',v.claimed_at)
      order by v.claimed_at desc),'[]'::jsonb) into people
    from public.share_visits v join public.share_links l on l.code=v.code
    left join public.profiles p on p.id=v.claimed_by
    where l.user_id=u and l.workstation='freelancer' and v.claimed_by is not null and v.claimed_at is not null;
  return jsonb_build_object('eligible',public.referral_is_freelancer(u),'count',jsonb_array_length(people),'people',people);
end $$;

create function public.my_referral_chats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); result jsonb;
begin
  if not coalesce(public.my_email_verified() and public.referral_account_ok(u),false) then return '[]'::jsonb; end if;
  with peers as (
    select v.claimed_by as id from public.share_links l join public.share_visits v on v.code=l.code
      where l.user_id=u and l.workstation='freelancer' and v.claimed_by is not null and v.claimed_at is not null
    union
    select l.user_id from public.share_links l join public.share_visits v on v.code=l.code
      where v.claimed_by=u and l.workstation='freelancer' and v.claimed_at is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',coalesce(nullif(trim(p.full_name),''),'MyAVSpace member'))
    order by p.full_name nulls last),'[]'::jsonb) into result
    from peers q left join public.profiles p on p.id=q.id where q.id<>u;
  return result;
end $$;

create function public.my_referral_thread(p_other uuid, p_before bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); result jsonb;
begin
  if not coalesce(public.my_email_verified() and public.referral_account_ok(u)
      and public.referral_related(u,p_other),false) then return null; end if;
  select jsonb_build_object('name',coalesce(nullif(trim(p.full_name),''),'MyAVSpace member'),
    'messages',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (
      select id,sender_id,body,created_at from public.referral_messages
      where ((sender_id=u and recipient_id=p_other) or (sender_id=p_other and recipient_id=u))
        and (p_before is null or id < p_before)
      order by id desc limit 200
    ) m),'[]'::jsonb)) into result
    from auth.users a left join public.profiles p on p.id=a.id where a.id=p_other;
  return result;
end $$;

create function public.mark_referral_chat_read(p_other uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.my_email_verified() and public.referral_account_ok(auth.uid())
      and public.referral_related(auth.uid(),p_other),false) then return; end if;
  update public.notifications set read_at=now()
    where user_id=auth.uid() and kind='referral_message'
      and link='/messages/referrals/'||p_other and read_at is null;
end $$;

create function public.send_referral_message(p_other uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); b text := trim(p_body); sender_name text;
begin
  if not coalesce(public.my_email_verified() and public.referral_account_ok(u)
      and public.referral_account_ok(p_other) and public.referral_related(u,p_other),false) then
    raise exception 'This conversation is unavailable.';
  end if;
  if b is null or char_length(b) not between 1 and 2000 then
    raise exception 'Enter a message of up to 2000 characters.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text, 7));
  if (select count(*) from public.referral_messages where sender_id=u and created_at > now()-interval '1 minute') >= 30 then
    raise exception 'You are sending messages too fast. Wait a minute.';
  end if;
  insert into public.referral_messages(sender_id,recipient_id,body) values (u,p_other,b);
  select coalesce(nullif(trim(full_name),''),'A MyAVSpace member') into sender_name from public.profiles where id=u;
  if not exists(select 1 from public.notifications where user_id=p_other and kind='referral_message'
      and link='/messages/referrals/'||u and read_at is null) then
    perform public.notify_user(p_other,null,'referral_message',coalesce(sender_name,'A MyAVSpace member')||' sent you a message','/messages/referrals/'||u);
  end if;
end $$;

revoke all on function public.referral_is_freelancer(uuid), public.referral_account_ok(uuid),
  public.referral_share_eligible(), public.referral_related(uuid,uuid), public.my_referral_history(),
  public.my_referral_chats(), public.my_referral_thread(uuid,bigint), public.mark_referral_chat_read(uuid), public.send_referral_message(uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.referral_share_eligible(), public.my_referral_history(),
  public.my_referral_chats(), public.my_referral_thread(uuid,bigint), public.mark_referral_chat_read(uuid), public.send_referral_message(uuid,text) to authenticated;
-- Existing share RPC grants are preserved by CREATE OR REPLACE.
commit;
