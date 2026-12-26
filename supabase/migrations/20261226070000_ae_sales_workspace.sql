-- Sales workspace for Account Executives. Review and apply through the approved migration process.
alter table public.ae_staff drop constraint ae_staff_permissions_check;
alter table public.ae_staff add constraint ae_staff_permissions_check check (
  permissions <@ array['view_accounts','notes','followups','onboarding','pipeline','outreach','quotes','commissions']::text[]
  and array_position(permissions, null) is null
  and (cardinality(permissions) = 0 or 'view_accounts' = any(permissions))
);

create or replace function public.ae_set_staff(p_user uuid, p_active boolean, p_permissions text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare old_row jsonb; perms text[] := coalesce(p_permissions, '{}');
begin
  perform public.admin_require_super(true);
  if not public.ae_eligible(p_user) then raise exception 'Choose an approved internal staff member'; end if;
  if not coalesce(perms <@ array['view_accounts','notes','followups','onboarding','pipeline','outreach','quotes','commissions']::text[],false)
     or array_position(perms,null) is not null or (cardinality(perms)>0 and not ('view_accounts'=any(perms)))
     or (p_active and cardinality(perms)=0) then raise exception 'Invalid permissions'; end if;
  select to_jsonb(s) into old_row from public.ae_staff s where user_id = p_user for update;
  insert into public.ae_staff(user_id,active,permissions) values(p_user,coalesce(p_active,false),perms)
    on conflict(user_id) do update set active=excluded.active,permissions=excluded.permissions,updated_at=now();
  perform public.admin_audit_write('ae.staff', 'user', p_user::text, old_row,
    jsonb_build_object('active',p_active,'permissions',perms), null);
end $$;

create table public.sales_rate (
  singleton boolean primary key default true check(singleton),
  bps integer not null default 0 check(bps between 0 and 10000),
  updated_at timestamptz not null default now()
);
insert into public.sales_rate(singleton,bps) values(true,0);
create table public.sales_accounts (
  org_id uuid primary key references public.orgs(id),
  owner_id uuid not null references public.ae_staff(user_id),
  updated_at timestamptz not null default now()
);
create index sales_accounts_owner on public.sales_accounts(owner_id);
create table public.sales_deals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.sales_accounts(org_id),
  name text not null check(length(name) between 1 and 160),
  stage text not null default 'prospect' check(stage in ('prospect','qualified','discovery','proposal','negotiation','won','lost')),
  amount numeric(14,2) not null default 0 check(amount between 0 and 100000000000),
  close_date date, follow_up date, notes text not null default '' check(length(notes)<=4000),
  won_owner uuid references public.ae_staff(user_id), rate_bps integer check(rate_bps between 0 and 10000),
  closed_at timestamptz, commission_reason text,
  updated_at timestamptz not null default now(),
  check ((stage='won' and amount>0 and won_owner is not null and rate_bps is not null and closed_at is not null)
      or (stage<>'won' and won_owner is null and rate_bps is null and closed_at is null))
);
create index sales_deals_org on public.sales_deals(org_id);
create table public.sales_quotes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.sales_accounts(org_id),
  title text not null check(length(title) between 1 and 160),
  items jsonb not null,
  total numeric(14,2) not null check(total > 0 and total <= 100000000000),
  valid_until date not null,
  status text not null default 'draft' check(status in ('draft','open','accepted','declined','void')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  decided_by uuid references auth.users(id),
  decided_at timestamptz
);
create table public.sales_outreach (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.sales_accounts(org_id),
  recipient uuid not null references auth.users(id),
  subject text not null check(length(subject) between 1 and 160),
  body text not null check(length(body) between 1 and 4000),
  quote_id uuid references public.sales_quotes(id),
  status text not null default 'draft' check(status in ('draft','queued')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  queued_at timestamptz
);
create table public.sales_activity (
  id bigint generated always as identity primary key,
  org_id uuid references public.orgs(id),
  actor uuid not null,
  action text not null,
  details jsonb not null default '{}',
  at timestamptz not null default now()
);
alter table public.sales_rate enable row level security;
alter table public.sales_accounts enable row level security;
alter table public.sales_deals enable row level security;
alter table public.sales_quotes enable row level security;
alter table public.sales_outreach enable row level security;
alter table public.sales_activity enable row level security;
revoke all on public.sales_rate, public.sales_accounts, public.sales_deals, public.sales_quotes, public.sales_outreach, public.sales_activity from public, anon, authenticated;
revoke all on sequence public.sales_activity_id_seq from public, anon, authenticated;
create trigger sales_activity_immutable before update or delete on public.sales_activity
  for each row execute function public.admin_audit_immutable();
create trigger sales_activity_no_truncate before truncate on public.sales_activity
  for each statement execute function public.admin_audit_immutable();

create function public.sales_can(p_org uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.ae_can(p_perm) and exists (
    select 1 from public.sales_accounts a join public.orgs o on o.id=a.org_id
    where a.org_id=p_org and a.owner_id=auth.uid() and o.kind::text='production')
$$;
create function public.sales_recipient(p_org uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m join public.orgs o on o.id=m.org_id
    join public.account_controls c on c.user_id=m.user_id join auth.users u on u.id=m.user_id
    where m.org_id=p_org and m.user_id=p_user and m.role::text='admin' and o.kind::text='production'
      and c.approval='approved' and not c.blocked and (c.suspended_until is null or c.suspended_until<=now())
      and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
$$;
create function public.sales_log(p_org uuid, p_action text, p_details jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.sales_activity(org_id,actor,action,details) values(p_org,auth.uid(),p_action,coalesce(p_details,'{}'))
$$;

create function public.sales_directory() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ae_can('view_accounts') then raise exception 'Account Executive access denied'; end if;
  return jsonb_build_object(
    'available',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.name) order by o.name)
      from public.orgs o where o.kind::text='production' and not exists
        (select 1 from public.sales_accounts a where a.org_id=o.id)
      and public.ae_can('pipeline')), '[]'::jsonb),
    'accounts',coalesce((select jsonb_agg(to_jsonb(a)||jsonb_build_object('name',o.name) order by o.name)
      from public.sales_accounts a join public.orgs o on o.id=a.org_id
      where a.owner_id=auth.uid() and o.kind::text='production'), '[]'::jsonb),
    'deals',coalesce((select jsonb_agg(((to_jsonb(d)-'rate_bps'-'commission_reason'-'won_owner') || jsonb_build_object('commission',case when public.ae_can('commissions') and d.won_owner=auth.uid() then round(d.amount*d.rate_bps/10000,2) end)) order by d.updated_at desc) from public.sales_deals d join public.sales_accounts a on a.org_id=d.org_id where a.owner_id=auth.uid() and public.ae_can('view_accounts')), '[]'::jsonb),
    'permissions',coalesce((select to_jsonb(permissions) from public.ae_staff where user_id=auth.uid()),'[]'::jsonb));
