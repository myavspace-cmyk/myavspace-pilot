-- Security review (Dec 6, 2026): tighten table privileges as defense in depth.
-- Row level security already blocks every direct write except event_files uploads, and anonymous visitors have no
-- policies, so nothing here changes what the app can do. It removes privileges nobody uses:
-- * anon (signed out) keeps no rights on any table.
-- * authenticated keeps SELECT only; every write already goes through security-definer functions owned by postgres.
--   The one direct write the app makes is inserting an event_files row after an upload, so that stays.
-- * New tables created by postgres in public no longer hand write rights to anon/authenticated by default.
--   Grant SELECT to authenticated explicitly on new tables, as every migration here already does.

revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
grant insert on public.event_files to authenticated;

revoke execute on function public.touch_updated_at(), public.av_slug(text), public.gear_norm(text) from anon, public;
grant execute on function public.touch_updated_at(), public.av_slug(text), public.gear_norm(text) to authenticated;

alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke insert, update, delete, truncate, references, trigger on tables from authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
