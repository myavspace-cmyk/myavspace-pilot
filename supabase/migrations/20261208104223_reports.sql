-- Phase 8: Reports & Analytics and the Revenue overview. Read-only: real rows only, nothing estimated except where labelled
-- ("would bill" / "fees that would apply"), and nothing is ever counted as collected while no payment provider is connected.

-- Counts (or sums) per week/month bucket, aligned to the buckets list. Not callable by members.
create or replace function public.rpt_series(g text, f timestamptz, t timestamptz, ts timestamptz[], vals numeric[] default null) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(round(coalesce(x.v, 0), 2) order by b.b), '[]')
  from generate_series(date_trunc(g, f), date_trunc(g, t - interval '1 second'), ('1 ' || g)::interval) b(b)
  left join (select date_trunc(g, u.ts) k, sum(coalesce(u.v, 1)) v
             from unnest(ts, coalesce(vals, array_fill(null::numeric, array[cardinality(ts)]))) u(ts, v)
             where u.ts >= f and u.ts < t group by 1) x on x.k = b.b $$;

create or replace function public.admin_reports(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g text; f timestamptz; t timestamptz;
begin
  perform public.admin_require('analytics');
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Pick a start and end date'; end if;
  if p_to - p_from > 1100 then raise exception 'Pick a range of three years or less'; end if;
  g := case when p_to - p_from <= 120 then 'week' else 'month' end;
  f := p_from::timestamptz; t := (p_to + 1)::timestamptz;
  return jsonb_build_object('grain', g, 'from', p_from, 'to', p_to,
    'buckets', (select jsonb_agg(to_char(b, 'YYYY-MM-DD') order by b) from generate_series(date_trunc(g, f), date_trunc(g, t - interval '1 second'), ('1 ' || g)::interval) b),
    -- Growth
    'signups', public.rpt_series(g, f, t, array(select created_at from auth.users where deleted_at is null)),
    'accounts_by_category', (select jsonb_object_agg(c, n) from (select public.account_category(id) c, count(*) n from auth.users where deleted_at is null group by 1) z),
    'new_by_category', coalesce((select jsonb_object_agg(c, n) from (select public.account_category(id) c, count(*) n from auth.users
        where deleted_at is null and created_at >= f and created_at < t group by 1) z), '{}'),
    'requests', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.signup_requests where created_at >= f and created_at < t group by 1) z), '{}'),
    'total_accounts', (select count(*) from auth.users where deleted_at is null),
    -- Memberships
    'plan_mix', coalesce((select jsonb_agg(jsonb_build_object('plan', coalesce(p.name, sp.plan), 'status', sp.status, 'n', n, 'paid', coalesce(p.monthly_price, 0) > 0) order by n desc)
        from (select plan, status, count(*) n from public.sandbox_plans group by 1, 2) sp left join public.plans p on p.code = sp.plan), '[]'),
    'payers_without_plan', (select count(*) from (select distinct coalesce((select x.org_id from public.memberships x where x.user_id = u.id order by x.org_id limit 1), u.id) payer
        from auth.users u where u.deleted_at is null) q where not exists (select 1 from public.sandbox_plans sp where sp.payer = q.payer and sp.status in ('active','trial','paused'))),
    'promo_redemptions', (select count(*) from public.promo_redemptions where at >= f and at < t),
    -- Marketplace and work
    'offers_sent', public.rpt_series(g, f, t, array(select sent_at from public.offers where sent_at is not null)),
    'offers_confirmed', public.rpt_series(g, f, t, array(select coalesce(responded_at, sent_at) from public.offers where status::text in ('accepted','confirmed'))),
    'gigs', public.rpt_series(g, f, t, array(select created_at from public.gigs)),
    'gig_applications', public.rpt_series(g, f, t, array(select created_at from public.gig_applications)),
    'jobs', public.rpt_series(g, f, t, array(select created_at from public.jobs)),
    'job_applications', public.rpt_series(g, f, t, array(select created_at from public.job_applications)),
    'quote_requests', public.rpt_series(g, f, t, array(select created_at from public.quote_requests)),
    'rental_requests', public.rpt_series(g, f, t, array(select created_at from public.rental_requests)),
    'events', public.rpt_series(g, f, t, array(select created_at from public.events)),
    'class_registrations', public.rpt_series(g, f, t, array(select created_at from public.class_registrations)),
    'hours', (with w as (select coalesce(sr.work_date, wh.submitted_at::date)::timestamptz d, wh.hours from public.worked_hours wh
        left join public.offers o on o.id = wh.offer_id left join public.staffing_requests sr on sr.id = o.request_id where wh.status = 'approved' and wh.hours is not null)
      select public.rpt_series(g, f, t, coalesce(array_agg(d), '{}'), coalesce(array_agg(hours::numeric), '{}')) from w),
    'hours_submitted', (select coalesce(sum(wh.hours), 0) from public.worked_hours wh where wh.status <> 'approved' and wh.submitted_at >= f and wh.submitted_at < t),
    'crew_requested', (select public.rpt_series(g, f, t, coalesce(array_agg(work_date::timestamptz), '{}'), coalesce(array_agg(headcount::numeric), '{}'))
        from public.staffing_requests where work_date is not null),
    -- Skills
    'quiz_attempts', public.rpt_series(g, f, t, array(select created_at from public.quiz_attempts)),
    'quiz_passes', public.rpt_series(g, f, t, array(select created_at from public.quiz_attempts where passed)),
    'quiz_by_position', coalesce((select jsonb_agg(jsonb_build_object('position', coalesce(p.acronym || ' · ', '') || p.title, 'attempts', n, 'passed', ok) order by n desc)
        from (select position_id, count(*) n, count(*) filter (where passed) ok from public.quiz_attempts where created_at >= f and created_at < t group by 1 order by 2 desc limit 10) q
        join public.av_positions p on p.id = q.position_id), '[]'),
    'gear_quizzes', (select jsonb_build_object('done', count(*), 'passed', count(*) filter (where passed)) from public.gear_quiz_sessions where finished_at >= f and finished_at < t),
    'certs_verified', (select count(*) from public.user_certifications where verified_at >= f and verified_at < t),
    -- Ads and messages
    'ad_impressions', public.rpt_series(g, f, t, array(select at from public.ad_impressions)),
    'ad_clicks', public.rpt_series(g, f, t, array(select clicked_at from public.ad_impressions where clicked_at is not null)),
    'messages', (select jsonb_build_object('sent', count(distinct m.id), 'delivered', count(d.id) filter (where d.channel = 'in_app' and d.status = 'delivered'),
        'read', count(d.id) filter (where d.read_at is not null)) from public.comm_messages m left join public.comm_deliveries d on d.message_id = m.id and not d.is_test
        where m.sent_at >= f and m.sent_at < t),
    -- Community
    'posts', public.rpt_series(g, f, t, array(select created_at from public.posts where removed_at is null)),
    'suggestions', (select count(*) from public.suggestions where created_at >= f and created_at < t and removed_at is null),
    'suggestion_votes', (select count(*) from public.suggestion_votes where created_at >= f and created_at < t and withdrawn_at is null));
