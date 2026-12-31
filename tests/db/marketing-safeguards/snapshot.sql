-- Definition, security-definer flag and grants of every function the migration touches. Compared before / after / after rollback.
select md5(string_agg(p.oid::regprocedure::text || '|' || p.prosecdef || '|' || coalesce(p.proacl::text, '') || '|' || pg_get_functiondef(p.oid), E'\n'
  order by p.oid::regprocedure::text))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('email_claim','admin_comm_save','admin_comm_template_save','admin_comm_submit','admin_comm_review',
  'comm_is_design','comm_design_check','comm_postal_check');
