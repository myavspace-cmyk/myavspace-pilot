-- Non-destructive disable (default rollback): flag off. The app treats any feature_on error as off as well.
update public.feature_flags set status = 'off', allow_users = '{}' where key = 'workspaces';
