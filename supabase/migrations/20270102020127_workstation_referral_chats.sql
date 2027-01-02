-- Private conversations between members and their attributed referrals across workstations.
begin;

create function public.referral_account_ok(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and public.user_email_verified(p_user) and not exists (
    select 1 from public.account_controls c where c.user_id=p_user
      and (c.approval <> 'approved' or c.blocked or c.suspended_until > now())
  );
$$;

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
    where v.claimed_at is not null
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
    where l.user_id=u and v.claimed_by is not null and v.claimed_at is not null;
  return jsonb_build_object('eligible',true,'count',jsonb_array_length(people),'people',people);
end $$;

create function public.my_referral_chats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); result jsonb;
begin
  if not coalesce(public.my_email_verified() and public.referral_account_ok(u),false) then return '[]'::jsonb; end if;
  with peers as (
    select v.claimed_by as id from public.share_links l join public.share_visits v on v.code=l.code
      where l.user_id=u and v.claimed_by is not null and v.claimed_at is not null
    union
    select l.user_id from public.share_links l join public.share_visits v on v.code=l.code
      where v.claimed_by=u and v.claimed_at is not null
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

revoke all on function public.referral_account_ok(uuid),
  public.referral_related(uuid,uuid), public.my_referral_history(),
  public.my_referral_chats(), public.my_referral_thread(uuid,bigint), public.mark_referral_chat_read(uuid), public.send_referral_message(uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.my_referral_history(),
  public.my_referral_chats(), public.my_referral_thread(uuid,bigint), public.mark_referral_chat_read(uuid), public.send_referral_message(uuid,text) to authenticated;
-- Existing workstation share links and templates continue to use the original share RPCs.
commit;
