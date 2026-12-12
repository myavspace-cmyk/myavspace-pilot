-- Non-destructive disable (default rollback): flag off (everyone resolves to MyAVSpace purple) and RPC execute revoked.
-- Saved colors are kept.
update public.feature_flags set status = 'off', allow_users = '{}' where key = 'brand_overrides';
revoke execute on function public.set_org_accent(uuid, text), public.set_my_accent(text, text) from authenticated;
