select md5(string_agg(p.oid::regprocedure::text || '|' || p.prosecdef || '|' || coalesce(p.proacl::text, '') || '|' || pg_get_functiondef(p.oid), E'\n'
  order by p.oid::regprocedure::text))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('email_claim','admin_email_overview','admin_email_resume_held','admin_email_discard_held','email_hold_reason');
