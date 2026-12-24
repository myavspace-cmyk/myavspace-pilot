-- Match fresh installations to the existing production definition. Remove only an unused declaration.
-- Refuse any other function definition. The production definition already matches.
do $parity$
declare
  original text := pg_get_functiondef('public.admin_overview()'::regprocedure);
  corrected text := replace(original, 'declare today date := public.pilot_today();', '');
  fingerprint text;
begin
  fingerprint := md5(btrim(regexp_replace(regexp_replace(corrected, '--[^\n]*', '', 'g'), '\s+', ' ', 'g')));
  if fingerprint <> 'a576485e4cd40074ca31b55c511cb963' then
    raise exception 'Unexpected admin_overview definition';
  end if;
  if original <> corrected then execute corrected; end if;
end
$parity$;
