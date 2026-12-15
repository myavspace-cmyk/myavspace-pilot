-- reports_fix_hours: exactly the statement production recorded for this migration (supabase_migrations.schema_migrations),
-- restored by the history reconciliation (#51). Its definition is also in the reports migration; re-applying it is harmless.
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
    'signups', public.rpt_series(g, f, t, array(select created_at from auth.users where deleted_at is null)),
    'accounts_by_category', (select jsonb_object_agg(c, n) from (select public.account_category(id) c, count(*) n from auth.users where deleted_at is null group by 1) z),
    'new_by_category', coalesce((select jsonb_object_agg(c, n) from (select public.account_category(id) c, count(*) n from auth.users
        where deleted_at is null and created_at >= f and created_at < t group by 1) z), '{}'),
    'requests', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.signup_requests where created_at >= f and created_at < t group by 1) z), '{}'),
    'total_accounts', (select count(*) from auth.users where deleted_at is null),
    'plan_mix', coalesce((select jsonb_agg(jsonb_build_object('plan', coalesce(p.name, sp.plan), 'status', sp.status, 'n', n, 'paid', coalesce(p.monthly_price, 0) > 0) order by n desc)
        from (select plan, status, count(*) n from public.sandbox_plans group by 1, 2) sp left join public.plans p on p.code = sp.plan), '[]'),
    'payers_without_plan', (select count(*) from (select distinct coalesce((select x.org_id from public.memberships x where x.user_id = u.id order by x.org_id limit 1), u.id) payer
        from auth.users u where u.deleted_at is null) q where not exists (select 1 from public.sandbox_plans sp where sp.payer = q.payer and sp.status in ('active','trial','paused'))),
    'promo_redemptions', (select count(*) from public.promo_redemptions where at >= f and at < t),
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
    'quiz_attempts', public.rpt_series(g, f, t, array(select created_at from public.quiz_attempts)),
    'quiz_passes', public.rpt_series(g, f, t, array(select created_at from public.quiz_attempts where passed)),
    'quiz_by_position', coalesce((select jsonb_agg(jsonb_build_object('position', coalesce(p.acronym || ' · ', '') || p.title, 'attempts', n, 'passed', ok) order by n desc)
        from (select position_id, count(*) n, count(*) filter (where passed) ok from public.quiz_attempts where created_at >= f and created_at < t group by 1 order by 2 desc limit 10) q
        join public.av_positions p on p.id = q.position_id), '[]'),
    'gear_quizzes', (select jsonb_build_object('done', count(*), 'passed', count(*) filter (where passed)) from public.gear_quiz_sessions where finished_at >= f and finished_at < t),
    'certs_verified', (select count(*) from public.user_certifications where verified_at >= f and verified_at < t),
    'ad_impressions', public.rpt_series(g, f, t, array(select at from public.ad_impressions)),
    'ad_clicks', public.rpt_series(g, f, t, array(select clicked_at from public.ad_impressions where clicked_at is not null)),
    'messages', (select jsonb_build_object('sent', count(distinct m.id), 'delivered', count(d.id) filter (where d.channel = 'in_app' and d.status = 'delivered'),
        'read', count(d.id) filter (where d.read_at is not null)) from public.comm_messages m left join public.comm_deliveries d on d.message_id = m.id and not d.is_test
        where m.sent_at >= f and m.sent_at < t),
    'posts', public.rpt_series(g, f, t, array(select created_at from public.posts where removed_at is null)),
    'suggestions', (select count(*) from public.suggestions where created_at >= f and created_at < t and removed_at is null),
    'suggestion_votes', (select count(*) from public.suggestion_votes where created_at >= f and created_at < t and withdrawn_at is null));
end $$;
