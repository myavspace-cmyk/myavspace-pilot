-- Show notes: atomic lost-update guard (Issue #47). ADDITIVE ONLY: adds one function; save_show_note, the show_notes
-- table, its RLS policy and grants are unchanged, so code deployed before this migration keeps working.
-- Apply to the pilot / production ONLY with explicit owner approval, and BEFORE deploying the app code that calls it.
--
-- save_show_note_checked saves the caller's note only if it is still the version the form was loaded with
-- (p_was = the note's updated_at, or null when there was no note). One transaction: a per-person, per-show advisory
-- lock serialises concurrent saves (including the very first save, when there is no row to lock), the version is
-- compared, then save_show_note applies every existing permission and date rule. Returns the new updated_at.
create or replace function public.save_show_note_checked(p_event uuid, p_well text, p_improve text, p_remember text, p_shared boolean, p_was timestamptz)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare cur timestamptz;
begin
  if auth.uid() is null then raise exception 'Sign in again.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('show_note:' || p_event::text || ':' || auth.uid()::text, 0));
  select n.updated_at into cur from public.show_notes n where n.event_id = p_event and n.author = auth.uid();
  if cur is distinct from p_was then
    raise exception 'Your notes changed in another tab or device. Nothing was overwritten; reload to see them, then save again.';
  end if;
  perform public.save_show_note(p_event, p_well, p_improve, p_remember, p_shared);
  return (select n.updated_at from public.show_notes n where n.event_id = p_event and n.author = auth.uid());
end $$;
revoke all on function public.save_show_note_checked(uuid, text, text, text, boolean, timestamptz) from public, anon;
grant execute on function public.save_show_note_checked(uuid, text, text, text, boolean, timestamptz) to authenticated;