end $$;

-- Revenue overview. Collected is always 0 until a payment provider is connected; everything else is labelled as recorded or would-bill.
create or replace function public.admin_revenue(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f timestamptz; t timestamptz; today date := public.pilot_today();
begin
  perform public.admin_require('billing');
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Pick a start and end date'; end if;
  f := p_from::timestamptz; t := (p_to + 1)::timestamptz;
  return jsonb_build_object(
    'provider', coalesce((select value from public.pilot_settings where key = 'payment_provider'), 'none'),
    'collected', 0,
    -- What memberships would bill each month at today's settings (paid, active, not complimentary, discounts applied).
    'membership', (select jsonb_build_object(
        'paying', count(*) filter (where monthly > 0 and not comp),
        'monthly', coalesce(round(sum(monthly) filter (where not comp), 2), 0),
        'trials', (select count(*) from public.sandbox_plans where status = 'trial'),
        'complimentary', count(*) filter (where comp),
        'paused', (select count(*) from public.sandbox_plans where status = 'paused'),
        'by_plan', coalesce((select jsonb_agg(jsonb_build_object('plan', plan, 'n', n, 'monthly', m) order by m desc) from (
            select coalesce(pl.name, x.plan) plan, count(*) n, round(sum(x.monthly) filter (where not x.comp), 2) m from (
              select sp.plan, (sp.comp_until is not null and sp.comp_until >= today) comp,
                greatest(0, (coalesce(sp.locked_price, case when sp.billing_interval = 'year' then p.annual_price else p.monthly_price end, 0)
                  / case when sp.billing_interval = 'year' then 12 else 1 end)
                  * (1 - case when sp.discount_until is null or sp.discount_until >= today then coalesce(sp.discount_pct, 0) else 0 end / 100)
                  - case when sp.discount_until is null or sp.discount_until >= today then coalesce(sp.discount_amount, 0) else 0 end) monthly
              from public.sandbox_plans sp left join public.plans p on p.code = sp.plan where sp.status = 'active') x
            left join public.plans pl on pl.code = x.plan group by 1) z), '[]'))
      from (select (sp.comp_until is not null and sp.comp_until >= today) comp,
              greatest(0, (coalesce(sp.locked_price, case when sp.billing_interval = 'year' then p.annual_price else p.monthly_price end, 0)
                / case when sp.billing_interval = 'year' then 12 else 1 end)
                * (1 - case when sp.discount_until is null or sp.discount_until >= today then coalesce(sp.discount_pct, 0) else 0 end / 100)
                - case when sp.discount_until is null or sp.discount_until >= today then coalesce(sp.discount_amount, 0) else 0 end) monthly
            from public.sandbox_plans sp left join public.plans p on p.code = sp.plan where sp.status = 'active') s),
    'billing_queue_held', (select count(*) from public.billing_outbox where status = 'held'),
    -- Money moving between members, as recorded in MyAVSpace (not processed by MyAVSpace).
    'marketplace', jsonb_build_object(
      'client_invoices_sent', (select coalesce(sum(total), 0) from public.invoices where sent_at >= f and sent_at < t and voided_at is null),
      'client_invoices_marked_paid', (select coalesce(sum(total), 0) from public.invoices where paid_at >= f and paid_at < t and voided_at is null),
      'labor_invoices', (select coalesce(sum(total), 0) from public.labor_invoices where created_at >= f and created_at < t and status <> 'void'),
      'crew_invoices', (select coalesce(sum(total), 0) from public.crew_invoices where created_at >= f and created_at < t and status <> 'void'),
      'fees_would_apply', (select coalesce(sum((public.platform_fee(e.production_org, 'completed_payment', i.total, 0) ->> 'fee')::numeric), 0)
          from public.invoices i join public.events e on e.id = i.event_id where i.paid_at >= f and i.paid_at < t and i.voided_at is null and e.production_org is not null)),
    'ads', jsonb_build_object(
      'agreements_signed', (select coalesce(sum(total), 0) from public.ad_agreements where status in ('active','ended') and coalesce(signed_on, created_at::date) between p_from and p_to),
      'invoiced', (select coalesce(sum(amount), 0) from public.ad_invoices where issued_on between p_from and p_to and status <> 'void'),
      'outstanding', (select coalesce(sum(amount), 0) from public.ad_invoices where status = 'issued')));
end $$;

revoke execute on function public.rpt_series(text,timestamptz,timestamptz,timestamptz[],numeric[]) from public, anon, authenticated;
revoke execute on function public.admin_reports(date,date), public.admin_revenue(date,date) from public, anon;
grant execute on function public.admin_reports(date,date), public.admin_revenue(date,date) to authenticated;

-- Report exports are logged too (analytics admins included).
create or replace function public.admin_log_export(p_what text, p_count int, p_filters jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['accounts','billing','support','analytics']);
  perform public.admin_audit_write('export.' || left(p_what, 40), 'export', null, null, jsonb_build_object('rows', p_count, 'filters', p_filters), null);
end $$;
