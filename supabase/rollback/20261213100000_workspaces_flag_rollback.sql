-- DESTRUCTIVE: only with separate approval, after later features that use feature_on() are removed (reverse order).
delete from public.feature_flags where key = 'workspaces';
drop function if exists public.ws_target_orgs(text, uuid);
drop function if exists public.feature_on(text);
