-- Phase 10: Platform Settings and Integrations status.
-- Settings live in pilot_settings (already audited). Only these keys can be changed here, each validated. Registration can be paused,
-- or limited to some account types, and the database enforces it in submit_signup. Integrations are read-only status: connecting a
-- provider needs its keys added in Vercel and a code step, so there's no switch that could pretend something is connected.

create table public.rollback_platform_p10 (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_platform_p10 enable row level security;
revoke all on public.rollback_platform_p10 from anon, authenticated;
insert into public.rollback_platform_p10 (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('submit_signup');

insert into public.pilot_settings (key, value) values
  ('platform_name', 'MyAVSpace'), ('tagline', 'The workspace for live-event AV crews and companies'),
  ('support_email', ''), ('support_phone', ''), ('mailing_address', ''), ('website_url', ''),
  ('markets', '[]'), ('registration_open', 'true'), ('registration_types', '["freelancer","planner","production","labor"]'),
  ('registration_closed_message', 'New sign-ups are paused for now. Please check back soon.'), ('sms_provider', 'none')
on conflict (key) do nothing;

do $$ declare d text; begin
  d := pg_get_functiondef('public.submit_signup(text,text,text,text,text,text,text,uuid,text)'::regprocedure);
  d := replace(d, $x$if p_kind not in ('company','join','freelancer') then raise exception 'Choose what you are signing up as'; end if;$x$,
    $x$if p_kind not in ('company','join','freelancer') then raise exception 'Choose what you are signing up as'; end if;
  -- Platform Settings > Registration (Phase 10)
  if coalesce((select value from public.pilot_settings where key = 'registration_open'), 'true') <> 'true' then
    raise exception '%', coalesce(nullif((select value from public.pilot_settings where key = 'registration_closed_message'), ''), 'New sign-ups are paused.'); end if;
  if not coalesce((case p_kind when 'freelancer' then 'freelancer' when 'company' then p_company_kind when 'join' then (select o.kind::text from public.orgs o where o.id = p_org) end)
       = any(array(select jsonb_array_elements_text(coalesce((select value::jsonb from public.pilot_settings where key = 'registration_types'), '[]')))), true) then
    raise exception 'Sign-ups for this kind of account are paused right now.'; end if;$x$);
  if position('registration_open' in d) = 0 then raise exception 'could not patch submit_signup'; end if;
  execute d;
end $$;

-- Public details (contact info, registration state) for the sign-up, legal, help and maintenance pages.
create or replace function public.platform_public() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', max(value) filter (where key = 'platform_name'), 'tagline', max(value) filter (where key = 'tagline'),
    'support_email', nullif(max(value) filter (where key = 'support_email'), ''), 'support_phone', nullif(max(value) filter (where key = 'support_phone'), ''),
    'mailing_address', nullif(max(value) filter (where key = 'mailing_address'), ''), 'website_url', nullif(max(value) filter (where key = 'website_url'), ''),
    'registration_open', coalesce(max(value) filter (where key = 'registration_open'), 'true') = 'true',
    'registration_types', coalesce((max(value) filter (where key = 'registration_types'))::jsonb, '[]'),
    'registration_closed_message', max(value) filter (where key = 'registration_closed_message'))
  from public.pilot_settings $$;

create or replace function public.admin_platform() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('settings');
  return (select jsonb_object_agg(key, value) from public.pilot_settings where key in ('platform_name','tagline','support_email','support_phone','mailing_address',
    'website_url','markets','registration_open','registration_types','registration_closed_message','timezone','allow_early_checkin','allow_early_hours',
    'comm_approval_threshold','admin_mfa_required','auto_approve'))
    || jsonb_build_object('pilot_today', public.pilot_today());
end $$;

create or replace function public.admin_platform_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare k text; val text; types text[]; mk text[];
  allowed text[] := array['platform_name','tagline','support_email','support_phone','mailing_address','website_url','markets','registration_open',
    'registration_types','registration_closed_message','timezone','allow_early_checkin','allow_early_hours','comm_approval_threshold'];
begin
  perform public.admin_require_fresh('settings');
  for k in select jsonb_object_keys(p) loop
    if not k = any(allowed) then raise exception 'Unknown setting %', k; end if;
  end loop;
  if p ? 'platform_name' and length(trim(p ->> 'platform_name')) not between 2 and 60 then raise exception 'Platform name: 2 to 60 characters'; end if;
  if p ? 'tagline' and length(trim(p ->> 'tagline')) > 120 then raise exception 'Tagline: 120 characters or fewer'; end if;
  if coalesce(trim(p ->> 'support_email'), '') <> '' and trim(p ->> 'support_email') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Support email doesn''t look right'; end if;
  if length(coalesce(p ->> 'support_phone', '')) > 40 then raise exception 'Phone: 40 characters or fewer'; end if;
  if length(coalesce(p ->> 'mailing_address', '')) > 300 then raise exception 'Address: 300 characters or fewer'; end if;
  if coalesce(trim(p ->> 'website_url'), '') <> '' and trim(p ->> 'website_url') !~* '^https://[^\s]+$' then raise exception 'Website must start with https://'; end if;
  if p ? 'markets' then
    mk := array(select distinct trim(x) from jsonb_array_elements_text(p -> 'markets') x where trim(x) <> '');
    if cardinality(mk) > 200 or exists (select 1 from unnest(mk) x where length(x) > 80) then raise exception 'Markets: up to 200 cities, 80 characters each'; end if;
  end if;
  if p ? 'registration_types' then
    types := array(select jsonb_array_elements_text(p -> 'registration_types'));
    if not types <@ array['freelancer','planner','production','labor'] then raise exception 'Unknown account type'; end if;
    if cardinality(types) = 0 and coalesce(p ->> 'registration_open', 'true') = 'true' then raise exception 'Pick at least one account type, or pause registration'; end if;
  end if;
  if length(coalesce(p ->> 'registration_closed_message', '')) > 300 then raise exception 'Message: 300 characters or fewer'; end if;
  if p ? 'timezone' and not exists (select 1 from pg_catalog.pg_timezone_names where name = p ->> 'timezone') then raise exception 'Unknown time zone'; end if;
  if p ? 'comm_approval_threshold' and (p ->> 'comm_approval_threshold') !~ '^\d{1,5}$' then raise exception 'Approval threshold must be a whole number'; end if;
  if p ? 'comm_approval_threshold' and (p ->> 'comm_approval_threshold')::int not between 2 and 10000 then raise exception 'Approval threshold: 2 to 10,000'; end if;
  perform set_config('mavs.reason', 'Platform Settings', true);
  for k in select jsonb_object_keys(p) loop
    val := case
      when k in ('registration_open','allow_early_checkin','allow_early_hours') then case when (p ->> k) in ('true','false') then p ->> k else 'false' end
      when k = 'markets' then to_jsonb(mk)::text
      when k = 'registration_types' then to_jsonb(types)::text
      else left(trim(coalesce(p ->> k, '')), 300) end;
    insert into public.pilot_settings (key, value) values (k, val) on conflict (key) do update set value = excluded.value where public.pilot_settings.value is distinct from excluded.value;
  end loop;
end $$;

-- Integrations: status only. What's connected, and what's waiting for a provider.
create or replace function public.admin_integrations() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cron jsonb;
begin
  perform public.admin_require_any(array['settings','billing','communications']);
  begin
    select jsonb_build_object('last_run', max(d.start_time), 'last_status', (array_agg(d.status order by d.start_time desc))[1],
      'failed_24h', count(*) filter (where d.status = 'failed' and d.start_time > now() - interval '24 hours'))
      into cron from cron.job_run_details d join cron.job j on j.jobid = d.jobid where j.jobname = 'mavs-admin-due-jobs' and d.start_time > now() - interval '7 days';
  exception when others then cron := jsonb_build_object('error', 'unavailable');
  end;
  return jsonb_build_object(
    'payment_provider', coalesce((select value from public.pilot_settings where key = 'payment_provider'), 'none'),
    'email_provider', coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none'),
    'sms_provider', coalesce((select value from public.pilot_settings where key = 'sms_provider'), 'none'),
    'billing_held', (select count(*) from public.billing_outbox where status = 'held'),
    'email_held', (select count(*) from public.comm_deliveries where channel = 'email' and status = 'held' and not is_test),
    'phones_on_file', (select count(*) from public.profiles where coalesce(phone, '') <> ''),
    'ad_invoices_open', (select count(*) from public.ad_invoices where status = 'issued'),
    'cron', cron);
end $$;

revoke execute on function public.admin_platform(), public.admin_platform_save(jsonb), public.admin_integrations() from public, anon;
grant execute on function public.admin_platform(), public.admin_platform_save(jsonb), public.admin_integrations() to authenticated;
grant execute on function public.platform_public() to anon, authenticated;