end $$;
create function public.sales_claim(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.ae_can('pipeline') or not exists(select 1 from public.orgs where id=p_org and kind::text='production')
    then raise exception 'Production account unavailable'; end if;
  insert into public.sales_accounts(org_id,owner_id) values(p_org,auth.uid());
  perform public.sales_log(p_org,'claim','{}');
end $$;

create function public.sales_deal_save(p_org uuid, p_id uuid, p_name text, p_stage text, p_amount numeric,
  p_close date, p_follow date, p_notes text) returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.sales_deals; v_id uuid; rate integer;
begin
  if not public.sales_can(p_org,'pipeline') then raise exception 'Access denied'; end if;
  perform 1 from public.sales_accounts where org_id=p_org and owner_id=auth.uid() for update;
  if not found then raise exception 'Account unavailable'; end if;
  if p_name is null or length(trim(p_name)) not between 1 and 160 or p_stage is null
    or p_stage not in ('prospect','qualified','discovery','proposal','negotiation','won','lost')
    or p_amount is null or p_amount<0 or p_amount>100000000000 or p_notes is null or length(p_notes)>4000
    then raise exception 'Invalid deal details'; end if;
  if p_stage='won' and p_amount<=0 then raise exception 'Enter a positive booked value to close won'; end if;
  if p_id is not null then
    select * into d from public.sales_deals where id=p_id and org_id=p_org for update;
    if not found or d.stage='won' then raise exception 'Deal unavailable or already closed won'; end if;
  end if;
  if p_stage='won' then select bps into rate from public.sales_rate where singleton; end if;
  if p_id is null then
    insert into public.sales_deals(org_id,name,stage,amount,close_date,follow_up,notes,won_owner,rate_bps,closed_at)
      values(p_org,trim(p_name),p_stage,p_amount,p_close,p_follow,p_notes,
        case when p_stage='won' then auth.uid() end,rate,case when p_stage='won' then now() end) returning id into v_id;
  else
    update public.sales_deals set name=trim(p_name),stage=p_stage,amount=p_amount,close_date=p_close,
      follow_up=p_follow,notes=p_notes,won_owner=case when p_stage='won' then auth.uid() end,rate_bps=rate,
      closed_at=case when p_stage='won' then now() end,updated_at=now() where id=p_id returning id into v_id;
  end if;
  perform public.sales_log(p_org,'deal.save',jsonb_build_object('id',v_id,'from',d.stage,'to',p_stage,'value',p_amount,'rate_bps',rate));
  return v_id;
end $$;

-- Validate line items on the server and calculate the total using decimal arithmetic.
create function public.sales_quote_total(p_items jsonb) returns numeric
language plpgsql immutable set search_path = '' as $$
declare item jsonb; q numeric; price numeric; total numeric := 0;
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'Invalid quote items'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Use 1 to 50 quote items'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item)<>'object' or coalesce(length(trim(item->>'description')),0) not between 1 and 200
      or coalesce(item->>'quantity','') !~ '^[0-9]{1,5}(\.[0-9]{1,2})?$'
      or coalesce(item->>'unit_price','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      then raise exception 'Invalid quote line'; end if;
    q := (item->>'quantity')::numeric; price := (item->>'unit_price')::numeric;
    if q<=0 or q>10000 or price<=0 or price>1000000000 then raise exception 'Invalid quote amounts'; end if;
    total := total + round(q*price,2);
  end loop;
  if total<=0 or total>100000000000 then raise exception 'Quote total out of range'; end if;
  return total;
end $$;
create function public.sales_quote_save(p_org uuid, p_id uuid, p_title text, p_items jsonb, p_until date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_total numeric;
begin
  if not public.sales_can(p_org,'quotes') then raise exception 'Access denied'; end if;
  if p_title is null or length(trim(p_title)) not between 1 and 160 or p_until is null or p_until<current_date
    then raise exception 'Invalid quote details'; end if;
  v_total := public.sales_quote_total(p_items);
  if p_id is null then
    insert into public.sales_quotes(org_id,title,items,total,valid_until,created_by)
      values(p_org,trim(p_title),p_items,v_total,p_until,auth.uid()) returning id into v_id;
  else
    update public.sales_quotes set title=trim(p_title),items=p_items,total=v_total,valid_until=p_until,updated_at=now()
      where id=p_id and org_id=p_org and status='draft' returning id into v_id;
    if v_id is null then raise exception 'Draft quote not found'; end if;
  end if;
  perform public.sales_log(p_org,'quote.save',jsonb_build_object('id',v_id,'total',v_total));
  return v_id;
end $$;

create function public.sales_quote_publish(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.sales_can(p_org,'quotes') then raise exception 'Access denied'; end if;
  update public.sales_quotes set status='open',updated_at=now()
    where id=p_id and org_id=p_org and status='draft' and valid_until>=current_date;
  if not found then raise exception 'Draft quote unavailable'; end if;
  perform public.sales_log(p_org,'quote.publish',jsonb_build_object('id',p_id));
end $$;

create function public.sales_quote_void(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.sales_can(p_org,'quotes') then raise exception 'Access denied'; end if;
  update public.sales_quotes set status='void',updated_at=now()
    where id=p_id and org_id=p_org and status in ('draft','open');
  if not found then raise exception 'Quote unavailable'; end if;
  perform public.sales_log(p_org,'quote.void',jsonb_build_object('id',p_id));
end $$;

create function public.sales_contacts(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.sales_can(p_org,'outreach') or public.sales_can(p_org,'quotes')) then raise exception 'Access denied'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'email',u.email) order by u.email)
    from auth.users u where public.sales_recipient(p_org,u.id)
      and public.email_allowed(u.id,'announcement')), '[]'::jsonb);
end $$;

-- Sales outreach is opt-in marketing email. The existing worker rechecks consent before delivery.
insert into public.email_types(key,label,description,category,recipients,managed_by,enabled,subject,body,button_label,sort)
values('sales_outreach','Account Executive outreach','Individual opted-in production company outreach',
  'announcement','Opted-in production company admins','app',true,'{{title}}','{{org}}','Open MyAVSpace',95);
create function public.sales_outreach_save(p_org uuid, p_id uuid, p_recipient uuid, p_subject text, p_body text, p_quote uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.sales_can(p_org,'outreach') then raise exception 'Access denied'; end if;
  if not public.sales_recipient(p_org,p_recipient) or not public.email_allowed(p_recipient,'announcement') then
    raise exception 'Choose an opted-in production company admin'; end if;
  if p_subject is null or length(trim(p_subject)) not between 1 and 160 or position('{{' in p_subject)>0
    or p_subject ~ '[\r\n]' or p_body is null or length(trim(p_body)) not between 1 and 4000 then
    raise exception 'Invalid email subject or body'; end if;
  if p_quote is not null and (not public.sales_can(p_org,'quotes') or not exists
    (select 1 from public.sales_quotes where id=p_quote and org_id=p_org and status in ('draft','open') and valid_until>=current_date))
    then raise exception 'Draft quote unavailable'; end if;
  if p_id is null then
    insert into public.sales_outreach(org_id,recipient,subject,body,quote_id,created_by)
      values(p_org,p_recipient,trim(p_subject),trim(p_body),p_quote,auth.uid()) returning id into v_id;
  else
    update public.sales_outreach set recipient=p_recipient,subject=trim(p_subject),body=trim(p_body),quote_id=p_quote
      where id=p_id and org_id=p_org and status='draft' returning id into v_id;
    if v_id is null then raise exception 'Draft email not found'; end if;
  end if;
  perform public.sales_log(p_org,'outreach.draft',jsonb_build_object('id',v_id));
  return v_id;
end $$;
create function public.sales_outreach_send(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.sales_outreach; q public.sales_quotes; body_text text;
begin
  if not public.sales_can(p_org,'outreach') then raise exception 'Access denied'; end if;
  select * into m from public.sales_outreach where id=p_id and org_id=p_org for update;
  if not found or m.status<>'draft' then raise exception 'Draft email unavailable'; end if;
  if not public.sales_recipient(p_org,m.recipient) or not public.email_allowed(m.recipient,'announcement')
    then raise exception 'Recipient no longer opted in or authorized'; end if;
  body_text := m.body;
  if m.quote_id is not null then
    if not public.sales_can(p_org,'quotes') then raise exception 'Quote access denied'; end if;
    select * into q from public.sales_quotes where id=m.quote_id and org_id=p_org for update;
    if not found or q.status not in ('draft','open') or q.valid_until<current_date then raise exception 'Quote unavailable'; end if;
    body_text := body_text || chr(10)||chr(10)||'Quote: '||q.title||' · $'||q.total::text||
      '. Review and respond in MyAVSpace under Sales quotes.';
    update public.sales_quotes set status='open',updated_at=now() where id=q.id;
  end if;
  perform public.email_enqueue('sales_outreach',m.recipient,'sales:'||m.id::text,
    jsonb_build_object('title',m.subject,'org',body_text,'link','/sales-quotes'));
  update public.sales_outreach set status='queued',queued_at=now() where id=m.id;
  perform public.sales_log(p_org,'outreach.queued',jsonb_build_object('id',m.id,'quote',m.quote_id));
end $$;

create function public.sales_detail(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.sales_accounts;
begin
  if not public.sales_can(p_org,'view_accounts') then raise exception 'Access denied'; end if;
  select * into a from public.sales_accounts where org_id=p_org;
  return jsonb_build_object('account',to_jsonb(a)||jsonb_build_object('name',(select name from public.orgs where id=p_org)),
    'permissions',(select to_jsonb(permissions) from public.ae_staff where user_id=auth.uid()),
    'deals',coalesce((select jsonb_agg((to_jsonb(d)-'rate_bps'-'commission_reason'-'won_owner') || jsonb_build_object('commission',case when public.sales_can(p_org,'commissions') and d.won_owner=auth.uid() then round(d.amount*d.rate_bps/10000,2) end) order by d.updated_at desc) from public.sales_deals d where d.org_id=p_org),'[]'::jsonb),
    'quotes',case when public.sales_can(p_org,'quotes') then coalesce((select jsonb_agg(to_jsonb(q) order by created_at desc)
      from public.sales_quotes q where q.org_id=p_org),'[]'::jsonb) else '[]'::jsonb end,
    'outreach',case when public.sales_can(p_org,'outreach') then coalesce((select jsonb_agg(to_jsonb(m)||
      jsonb_build_object('delivery',e.status) order by m.created_at desc) from public.sales_outreach m
      left join public.email_outbox e on e.idem_key='sales:'||m.id::text where m.org_id=p_org),'[]'::jsonb) else '[]'::jsonb end,
    'activity',coalesce((select jsonb_agg(to_jsonb(v)) from (select action,at from public.sales_activity
       where org_id=p_org order by id desc limit 50) v),'[]'::jsonb));
end $$;

-- Client-facing quotes are visible only to approved admins of the recipient company.
create function public.sales_client_quotes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',o.name,'title',q.title,'items',q.items,
    'total',q.total,'valid_until',q.valid_until,'status',q.status) order by q.created_at desc),'[]'::jsonb)
  from public.sales_quotes q join public.orgs o on o.id=q.org_id
  where q.status<>'draft' and public.sales_recipient(q.org_id,auth.uid())
$$;
create function public.sales_quote_decide(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.sales_quotes;
begin
  select * into q from public.sales_quotes where id=p_id for update;
  if not found or not public.sales_recipient(q.org_id,auth.uid()) or q.status<>'open'
    or q.valid_until<current_date or p_accept is null then raise exception 'Quote unavailable'; end if;
  update public.sales_quotes set status=case when p_accept then 'accepted' else 'declined' end,
    decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=q.id;
  perform public.sales_log(q.org_id,case when p_accept then 'quote.accepted' else 'quote.declined' end,
    jsonb_build_object('id',q.id));
end $$;

create function public.sales_admin_commissions() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_super(false);
  return jsonb_build_object('bps',(select bps from public.sales_rate where singleton),
    'accounts',coalesce((select jsonb_agg(jsonb_build_object('id',a.org_id,'name',o.name,'owner',p.full_name) order by o.name) from public.sales_accounts a join public.orgs o on o.id=a.org_id join public.profiles p on p.id=a.owner_id),'[]'::jsonb),
    'staff',coalesce((select jsonb_agg(jsonb_build_object('id',s.user_id,'name',p.full_name) order by p.full_name) from public.ae_staff s join public.profiles p on p.id=s.user_id where s.active and 'pipeline'=any(s.permissions) and public.ae_eligible(s.user_id)),'[]'::jsonb),
    'won',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'org',a.org_id,'name',o.name,'deal',d.name,'owner',p.full_name,
      'amount',d.amount,'bps',d.rate_bps,'commission',round(d.amount*d.rate_bps/10000,2),
      'reason',d.commission_reason) order by d.closed_at desc)
      from public.sales_deals d join public.sales_accounts a on a.org_id=d.org_id join public.orgs o on o.id=a.org_id
      join public.profiles p on p.id=d.won_owner where d.stage='won'),'[]'::jsonb));
