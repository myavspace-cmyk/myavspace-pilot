-- Same fingerprint as tests/e2e/fixtures/prod-schema-fingerprint.json (captured read-only from the pilot). Run against
-- the throwaway stack after `supabase start` applied every repo migration: any difference means the repo no longer
-- rebuilds production exactly, and every E2E result would be about a different database.
select json_build_object(
 'functions', (select json_object_agg(sig, fp order by sig) from (select p.oid::regprocedure::text sig, md5(btrim(regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))) fp from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind in ('f','p')) f),
 'columns', (select json_object_agg(t, cols order by t) from (select table_name t, string_agg(column_name||' '||data_type||case when is_nullable='NO' then ' not null' else '' end, ', ' order by ordinal_position) cols from information_schema.columns where table_schema='public' group by 1) c),
 'policies', (select json_object_agg(k, fp order by k) from (select c.relname||'.'||pol.polname k, md5(pol.polcmd::text||coalesce(pg_get_expr(pol.polqual,pol.polrelid),'')||'|'||coalesce(pg_get_expr(pol.polwithcheck,pol.polrelid),'')||'|'||array_to_string(pol.polroles::regrole[]::text[],',')) fp from pg_policy pol join pg_class c on c.oid=pol.polrelid where c.relnamespace='public'::regnamespace) p),
 'rls', (select json_agg(relname order by relname) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relrowsecurity)
)::text;