end $$;
create function public.sales_admin_rate(p_bps integer) returns void
language plpgsql security definer set search_path = '' as $$
declare old integer;
begin
  perform public.admin_require_super(true);
  if p_bps is null or p_bps not between 0 and 10000 then raise exception 'Invalid commission rate'; end if;
  select bps into old from public.sales_rate where singleton for update;
  update public.sales_rate set bps=p_bps,updated_at=now() where singleton;
  perform public.sales_log(null,'commission.rate',jsonb_build_object('old_bps',old,'new_bps',p_bps));
  perform public.admin_audit_write('sales.rate','platform','commission',jsonb_build_object('bps',old),jsonb_build_object('bps',p_bps),null);
end $$;
create function public.sales_admin_adjust(p_deal uuid, p_bps integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare old integer; v_org uuid;
begin
  perform public.admin_require_super(true);
  if p_bps is null or p_bps not between 0 and 10000 or p_reason is null or length(trim(p_reason)) not between 3 and 500
    then raise exception 'Rate and reason required'; end if;
  select rate_bps,org_id into old,v_org from public.sales_deals where id=p_deal and stage='won' for update;
  if not found then raise exception 'Closed deal not found'; end if;
  update public.sales_deals set rate_bps=p_bps,commission_reason=trim(p_reason),updated_at=now() where id=p_deal;
  perform public.sales_log(v_org,'commission.adjust',jsonb_build_object('deal',p_deal,'old_bps',old,'new_bps',p_bps,'reason',trim(p_reason)));
  perform public.admin_audit_write('sales.adjust','deal',p_deal::text,jsonb_build_object('bps',old),
    jsonb_build_object('bps',p_bps,'reason',trim(p_reason)),null);
end $$;

create function public.sales_admin_transfer(p_org uuid, p_owner uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare old uuid;
begin
  perform public.admin_require_super(true);
  if p_reason is null or length(trim(p_reason)) not between 3 and 500 then raise exception 'A reason is required'; end if;
  if not public.ae_eligible(p_owner) or not exists(select 1 from public.ae_staff
      where user_id=p_owner and active and 'view_accounts'=any(permissions) and 'pipeline'=any(permissions))
    then raise exception 'Choose an active pipeline Account Executive'; end if;
  select owner_id into old from public.sales_accounts where org_id=p_org for update;
  if not found then raise exception 'Account unavailable'; end if;
  update public.sales_accounts set owner_id=p_owner,updated_at=now() where org_id=p_org;
  perform public.sales_log(p_org,'account.transfer',jsonb_build_object('old',old,'new',p_owner,'reason',trim(p_reason)));
  perform public.admin_audit_write('sales.transfer','org',p_org::text,jsonb_build_object('owner',old),
    jsonb_build_object('owner',p_owner,'reason',trim(p_reason)),null);
end $$;

-- Only the checked entry points may be called by signed-in users.
revoke all on function public.sales_can(uuid,text), public.sales_recipient(uuid,uuid), public.sales_log(uuid,text,jsonb),
  public.sales_quote_total(jsonb), public.sales_directory(), public.sales_claim(uuid),
  public.sales_deal_save(uuid,uuid,text,text,numeric,date,date,text), public.sales_quote_save(uuid,uuid,text,jsonb,date),
  public.sales_quote_publish(uuid,uuid), public.sales_quote_void(uuid,uuid), public.sales_contacts(uuid), public.sales_outreach_save(uuid,uuid,uuid,text,text,uuid),
  public.sales_outreach_send(uuid,uuid), public.sales_detail(uuid), public.sales_client_quotes(),
  public.sales_quote_decide(uuid,boolean), public.sales_admin_commissions(), public.sales_admin_rate(integer),
  public.sales_admin_adjust(uuid,integer,text), public.sales_admin_transfer(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sales_directory(), public.sales_claim(uuid),
  public.sales_deal_save(uuid,uuid,text,text,numeric,date,date,text), public.sales_quote_save(uuid,uuid,text,jsonb,date),
  public.sales_quote_publish(uuid,uuid), public.sales_contacts(uuid), public.sales_outreach_save(uuid,uuid,uuid,text,text,uuid),
  public.sales_outreach_send(uuid,uuid), public.sales_detail(uuid), public.sales_client_quotes(),
  public.sales_quote_decide(uuid,boolean), public.sales_admin_commissions(), public.sales_admin_rate(integer),
  public.sales_admin_adjust(uuid,integer,text), public.sales_admin_transfer(uuid,uuid,text) to authenticated;
